import test from 'node:test'
import assert from 'node:assert/strict'
import {membership} from '../functions/oauth/member.js'
import {session} from '../functions/oauth/session.js'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'
const site='https://menumoir.weopendoers.org'
const service='https://vip.example.org'
const env={ADMIN_EMAIL:'admin@example.org',MEMBERSHIP_SERVICE:service,GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',DB:fixtureDB(),MEMBERSHIP_SECRET:'a'.repeat(64),GOOGLE_CLIENT_SECRET:'only-a-fixture',OPENAI_API_KEY:'sk-'+'k'.repeat(30)}
const post=(path,data)=>new Request(site+'/oauth/'+path,{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(data)})
async function fixture(id,admin=false,worker){
  const send=async(url,options)=>{
    if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fake-google',scope:'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',refresh_token:'fake-refresh',expires_in:3600})
    if(url.includes('googleapis.com/drive/v3/about'))return Response.json({user:{permissionId:id,emailAddress:admin?'admin@example.org':'other@example.org'}})
    assert.equal(new URL(url).origin,service)
    assert(!options.body.includes('fake-google'))
    assert(!options.body.includes('fake-refresh'))
    if(worker&&!new URL(url).pathname.startsWith('/api/deletion/'))return worker(url,options)
    return handle(new Request(url,options),env,()=>{throw Error('No live calls')})
  }
  const {ticket}=await (await session(post('session',{code:'mock',verifier:'a'.repeat(64)}),env,send)).json()
  return (action,input)=>membership(post('member',{action,input,ticket,admin:true}),env,send)
}
test('only verified admin can mint, simultaneous redemption binds once across both entry points',async()=>{
  const admin=await fixture('admin',true),a=await fixture('one'),b=await fixture('two')
  assert.equal((await a('issue',{count:1})).status,403)
  assert.equal((await admin('issue',{count:0})).status,400)
  assert.equal((await admin('issue',{count:26})).status,400)
  const {codes}=await (await admin('issue',{count:2})).json()
  assert.equal(new Set(codes).size,2)
  assert.equal((await admin('estimate')).status,403)
  const results=await Promise.all([a,b].map(call=>call('redeem',{code:codes[0]})))
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409])
  const winner=results[0].ok?a:b,loser=results[0].ok?b:a
  await winner('redeem',{code:codes[1]})
  assert.equal((await (await winner('status')).json()).active,true)
  assert.equal((await (await loser('status')).json()).active,false)
  assert.equal((await loser('estimate')).status,403)
  assert.equal((await loser('redeem',{code:codes[0]})).status,409)
  assert.deepEqual((await (await admin('status')).json()).counts,{total:2,used:1})
  assert.equal((await loser('redeem',{code:codes[1].toLowerCase()})).status,200)
  assert.equal((await membership(post('member',{ticket:'fake',action:'issue',input:{count:1}}),env)).status,401)
})

test('simultaneous Yummary requests from both routes share one account reservation',async()=>{
  const [a,b,c]=await Promise.all([fixture('same'),fixture('same'),fixture('different')])
  const job={period:'b'.repeat(64)}
  const request=async(call,input=job)=>(await call('reserve',input)).json()
  const pair=await Promise.all([request(a),request(b)])
  assert.equal(pair.filter(r=>r.granted).length,1)
  assert.equal((await request(c)).granted,true)
  assert.equal((await request(b,{...job,retry:true})).granted,false)
  assert.equal((await request(a,{period:'c'.repeat(64)})).granted,true)
  assert.equal((await a('reserve',{period:'raw date'})).status,400)
  assert.equal((await a('estimate')).status,403)
  env.DB.prepare('UPDATE yummary_claims SET claimed_at = 0').run()
  assert.equal((await request(a)).granted,false)
  assert.equal((await request(b,{...job,retry:true})).granted,true)
})

test('one deployment uses runtime bindings and never falls back to operator credentials',async()=>{
  const sessionRequest=()=>post('session',{code:'mock',verifier:'v'.repeat(64)})
  const memberRequest=()=>post('member',{action:'status',ticket:'example'})
  const offline=()=>assert.fail('Missing configuration must not send a request')
  for(const name of ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET']){
    assert.equal((await session(sessionRequest(),{...env,[name]:undefined},offline)).status,503)
  }
  for(const name of ['MEMBERSHIP_SECRET','MEMBERSHIP_SERVICE']){
    assert.equal((await membership(memberRequest(),{...env,[name]:undefined},offline)).status,503)
  }
  const send=async(url,{body})=>{
    assert.equal(url,'https://oauth2.googleapis.com/token')
    assert.equal(body.get('client_id'),'999-other.apps.googleusercontent.com')
    return Response.json({error:'invalid_grant'},{status:400})
  }
  const other={...env,GOOGLE_CLIENT_ID:'999-other.apps.googleusercontent.com'}
  assert.equal((await session(sessionRequest(),other,send)).status,401)
})

test('Pages omits identity, bypasses caches and discards upstream server diagnostics',async t=>{
  const marker='synthetic-private-message'
  const logs=['log','warn','error','debug','info','trace'].map(name=>t.mock.method(console,name,()=>{}))
  const calls=[]
  const client=await fixture('fictional-member-42',false,(url,options)=>{
    calls.push({url,options})
    return Response.json({error:marker},{status:500})
  })
  const response=await client('chat',{text:marker})
  assert.equal(response.status,503)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.ok(!(await response.text()).includes(marker))
  assert.equal(calls.length,1)
  const [{url,options}]=calls
  assert.equal(url,service+'/api/chat')
  assert.equal(options.cache,'no-store')
  assert.doesNotMatch(JSON.stringify(calls),/other@example|fictional-member-42|fake-refresh|fake-google/)
  for(const log of logs)assert.equal(log.mock.callCount(),0)
})
