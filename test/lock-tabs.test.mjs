import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {privacyControls} from '../src/privacy-controls.mjs'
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
    const calls=[],ctx={slot,document,deviceRecord:device,remembered:!!device,keys:{},busy:false,autoRunning:false,recipient:null,calls,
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
