import test from 'node:test'
import assert from 'node:assert/strict'
import {eraseAccountRecovery,passwordRecovery,recoveryIdentity} from '../functions/lib/password-recovery.js'
import {material,importMaterial,openJournalFile,seal} from '../src/core.mjs'
import {journalRecoveryProof} from '../src/recovery-proof.mjs'
import {recoveryDB} from './recovery-db.mjs'

const origin='https://menumoir.weopendoers.org'
const preview='https://menumoir-pwa-preview.pages.dev'
const secret='1'.repeat(64)
const time=Math.floor(Date.now()/1000)
const questions=[
  {question:'First invented question?',answer:'Hazelnut bouquet'},
  {question:'Second invented question?',answer:'Copper teapot'},
  {question:'Third invented question?',answer:'Paper tulip'}
]
async function fixture(){
  const env={PASSWORD_RECOVERY_DB:recoveryDB(),PASSWORD_RECOVERY_SECRET:secret}
  const identity=await recoveryIdentity(secret,origin,'fixture owner',time)
  const session=identity.recoverySession,account=identity.recoveryAccount
  const value=await material('Fixture only Password')
  const storage='local'
  const owner={account,version:value.salt,storage,raw:value.raw,proof:await journalRecoveryProof(account,storage,value)}
  const scope={account,version:value.salt,storage,session}
  async function send(action,fields={},at=time,host=origin){
    const request=new Request(host+'/oauth/recovery',{method:'POST',headers:{Origin:host,'Content-Type':'application/json'},
      body:JSON.stringify({action,...fields})})
    const response=await passwordRecovery(request,env,{origin:host,time:at})
    assert.equal(response.headers.get('Cache-Control'),'no-store')
    return {status:response.status,data:await response.json()}
  }
  const enroll=(inputs=questions)=>send('save',{...owner,session,revision:null,questions:inputs})
  return {env,session,account,value,owner,scope,send,enroll}
}

// Rebuild the stored checks the way version 1 of the service wrote them.
async function olderChecks({env},answers){
  const encode=value=>btoa(String.fromCharCode(...new Uint8Array(value)))
  const bytes=value=>new TextEncoder().encode(value)
  const seed=await crypto.subtle.digest('SHA-256',bytes('Menumoir recovery v2 proof '+secret))
  const hmac=await crypto.subtle.importKey('raw',seed,{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const sign=(...details)=>crypto.subtle.sign('HMAC',hmac,bytes(JSON.stringify(details)))
  const rows=JSON.parse(env.PASSWORD_RECOVERY_DB.rows()[0].questions)
  for(const [i,row] of rows.entries()){
    const key=await crypto.subtle.importKey('raw',await sign('answer',answers[i]),'PBKDF2',false,['deriveBits'])
    const salt=Uint8Array.from(atob(row.salt),c=>c.charCodeAt(0))
    const hash=await crypto.subtle.deriveBits({name:'PBKDF2',salt,hash:'SHA-256',iterations:100000},key,256)
    row.check=encode(await sign('answer verifier',encode(hash)))
    delete row.folded
  }
  env.PASSWORD_RECOVERY_DB.prepare('UPDATE password_recovery SET questions=?').bind(JSON.stringify(rows)).run()
}

test('local deletion requires the journal proof and prevents reenrollment of the deleted version',async()=>{
  const f=await fixture()
  assert.equal((await f.enroll()).status,200)
  assert.equal((await f.send('delete',{...f.owner,proof:btoa('x'.repeat(32))})).status,403)
  assert.equal(f.env.PASSWORD_RECOVERY_DB.rows().length,1)
  assert.deepEqual((await f.send('delete',f.owner)).data,{deleted:true})
  assert.deepEqual(f.env.PASSWORD_RECOVERY_DB.rows(),[])
  assert.equal((await f.enroll()).status,409)
  assert.deepEqual((await f.send('delete',f.owner)).data,{deleted:true})
})

test('account deletion erases recovery data and fences earlier Google recovery grants',async()=>{
  const f=await fixture()
  assert.equal((await f.enroll()).status,200)
  await eraseAccountRecovery(f.env.PASSWORD_RECOVERY_DB,f.account,1)
  assert.deepEqual(f.env.PASSWORD_RECOVERY_DB.rows(),[])
  assert.equal((await f.send('questions',f.scope)).status,401)
  assert.equal((await f.enroll()).status,401)
  const fresh=await recoveryIdentity(secret,origin,'fixture owner',time,1)
  const value=await material('Fresh fixture journal Password')
  const proof=await journalRecoveryProof(f.account,'local',value)
  const result=await f.send('save',{...f.owner,version:value.salt,raw:value.raw,proof,session:fresh.recoverySession,
    revision:null,questions})
  assert.equal(result.status,200)
  assert.equal(f.env.PASSWORD_RECOVERY_DB.rows().length,1)
})

test('recovery requires Google plus one answer and releases only the selected current key once',async()=>{
  const f=await fixture()
  const {data:setup}=await f.enroll()
  const selected=setup.questions[1]
  const challenge=await f.send('questions',f.scope)
  assert.deepEqual(challenge.data,setup)
  assert.equal(f.env.PASSWORD_RECOVERY_DB.rows().length,1)
  const stored=JSON.stringify(f.env.PASSWORD_RECOVERY_DB.rows())
  for(const value of [f.value.raw,...questions.map(q=>q.answer)])assert(!stored.includes(value))
  const trial={...f.scope,revision:setup.revision,question:selected.id,answer:'wrong answer'}
  assert.equal((await f.send('answer',trial)).status,422)
  assert.equal((await f.send('redeem',{...trial,capability:btoa('z'.repeat(32))})).status,401)
  const {data:{capability}}=await f.send('answer',{...trial,answer:questions[1].answer})
  assert.equal(typeof capability,'string')
  const alternate=await recoveryIdentity(secret,origin,'fixture owner',time)
  const different=await recoveryIdentity(secret,origin,'other fixture',time)
  const proof={...f.scope,revision:setup.revision,capability}
  assert.equal((await f.send('redeem',{...proof,session:alternate.recoverySession})).status,401)
  assert.equal((await f.send('redeem',{...proof,session:different.recoverySession})).status,401)
  assert.equal((await f.send('redeem',proof,time,preview)).status,401)
  const results=await Promise.all([f.send('redeem',proof),f.send('redeem',proof)])
  assert.deepEqual(results.map(x=>x.status).sort(),[200,401])
  const original=await seal([],await importMaterial(f.value))
  assert.deepEqual((await openJournalFile(original,await importMaterial(results.find(x=>x.status===200).data.material))).events,[])
  const next=await material('Different fixture only Password')
  assert.equal((await f.send('redeem',{...proof,version:next.salt})).status,404)
  assert.equal((await f.send('redeem',{...proof,storage:'drive'})).status,404)
})

test('capitals and extra spaces in an answer do not matter, for new questions and for older records',async()=>{
  for(const older of [false,true])for(const saved of ['Fictional Turtle','fictional turtle','Fictional turtle','FICTIONAL TURTLE']){
    // An older answer in capitals only has to be typed that way.
    const shout=older&&saved==='FICTIONAL TURTLE'
    const f=await fixture(),db=f.env.PASSWORD_RECOVERY_DB
    const {data:setup}=await f.enroll([{question:'Invented pet?',answer:saved},questions[1]])
    if(older)await olderChecks(f,[saved,questions[1].answer])
    const trial={...f.scope,revision:setup.revision,question:setup.questions[0].id}
    for(const answer of ['fictional tortoise','fictionalturtle'])assert.equal((await f.send('answer',{...trial,answer})).status,422)
    // One request is one attempt, however many spellings the service checks.
    assert.equal(db.rows()[0].attempts,2)
    for(const answer of shout?[' '+saved+' ',saved.toLowerCase()]:[' fictional turtle ','fICTIONAL   tURTLE']){
      const {status,data}=await f.send('answer',{...trial,answer})
      assert.equal(status,200,saved+' / '+answer)
      assert.equal((await f.send('redeem',{...f.scope,revision:setup.revision,capability:data.capability})).status,200)
    }
    const [first,second]=JSON.parse(db.rows()[0].questions)
    assert.equal(first.folded,true)
    assert.equal(second.folded,older?undefined:true)
    assert.equal((await f.send('answer',{...trial,answer:'wrong'})).status,422)
    assert.equal((await f.send('answer',{...trial,answer:saved})).status,429)
  }
})

test('an older answer with unusual capitals still works as it was saved, then in any spelling',async()=>{
  const f=await fixture(),saved='McFictional  iceCream'
  const {data:setup}=await f.enroll([{question:'Invented name?',answer:saved}])
  await olderChecks(f,[saved])
  const send=async answer=>(await f.send('answer',{...f.scope,revision:setup.revision,question:setup.questions[0].id,answer})).status
  assert.equal(await send('mcfictional icecream'),422)
  assert.equal(await send(' '+saved+' '),200)
  assert.equal(await send('mcfictional icecream'),200)
})

test('shared answer cooldown is independent of owner proof and other journals',async()=>{
  const f=await fixture(),{data:setup}=await f.enroll()
  const previewGrant=await recoveryIdentity(secret,preview,'fixture owner',time)
  const calls=await Promise.all(Array.from({length:8},(_,i)=>{
    const host=i%2?preview:origin
    return f.send('answer',{...f.scope,session:i%2?previewGrant.recoverySession:f.session,
      revision:setup.revision,question:setup.questions[i%3].id,answer:'Incorrect'},time,host)
  }))
  assert.equal(calls.filter(x=>x.status===422).length,5)
  assert.equal(calls.filter(x=>x.status===429).length,3)
  assert.equal((await f.send('questions',f.scope)).data.retryAt,time+900)
  assert.equal((await f.send('owner',f.owner)).status,200)
  const other=await material('Second fictional journal')
  const scope={...f.scope,version:other.salt}
  const {data:second}=await f.send('save',{...scope,raw:other.raw,proof:await journalRecoveryProof(f.account,scope.storage,other),revision:null,questions:[questions[0]]})
  assert.equal((await f.send('answer',{...scope,revision:second.revision,question:second.questions[0].id,
    answer:questions[0].answer})).status,200)
  const renewed=await recoveryIdentity(secret,origin,'fixture owner',time+900)
  // Simulate time passing by changing the fixture counter only through the API.
  const expiredWindow=f.env.PASSWORD_RECOVERY_DB.rows()[0].cooldown
  assert.equal(expiredWindow,time+900)
  assert.equal((await f.send('owner',f.owner,expiredWindow)).status,200)
  assert.equal((await f.send('answer',{...f.scope,session:renewed.recoverySession,
    revision:setup.revision,question:setup.questions[0].id,answer:questions[0].answer},expiredWindow)).status,200)
})

test('skip writes nothing, failed edits preserve questions, removal revokes every outstanding capability',async()=>{
  const f=await fixture()
  assert.equal((await f.enroll([])).status,200)
  assert.deepEqual(f.env.PASSWORD_RECOVERY_DB.rows(),[])
  const {data:initial}=await f.enroll()
  const first=initial.questions[0]
  const proof={...f.scope,revision:initial.revision}
  const {data:{capability}}=await f.send('answer',{...proof,question:first.id,answer:questions[0].answer})
  assert.equal((await f.send('save',{...proof,questions:[]})).status,403)
  assert.equal((await f.send('save',{...proof,proof:btoa('x'.repeat(32)),questions:[]})).status,403)
  f.env.PASSWORD_RECOVERY_DB.interrupt()
  assert.equal((await f.send('save',{...f.owner,revision:initial.revision,questions:[first]})).status,503)
  assert.deepEqual((await f.send('questions',f.scope)).data,initial)
  const changed=await f.send('save',{...f.owner,revision:initial.revision,questions:[first,
    {...initial.questions[1],question:'New fictional prompt?',answer:'new fictional answer'}]})
  assert.equal(changed.data.questions.length,2)
  assert.equal(changed.data.questions[0].id,first.id)
  assert.equal((await f.send('redeem',{...proof,capability})).status,409)
  assert.equal((await f.send('save',{...f.owner,revision:initial.revision,questions:[]})).status,409)
  assert.equal((await f.send('save',{...f.owner,revision:changed.data.revision,questions:[]})).status,200)
  assert.deepEqual((await f.send('questions',f.scope)).data,{questions:[]})
  assert.equal((await f.send('redeem',{...proof,capability})).status,404)
  const row=f.env.PASSWORD_RECOVERY_DB.rows()[0]
  assert.equal(row.capsule,null)
  assert.equal(row.questions,'[]')
  assert.equal((await f.enroll()).status,409)
})

test('version rotation keeps the last complete state on interruption and retires the old version atomically',async()=>{
  const f=await fixture()
  const {data:initial}=await f.enroll()
  const next=await material('New fictional Password')
  const rotate={...f.owner,revision:initial.revision,next:{...next,proof:await journalRecoveryProof(f.account,f.scope.storage,next)}}
  f.env.PASSWORD_RECOVERY_DB.interrupt()
  assert.equal((await f.send('rotate',rotate)).status,503)
  assert.deepEqual((await f.send('questions',f.scope)).data,initial)
  assert.equal((await f.send('rotate',rotate)).status,200)
  assert.equal((await f.send('rotate',rotate)).status,200)
  assert.deepEqual((await f.send('questions',f.scope)).data,{questions:[]})
  assert.equal((await f.enroll()).status,409)
  const scope={...f.scope,version:next.salt}
  const {data:enabled}=await f.send('questions',scope)
  assert.deepEqual(enabled.questions,initial.questions)
  const proof={...scope,revision:enabled.revision}
  const {data:{capability}}=await f.send('answer',{...proof,question:enabled.questions[0].id,answer:questions[0].answer})
  assert.equal((await f.send('redeem',{...proof,capability},time+91)).status,401)
  const token=await f.send('answer',{...proof,question:enabled.questions[0].id,answer:questions[0].answer})
  const redeemed=await f.send('redeem',{...proof,capability:token.data.capability})
  assert.deepEqual(redeemed.data.material,next)
})

test('enrollment cancellation is scoped, repeatable and leaves fresh attempts usable',async()=>{
  const {owner,session,send}=await fixture()
  const {raw,...details}=owner
  assert.equal((await send('owner',details)).data.attempt,undefined)
  const attempt=(await send('owner',{...details,session})).data.attempt
  assert.ok(attempt)
  for(const change of [{storage:'drive'},{proof:btoa('x'.repeat(32))},{account:'0'.repeat(64)},{attempt:attempt+'x'}]){
    assert.equal((await send('cancel-enrollment',{...details,attempt,...change})).status,403)
  }
  for(let i=0;i<2;i++)assert.deepEqual((await send('cancel-enrollment',{...details,attempt})).data,{cancelled:true})
  const save={...owner,session,revision:null,questions,attempt}
  assert.equal((await send('save',save)).status,409)
  const fresh=(await send('owner',{...details,session})).data.attempt
  assert.notEqual(fresh,attempt)
  assert.equal((await send('save',{...save,attempt:fresh})).status,200)
  await send('cancel-enrollment',{...details,attempt})
  assert.equal((await send('owner',details)).data.questions.length,questions.length)
})
