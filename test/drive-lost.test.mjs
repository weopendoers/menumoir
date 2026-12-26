import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {driveKeeps,driveLoss,lossAtLogin,lossText,lossWarning,nextStep,repairLabel} from '../src/drive-lost.mjs'
import {exchange} from '../src/offline-auth.mjs'
import {otherAccount,journalName,profiles} from '../src/accounts.mjs'
import {onlyHere,onlyHereText,waitingRevisions} from '../src/only-here.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const part=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to,app.indexOf(from)))
const fault=extra=>Object.assign(Error('Synthetic'),{missing:true},extra)
const gone=fault({gone:{all:true,ids:['old']}}),some=fault({gone:{all:false,ids:['old']}})
const trash=fault({trash:{what:'Menumoir folder',ids:['folder']}}),moved=fault({}),other=Object.assign(Error('Synthetic'),{other:true})

test('each loss says what happened, that the meals are safe, and one next step',()=>{
  assert.equal(lossText(driveLoss(gone),3),'Your Drive copy is gone. Your 3 meals are safe in this browser. Make a new copy in Google Drive?')
  assert.equal(lossText(driveLoss(trash),1),'The Menumoir folder is in Trash in Google Drive. Your 1 meal is safe in this browser. Put it back from Trash? Everything in it comes back.')
  assert.match(lossText(driveLoss(some),0),/^Some Menumoir files in Google Drive are gone\. Your journal is safe/)
  assert.equal(driveLoss(Error('Google Drive did not answer.')),null)
  // Only a loss that Google confirmed has a button.
  assert.deepEqual([gone,some,trash,moved,other].map(error=>!!repairLabel(driveLoss(error))),[true,true,true,false,false])
})

test('a new device is told where the meals may still be before a new journal is offered',()=>{
  assert.match(lossAtLogin(driveLoss(gone),false),/gone, and this device has no copy\. Open Menumoir on your other devices first\..*backup file/)
  assert.match(lossAtLogin(driveLoss(some),false),/other devices first.*open what is left\.$/)
  assert.match(lossAtLogin(driveLoss(trash),false),/in Trash in Google Drive, and this device has no copy\. Put it back/)
  assert.match(lossAtLogin(driveLoss(gone),true),/Your journal is safe in this browser\. Unlock it/)
})

test('all meals count when Drive holds none, and no number shows while locked',()=>{
  assert.equal(lossWarning({kind:'gone'},5),'Your Drive copy is gone. Your 5 meals are only in this browser. Do not clear browser data.')
  assert.equal(lossWarning({kind:'trash',what:'OpenDoers folder'},2),
    'The OpenDoers folder is in Trash in Google Drive. Until it is put back, your 2 meals are only in this browser. Do not clear browser data.')
  assert.equal(lossWarning({kind:'gone'}),'Your Drive copy is gone. Your journal is only in this browser. Do not clear browser data.')
  assert.match(lossWarning({kind:'part'},5),/some meals may be only in this browser/i)
  assert.match(driveKeeps({at:'2026-12-25T08:12:00Z'}),/^Google Drive keeps your meals up to .*2026/)
  for(const proof of [null,{},{at:'2026-12-25T08:12:00Z',lost:{kind:'gone'}}])assert.equal(driveKeeps(proof),'')
})

const code=part('function currentProof(){','function displayProof(){')+part('function syncFailed(','function recordProof(')+
  part('function recordProof(','function stopSync(')+part('function showDriveLoss(','function canSync(')+
  part('function pull(){','const probe=')
function page({putBack=async()=>{}}={}){
  const nodes={},calls=[],values=new Map()
  const $=id=>nodes[id]??={hidden:true,textContent:'',querySelector:()=>nodes.error??={textContent:''}}
  const listeners={}
  const ctx={$,calls,events:[1,2,3],savedMeals:events=>new Map(events.map(id=>[id,{}])),keys:{},mode:'drive',anchor:'old',verified:null,
    snapshot:'{"mode":"drive"}',metadata:{loss:{kind:'gone'}},driveLost:null,lost:'',connected:true,syncError:'',busy:false,
    onlyHere,onlyHereText,waitingRevisions,driveLoss,lossText,lossWarning,repairLabel,proofSlot:()=>'proof',lostCopy:()=>'',journalChanged(){},
    localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    document:{hidden:false,addEventListener:(name,run)=>{listeners[name]=run}},window:{addEventListener:(name,run)=>{listeners[name]=run}},
    cloud:{available:()=>true,acceptGone:ids=>calls.push('accept '+ids),putBack:async ids=>{calls.push('put back '+ids);await putBack()}},
    canSync:()=>true,requestSync:async manual=>{calls.push('sync '+!!manual)},background:{running:()=>false},driveControls(){},
    retries:{failed:()=>undefined,blocked:()=>true,reset:()=>calls.push('reset')},probe:()=>calls.push('probe'),
    activity:{record(){}},notify(text,ok){ctx.message=ok?'':text},forgetDrive(){}}
  runInNewContext(code,ctx)
  return {ctx,nodes,calls,listeners}
}

test('a lost copy waits for the person, is repaired once per answer and cleared by the next sync',async()=>{
  const {ctx,nodes,calls}=page()
  ctx.syncFailed(gone)
  assert.deepEqual(calls,[],'Nothing happens without a press')
  assert.equal(nodes.driveLost.hidden,false)
  assert.equal(nodes.repairDrive.textContent,'Make a new copy')
  assert.equal(ctx.message,'','The notice already says it')
  assert.match(ctx.hereOnly(),/^Your Drive copy is gone\. Your 3 meals are only/)
  await nodes.repairDrive.onclick()
  assert.deepEqual(calls,['accept old','sync true'])
  assert.equal(nodes.driveLost.hidden,true)
  // The upload breaks off. The question does not return, the warning stays.
  ctx.syncFailed(Object.assign(Error('Google Drive did not answer.'),{retryable:true}))
  assert.equal(nodes.driveLost.hidden,true)
  assert.match(ctx.hereOnly(),/^Your Drive copy is gone/)
  ctx.keys=null
  assert.match(ctx.hereOnly(),/Your journal is only in this browser/)
  ctx.keys={}
  ctx.recordProof({anchor:'old',verified:{},events:[]})
  assert.equal(ctx.hereOnly().includes('gone'),false)
  assert.equal(ctx.metadata.loss,undefined)
})

test('a folder leaves Trash only if the person agrees, and a refusal says what to do',async()=>{
  const ok=page()
  ok.ctx.syncFailed(trash)
  await ok.nodes.repairHere.onclick()
  assert.deepEqual(ok.calls,['put back folder','sync true'])
  const no=page({putBack:async()=>{throw Error('Google refused access')}})
  no.ctx.syncFailed(trash)
  await no.nodes.repairDrive.onclick()
  assert.deepEqual(no.calls,['put back folder'])
  assert.match(no.nodes.error.textContent,/restore the Menumoir folder there/)
  assert.equal(no.nodes.driveLost.hidden,false)
  // A moved file has no button. Pressing has no effect.
  const other=page()
  other.ctx.syncFailed(moved)
  assert.equal(other.nodes.repairDrive.hidden,true)
  await other.nodes.repairDrive.onclick()
  assert.deepEqual(other.calls,[])
})

test('showing the page looks again after a loss, but other failures stay paused',()=>{
  const {ctx,calls,listeners}=page()
  listeners.visibilitychange()
  assert.deepEqual(calls.splice(0),['sync false'])
  listeners.focus()
  assert.deepEqual(calls.splice(0),['probe'])
  ctx.syncFailed(trash)
  listeners.visibilitychange()
  listeners.focus()
  assert.deepEqual(calls.splice(0),['reset','sync false','reset','sync false'])
  ctx.document.hidden=true
  listeners.visibilitychange()
  assert.deepEqual(calls,[])
})

// Every line that names the state of Drive, taken from the app.
function shown({lost,at='2026-12-25T08:12:00Z',keys={},target='drive',state='failed'}={}){
  const nodes={},$=id=>nodes[id]??={hidden:true,textContent:'',value:id==='target'?target:'',classList:{toggle:(name,on)=>{(nodes[id].classes??={})[name]=on}},
    removeAttribute(name){delete this[name]}}
  const proof={anchor:'old',folder:'folder',folderName:'Menumoir',count:1,name:'journal.enc',at,waiting:['a','b'],...(lost?{lost}:{})}
  runInNewContext('let storageChatCheck=0,storageChatCount=0\n'+part('function locationLink(){','// The latest proof')+part('function hereOnly(){','function canStartRestore(')+
    part('function switchInfo(){',"$('target').onchange=switchInfo")+
    'const snapshotText=()=>{'+app.match(/ {2}const only=hereOnly\(\)\n {2}\$\('lockNote'\)\.textContent=.*/)[0]+"''}\n"+
    'const login=()=>{const loss=null\n'+app.match(/ {2}\$\('loginNotice'\)\.textContent=.*/)[0]+'}\nsnapshotText();switchInfo();displayProof();login()',
    {$,keys,mode:'drive',anchor:'old',account:'a',metadata:{id:'a',label:'x@example.org'},verified:proof,currentProof:()=>proof,events:[1,2],snapshot:'{"mode":"drive"}',
      savedMeals:events=>new Map(events.map(id=>[id,{}])),onlyHere:()=>({meals:2,changes:false}),onlyHereText,lossWarning,lossAtLogin,driveKeeps,nextStep,repairLabel,
      driveLost:lost?{...lost,ids:['old']}:null,status:()=>({state,message:'Drive state'}),cloud:{available:()=>true},driveControls(){},protectedHere:()=>false,
      maximumNotice:'',retired:()=>false,pendingRemoval:()=>null,folderLink:id=>'https://drive.example.invalid/'+id})
  return nodes
}
test('no part of the page claims a file that Drive no longer has',()=>{
  const lost={kind:'gone'},open=shown({lost})
  assert.equal(open.driveFolder.hidden,true)
  assert.deepEqual([open.driveLocation.textContent,open.driveFile.textContent,open.driveProof.textContent],['Not in Google Drive','',''])
  assert.equal(open.repairHere.textContent,'Make a new copy')
  assert.equal(open.driveReport.classes.failed,true)
  assert.match(open.lockNote.textContent,/^Your Drive copy is gone\. Your 2 meals are only in this browser\..*Locks this journal/)
  assert.equal(open.loginNotice.textContent,'')
  assert.equal(shown({lost,target:'local'}).switchHint.textContent,'Your journal stays in this browser.')

  const kept=shown({target:'drive',state:'synced'})
  assert.equal(kept.driveFolder.hidden,false)
  assert.equal(kept.driveReport.classes.failed,false)
  assert.match(kept.lockNote.textContent,/^2 meals are only in this browser/)
  assert.match(shown({target:'local'}).switchHint.textContent,/^Your journal stays in this browser\. Google Drive keeps your meals up to .*2026/)
})
test('the locked and logged-out page warn without a number',()=>{
  assert.match(shown({keys:null}).loginNotice.textContent,/^Some meals or changes are only in this browser/)
  const lost=shown({keys:null,lost:{kind:'gone'}}).loginNotice.textContent
  assert.equal(lost,'Your Drive copy is gone. Your journal is only in this browser. Do not clear browser data.')
})
test('access that ended at Google is not called an expired sign-in',async()=>{
  await assert.rejects(exchange({ticket:'synthetic'},async()=>new Response('{}',{status:401})),error=>
    error.revoked&&error.message==='Google access ended or was removed. Connect Google Drive again.')
})

const link=part('function linkDrive(',"$('openHere').onclick")
async function connect({error,saved}){
  const id='b'.repeat(64),root='fixture',slot=root+':account:'+id,values=new Map()
  if(saved)values.set(slot,JSON.stringify({account:id,mode:'drive',anchor:'old'}))
  const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const before=[...values],screens=[],next={authorize(){},account:async()=>{throw Object.assign(error,{info:{id,label:'x@example.org'}})},disconnect(){},grant:()=>null}
  const login={querySelector:()=>({}),reset(){}}
  const ctx={busy:false,keys:null,slot:saved?slot:root,localStorage,accounts:profiles(root,localStorage),retiredKey:()=>'',journalName,otherAccount,viaInvite:false,driveLoss,
    $:name=>name==='login'?login:{close(){}},pendingRemoval:()=>null,protectedHere:()=>false,sameTab:()=>true,task:(_,run)=>run(),
    exchange:async()=>({generation:0,token:'synthetic',seconds:3600}),maximumState:()=>({enabled:false}),newDrive:()=>next,forgetDrive(){},
    setGoogleRecovery(){},checkMembership(){},driveControls(){},startScreen(){screens.push(ctx.slot)}}
  runInNewContext(link,ctx)
  const message=await ctx.linkDrive(login,false,{source:ctx.slot}).then(()=>'',error=>error.message)
  assert.deepEqual([...values],before)
  return {message,screens,slot,loss:ctx.metadata?.loss}
}
test('after Log out, a lost Drive copy never locks out the journal in this browser',async()=>{
  for(const error of [gone,some,trash,moved]){
    const page=await connect({error:Object.assign(Error('Synthetic'),error),saved:true})
    assert.deepEqual([page.message,page.screens],['',[page.slot]])
  }
  const fresh=await connect({error:Object.assign(Error('Synthetic'),gone),saved:false})
  assert.equal(fresh.loss.kind,'gone')
  const unknown=await connect({error:Object.assign(Error('Synthetic'),moved),saved:false})
  assert.match(unknown.message,/This browser has no copy/)
  assert.deepEqual(unknown.screens,[])
  // Without Google, the copy has its own button.
  assert.match(part('function driveControls(','function linkDrive('),/needsLink=home&&\(!snapshot\|\|signedOut&&!openHere\)&&!ready\n {2}\$\('openHere'\)\.hidden=!needsLink\|\|!snapshot/)
})

test('the copy in this browser opens with its own Password when the Drive settings do not accept it',async()=>{
  const body=part("    try{\n      const result=await cloud.unlock(","  }else if(snapshot)state=")
  const open=async({snapshot,recover=false,pass})=>{
    const ctx={snapshot,recover,pass,account:'a',anchor:'old',recoveryMaterial:undefined,checkTab(){},mergeHistory:()=>[],
      cloud:{unlock:async()=>{throw Error('Reconnect the original Google account.')}},
      openLocal:async(_,secret)=>{if(secret!=='right')throw Error('wrong');return {events:['mine']}}}
    return runInNewContext('(async()=>{let state,rekeyed=false\n'+body+'\nreturn {state,rekeyed}})()',ctx)
  }
  const mine=await open({snapshot:'{}',pass:'right'})
  assert.deepEqual([mine.state.events[0],mine.rekeyed],['mine',false])
  await assert.rejects(open({snapshot:'{}',pass:'wrong'}),/original Google account/)
  await assert.rejects(open({snapshot:'{}',pass:'right',recover:true}),/original Google account/)
  await assert.rejects(open({snapshot:'',pass:'right'}),/original Google account/)
})
