import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createCounts} from '../src/counts.mjs'
import {passwordRecovery,recoveryIdentity} from '../functions/lib/password-recovery.js'
import {material,importMaterial,seal,unseal} from '../src/core.mjs'
import {journalRecoveryProof} from '../src/recovery-proof.mjs'
import {confirmPassphrase} from '../src/passkey.mjs'
import {recoveryRequest} from '../src/password-recovery.mjs'
import {deletionKey,startDeletion,pendingDeletion} from '../src/deletion-flow.mjs'
import {planLocalDeletion} from '../src/local-deletion.mjs'
import {recoveryDB} from './recovery-db.mjs'
import {lossWarning} from '../src/drive-lost.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end))
const handlers=section('function recoveryStatus(','async function beginRecoveryLogin(')+
  section('function startRecoverySettings(','function showOnlineReset(')+
  section('const recoveryUI=recoveryPanel(',"$('passwordRecovery').oncancel")+
  section('const recoveryTag=','function showRecoveryStatus(')+
  section('let deletionTail=','function checkDeletionReply(')
const root='menumoir-pwa-v1:fixture',statusKey=root+':password-recovery:local'
const origin='https://menumoir.weopendoers.org',pass='Fictional replacement password'
const prior=await material('Fictional original password'),next=await material(pass)
const queueKey=root+':password-rotation:'+next.salt

async function fixture({enrolled=true}={}){
  const env={PASSWORD_RECOVERY_DB:recoveryDB(),PASSWORD_RECOVERY_SECRET:'1'.repeat(64)}
  const {recoveryAccount:owner,recoverySession:session}=await recoveryIdentity(env.PASSWORD_RECOVERY_SECRET,origin,'fictional')
  const send=(path,init)=>passwordRecovery(new Request(origin+path,init),env,{origin})
  const values=new Map(),requests=[],confirmations=[],jobs=[]
  const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const edits=[],logins=[]
  const ctx={currentProof:()=>null,hereOnly:()=>'2 meals are not in Google Drive. Do not clear browser data without an encrypted backup.',
    counts:createCounts({product:'menumoir',allowed:()=>false},{localStorage}),
    db:env.PASSWORD_RECOVERY_DB,send,
    googleRecovery:null,recoveryEditor:null,openRecoveryAfterUnlock:false,canUseDevice:()=>false,
    beginRecoveryLogin:(action,mode)=>logins.push([action,mode]),
    recoveryPanel:(_,actions)=>ctx.panel={...actions,submitPassword:actions.verify,open:true,verify(){},edit:(...args)=>edits.push(args),
      close(){this.open=false;this.cancel()}},
    localStorage,root,slot:root,account:'',mode:'local',keys:await importMaterial(next),savedSalt:next.salt,
    snapshot:JSON.stringify({mode:'local',blob:await seal([],await importMaterial(next))}),
    busy:false,deletionRunning:false,navigator:{onLine:false},lastRecoveryStatus:null,
    recoverySupported:()=>true,showRecoveryStatus(){},seal,unseal,importMaterial,confirmPassphrase,journalRecoveryProof,
    async recoveryRequest(action,details){
      requests.push([action,details.account,details.version])
      await ctx.beforeRequest?.(action,details)
      const result=await recoveryRequest(action,details,ctx.send)
      await ctx.afterRequest?.(action,details)
      return result
    },
    deletionUI:{async confirm(scope){
      confirmations.push(scope)
      await ctx.inDialog?.()
      return scope.localRecovery?{passphrase:pass}:true
    }},
    deletionKey,planLocalDeletion:options=>planLocalDeletion({...options,storage:localStorage}),startDeletion,
    pendingRemoval:()=>pendingDeletion(localStorage),checkTab(){assert.equal(ctx.snapshot,values.get(root))},
    task:(_,run)=>run(),$:id=>id==='deletionNotice'?ctx.notice:{close(){}},notice:{textContent:'',scrollIntoView(){this.shown=true}},sameTab:()=>ctx.official,cloud:{grant:()=>null},refresh:{reset(){}},
    resetJournal(){ctx.keys=null},startScreen(){},runDeletion:job=>jobs.push(job)
  }
  values.set(root,ctx.snapshot)
  runInNewContext(handlers,ctx)
  if(enrolled){
    await recoveryRequest('save',{account:owner,session,storage:'local',version:prior.salt,raw:prior.raw,
      proof:await journalRecoveryProof(owner,'local',prior),revision:null,
      questions:[{question:'Fictional question?',answer:'Synthetic flower'}]},send)
    values.set(statusKey,JSON.stringify({version:prior.salt,account:owner,storage:'local',count:1}))
    ctx.savedSalt=prior.salt
    await ctx.queueRecoveryRotation('local',owner,prior,next)
    ctx.savedSalt=next.salt
    assert.equal(ctx.recoveryAccount('local'),undefined)
  }
  const signIn=async(id='fictional')=>ctx.setGoogleRecovery(await recoveryIdentity(env.PASSWORD_RECOVERY_SECRET,origin,id))
  return {ctx,owner,values,requests,confirmations,jobs,edits,logins,signIn,rows:()=>env.PASSWORD_RECOVERY_DB.rows(),remove:()=>ctx.confirmDeletion('data')}
}

test('offline rotation keeps the recovery copy until both versions are removed and acknowledged',async()=>{
  const f=await fixture()
  await assert.rejects(f.remove(),/Reconnect/)
  assert(f.confirmations[0].localRecovery)
  assert.equal(f.requests.length,0)
  assert.equal(f.jobs.length,0)
  assert.equal(f.rows().length,1)
  await assert.rejects(f.ctx.queueRecoveryRotation('local',undefined,next,prior),/Connect to finish/)
  f.ctx.navigator.onLine=true
  f.ctx.beforeRequest=(action,details)=>{if(details.version===next.salt)throw Error('Temporary failure')}
  await assert.rejects(f.remove(),/Temporary failure/)
  assert(f.values.has(queueKey)&&f.values.has(root)&&!f.values.has(deletionKey))
  f.ctx.beforeRequest=null
  await f.remove()
  const expected=[['delete',f.owner,prior.salt],['delete',f.owner,next.salt]]
  assert.deepEqual(f.requests,[...expected,...expected])
  assert.deepEqual(f.rows(),[])
  assert(f.jobs[0].localRecovery)
})

test('an unacknowledged server rotation leaves no recovery record after local deletion',async()=>{
  const f=await fixture()
  f.ctx.navigator.onLine=true
  f.ctx.afterRequest=action=>{if(action==='rotate')throw Error('Lost response')}
  await f.ctx.completeRecoveryRotation()
  assert.equal(f.rows().length,2)
  assert(f.values.has(queueKey))
  await f.remove()
  assert.deepEqual(f.rows(),[])
  assert.equal(f.jobs.length,1)
})

test('an unlinked local journal stays deletable offline without password verification or network access',async()=>{
  const f=await fixture({enrolled:false})
  f.values.set('od.counts.v1','on')
  f.values.set('od.counts.days.v1','previous activity')
  await f.remove()
  assert(!f.values.has('od.counts.v1')&&!f.values.has('od.counts.days.v1'))
  assert.equal(f.confirmations[0].localRecovery,false)
  assert.equal(f.requests.length,0)
  assert.equal(f.jobs.length,1)
})

test('conflicting owners, damaged rotations and changes during confirmation cannot authorize deletion',async()=>{
  const f=await fixture()
  f.ctx.navigator.onLine=true
  const original=f.values.get(statusKey),queued=f.values.get(queueKey)
  f.values.set(statusKey,JSON.stringify({...JSON.parse(original),account:'b'.repeat(64)}))
  await assert.rejects(f.remove(),/Cannot verify/)
  f.values.set(statusKey,original)
  f.values.set(queueKey,'damaged')
  await assert.rejects(f.remove(),/Cannot unlock/)
  f.values.set(queueKey,queued)
  f.ctx.inDialog=()=>f.values.delete(queueKey)
  await assert.rejects(f.remove(),/changed/)
  assert.equal(f.requests.length,0)
  assert.equal(f.jobs.length,0)
  assert.equal(f.rows().length,1)
})

test('a rotation in progress finishes before deletion and invalidates the earlier confirmation',async()=>{
  const f=await fixture()
  f.ctx.navigator.onLine=true
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  f.ctx.beforeRequest=async action=>{
    if(action==='rotate'){started.resolve();await release.promise}
  }
  const rotation=f.ctx.completeRecoveryRotation()
  await started.promise
  const deletion=f.remove()
  release.resolve()
  await rotation
  await assert.rejects(deletion,/changed/)
  assert.deepEqual(f.requests.map(([action])=>action),['owner','rotate'])
  assert.equal(f.jobs.length,0)
  assert(!f.values.has(queueKey))
  await f.remove()
  assert.deepEqual(f.rows(),[])
  assert.equal(f.jobs.length,1)
})

test('reconnecting during deletion cannot restart recovery rotation under the same lock',async()=>{
  const f=await fixture()
  f.ctx.navigator={onLine:true,locks:navigator.locks}
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  f.ctx.beforeRequest=async action=>{
    if(action==='delete'){started.resolve();await release.promise}
  }
  const deletion=f.remove()
  await started.promise
  const rotation=f.ctx.completeRecoveryRotation()
  release.resolve()
  await Promise.all([deletion,rotation])
  assert.deepEqual(f.requests.map(([action])=>action),['delete','delete'])
  assert.deepEqual(f.rows(),[])
  assert.equal(f.jobs.length,1)
})

const questions=[{question:'Fictional edit?',answer:'Golden teapot'}]

test('pending recovery blocks both same-account and other-account editors until rotation succeeds',async()=>{
  for(const id of ['fictional','other']){
    const f=await fixture()
    await f.signIn(id)
    await assert.rejects(f.ctx.loadQuestionEditor(next),/finish updating/)
    assert.deepEqual(f.requests,[])
    f.ctx.navigator.onLine=true
    f.ctx.beforeRequest=action=>{if(action==='rotate')throw Error('Temporary interruption')}
    await assert.rejects(f.ctx.loadQuestionEditor(next),/finish updating/)
    assert.equal(f.edits.length,0)
    assert(f.values.has(queueKey))
    assert.equal(f.rows().length,1)
    f.ctx.beforeRequest=null
    if(id==='other'){
      await assert.rejects(f.ctx.loadQuestionEditor(next),/changed/)
      assert.equal(f.edits.length,0)
      await f.signIn()
    }
    await f.ctx.loadQuestionEditor(next)
    assert.equal(f.edits[0][0].length,1)
    assert(!f.values.has(queueKey))
    await f.ctx.panel.save(questions)
    assert(f.requests.every(([,account])=>account===f.owner))
    assert.equal(f.rows().length,2)
    assert.equal(f.logins.length,0)
  }
})

test('a password-only editor waits for a pending rotation and loads the newly linked version',async()=>{
  const f=await fixture()
  f.ctx.navigator={onLine:true,locks:navigator.locks}
  await f.ctx.panel.submitPassword(pass)
  assert.deepEqual(f.requests,[['owner',f.owner,prior.salt],['rotate',f.owner,prior.salt],['owner',f.owner,next.salt]])
  assert.equal(f.edits[0][0].length,1)
  await f.ctx.panel.save([])
  assert.equal(f.ctx.recoveryStatus().count,0)
  assert.equal(f.logins.length,0)
})

test('normal linking, enrollment and cancellation do not add verification or save on cancel',async()=>{
  const f=await fixture({enrolled:false})
  f.ctx.navigator.onLine=true
  await f.ctx.loadQuestionEditor(next)
  assert.equal(f.edits[0][1],false)
  await f.ctx.panel.save([])
  assert.deepEqual(f.logins,[['edit','local']])
  f.ctx.exchange=async()=>recoveryIdentity('1'.repeat(64),origin,'fictional')
  await f.ctx.finishLocalRecovery({recoveryAction:'edit',source:root,salt:next.salt})
  assert.equal(f.ctx.openRecoveryAfterUnlock,true)
  f.ctx.startRecoverySettings()
  await f.ctx.panel.submitPassword(pass)
  assert.equal(f.edits[1][1],true)
  f.ctx.panel.close()
  assert.equal(f.rows().length,0)
  f.ctx.panel.open=true
  await f.ctx.loadQuestionEditor(next)
  await f.ctx.panel.save(questions)
  assert.equal(f.rows().length,1)
  assert.equal(f.ctx.recoveryAccount(),f.owner)
  assert.equal(f.logins.length,1)
})

test('a late question response cannot reopen a closed editor or overwrite another account',async()=>{
  const f=await fixture({enrolled:false})
  await f.signIn()
  f.ctx.afterRequest=()=>f.ctx.panel.close()
  await assert.rejects(f.ctx.loadQuestionEditor(next),/changed/)
  assert.equal(f.edits.length,0)
  f.ctx.panel.open=true
  f.ctx.afterRequest=null
  await f.ctx.loadQuestionEditor(next)
  const attempt=f.ctx.recoveryEditor.attempt
  assert.ok(attempt)
  f.ctx.afterRequest=()=>f.signIn('other')
  await assert.rejects(f.ctx.panel.save(questions),/changed/)
  assert.deepEqual(JSON.parse(f.values.get(statusKey)),{storage:'local',version:next.salt,account:f.owner,pending:true,attempt})
  assert.equal(f.ctx.recoverySession('local'),null)
  assert.equal(f.rows().length,1)
})

test('a queued save rechecks the rotation and account after taking the deletion lock',async()=>{
  const f=await fixture({enrolled:false})
  await f.signIn()
  await f.ctx.loadQuestionEditor(next)
  const held=Promise.withResolvers()
  const blocker=f.ctx.deletionLock(()=>held.promise)
  const saving=f.ctx.panel.save(questions)
  f.ctx.savedSalt=prior.salt
  await f.ctx.queueRecoveryRotation('local',f.owner,prior,next)
  f.ctx.savedSalt=next.salt
  held.resolve()
  await blocker
  await assert.rejects(saving,/finish updating/)
  assert.equal(f.rows().length,0)
  f.values.delete(queueKey)
  await f.signIn('other')
  await assert.rejects(f.ctx.panel.save(questions),/changed/)
  assert.equal(f.rows().length,0)
})

test('a verified reset can finish an unacknowledged rotation without unlocking the session',async()=>{
  const f=await fixture()
  const {ctx,owner,requests,values}=f
  ctx.navigator={onLine:true,locks:navigator.locks}
  ctx.afterRequest=action=>{if(action==='rotate')throw Error('Lost response')}
  await ctx.completeRecoveryRotation()
  assert(values.has(queueKey))
  ctx.afterRequest=null
  ctx.keys=null
  await f.signIn()
  const scope={account:owner,storage:'local',version:next.salt,session:ctx.googleRecovery.session}
  const {questions,revision}=await ctx.recoveryRequest('questions',scope)
  const {capability}=await ctx.recoveryRequest('answer',{...scope,revision,question:questions[0].id,answer:'Synthetic flower'})
  const {material:verified}=await ctx.recoveryRequest('redeem',{...scope,revision,capability})
  const replacement=await material('Fictional third password')
  const newQueue=root+':password-rotation:'+replacement.salt
  const before=requests.length
  await assert.rejects(ctx.queueRecoveryRotation('local',owner,prior,replacement),/journal changed/)
  for(const [storage,id,key] of [['local','b'.repeat(64),verified],['drive',owner,verified],['local',owner,{...verified,raw:prior.raw}]]){
    await assert.rejects(ctx.queueRecoveryRotation(storage,id,key,replacement),/Connect to finish/)
    assert(values.has(queueKey)&&!values.has(newQueue))
    assert.equal(requests.length,before)
  }
  await ctx.queueRecoveryRotation('local',owner,verified,replacement)
  assert.deepEqual(requests.slice(before),[['owner',owner,prior.salt],['rotate',owner,prior.salt]])
  assert.equal(ctx.keys,null)
  assert(!values.has(queueKey)&&values.has(newQueue))
  assert.equal(ctx.recoveryStatus().version,next.salt)
  ctx.keys=await importMaterial(replacement)
  ctx.savedSalt=replacement.salt
  await ctx.completeRecoveryRotation()
  assert(!values.has(newQueue))
  assert.equal(ctx.recoveryStatus().version,replacement.salt)
  assert.equal(ctx.recoveryStatus().count,1)
  assert.equal(f.rows().filter(row=>row.capsule).length,1)
})

test('rediscovering an existing enrollment keeps deletion linked when the status cannot be written',async()=>{
  const {ctx,rows,values,signIn,edits,remove,confirmations}=await firstEnrollment()
  await ctx.panel.save(questions)
  values.delete(statusKey)
  ctx.lastRecoveryStatus=null
  ctx.panel.open=true
  await signIn()
  const write=ctx.localStorage.setItem
  ctx.localStorage.setItem=(key,value)=>{if(key!==statusKey)write(key,value)}
  await ctx.loadQuestionEditor(next)
  assert.equal(edits.at(-1)[0].length,1)
  assert(!values.has(statusKey))
  await remove()
  assert.equal(confirmations[0].localRecovery,true)
  assert.equal(rows().length,0)
})

test('a new browser asks the service before it says that recovery is not set up',async()=>{
  const {ctx,values,owner,requests}=await firstEnrollment()
  await ctx.panel.save(questions)
  const offers=[],document={querySelector:()=>null}
  Object.assign(ctx,{document,protectedHere:()=>false,offerRecovery:reason=>offers.push(reason)})
  const fresh=()=>{
    values.delete(statusKey)
    ctx.lastRecoveryStatus=ctx.googleRecovery=null
    ctx.snapshot=JSON.stringify({...JSON.parse(ctx.snapshot),recoveryAccount:owner})
    requests.length=0
  }
  fresh()
  await ctx.checkRecoverySetup(pass)
  assert.deepEqual(offers,[])
  assert.equal(JSON.parse(values.get(statusKey)).count,1)
  assert.deepEqual(requests,[['owner',owner,next.salt]])
  // Offline, with Maximum Privacy or without the Password, nothing is claimed or sent.
  for(const state of [{navigator:{onLine:false}},{protectedHere:()=>true},{}]){
    fresh()
    const before={navigator:ctx.navigator,protectedHere:ctx.protectedHere}
    Object.assign(ctx,state)
    await ctx.checkRecoverySetup(Object.keys(state).length?pass:'')
    Object.assign(ctx,before)
    assert.equal(requests.length,0)
  }
  // No answer from the service is not an answer.
  ctx.beforeRequest=()=>{throw Error('Fictional failure')}
  await ctx.checkRecoverySetup(pass)
  ctx.beforeRequest=undefined
  // A journal locked in the meantime gets neither a record nor a question.
  fresh()
  const {keys}=ctx
  ctx.afterRequest=()=>{ctx.keys=null}
  await ctx.checkRecoverySetup(pass)
  Object.assign(ctx,{keys,afterRequest:undefined})
  assert.deepEqual(offers,[])
  assert(!values.has(statusKey))
  // Nothing on the service: offer the setup, but never over open work.
  ctx.db.prepare('DELETE FROM password_recovery').run()
  document.querySelector=()=>({})
  await ctx.checkRecoverySetup(pass)
  assert.deepEqual(offers,[])
  document.querySelector=()=>null
  await ctx.checkRecoverySetup(pass)
  assert.deepEqual(offers,['migration'])
})

test('a damaged local status can be verified again before deletion',async()=>{
  const {ctx,rows,values,signIn,edits,remove,jobs}=await firstEnrollment()
  await ctx.panel.save(questions)
  values.set(statusKey,'{')
  ctx.lastRecoveryStatus=ctx.googleRecovery=null
  await remove()
  assert.match(ctx.notice.textContent,/Google recovery/)
  assert.equal(jobs.length,0)
  assert.equal(rows().length,1)
  ctx.panel.open=true
  await signIn()
  await ctx.loadQuestionEditor(next)
  assert.equal(edits.at(-1)[0].length,1)
  assert.equal(JSON.parse(values.get(statusKey)).count,1)
  await remove()
  assert.equal(rows().length,0)
  assert.equal(jobs.length,1)
})

async function firstEnrollment(){
  const f=await fixture({enrolled:false})
  f.ctx.navigator={onLine:true,locks:navigator.locks}
  await f.signIn()
  await f.ctx.loadQuestionEditor(next)
  return f
}

test('a first local enrollment needs durable tracking before sending the journal key',async()=>{
  for(const blocked of ['throws','ignored']){
    const {ctx,rows,requests,values}=await firstEnrollment()
    const write=ctx.localStorage.setItem
    ctx.localStorage.setItem=(key,value)=>{
      if(key!==statusKey)return write(key,value)
      if(blocked==='throws')throw Error('Storage full')
    }
    await assert.rejects(ctx.panel.save(questions),/Check browser storage/)
    assert(!values.has(statusKey))
    assert.equal(requests.filter(([action])=>action==='save').length,0)
    assert.equal(rows().length,0)
    ctx.localStorage.setItem=write
    await ctx.panel.save(questions)
    assert.equal(ctx.recoveryStatus().count,1)
  }
})

test('a lost first reply, expired editor, closed tab or failed final write cannot orphan recovery on deletion',async()=>{
  for(const interruption of ['lost','expired','closed','changed','storage']){
    const {ctx,values,owner,rows,remove,requests,confirmations,jobs}=await firstEnrollment()
    const marker={storage:'local',version:next.salt,account:owner,pending:true,attempt:ctx.recoveryEditor.attempt}
    const write=ctx.localStorage.setItem
    const status={}
    ctx.$=id=>id==='securityStatus'?status:{close(){}}
    const original=ctx.snapshot
    ctx.beforeRequest=action=>{
      if(action==='save')assert.deepEqual(JSON.parse(values.get(statusKey)),marker)
    }
    ctx.afterRequest=action=>{
      if(action!=='save')return
      if(interruption==='lost')throw Error('Lost reply')
      if(interruption==='expired')ctx.Date={now:()=>ctx.recoveryEditor.until+1}
      if(interruption==='closed')ctx.panel.close()
      if(interruption==='changed')values.set(root,JSON.stringify({...JSON.parse(original),writer:'other tab'}))
      if(interruption==='storage')ctx.localStorage.setItem=()=>{throw Error('Storage full')}
    }
    if(interruption==='storage'){
      await ctx.panel.save(questions)
      assert.match(status.textContent,/Online recovery settings were updated.*browser couldn’t save.*Reopen Password recovery/)
    }else await assert.rejects(ctx.panel.save(questions))
    assert.deepEqual(JSON.parse(values.get(statusKey)),marker)
    assert.equal(rows().length,1)
    ctx.snapshot=values.get(root)
    ctx.localStorage.setItem=write
    ctx.lastRecoveryStatus=ctx.googleRecovery=ctx.recoveryEditor=null
    await remove()
    assert.equal(confirmations[0].localRecovery,true)
    assert.deepEqual(requests.at(-1),['delete',owner,next.salt])
    assert.equal(jobs.length,1)
    assert.equal(rows().length,0)
  }
})

test('an uncertain first save is checked before re-enrollment and a confirmed absence allows another account',async()=>{
  for(const committed of [false,true]){
    const {ctx,signIn,values,owner,rows,edits,logins}=await firstEnrollment()
    ctx[committed?'afterRequest':'beforeRequest']=action=>{if(action==='save')throw Error('Interrupted')}
    await assert.rejects(ctx.panel.save(questions),/Reopen Password recovery/)
    ctx.googleRecovery=ctx.lastRecoveryStatus=null
    ctx.afterRequest=null
    ctx.beforeRequest=()=>{throw Error('Offline')}
    await assert.rejects(ctx.loadQuestionEditor(next),/Offline/)
    assert.equal(ctx.recoveryAccount(),owner)
    ctx.beforeRequest=null
    await ctx.loadQuestionEditor(next)
    if(committed){
      assert.equal(edits.at(-1)[0].length,1)
      assert.equal(ctx.recoveryStatus().count,1)
      assert.equal(ctx.recoveryAccount(),owner)
      assert.equal(rows().length,1)
    }else{
      assert(!values.has(statusKey))
      assert.equal(edits.at(-1)[1],false)
      await ctx.panel.save([])
      assert.deepEqual(logins,[['edit','local']])
      await signIn('another')
      await ctx.loadQuestionEditor(next)
      await ctx.panel.save(questions)
      assert.notEqual(ctx.recoveryAccount(),owner)
      assert.equal(ctx.recoveryAccount(),ctx.googleRecovery.account)
      assert.equal(rows().length,1)
    }
  }
})

test('rotating after an unsent first save releases the unconfirmed account when online again',async()=>{
  const {ctx,values,rows}=await firstEnrollment()
  ctx.beforeRequest=()=>{throw Error('Offline')}
  await assert.rejects(ctx.panel.save(questions),/Offline/)
  ctx.beforeRequest=null
  ctx.navigator.onLine=false
  await ctx.queueRecoveryRotation('local',ctx.recoveryAccount(),next,prior)
  ctx.keys=await importMaterial(prior)
  ctx.savedSalt=prior.salt
  ctx.navigator.onLine=true
  await ctx.completeRecoveryRotation()
  assert(!values.has(statusKey))
  assert(!values.has(root+':password-rotation:'+prior.salt))
  assert.equal(rows().length,0)
})

test('a local password change cannot commit across first enrollment without its own rotation',async()=>{
  const {ctx,requests}=await firstEnrollment()
  const changedKeys=await importMaterial(prior)
  const check=await ctx.localRotationGuard(changedKeys)
  check()
  const start=Promise.withResolvers(),release=Promise.withResolvers()
  ctx.beforeRequest=async action=>{
    if(action==='save'){start.resolve();await release.promise}
  }
  const saving=ctx.panel.save(questions)
  await start.promise
  assert.throws(check,/changed in another tab/)
  release.resolve()
  await saving
  assert.equal(requests.filter(([action])=>action==='save').length,1)
  assert.throws(check,/changed in another tab/)
  await ctx.queueRecoveryRotation('local',ctx.recoveryAccount(),next,prior)
  const queued=await ctx.localRotationGuard(changedKeys)
  queued()
  ctx.localStorage.setItem(statusKey,JSON.stringify({version:next.salt,storage:'local',account:'b'.repeat(64),count:1}))
  assert.throws(queued,/changed in another tab/)
  assert.equal(ctx.localStorage.getItem(root+':password-rotation:'+prior.salt),null)
  assert.throws(await ctx.localRotationGuard(changedKeys),/changed in another tab/)
})

// Lose the client connection after validation, while SQLite has yet to execute the insert.
// Only the first save is paused. Subsequent requests reach the same database normally.
for(const action of ['deletion','reopening the editor','offline password rotation']){
  test('an in-flight first enrollment cannot leave active recovery after '+action,async()=>{
    const {ctx,rows,remove,jobs,values}=await firstEnrollment()
    const {db,send}=ctx,prepare=db.prepare.bind(db)
    const paused=Promise.withResolvers(),resume=Promise.withResolvers()
    let response,waiting=false
    db.prepare=sql=>{
      const statement=prepare(sql)
      if(/^INSERT(?: OR IGNORE)? INTO password_recovery\s*\(/i.test(sql.trim())){
        const first=statement.first.bind(statement)
        statement.first=async()=>{
          waiting=true
          paused.resolve()
          await resume.promise
          return first()
        }
      }
      return statement
    }
    ctx.send=async(path,init)=>{
      if(JSON.parse(init.body).action!=='save')return send(path,init)
      response=send(path,init)
      await Promise.race([paused.promise,response])
      db.prepare=prepare
      ctx.send=send
      throw Error('Client disconnected')
    }
    try{
      await assert.rejects(ctx.panel.save(questions),/Reopen Password recovery/)
      assert(waiting,'The service must reach the first enrollment insert before disconnecting')
      ctx.panel.close()
      ctx.googleRecovery=ctx.lastRecoveryStatus=null
      assert.equal(rows().length,0)
      if(action==='deletion'){
        await remove()
        assert.equal(jobs.length,1)
      }else if(action==='reopening the editor'){
        ctx.panel.open=true
        await ctx.loadQuestionEditor(next)
      }else{
        ctx.navigator.onLine=false
        await ctx.queueRecoveryRotation('local',ctx.recoveryAccount(),next,prior)
        ctx.keys=await importMaterial(prior)
        ctx.savedSalt=prior.salt
        ctx.snapshot=JSON.stringify({mode:'local',blob:await seal([],ctx.keys)})
        values.set(root,ctx.snapshot)
        ctx.navigator.onLine=true
        await ctx.completeRecoveryRotation()
        assert(!values.has(root+':password-rotation:'+prior.salt))
      }
    }finally{
      resume.resolve()
    }
    const reply=await response
    assert.equal(reply.status,409)
    assert.equal(rows().filter(row=>row.capsule).length,0)
  })
}

test('failure to cancel an interrupted save preserves the local journal and allows a retry',async()=>{
  const {ctx,remove,rows,jobs,values}=await firstEnrollment()
  ctx.afterRequest=action=>{if(action==='save')throw Error('Lost reply')}
  await assert.rejects(ctx.panel.save(questions))
  const marker=values.get(statusKey)
  ctx.beforeRequest=action=>{if(action==='cancel-enrollment')throw Error('Offline')}
  await assert.rejects(remove(),/Offline/)
  assert.equal(values.get(statusKey),marker)
  assert.equal(rows().length,1)
  assert.equal(jobs.length,0)
  ctx.beforeRequest=null
  await remove()
  assert.equal(rows().length,0)
  assert.equal(jobs.length,1)
})

test('cancelling enrollment in another tab invalidates a prepared Password change even before relinking',async()=>{
  const {ctx,values,rows}=await firstEnrollment()
  ctx.beforeRequest=action=>{if(action==='save')throw Error('Interrupted')}
  await assert.rejects(ctx.panel.save(questions),/Interrupted/)
  ctx.beforeRequest=null
  await ctx.queueRecoveryRotation('local',ctx.recoveryAccount(),next,prior)
  const changed=await importMaterial(prior)
  const check=await ctx.localRotationGuard(changed)
  check()
  ctx.googleRecovery=null
  await ctx.loadQuestionEditor(next)
  assert(!values.has(statusKey))
  assert.throws(check,/changed in another tab/)
  assert(!values.has(root+':password-rotation:'+prior.salt))
  assert.equal(rows().length,0)
})

test('a rejected change cannot remove a replacement rotation for the same salt',async()=>{
  const {ctx,values,owner}=await firstEnrollment()
  await ctx.panel.save(questions)
  const key=root+':password-rotation:'+prior.salt
  await ctx.queueRecoveryRotation('local',owner,next,prior)
  const check=await ctx.localRotationGuard(await importMaterial(prior))
  await ctx.queueRecoveryRotation('local',owner,next,prior)
  const replacement=values.get(key)
  values.delete(statusKey)
  ctx.lastRecoveryStatus=null
  assert.throws(check,/changed in another tab/)
  assert.ok(replacement)
  assert.equal(values.get(key),replacement)
})

const owner='a'.repeat(64)
test('a deletion that cannot start says why beside the buttons and deletes nothing',async()=>{
  const cases=[[{busy:true},'data',/Please wait/],[{deletionRunning:true},'data',/Please wait/],[{keys:null},'data',/Unlock your journal/],
    [{},'account',/no online account/],[{drive:true},'data',/menumoir\.weopendoers\.org.*Nothing was deleted/],
    [{drive:true},'account',/menumoir\.weopendoers\.org.*Nothing was deleted/],[{drive:true,official:true},'data',/Reconnect the original Google account.*Nothing was deleted/],
    [{stopped:true},'data',/deletes your files in Google Drive.*Delete only from this browser/],[{stopped:true},'account',/deletes your files in Google Drive/],
    [{},'browser',/Stop Drive sync/],[{drive:true},'browser',/Stop Drive sync/],
    [{status:'damaged'},'data',/check your recovery settings/]]
  for(const [{drive,stopped,status,...state},kind,message] of cases){
    const f=await fixture({enrolled:false}),{ctx,values}=f
    if(drive||stopped){
      ctx.snapshot=JSON.stringify({...JSON.parse(ctx.snapshot),...(drive?{mode:'drive'}:{account:owner})})
      values.set(root,ctx.snapshot)
    }
    if(status)values.set(statusKey,status)
    Object.assign(ctx,state)
    await ctx.confirmDeletion(kind)
    assert.match(ctx.notice.textContent,message)
    assert(ctx.notice.shown)
    assert.deepEqual([f.confirmations,f.jobs,values.get(root)],[[],[],ctx.snapshot])
  }
})

test('after Drive sync stops, the copy here can go alone and the full deletion still covers Drive',async()=>{
  for(const official of [false,true]){
    const f=await fixture({enrolled:false}),{ctx,values}=f
    ctx.snapshot=JSON.stringify({...JSON.parse(ctx.snapshot),account:owner})
    values.set(root,ctx.snapshot)
    ctx.official=official
    await ctx.confirmDeletion('browser')
    assert.equal(f.confirmations[0].drive,false)
    assert.equal(f.confirmations[0].driveStays,true)
    assert.equal(f.confirmations[0].onlyHere,'2 meals are not in Google Drive')
    assert.equal(f.confirmations[0].driveLost,'')
    const {drive,driveStays,kind,phase,plans}=f.jobs[0]
    assert.deepEqual([drive,driveStays,kind,phase,plans.length,plans[0].slot],[false,true,'data','browser',1,root])
  }
  const lost=await fixture({enrolled:false})
  lost.ctx.snapshot=JSON.stringify({...JSON.parse(lost.ctx.snapshot),account:owner})
  lost.values.set(root,lost.ctx.snapshot)
  Object.assign(lost.ctx,{currentProof:()=>({lost:{kind:'gone'}}),lossWarning,savedMeals:()=>new Map([['a',{}]]),events:[]})
  await lost.ctx.confirmDeletion('browser')
  assert.equal(lost.confirmations[0].driveLost,'Your Drive copy is gone. Your 1 meal is only in this browser.')
  const f=await fixture({enrolled:false}),{ctx,values}=f
  ctx.snapshot=JSON.stringify({...JSON.parse(ctx.snapshot),account:owner})
  values.set(root,ctx.snapshot)
  Object.assign(ctx,{official:true,metadata:null})
  await ctx.confirmDeletion('data')
  assert.deepEqual([f.confirmations[0].drive,f.jobs[0].drive,f.jobs[0].phase],[true,true,'begin'])
})
