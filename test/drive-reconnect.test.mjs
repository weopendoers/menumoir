import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createCounts} from '../src/counts.mjs'
import {profiles} from '../src/accounts.mjs'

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
    newDrive:()=>({authorize(){},account:async()=>({id:owner,files:[]}),grant:()=>grant}),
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
  await assert.rejects(reconnect({expectedAccount:'b'.repeat(64)}),/Google sign-in changed/)
})
