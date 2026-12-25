import test from 'node:test'
import assert from 'node:assert/strict'
import {Server} from 'node:http'
import {runInNewContext} from 'node:vm'
import {bundle} from '../build.mjs'
import {profiles} from '../src/accounts.mjs'
import {pendingDeletion,startDeletion} from '../src/deletion-flow.mjs'
import {installation} from './update-worker.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {defaultModel,geminiNames} from '../src/api.mjs'
import {nutrients} from '../src/web/nutrients.mjs'

const clientId='123456-synthetic.apps.googleusercontent.com'
async function preview(t){
  const handlers=new Map(),logs=[]
  t.mock.method(console,'log',message=>logs.push(message))
  t.mock.method(Server.prototype,'listen',function(port,host,ready){
    assert.equal(host,'127.0.0.1')
    assert.equal(port,handlers.size?0:47931)
    const assigned=port||53911
    this.address=()=>({port:assigned})
    handlers.set('http://'+host+':'+assigned,this.listeners('request')[0])
    ready()
    return this
  })
  const {env}=process
  try{
    process.env={MENUMOIR_QA:'1',GOOGLE_CLIENT_ID:clientId}
    await import('../server.mjs')
  }finally{process.env=env}
  assert.equal(handlers.size,2)
  const [ordinary,sandbox]=handlers.keys()
  assert(logs.some(line=>line.includes(sandbox+'/sandbox/')&&line.includes(sandbox+'/sandbox/vip/')))
  function request(origin,url,host=new URL(origin).host){
    const response={
      setHeader(name,value){this[name]=value},
      writeHead(status,headers){this.status=status;Object.assign(this,headers);return this},
      end(data){this.body=data}
    }
    handlers.get(origin)({url,method:'GET',headers:{host}},response)
    return response
  }
  return {ordinary,sandbox,request}
}

test('sandbox isolates both entry routes and the real provider adapters without a network fallback',async t=>{
  const {ordinary,sandbox,request}=await preview(t)
  const normal=bundle(clientId)
  const worker=installation(normal)
  await worker.cycle()
  // Root workers may reject unknown modules, but the entry navigation reaches the redirect.
  for(const path of ['/sandbox/','/sandbox/vip/']){
    assert.equal(worker.serve(path.slice(1)),undefined)
    const redirect=request(ordinary,path+'?test=1')
    assert.equal(redirect.status,302)
    assert.equal(redirect.Location,sandbox+path)
    assert.equal(redirect['Cache-Control'],'no-store')
    assert.notEqual(new URL(redirect.Location).origin,ordinary)
  }
  assert.equal(request(ordinary,'/sandbox/app.mjs').status,404)
  assert.equal(request(sandbox,'/sandbox/',new URL(ordinary).host).status,403)
  for(const path of ['/','/qa/','/vip/','/sandbox/sw.js','/sandbox/connect.html','/sandbox/oauth-return.js'])
    assert.equal(request(sandbox,path).status,404)
  const get=path=>request(path.startsWith('/sandbox/')?sandbox:ordinary,path)
  const stores=new Map()
  function storage(origin){
    if(!stores.has(origin))stores.set(origin,new Map())
    const disk=stores.get(origin)
    return {getItem:key=>disk.get(key)??null,setItem:(key,value)=>disk.set(key,value)}
  }
  function journalSlot(path){
    const html=get(path).body
    const url=new URL(path,path.startsWith('/sandbox/')?sandbox:ordinary)
    const base=html.match(/<base href="([^"]+)"/)?.[1]
    const baseURI=new URL(base??'',url).href
    const prefix=path.startsWith('/sandbox/')?'/sandbox/':'/'
    if(path.endsWith('vip/')){
      assert.equal(base,prefix)
      assert.match(html,/base-uri 'self'/)
    }
    const script=html.match(/<script type="module" src="([^"]+)"/)[1]
    const style=html.match(/<link rel="stylesheet" href="([^"]+)"/)[1]
    for(const [asset,file] of [[script,'app.mjs'],[style,'style.css']]){
      const resolved=new URL(asset,baseURI)
      assert.equal(resolved.origin,url.origin)
      assert.equal(resolved.pathname,prefix+file)
      if(url.origin===sandbox)assert.equal(worker.serve(resolved.href),undefined)
      assert.equal(request(resolved.origin,resolved.pathname+resolved.search).status,200)
    }
    const root=get(prefix+'app.mjs').body.match(/^const root=(.+)$/m)[1]
    return profiles(runInNewContext(root,{URL,document:{baseURI}}),storage(url.origin)).previous()
  }
  const ordinarySlot=journalSlot('/'),sandboxSlot=journalSlot('/sandbox/')
  assert.notEqual(ordinarySlot,sandboxSlot)
  startDeletion(storage(ordinary),{slot:ordinarySlot,kind:'data',drive:false,plans:[]})
  assert.equal(pendingDeletion(storage(sandbox)),null)
  startDeletion(storage(sandbox),{slot:sandboxSlot,kind:'data',drive:false,plans:[]})
  for(const path of ['','vip/']){
    assert.equal(pendingDeletion(storage(ordinary)).slot,journalSlot('/'+path))
    assert.equal(pendingDeletion(storage(sandbox)).slot,journalSlot('/sandbox/'+path))
    const page=get('/sandbox/'+path)
    assert.equal(page.status,200)
    assert.equal(page['Content-Security-Policy'],"connect-src 'none'; worker-src 'none'")
    assert.match(page.body,/connect-src 'none';.*worker-src 'none'/)
    assert.doesNotMatch(page.body,/api\.openai\.com|generativelanguage\.googleapis\.com/)
    assert.equal(get('/'+path).body,normal[path+'index.html'])
  }
  assert.equal(get('/app.mjs').body,normal['app.mjs'])
  assert.equal(get('/sandbox-fetch.mjs').status,404)
  assert.equal(get('/sandbox/app.mjs').body,"import './sandbox-fetch.mjs'\n"+normal['app.mjs'])
  assert.equal(get('/client.mjs').body,normal['client.mjs'])
  assert.equal(get('/sandbox/client.mjs').body,'export const clientId=""\n')

  let sent=0
  const context={Response,fetch:()=>{sent++;throw Error('Unexpected network call')}}
  runInNewContext(get('/sandbox/sandbox-fetch.mjs').body,context)
  const ai=openAI(context.fetch),google=gemini(context.fetch)
  const input={targets:true,goal:'Test fiber and protein.'}
  ai.configure('sk-'+'x'.repeat(32))
  const result=await ai.run(input)
  assert.equal(result.note,'Synthetic review only.')
  assert.deepEqual(result.targets.map(row=>row.key),Object.keys(nutrients))
  assert.equal(result.targets.find(row=>row.key==='fiber').value,28)
  assert.equal(result.targets.find(row=>row.key==='protein').reason,'Test protein.')
  assert.equal(result.targets.find(row=>row.key==='solubleFiber').value,null)
  google.configure('g'.repeat(32))
  for(const [api,model] of [[ai,defaultModel],[google,Object.keys(geminiNames)[0]]]){
    const chat={model,effort:'low',text:'Test',images:[],history:[],context:''}
    await assert.rejects(api.chat(chat,{signal:new AbortController().signal,append(){}}),/interrupted/)
    await assert.rejects(api.run({model,description:'Example'}),/No response|Could not reach/)
  }
  ai.configure('sk-'+'y'.repeat(32))
  await assert.rejects(ai.run(input),/No response/)
  for(const url of ['/oauth/member','https://example.org/oauth/member','https://api.openai.com/v1/responses/other'])
    await assert.rejects(context.fetch(url,{method:'POST'}),/placeholder/)
  assert.equal(sent,0)
})
