import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {change} from '../src/core.mjs'
import {savedMeals} from '../src/journal.mjs'
import {lossWarning} from '../src/drive-lost.mjs'
import {onlyHere,onlyHereText,waitingRevisions} from '../src/only-here.mjs'

const meal=name=>({local:'2026-02-03T10:00',zone:'UTC',source:'manual',name,notes:'',amounts:{kcal:180}})
const add=(events,name)=>change(events,crypto.randomUUID(),meal(name))
const goal=events=>change(events,crypto.randomUUID(),{type:'setting',kind:'goals',data:{kcal:2000}})

test('only meals without any version in Drive are counted as meals',()=>{
  const old=add([],'Oats'),fresh=add([old],'Soup'),edit=change([old],old.id,meal('Oats, more'))
  const gone=add([],'Mistake'),deleted=change([gone],gone.id,null)
  assert.deepEqual(onlyHere([old,fresh],[fresh.rev]),{meals:1,changes:false})
  assert.deepEqual(onlyHere([old,edit],[edit.rev]),{meals:0,changes:true})
  assert.deepEqual(onlyHere([old,fresh,edit,goal([])],[fresh.rev,edit.rev]),{meals:1,changes:true})
  assert.deepEqual(onlyHere([old,gone,deleted],[gone.rev,deleted.rev]),{meals:0,changes:false})
  // A save that failed leaves an ID without a meal.
  assert.deepEqual(onlyHere([old],[crypto.randomUUID()]),{meals:0,changes:false})
})

test('the warning uses plain words and never promises when Drive follows',()=>{
  assert.equal(onlyHereText({meals:0,changes:false}),'')
  assert.equal(onlyHereText({meals:1,changes:false}),'1 meal is only in this browser. Do not clear browser data until it is synced.')
  assert.equal(onlyHereText({meals:2,changes:false}),'2 meals are only in this browser. Do not clear browser data until they are synced.')
  assert.equal(onlyHereText({meals:1,changes:true}),'1 meal and other changes are only in this browser. Do not clear browser data until they are synced.')
  assert.equal(onlyHereText({meals:0,changes:true}),'Some changes are only in this browser. Do not clear browser data until they are synced.')
  assert.match(onlyHereText({meals:3,changes:false},false),/^3 meals are not in Google Drive\. Do not clear browser data without an encrypted backup\.$/)
})

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end))
const code=section('function currentProof(){','function displayProof(){')+section('function recordProof(','function stopSync(')+
  section('async function save(changes)','let usageRefresh,')
function browser(values=new Map()){
  const ctx={values,events:[],keys:{},mode:'drive',anchor:'file',verified:null,connected:false,driveLost:null,metadata:null,snapshot:'{"mode":"drive"}',showDriveLoss(){},savedMeals,lossWarning,proofSlot:()=>'proof',
    localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    activity:{record(){}},savedHere:new Set(),showConflicts(){},notify(){},requestSync(){},retries:{wake(){}},onlyHere,onlyHereText,waitingRevisions,
    cache:async next=>{if(ctx.full)throw Error('Browser storage full.');ctx.events=next}}
  runInNewContext(code,ctx)
  ctx.synced=()=>ctx.recordProof({anchor:'file',verified:{},events:ctx.events})
  return ctx
}

test('the count follows saves and syncs, and holds after the journal is reopened',async()=>{
  const a=browser(),first=add([],'Oats')
  a.events=[first]
  assert.equal(a.hereOnly(),'','Without a confirmed sync nothing is certain')
  await a.save([add(a.events,'Rice')])
  assert.match(a.hereOnly(),/^1 meal is only/,'A new save is certain at once')
  a.synced()
  assert.equal(a.hereOnly(),'')
  await a.save([add(a.events,'Soup')])
  assert.match(a.hereOnly(),/^1 meal is only/)
  const reopened=browser(a.values)
  reopened.events=a.events
  assert.match(reopened.hereOnly(),/^1 meal is only/)
  reopened.keys=null
  assert.match(reopened.hereOnly(),/^Some meals or changes are only/)
  // A meal saved while a sync was running is not part of its confirmation.
  const during=a.events
  await a.save([add(a.events,'Rice')])
  a.recordProof({anchor:'file',verified:{},events:during})
  assert.match(a.hereOnly(),/^1 meal is only/)
  a.synced()
  assert.equal(a.hereOnly(),'')
})

test('a sync in one tab keeps the meal another tab has just saved',async()=>{
  const a=browser(),b=browser(a.values)
  a.synced()
  await b.save([add([],'Tofu')])
  a.synced()
  assert.match(b.hereOnly(),/^1 meal is only/)
})

test('a journal without Drive counts every meal, and a stopped one only what came after',async()=>{
  const a=browser()
  a.events=[add([],'Oats')]
  a.synced()
  a.mode='local'
  assert.equal(a.hereOnly(),'')
  await a.save([add(a.events,'Soup')])
  assert.match(a.hereOnly(),/^1 meal is not in Google Drive/)
  a.anchor=''
  assert.match(a.hereOnly(),/^2 meals are not in Google Drive.*without an encrypted backup/)
})

test('Storage & sync, Log out and deleting only this copy show the warning',()=>{
  assert.match(readFileSync(new URL('../src/index.html',import.meta.url),'utf8'),/id="yourData"[^]*id="onlyHere" role="status"[^]*id="driveReport"/)
  assert.match(app,/function displayProof\(\)\{\n {2}\$\('onlyHere'\)\.textContent=hereOnly\(\)/)
  assert.match(section("$('logoutHome').onclick=","window.addEventListener('storage',event=>{"),/const only=lost\?lostText\(\):hereOnly\(\)[^]*confirm\(\(only/)
  assert.match(app,/onlyHere:driveStays\?hereOnly\(\)/)
})
