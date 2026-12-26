import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {privacyControls} from '../src/privacy-controls.mjs'
import {derive} from '../src/core.mjs'
import {reloadReason} from '../src/reload-guard.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end))
const code=section('function openWork(','let updateService')+"const lockMarker=()=>localStorage.getItem(slot+':lock');"+section('let seenLock=','function resetJournal(')
const slot='menumoir-pwa-v1:fixture'

// Each tab runs the app's own lock code. A lock marker reaches the other tabs.
function browser(){
  const values=new Map(),tabs=[]
  function tab({device=null}={}){
    const document={hidden:true,dialogs:[],querySelectorAll:selector=>selector==='dialog[open]'?document.dialogs:[]}
    const calls=[],ctx={slot,document,deviceRecord:device,remembered:!!device,keys:{},lost:'',lostText:()=>'This page may hold the only copy.',confirm:()=>ctx.agree,busy:false,autoRunning:false,recipient:null,calls,
      reloadReason,$:()=>({close(){},hidden:true}),store:{working:()=>ctx.writing},background:{running:()=>false},manualAI:{running:()=>ctx.ai},
      refresh:{pendingTargets:()=>false,unsavedGoal:()=>ctx.goal,reset:()=>calls.push('reset')},chat:{reloadState:()=>ctx.draft},
      deviceKey:async()=>{calls.push('forget trust')},alert:text=>calls.push(text),cancelReview:()=>calls.push('cancel review'),
      privacy:{mask:hint=>calls.push(hint?'cover, keep work':'cover')},
      resetJournal:()=>{ctx.keys=null;calls.push('close')},startScreen:()=>calls.push('start'),crypto,
      localStorage:{getItem:key=>values.get(key)??null,setItem(key,value){
        if(ctx.full)throw Error('Quota')
        values.set(key,value)
        for(const other of tabs)if(other!==ctx)other.followLock()
      }}}
    runInNewContext(code+';Object.assign(this,{lock,followLock})',ctx)
    tabs.push(ctx)
    return ctx
  }
  return {tab,values}
}

test('locking covers and closes the journal in every other tab, with or without Face ID',()=>{
  for(const device of [null,{verifier:'fixture'}]){
    const f=browser(),a=f.tab({device}),others=[f.tab({device}),f.tab({device})]
    a.lock()
    assert.equal(a.keys,null)
    for(const tab of others){
      assert.equal(tab.keys,null)
      assert.deepEqual(tab.calls,['cancel review','cover','close','start','reset'])
    }
    assert(f.values.get(slot+':lock'))
  }
})

test('opening a journal starts at the top, and the lock screen over open work keeps the place',()=>{
  const moves=[],nodes={},noop=()=>{}
  const ctx={document:{hidden:false},$:id=>nodes[id]??={},refreshDevice:noop,trimPhotos:noop,aiPrivacy:{},
    apiFor:()=>({ready:()=>false}),selectedAI:noop,showConflicts:noop,refresh:noop,privacy:{start:noop},
    scrollTo:(...at)=>moves.push([nodes.journal.hidden,...at])}
  runInNewContext(section('function enter()','// Invite people')+';enter()',ctx)
  assert.deepEqual(moves,[[false,0,0]])
  // Neither the cover nor the unlock behind it opens the journal again.
  const cover=readFileSync(new URL('../src/privacy-controls.mjs',import.meta.url),'utf8')
  assert.doesNotMatch(cover,/scrollTo|\benter\(/)
})

test('open or unfinished work in another tab is covered and kept',()=>{
  for(const work of [{document:{hidden:true,querySelectorAll:selector=>selector==='dialog[open]'?[{id:'',querySelector:()=>null}]:[]}},
    {goal:true},{draft:{draft:true}},{draft:{temporary:true}},{ai:true},{writing:true},{busy:true}]){
    const f=browser(),a=f.tab(),b=f.tab(),keys=b.keys
    Object.assign(b,work)
    a.lock()
    assert.equal(b.keys,keys)
    assert.deepEqual(b.calls,['cancel review','cover, keep work'])
    // The same lock never covers the tab again after it is unlocked.
    b.followLock()
    assert.equal(b.calls.length,2)
  }
})

test('a journal whose saved copy is gone stays open unless the person agrees to lose it',()=>{
  const f=browser(),a=f.tab(),b=f.tab(),keys=b.keys
  b.lost='gone'
  a.lock()
  assert.equal(b.keys,keys)
  assert.deepEqual(b.calls,['cancel review','cover, keep work'])
  assert.equal(b.lock(),false)
  assert.equal(b.keys,keys)
  b.agree=true
  b.lock()
  assert.equal(b.keys,null)
})

test('a page that missed the event catches up, and a locked or later opened tab ignores it',()=>{
  const f=browser(),a=f.tab()
  a.lock()
  const calls=a.calls.length
  a.followLock()
  assert.equal(a.calls.length,calls)
  const restored=f.tab()
  restored.followLock()
  assert.equal(restored.keys,null)
  assert.match(app,/const marker=lockMarker\(\)[^]*enter\(\)\n {2}seenLock=marker\n {2}followLock\(\)/)
  assert.match(app,/'pageshow',event=>\{[^}]*followLock\(\)/)
})

test('locking still works here when other tabs cannot be told, and time away stays in its own tab',()=>{
  const f=browser(),a=f.tab(),b=f.tab()
  a.full=true
  a.lock()
  assert.equal(a.keys,null)
  assert(a.calls.some(text=>/Could not lock other open tabs/.test(text)))
  const c=f.tab()
  c.lock({everywhere:false})
  assert.equal(c.keys,null)
  assert(b.keys)
})

test('the lock screen asks for the Password without Face ID and stays when Face ID is turned off elsewhere',t=>{
  const elements={},get=id=>elements[id]??={reset(){},blur(){},close(){this.open=false},showModal(){this.open=true},querySelector:()=>get('error')}
  const covered=new Set(),env={window:new EventTarget(),localStorage:{getItem:()=>null},
    document:Object.assign(new EventTarget(),{getElementById:get,hasFocus:()=>false,
      documentElement:{classList:{toggle:(name,on)=>on?covered.add(name):covered.delete(name)}}})}
  Object.assign(globalThis,env)
  t.after(()=>{for(const key of Object.keys(env))delete globalThis[key]})
  const state={slot,keys:{},record:null},controls=privacyControls({session:()=>state})
  controls.mask('Fictional hint')
  assert(get('screenLock').open&&covered.has('covered'))
  assert(!get('resumeForm').hidden&&get('resumeDevice').hidden&&get('resumePass').hidden)
  assert.equal(get('resumeHint').textContent,'Fictional hint')
  controls.reset()
  state.record={verifier:'fixture'}
  controls.mask()
  assert(get('resumeForm').hidden&&!get('resumeDevice').hidden)
  state.record=null
  controls.refreshProtection()
  assert(get('screenLock').open&&covered.has('covered')&&!get('resumeForm').hidden&&get('resumeDevice').hidden)
  window.dispatchEvent(new Event('pageshow'))
  assert(get('screenLock').open&&covered.has('covered'))
})

test('time away never ends a session that holds the only copy',t=>{
  const elements={},get=id=>elements[id]??={reset(){},blur(){},close(){this.open=false},showModal(){this.open=true},querySelector:()=>get('error')}
  const env={window:new EventTarget(),localStorage:{getItem:key=>key.endsWith(':endAway')?'yes':key.endsWith(':delay')?'0':null},
    document:Object.assign(new EventTarget(),{getElementById:get,hasFocus:()=>false,hidden:true,documentElement:{classList:{toggle(){}}}})}
  Object.assign(globalThis,env)
  t.after(()=>{for(const key of Object.keys(env))delete globalThis[key]})
  let ended=0
  const state={slot,keys:{},record:null,keep:'This page may hold the only copy.'}
  const controls=privacyControls({session:()=>state,endWhenSafe:()=>{ended++;return true}})
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(ended,0)
  assert(get('screenLock').open&&!get('resumeForm').hidden)
  assert.equal(get('resumeHint').textContent,state.keep)
  controls.reset()
  state.keep=undefined
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(ended,1)
})

test('the lock screen keeps a mistyped Password and stays quiet when the person picks the Password',async t=>{
  const elements={},focused=[],get=id=>elements[id]??={id,value:'',reset(){},blur(){},focus(){focused.push(id)},close(){this.open=false},
    showModal(){this.open=true},querySelector:()=>get('error')}
  let checks=0
  const credentials={get:({signal})=>new Promise((_,reject)=>{
    checks++
    signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')))
  })}
  const env={window:new EventTarget(),localStorage:{getItem:()=>null},navigator:{credentials},
    document:Object.assign(new EventTarget(),{getElementById:get,hasFocus:()=>false,documentElement:{classList:{toggle(){}}}})}
  const before=Object.fromEntries(Object.keys(env).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
  for(const [key,value] of Object.entries(env))Object.defineProperty(globalThis,key,{value,configurable:true})
  t.after(()=>{for(const [key,old] of Object.entries(before))old?Object.defineProperty(globalThis,key,old):delete globalThis[key]})
  const pass='Fictional lock entry',keys=await derive(pass)
  const state={slot,keys,record:{verifier:'fixture',wrapped:'fixture',journalSalt:keys.salt,id:btoa('id'),input:btoa('x'.repeat(32))}}
  let resumed=0
  const controls=privacyControls({session:()=>state,resumed:()=>resumed++})
  const settle=()=>new Promise(resolve=>setTimeout(resolve,20))
  controls.mask()
  get('resumeDevice').onclick()
  assert.equal(checks,1)
  get('resumePass').onclick()
  get('resumeSecret').value='typed at once'
  await settle()
  assert.equal(get('error').textContent,'')
  assert.equal(get('resumeSecret').value,'typed at once')
  assert(!get('resumeForm').hidden&&get('screenLock').open)
  async function submit(value,done){
    get('resumeSecret').value=value
    get('resumeForm').onsubmit({preventDefault(){}})
    for(let i=0;i<200&&!done();i++)await settle()
  }
  await submit('mistyped',()=>get('error').textContent)
  assert.equal(get('error').textContent,'That Password is not correct. Try again.')
  assert.equal(get('resumeSecret').value,'mistyped')
  assert.equal(focused.at(-1),'resumeSecret')
  await submit(pass,()=>resumed)
  assert(!get('screenLock').open&&!get('resumeSecret').value)
  controls.reset()
})

test('a refresh reopens the journal without a Password, unless anything changed meanwhile',async()=>{
  const code=section('async function reopenAfterRefresh(','async function resumeTrusted(')
  const run=async(change={})=>{
    const calls=[],values=new Map([[slot+':lock','marker']])
    const field={value:change.filled??''}
    const ctx={slot,savedSalt:'salt',deviceRecord:null,document:{hidden:false},$:()=>field,
      localStorage:{getItem:key=>values.get(key)??null},lockMarker:()=>values.get(slot+':lock'),driveControls(){},
      task:(form,work)=>work(),
      async resumeTrusted(access,validate,verified,refreshed){validate();calls.push([access.key,verified,refreshed])},
      afterRefresh:'none' in change?null:async expected=>{
        calls.push({...expected})
        if(change.lock)values.set(slot+':lock',change.lock)
        return change.refused?undefined:{key:'key',salt:'salt'}
      }}
    for(const key of change.set??[])values.set(slot+key,'yes')
    runInNewContext(code+';this.run=reopenAfterRefresh',ctx)
    const result=await ctx.run(change.record,()=>!!change.stale)
    assert.equal(ctx.afterRefresh,null)
    return {result,calls,field,device:ctx.deviceRecord}
  }
  const plain=await run()
  assert.equal(plain.result,true)
  assert.deepEqual(plain.calls,[{slot,lock:'marker',salt:'salt',revision:null},['key',false,true]])
  // A Password filled in by the browser neither blocks the refresh nor stays.
  const filled=await run({filled:'saved by the browser'})
  assert.equal(filled.result,true)
  assert.equal(filled.field.value,'')
  const record={verifier:'fixture',revision:'r1'},device=await run({record})
  assert.equal(device.calls[0].revision,'r1')
  assert.equal(device.device,record)
  for(const change of [{none:true},{refused:true},{stale:true},{lock:'other'},{set:[':logout']},{set:[':endAway']}])
    assert.equal((await run(change)).result,false,JSON.stringify(change))
})
