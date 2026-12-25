import assert from 'node:assert/strict'
import test from 'node:test'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'
import {bundle} from '../build.mjs'
const env={MEMBERSHIP_SECRET:'e'.repeat(64),OPENAI_API_KEY:'sk-'+'q'.repeat(28),DB:fixtureDB()}
const origin='https://private.example.org'
const owner='c'.repeat(64)
env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('d'.repeat(64),owner).run()
function request(action,data={},secret=''){
  const body=JSON.stringify(data)
  return new Request(origin+'/api/'+action,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),
    Authorization:'Bearer '+secret,'X-Member':owner},body})
}
const access=async()=>env.MEMBERSHIP_SECRET
test('legacy links, cookies and direct API calls cannot authorize membership',async()=>{
  assert.equal((await handle(request('access',{link:env.MEMBERSHIP_SECRET}),env)).status,403)
  assert.equal((await handle(request('estimate'),env)).status,403)
  const r=await handle(new Request(origin+'/?activate=1'),env)
  assert.match(r.headers.get('location'),/^https:\/\/menumoir\.weopendoers\.org\/vip\/#?$/)
})
test('VIP Worker builds only approved Menumoir requests and never forwards raw responses',async()=>{
  const cookie=await access(),calls=[]
  const provider=async(url,opts)=>{
    calls.push({url,opts})
    const text=JSON.stringify({food:true,name:'Synthetic',notes:'',amounts:{kcal:17}})
    return Response.json({status:'completed',debug:env.OPENAI_API_KEY,output:[{type:'message',content:[{type:'output_text',text}]}]})
  }
  const run=data=>handle(request('estimate',data,cookie),env,provider)
  assert.equal((await run({model:'unknown',description:'Fiction'})).status,422)
  assert.equal(calls.length,0)
  const r=await run({description:'Fiction',url:'https://example.org',tools:['web_search']})
  assert.equal(r.status,200)
  const response=await r.text()
  assert(!response.includes(env.OPENAI_API_KEY))
  assert.equal(JSON.parse(response).amounts.kcal,17)
  assert.equal(calls.length,1)
  assert.equal(calls[0].url,'https://api.openai.com/v1/responses')
  assert.match(JSON.parse(calls[0].opts.body).instructions,/estimate all 44/i)
  assert(!calls[0].opts.body.includes('web_search'))
  assert.equal(calls[0].opts.headers.Authorization,'Bearer '+env.OPENAI_API_KEY)
  const failure=await handle(request('estimate',{description:'Fiction'},cookie),env,async()=>{throw Error(env.OPENAI_API_KEY)})
  assert(!JSON.stringify(await failure.json()).includes(env.OPENAI_API_KEY))
})
test('ordinary and invited users share the same app, base path and service worker',()=>{
  const site=bundle()
  assert.equal(site['vip/index.html'].replace('<base href="/">','').replace("base-uri 'self'","base-uri 'none'"),site['index.html'])
  assert.match(site['app.mjs'],/new URL\('demo',document.baseURI\)/)
  for(const v of Object.values(site))assert(!v.includes(env.MEMBERSHIP_SECRET)&&!v.includes(env.OPENAI_API_KEY))
})
test('provider rejection stays distinct from model access and transport failure',async()=>{
  const cookie=await access()
  const run=provider=>handle(request('estimate',{description:'Fictional banana'},cookie),env,provider)
  for(const [code,status,message] of [
    ['invalid_api_key',401,/rejected the configured project key/],
    ['model_not_found',404,/cannot use the selected model/],
    ['insufficient_quota',429,/insufficient quota/]
  ]){
    let calls=0
    const response=await run(async(url,options)=>{
      calls++
      assert.equal(options.redirect,'manual')
      return Response.json({error:{code,message:env.OPENAI_API_KEY}},{status})
    })
    assert.equal(calls,1)
    const body=await response.text()
    assert.match(body,message)
    assert(!body.includes(env.OPENAI_API_KEY))
  }
})

test('VIP access check lists only compatible model names without sending a prompt or trusting a caller URL',async()=>{
  const cookie=await access()
  let calls=0
  const provider=async(url,options)=>{
    calls++
    assert.equal(url,'https://api.openai.com/v1/models')
    assert.equal(options.method,'GET')
    assert.equal(options.body,undefined)
    assert.equal(options.redirect,'manual')
    assert.equal(options.headers.Authorization,'Bearer '+env.OPENAI_API_KEY)
    return Response.json({data:[{id:'unrelated-private-model'},{id:'gpt-6.2-sol'}]})
  }
  assert.equal((await handle(request('models'),env,provider)).status,403)
  const response=await handle(request('models',{url:'https://example.org',description:'ignored'},cookie),env,provider)
  assert.equal(calls,1)
  assert.deepEqual(await response.json(),{models:['gpt-6.2-sol']})
  const invalid=await handle(request('models',{},cookie),env,async()=>Response.json({error:{code:'invalid_api_key',message:env.OPENAI_API_KEY}},{status:401}))
  assert.deepEqual(await invalid.json(),{error:'OpenAI rejected the configured project key.'})
})

test('VIP processing keeps requests and provider diagnostics out of logs and D1',async t=>{
  const marker='PRIVATE_FIXTURE_742'
  const logs=['log','info','warn','error','debug','trace'].map(name=>t.mock.method(console,name,()=>{}))
  const reads=[]
  const guarded={...env,DB:{prepare(sql){
    reads.push(sql)
    return env.DB.prepare(sql)
  }}}
  for(const action of ['estimate','chat']){
    const input={model:'gpt-6.2-sol',effort:'medium',images:['data:image/jpeg;base64,/9j/AAAA'],
      text:marker,history:[],context:marker,description:marker,store:true,background:true}
    for(const failure of ['rejection','transport','invalid body']){
      let payload
      const res=await handle(request(action,input,env.MEMBERSHIP_SECRET),guarded,async(url,opts)=>{
        payload=JSON.parse(opts.body)
        if(failure==='transport')throw Error(marker)
        if(failure==='invalid body')return new Response('data: '+marker+'\n')
        return Response.json({error:{code:marker,message:marker}},{status:400})
      })
      assert.equal(payload.store,false)
      assert.equal(payload.background,undefined)
      assert.ok(JSON.stringify(payload.input).includes(marker))
      assert.equal(res.headers.get('Cache-Control'),'no-store')
      const body=await res.text()
      assert.ok(!body.includes(marker)&&!body.includes(env.OPENAI_API_KEY))
      assert.ok(!res.ok||body.includes('response.failed'))
    }
  }
  assert.equal(reads.length,12)
  assert.ok(reads.every((sql,i)=>i%2?/^SELECT 1 FROM invitations WHERE account_hash=\?$/.test(sql):
    /^SELECT 1 WHERE COALESCE\(\(SELECT generation FROM account_deletions/.test(sql)))
  for(const log of logs)assert.equal(log.mock.callCount(),0)
})
