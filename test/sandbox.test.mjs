import test from 'node:test'
import assert from 'node:assert/strict'
import {Server} from 'node:http'
import {runInNewContext} from 'node:vm'
import {bundle} from '../build.mjs'
import {profiles} from '../src/accounts.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {defaultModel,geminiNames} from '../src/api.mjs'
import {nutrients} from '../src/web/nutrients.mjs'

async function preview(t){
  let handle
  t.mock.method(Server.prototype,'listen',function(){
    handle=this.listeners('request')[0]
    return this
  })
  const {env}=process
  try{
    process.env={MENUMOIR_QA:'1'}
    await import('../server.mjs')
  }finally{process.env=env}
  return url=>{
    const response={
      setHeader(name,value){this[name]=value},
      writeHead(status){this.status=status;return this},
      end(data){this.body=data}
    }
    handle({url,method:'GET',headers:{host:'127.0.0.1:47931'}},response)
    return response
  }
}

test('sandbox isolates both entry routes and the real provider adapters without a network fallback',async t=>{
  const get=await preview(t)
  const normal=bundle('')
  const disk=new Map(),storage={getItem:key=>disk.get(key)??null}
  function journalSlot(path){
    const html=get(path).body
    const url=new URL(path,'http://127.0.0.1:47931')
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
      assert.equal(get(resolved.pathname+resolved.search).status,200)
    }
    const root=get(prefix+'app.mjs').body.match(/^const root=(.+)$/m)[1]
    return profiles(runInNewContext(root,{URL,document:{baseURI}}),storage).previous()
  }
  disk.set(journalSlot('/'),'ordinary preview')
  disk.set(journalSlot('/sandbox/'),'sample journal')
  for(const path of ['','vip/']){
    assert.equal(disk.get(journalSlot('/'+path)),'ordinary preview')
    assert.equal(disk.get(journalSlot('/sandbox/'+path)),'sample journal')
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
  assert.equal(get('/sandbox/client.mjs').body,normal['client.mjs'])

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
