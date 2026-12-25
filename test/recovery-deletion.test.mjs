import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {passwordRecovery,recoveryIdentity} from '../functions/lib/password-recovery.js'
import {material,importMaterial,seal,unseal} from '../src/core.mjs'
import {journalRecoveryProof} from '../src/recovery-proof.mjs'
import {confirmPassphrase} from '../src/passkey.mjs'
import {recoveryRequest} from '../src/password-recovery.mjs'
import {deletionKey,startDeletion,pendingDeletion} from '../src/deletion-flow.mjs'
import {planLocalDeletion} from '../src/local-deletion.mjs'
import {recoveryDB} from './recovery-db.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end))
const handlers=section('function recoveryStatus(','function setGoogleRecovery(')+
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
  const ctx={
    localStorage,root,slot:root,account:'',mode:'local',keys:await importMaterial(next),savedSalt:next.salt,
    snapshot:JSON.stringify({mode:'local',blob:await seal([],await importMaterial(next))}),
    busy:false,deletionRunning:false,navigator:{onLine:false},lastRecoveryStatus:null,
    recoverySupported:()=>true,showRecoveryStatus(){},seal,unseal,importMaterial,confirmPassphrase,journalRecoveryProof,
    async recoveryRequest(action,details){
      requests.push([action,details.account,details.version])
      await ctx.beforeRequest?.(action,details)
      const result=await recoveryRequest(action,details,send)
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
    task:(_,run)=>run(),$:()=>({close(){}}),cloud:{grant:()=>null},refresh:{reset(){}},
    resetJournal(){ctx.keys=null},startScreen(){},runDeletion:job=>jobs.push(job)
  }
  values.set(root,ctx.snapshot)
  runInNewContext(handlers,ctx)
  if(enrolled){
    await recoveryRequest('save',{account:owner,session,storage:'local',version:prior.salt,raw:prior.raw,
      proof:await journalRecoveryProof(owner,'local',prior),revision:null,
      questions:[{question:'Fictional question?',answer:'Synthetic flower'}]},send)
    values.set(statusKey,JSON.stringify({version:prior.salt,account:owner,storage:'local',count:1}))
    await ctx.queueRecoveryRotation('local',owner,prior,next)
    assert.equal(ctx.recoveryAccount('local'),undefined)
  }
  return {ctx,owner,values,requests,confirmations,jobs,rows:()=>env.PASSWORD_RECOVERY_DB.rows(),remove:()=>ctx.confirmDeletion('data')}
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
  await f.remove()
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
