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
  values.set('fictional:delay','0')
  controls.leave()
  back()
  globalThis.confirm=()=>false
  enable()
  assert.equal(values.has('fictional:endAway'),false)
  globalThis.confirm=()=>true
  enable()
  assert.equal(values.get('fictional:endAway'),'yes')
  state.slot='other'
  controls.leave()
  back()
  assert.equal(state.ended,0)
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
  t.mock.timers.tick(120000)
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
