import test from 'node:test'
import assert from 'node:assert/strict'
import {privacyControls} from '../src/privacy-controls.mjs'

function fixture(t){
  const elements={},values=new Map()
  const get=id=>elements[id]??={reset(){},blur(){},close(){this.open=false},showModal(){this.open=true},querySelector:()=>get('error')}
  const doc=Object.assign(new EventTarget(),{getElementById:get,hasFocus:()=>false,documentElement:{classList:{toggle(){}}}})
  const env={window:new EventTarget(),document:doc,localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},confirm:()=>true}
  Object.assign(globalThis,env)
  const state={slot:'fictional',keys:{},busy:false,ended:0}
  const controls=privacyControls({session:()=>state,endWhenSafe(){
    if(state.busy)return false
    controls.reset()
    state.ended++
    state.keys=null
    return true
  }})
  t.after(()=>{controls.reset();for(const k of Object.keys(env))delete globalThis[k]})
  const enable=()=>get('endAway').onchange({target:{checked:true}})
  return {get,state,controls,values,enable,back:()=>window.dispatchEvent(new Event('pageshow'))}
}
test('ending an unlocked session is opt-in, confirmed and scoped to this journal',t=>{
  const {state,controls,values,enable,back}=fixture(t)
  globalThis.confirm=()=>false
  enable()
  assert.equal(values.has('fictional:endAway'),false)
  globalThis.confirm=()=>true
  enable()
  assert.equal(values.get('fictional:endAway'),'yes')
  values.set('fictional:delay','0')
  state.slot='other'
  controls.leave()
  back()
  assert.equal(state.ended,0)
  controls.reset()
  state.slot='fictional'
  controls.leave()
  back()
  assert.equal(state.ended,1)
})
test('an interrupted timer ends the session on return and a short absence preserves it',t=>{
  t.mock.timers.enable({apis:['Date'],now:1000})
  const {state,controls,enable,back}=fixture(t)
  enable()
  controls.leave()
  t.mock.timers.tick(3000)
  back()
  assert.equal(state.ended,0)
  controls.leave()
  t.mock.timers.tick(60000)
  back()
  assert.equal(state.ended,1)
})
test('an active save keeps the journal covered until session teardown can complete',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {state,get,controls,values,enable}=fixture(t)
  values.set('fictional:delay','0')
  enable()
  state.busy=true
  controls.leave()
  assert.equal(get('screenLock').open,true)
  assert.equal(get('resumePass').hidden,true)
  assert.equal(state.ended,0)
  state.busy=false
  t.mock.timers.tick(500)
  assert.equal(state.ended,1)
  assert.equal(get('screenLock').open,false)
})

test('only a focused open journal without strict session termination can continue',t=>{
  const {controls,enable}=fixture(t)
  assert(!controls.canContinue())
  document.hasFocus=()=>true
  assert(controls.canContinue())
  document.hidden=true
  assert(!controls.canContinue())
  document.hidden=false
  controls.mask()
  assert(!controls.canContinue())
  controls.reset()
  assert(controls.canContinue())
  enable()
  assert(!controls.canContinue())
})

test('time away covers the journal without Face ID and keeps the session',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const {state,get,controls,values,back}=fixture(t)
  controls.leave()
  t.mock.timers.tick(59000)
  back()
  assert(!get('screenLock').open)
  controls.leave()
  t.mock.timers.tick(60000)
  back()
  assert.equal(get('screenLock').open,true)
  assert.equal(get('resumeForm').hidden,false)
  assert(state.keys)
  assert.equal(state.ended,0)
  controls.reset()
  values.set('fictional:delay','0')
  controls.leave()
  assert.equal(get('screenLock').open,true)
})

test('an open page locks after a minute without use, and any use starts the minute again',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const {state,get,controls,values,enable}=fixture(t)
  const locked=()=>!!get('screenLock').open
  const use=name=>window.dispatchEvent(new Event(name))
  controls.start()
  for(const name of ['pointerdown','pointermove','keydown','input','wheel','touchmove','scroll']){
    t.mock.timers.tick(50000)
    use(name)
    assert(!locked(),name)
  }
  t.mock.timers.tick(59999)
  assert(!locked())
  t.mock.timers.tick(1)
  assert(locked())
  assert(state.keys)
  use('pointerdown')
  assert(locked())
  // The person's own number counts, and zero still leaves an open page a minute.
  for(const [minutes,wait] of [['5',300000],['0',60000]]){
    controls.reset()
    values.set('fictional:delay',minutes)
    controls.start()
    t.mock.timers.tick(wait-1)
    assert(!locked(),minutes)
    t.mock.timers.tick(1)
    assert(locked(),minutes)
  }
  // Ending the session applies to time away. An unused page keeps its work.
  controls.reset()
  values.set('fictional:delay','1')
  enable()
  controls.start()
  t.mock.timers.tick(60000)
  assert(locked())
  assert.equal(state.ended,0)
})

test('the first tap after sleep locks before the overdue timer runs',t=>{
  t.mock.timers.enable({apis:['Date'],now:1000})
  const {get,controls}=fixture(t)
  controls.start()
  t.mock.timers.setTime(3600000)
  window.dispatchEvent(new Event('pointerdown'))
  assert.equal(get('screenLock').open,true)
})

test('a refresh may keep the journal open only until it would lock',t=>{
  t.mock.timers.enable({apis:['Date'],now:1000})
  const {state,controls,values,enable}=fixture(t)
  controls.start()
  assert.equal(controls.refreshUntil(),61000)
  t.mock.timers.tick(20000)
  controls.leave()
  assert.equal(controls.refreshUntil(),81000)
  t.mock.timers.tick(60000)
  assert.equal(controls.refreshUntil(),undefined)
  controls.reset()
  controls.start()
  assert(controls.refreshUntil())
  controls.mask()
  assert.equal(controls.refreshUntil(),undefined)
  controls.reset()
  controls.start()
  values.set('fictional:delay','0')
  assert.equal(controls.refreshUntil(),undefined)
  values.set('fictional:delay','1')
  enable()
  assert.equal(controls.refreshUntil(),undefined)
  values.set('fictional:endAway','no')
  assert(controls.refreshUntil())
  state.keys=null
  assert.equal(controls.refreshUntil(),undefined)
})
