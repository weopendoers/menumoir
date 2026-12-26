import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createCounts} from '../src/counts.mjs'
import {wrongPassword} from '../src/core.mjs'
import {profiles,journalName,otherAccount} from '../src/accounts.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const recovery=app.slice(app.indexOf('function setGoogleRecovery('),app.indexOf('function recoverySession('))
const handler=app.slice(app.indexOf('function linkDrive('),app.indexOf("$('switchHome').onclick"))
const retire=app.slice(app.indexOf('async function retireBrowserCopy('),app.indexOf('async function clearRetiredBrowserCopy('))
const owner='a'.repeat(64),root='fixture',retiredKey=slot=>slot+':retired-generation'

async function reconnect({generation=2,segmented=false,reset=true,expectedAccount=owner}={}){
  const values=new Map([[root,JSON.stringify({account:owner,mode:'drive',generation:1,segmented})]])
  const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  values.set('od.counts.v1','on')
  values.set('od.counts.days.v1','previous activity')
  const grant={generation,token:'synthetic',seconds:3600,...reset?{recoveryAccount:owner,recoverySession:'fresh'}:{}}
  const login={querySelector:()=>({}),reset(){}},screens=[],resets=[]
  const context={
    counts:createCounts({product:'menumoir',allowed:()=>false},{localStorage}),
    busy:false,keys:null,root,slot:root,localStorage,accounts:profiles(root,localStorage),retiredKey,
    $:id=>id==='login'?login:{close(){}},pendingRemoval:()=>null,protectedHere:()=>false,sameTab:()=>true,
    task:(_,run)=>run(),exchange:async()=>grant,maximumState:()=>({enabled:false}),
    newDrive:()=>({authorize(){},account:async()=>({id:owner,label:'local-first@example.org',files:[]}),grant:()=>grant}),
    planLocalDeletion:async()=>({}),purgeLocalData:async()=>values.delete(root),refresh:{reset(){}},
    googleRecovery:{session:'stale'},resetJournal(){context.googleRecovery=null},forgetDrive(){},checkMembership(){},
    startScreen({selected}){assert(selected);screens.push(values.has(retiredKey(root))?'clear':'open')},
    driveControls(){screens.push('controls')},
    showOnlineReset(target){resets.push(target)}
  }
  runInNewContext(recovery+handler+retire,context)
  await context.linkDrive(login,false,{source:root,...reset?{recoveryAction:'reset',expectedAccount}:{}})
  for(const key of ['od.counts.v1','od.counts.days.v1'])assert.equal(values.has(key),generation===1)
  return {screens,resets,session:context.googleRecovery?.session??null,saved:values.has(root)}
}

test('a newer generation retires the old copy without carrying a password reset across journals',async()=>{
  for(const segmented of [false,true])for(const reset of [false,true]){
    assert.deepEqual(await reconnect({segmented,reset}),
      {screens:[segmented?'clear':'open'],resets:[],session:null,saved:segmented})
  }
})

test('a matching generation continues reset, while stale or unrelated recovery callbacks are rejected',async()=>{
  assert.deepEqual(await reconnect({generation:1}),{screens:['open'],resets:['drive'],session:'fresh',saved:true})
  await assert.rejects(reconnect({generation:0}),/older journal generation/)
  await assert.rejects(reconnect({expectedAccount:'b'.repeat(64)}),/belongs to a different Google account\. Nothing was changed/)
})

async function chooseOther({accept,switching=false,held=false,source=root,count=0}){
  const other='b'.repeat(64),mine=root+':account:'+other
  const values=new Map([[root,JSON.stringify({account:owner,mode:'drive',anchor:'mine'})]])
  // Another journal was opened last, so the reload starts there, not at the source.
  if(source!==root)values.set(source,JSON.stringify({account:source.slice(-64),mode:'drive',anchor:'third'}))
  if(held)values.set(mine,JSON.stringify({account:other,mode:'drive',anchor:'theirs'}))
  const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const before=[...values],questions=[],screens=[],calls=[]
  const next={authorize(){},account:async()=>({id:other,label:'second-person@example.org',count,files:held?[{id:'theirs'}]:[]}),
    disconnect(){calls.push('disconnect')},protection:async()=>null,grant:()=>null}
  const login={querySelector:()=>({}),reset(){}}
  const context={busy:false,keys:null,root,slot:root,localStorage,accounts:profiles(root,localStorage),retiredKey,journalName,otherAccount,viaInvite:false,
    $:id=>id==='login'?login:{close(){}},pendingRemoval:()=>null,protectedHere:()=>false,sameTab:()=>true,
    task:(_,run)=>run(),exchange:async()=>({generation:0,token:'synthetic',seconds:3600}),maximumState:()=>({enabled:false}),
    newDrive:()=>next,forgetDrive(){calls.push('forget')},checkMembership(){calls.push('membership')},driveControls(){},
    confirm(text){questions.push(text);return accept},startScreen(){screens.push(context.slot)}}
  runInNewContext(recovery+handler,context)
  const error=await context.linkDrive(login,switching,{source,switching}).then(()=>null,error=>error.message)
  assert.deepEqual([...values],before)
  return {questions,screens,calls,error,slot:context.slot,mine}
}

test('another Google account is named and confirmed before its journal opens',async()=>{
  const no=await chooseOther({accept:false,held:true,count:1})
  assert.equal(no.questions.length,1)
  assert.match(no.questions[0],/You chose second-person@example\.org\. The journal you used here last \(Google Drive journal\) belongs to a different Google account/)
  assert.match(no.questions[0],/Open the journal of second-person@example\.org instead/)
  assert.match(no.error,/Nothing was opened/)
  // Neither the last connection nor a membership check is touched.
  assert.deepEqual(no.calls,['disconnect'])
  assert.equal(no.slot,root)
  const yes=await chooseOther({accept:true,held:true,count:1})
  assert.equal(yes.error,null)
  assert.equal(yes.slot,yes.mine)
  assert.deepEqual(yes.screens,[yes.mine])
})

test('a new journal is offered only after the account change is known',async()=>{
  const {questions}=await chooseOther({accept:false})
  assert.match(questions[0],/second-person@example\.org has no Menumoir journal yet\. Start a new one there\?/)
  // Someone who asked to switch has already answered.
  assert.deepEqual((await chooseOther({accept:false,switching:true})).questions,[])
})

test('declining another account returns to the journal that was on screen',async()=>{
  const source=root+':account:'+'c'.repeat(64)
  const {slot,screens}=await chooseOther({accept:false,source})
  assert.equal(slot,source)
  assert.deepEqual(screens,[source])
})

test('a refused Password points at the journal described above it',async()=>{
  const submit=app.slice(app.indexOf("$('login').onsubmit=e=>{"),app.indexOf("$('startRestore').onclick"))
  const refuse=async(hidden,error,back)=>{
    const nodes={login:{},createHint:{hidden:true},journalOwner:{hidden}}
    runInNewContext(submit,{$:id=>nodes[id],busy:false,pendingRemoval:()=>null,retired:()=>false,
      accounts:{back:()=>back},journalName:()=>'Google Drive journal of se…@example.org',localStorage:{},slot:'here',task:(_,run)=>run(),openJournal:async()=>{throw error}})
    return nodes.login.onsubmit({preventDefault(){}}).then(()=>null,error=>error.message)
  }
  assert.match(await refuse(false,wrongPassword()),/^That Password is not correct\. Try again\. Check above that this is the right journal\.$/)
  assert.equal(await refuse(false,wrongPassword(),'other'),'That Password is not correct. Try again. You are opening the Google Drive journal of se…@example.org.')
  assert.equal(await refuse(true,wrongPassword()),'That Password is not correct. Try again.')
  assert.equal(await refuse(false,Error('Offline.')),'Offline.')
})
