import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {keepGrant,takeGrant} from '../src/accounts.mjs'
import {drive} from '../src/drive.mjs'
import {driveLoss,lossText} from '../src/drive-lost.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
function section(start,end){
  const from=app.indexOf(start),to=app.indexOf(end,from)
  assert(from>=0&&to>from,start)
  return app.slice(from,to)
}
const kept=section('const driveKept=','let anchor=')
const reopen='async function reopen(){'+section("  if(mode==='drive'){\n    if(!cloud.available()){",'    connected=false')+'}}'
const ended=section('function endSession(','$(\'saveAgain\')')
const failed=section('function syncFailed(','function recordProof(')
const slot='menumoir-pwa-v1:fixture',other=slot+':second'
const newKey=async salt=>({salt,key:await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])})
const area=()=>{
  const values=new Map()
  return {values,getItem:name=>values.get(name)??null,setItem:(name,value)=>values.set(name,value),removeItem:name=>values.delete(name)}
}
const answer=async ticket=>({token:'new '+ticket,seconds:3600,ticket})

// One browser with fictional Google answers. Each page has its own session storage.
function browser(){
  const localStorage=area(),notices=[]
  function page({keys,at=slot,renew=answer}={}){
    const ctx={slot:at,keys,mode:'drive',remembered:false,lost:'',metadata:{label:'fixture@example.invalid'},verified:null,account:'a',
      continueMerge:false,connected:true,localStorage,sessionStorage:area(),keepGrant,takeGrant,checkTab(){if(ctx.blocked)throw Error('blocked')},
      cloud:drive(async()=>Response.json({files:[]}),renew),notify:text=>notices.push(text),canSync:()=>ctx.cloud.available(),
      events:[],savedMeals:()=>new Map(),driveLoss,lossText,showDriveLoss(){},currentProof:()=>null,keepProof(){},
      retries:{failed:()=>15,blocked:()=>false},refresh:{reset(){}},location:{pathname:'/',replace(){}},
      resetJournal(keep=false){ctx.forgetDrive(keep);ctx.keys=null}}
    runInNewContext(kept+reopen+ended+failed+';Object.assign(this,{rememberDrive,forgetDrive,driveKept,reopen,endSession,syncFailed})',ctx)
    return ctx
  }
  return {page,localStorage,notices}
}
async function connected(options){
  const f=browser(),keys=await newKey('one'),a=f.page({keys,...options})
  a.cloud.authorize('first',3600,'ticket one')
  await a.rememberDrive()
  return {...f,keys,a}
}

test('unlocking after a restart connects Drive again without device trust',async()=>{
  const {page,localStorage,keys}=await connected()
  const saved=localStorage.getItem(slot+':grant')
  for(const secret of ['ticket one','first','fixture@example.invalid'])assert(!saved.includes(secret))
  const b=page({keys})
  assert(!b.cloud.available())
  await b.reopen()
  assert.equal(b.cloud.grant().ticket,'ticket one')
  assert.equal(b.remembered,false)
  assert.equal(b.metadata.label,'fixture@example.invalid')
  await b.cloud.ensure()
  assert.equal(b.cloud.grant().token,'new ticket one')
})

test('a connection without a ticket stays in its own tab',async()=>{
  const {page,localStorage,keys,a}=await connected()
  a.cloud.authorize('short',3600)
  await a.rememberDrive()
  assert.equal(localStorage.getItem(slot+':grant'),null)
  assert(a.sessionStorage.getItem(slot+':grant'))
  assert(a.driveKept())
  assert(!page({keys}).driveKept())
})

test('Lock and switching accounts keep the encrypted ticket, Log out removes it in every tab',async()=>{
  const {page,localStorage,keys,a}=await connected()
  a.forgetDrive(true)
  assert(!a.cloud.available())
  assert(a.driveKept())
  const b=page({keys})
  await b.reopen()
  assert(b.cloud.available())
  b.sessionStorage.setItem(slot+':grant','{}')
  b.endSession()
  assert.equal(localStorage.getItem(slot+':grant'),null)
  assert.equal(b.sessionStorage.getItem(slot+':grant'),null)
  assert(!b.cloud.available())
})

test('a late write never brings back a removed connection',async()=>{
  for(const change of [a=>{a.keys=null},a=>a.localStorage.setItem(slot+':logout','now'),a=>{a.mode='local'},
    a=>{a.blocked=true},a=>a.cloud.disconnect(),a=>{a.slot=other}])for(const ticket of ['later',undefined]){
    const {a,localStorage}=await connected()
    localStorage.removeItem(slot+':grant')
    a.cloud.authorize('again',3600,ticket)
    const writing=a.rememberDrive()
    change(a)
    await writing
    for(const storage of [localStorage,a.sessionStorage])for(const name of [slot,other])assert.equal(storage.getItem(name+':grant'),null)
  }
})

test('two accounts keep separate tickets and neither opens the other',async()=>{
  const {page,localStorage,keys,a}=await connected()
  const second=await newKey('two'),b=page({keys:second,at:other})
  b.cloud.authorize('second',3600,'ticket two')
  await b.rememberDrive()
  assert.equal((await takeGrant(localStorage,slot,keys)).ticket,'ticket one')
  assert.equal((await takeGrant(localStorage,other,second)).ticket,'ticket two')
  // The same Password and key would still not make the ticket valid elsewhere.
  localStorage.setItem(other+':grant',localStorage.getItem(slot+':grant'))
  assert.equal(await takeGrant(localStorage,other,keys),undefined)
  a.forgetDrive()
  assert.equal(localStorage.getItem(slot+':grant'),null)
})

test('a refused ticket is removed, a temporary failure keeps it',async()=>{
  const {page,localStorage,keys,notices}=await connected()
  let error=Object.assign(Error('Google sign-in could not be reached.'),{temporary:true})
  const b=page({keys,renew:async()=>{throw error}})
  await b.reopen()
  const attempt=async()=>{try{await b.cloud.ensure()}catch(reason){b.syncFailed(reason)}}
  await attempt()
  assert(localStorage.getItem(slot+':grant'))
  assert.match(notices.at(-1),/Retrying in 15 seconds/)
  error=Object.assign(Error('Google access ended or was removed. Connect Google Drive again.'),{revoked:true})
  await attempt()
  assert.equal(localStorage.getItem(slot+':grant'),null)
  assert.doesNotMatch(notices.at(-1),/Retrying/)
  assert.match(notices.at(-1),/removed\. Connect Google Drive again\./)
})

test('a new key leaves no ticket under the old one',async()=>{
  const {localStorage,keys,a}=await connected()
  const cleanup=section("  if(keyChanged)try{localStorage.removeItem(slot+':grant')",'\n')
  runInNewContext(cleanup,{keyChanged:true,slot,localStorage,sessionStorage:a.sessionStorage})
  assert.equal(localStorage.getItem(slot+':grant'),null)
  a.keys=await newKey('two')
  await a.rememberDrive()
  const saved=localStorage.getItem(slot+':grant')
  assert.equal(await takeGrant(localStorage,slot,keys),undefined)
  localStorage.setItem(slot+':grant',saved)
  assert.equal((await takeGrant(localStorage,slot,a.keys)).ticket,'ticket one')
})

test('each way out of a journal keeps or removes the connection on purpose',()=>{
  assert.match(section('function closeJournal(','\n}'),/resetJournal\(true\)/)
  assert.match(section('function linkDrive(','$(\'switchHome\')'),/resetJournal\(true\)[^]*forgetDrive\(true\)/)
  assert.match(section('async function confirmDeletion(','function checkDeletionReply('),/resetJournal\(\)/)
  assert.match(section("window.addEventListener('storage',event=>{\n  const job=",'function pull('),/resetJournal\(\)/)
  assert.match(section("async makeLocal(){",'}})'),/forgetDrive\(\)/)
  assert.match(section("notify('Drive sync paused.",'loadStorage()'),/forgetDrive\(\)/)
  assert.match(section("$('logoutHome').onclick=",'endSession()'),/localStorage\.removeItem\(slot\+':grant'\)/)
  assert.match(section('function driveControls(','function linkDrive('),/logoutHome'\)\.hidden=!ready&&!driveKept\(\)/)
  // Nothing is kept before the first unlock, so the login screen must not say so.
  assert.match(section('function driveControls(','function linkDrive('),/\(keys&&cloud\.grant\(\)\?\.ticket\?' Stays connected/)
})
