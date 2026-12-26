import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {onRequest} from '../functions/api/feedback.js'
import {bundle} from '../build.mjs'
import {deliverAlerts} from '../feedback/worker.mjs'

const origin='https://menumoir.example'
const build='0123456789abcdef0123'
const sample=()=>({id:crypto.randomUUID(),category:'bug',message:' Synthetic feedback ',build})

function fixture(t){
  const database=new DatabaseSync(':memory:')
  t.after(()=>database.close())
  database.exec(readFileSync(new URL('../functions/feedback.sql',import.meta.url),'utf8'))
  const FEEDBACK_DB={prepare:sql=>({bind:(...args)=>{
    const statement=database.prepare(sql)
    const values=sql.includes('?1')?[Object.fromEntries(args.map((value,index)=>['?'+(index+1),value]))]:args
    return {
      first:async()=>statement.get(...values)??null,
      all:async()=>({results:statement.all(...values)}),
      run:async()=>statement.run(...values)
    }
  }})}
  const submit=(payload,headers={},env={FEEDBACK_DB},method='POST')=>onRequest({
    request:new Request(origin+'/api/feedback',{
      method,headers:{Origin:origin,'Content-Type':'application/json',...headers},
      body:method==='POST'?typeof payload==='string'?payload:JSON.stringify(payload):undefined
    }),
    env
  })
  return {submit,database,FEEDBACK_DB}
}

test('both app entry pages share one feedback form and the Pages endpoint is routed',()=>{
  const files=bundle()
  for(const route of ['index.html','vip/index.html']){
    const html=files[route]
    assert.equal([...html.matchAll(/data-open-feedback/g)].length,2)
    assert.equal([...html.matchAll(/id="feedbackForm"/g)].length,1)
    assert.match(html,/type="email"[^>]*maxlength="254"/)
  }
  assert.ok(JSON.parse(files['_routes.json']).include.includes('/api/feedback'))
})

test('the feedback dialog width cannot stretch the privacy heading on phones',()=>{
  const files=bundle()
  for(const route of ['index.html','vip/index.html']){
    assert.match(files[route],/<dialog id="feedback"/)
    assert.match(files[route],/href="\.\/privacy\.html#feedback"/)
  }
  assert.match(files['privacy.html'],/<h2 id="feedback">Feedback<\/h2>/)
  const css=files['style.css']
  assert.match(css,/dialog#feedback\s*\{[^}]*width:\s*min\(480px,\s*94vw\)/)
  assert.doesNotMatch(css,/(?:^|[\s,}])#feedback\s*\{[^}]*\bwidth\s*:/)
})

test('anonymous writes stay private and a retry after lost acknowledgment is safe',async t=>{
  const {submit,database}=fixture(t)
  const item=sample()
  const first=await submit(item)
  assert.equal(first.status,201)
  assert.equal(first.headers.get('Cache-Control'),'no-store')
  assert.deepEqual(await first.json(),{received:true})
  assert.equal((await submit(item)).status,201)
  assert.equal((await submit({...item,message:'A different message'})).status,409)
  assert.equal((await submit({...sample(),email:'feedback@example.org'})).status,201)
  const rows=database.prepare('SELECT category, message, email, build FROM feedback ORDER BY rowid').all()
  assert.deepEqual(rows.map(row=>({...row})),[
    {category:'bug',message:'Synthetic feedback',email:null,build},
    {category:'bug',message:'Synthetic feedback',email:'feedback@example.org',build}
  ])
})

test('invalid and oversized requests never write to the feedback database',async t=>{
  const {submit,database}=fixture(t)
  for(const changes of [{message:'   '},{message:'x'.repeat(2001)},{message:'test\0hidden'},
    {category:'unknown'},{email:'invalid'},{email:null},{build:'invalid'},{attachment:'extra'},{id:'invalid'}]){
    assert.equal((await submit({...sample(),...changes})).status,400)
  }
  assert.equal((await submit('{"message":')).status,400)
  assert.equal((await submit('x'.repeat(16385))).status,400)
  assert.equal((await submit(sample(),{'Content-Length':'17000'})).status,413)
  assert.equal((await submit(sample(),{Origin:'https://other.example'})).status,403)
  assert.equal((await submit(sample(),{'Content-Type':'text/plain'})).status,415)
  for(const method of ['GET','OPTIONS'])assert.equal((await submit(null,{},undefined,method)).status,405)
  assert.equal((await submit(sample(),{},{})).status,503)
  assert.equal(database.prepare('SELECT count(*) AS total FROM feedback').get().total,0)
})

test('the limit is shared across concurrent writes and still acknowledges a retry',async t=>{
  const {submit,database}=fixture(t)
  const messages=Array.from({length:31},sample)
  const results=await Promise.all(messages.map(item=>submit(item)))
  assert.equal(results.filter(response=>response.status===201).length,30)
  const limited=results.findIndex(response=>response.status===429)
  assert.notEqual(limited,-1)
  assert.equal(results[limited].headers.get('Retry-After'),'60')
  assert.equal((await submit(messages[results.findIndex(response=>response.status===201)])).status,201)
  database.exec('UPDATE feedback SET submitted_at = submitted_at - 61000')
  assert.equal((await submit(messages[limited])).status,201)
})

function alerts(FEEDBACK_DB,send){
  return {FEEDBACK_DB,FEEDBACK_EMAIL:{send},FEEDBACK_ALERT_TO:'maintainer@example.org',
    FEEDBACK_DASHBOARD_URL:'https://dash.cloudflare.com/'+ '0'.repeat(32)+
      '/workers/d1/databases/00000000-0000-4000-8000-000000000001/console'}
}

test('each saved report queues one private email containing only type and dashboard link',async t=>{
  const {submit,database,FEEDBACK_DB}=fixture(t)
  const item={...sample(),email:'reporter@example.org'}
  assert.equal((await submit(item)).status,201)
  assert.equal((await submit(item)).status,201)
  const sent=[]
  const env=alerts(FEEDBACK_DB,async input=>{sent.push(input);return {messageId:'accepted'}})
  await Promise.all([deliverAlerts(env),deliverAlerts(env)])
  assert.deepEqual(sent,[{from:'feedback@weopendoers.org',to:env.FEEDBACK_ALERT_TO,subject:'Menumoir feedback',
    text:'Feedback type: Problem\n\nView feedback in Cloudflare: '+env.FEEDBACK_DASHBOARD_URL}])
  assert.deepEqual({...database.prepare('SELECT alert_state, alert_attempts FROM feedback').get()},
    {alert_state:'sent',alert_attempts:1})
})

test('retryable rejections stay queued, unknown delivery outcomes do not resend',async t=>{
  const {submit,database,FEEDBACK_DB}=fixture(t)
  const item=sample()
  assert.equal((await submit(item)).status,201)
  let attempts=0
  const env=alerts(FEEDBACK_DB,async()=>{
    attempts++
    if(attempts===1)throw Object.assign(Error('Not ready'),{code:'E_EMAIL_SENDING_NOT_READY'})
    throw Error('Lost acknowledgment')
  })
  const now=Date.now(),afterDelay=now+5*60*1000
  await deliverAlerts(env,now)
  await deliverAlerts(env,now+1000)
  assert.equal(attempts,1)
  await deliverAlerts(env,afterDelay)
  await deliverAlerts(env,afterDelay+1000)
  assert.equal(attempts,2)
  const row=database.prepare('SELECT alert_state, message FROM feedback').get()
  assert.equal(row.alert_state,'unconfirmed')
  assert.equal(row.message,item.message.trim())
})
