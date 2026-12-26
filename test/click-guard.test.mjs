import test from 'node:test'
import assert from 'node:assert/strict'
import {clickGuard} from '../src/web/click-guard.mjs'

function setup(){
  const doc=new EventTarget(),passed=[]
  const changed=clickGuard(doc)
  doc.addEventListener('click',event=>passed.push(event.name))
  function send(name,{at,x=100,y=100,layer=null,detail=1,type='click'}){
    const event=new Event(type,{cancelable:true})
    for(const [key,value] of Object.entries({name,detail,clientX:x,clientY:y,timeStamp:at,target:{closest:()=>layer}}))
      Object.defineProperty(event,key,{value})
    doc.dispatchEvent(event)
    return event.defaultPrevented
  }
  return {changed,passed,send}
}

test('the second click of a double-click never reaches the page behind a closing form',()=>{
  const {send,passed}=setup(),form={}
  send('save',{at:1000,layer:form})
  assert.equal(send('press behind',{at:1180,type:'mousedown'}),true)
  assert.equal(send('meal behind',{at:1200,x:104,detail:2}),true)
  assert.equal(send('third click',{at:1390,detail:3}),true)
  assert.equal(send('deliberate',{at:1700}),false)
  assert.deepEqual(passed,['save','deliberate'])
})

test('changed contents drop a repeated click, while ordinary fast clicks still work',()=>{
  const {send,passed,changed}=setup(),form={}
  send('delete',{at:1000,layer:form})
  changed()
  send('confirm by accident',{at:1200,layer:form,detail:2})
  send('confirm',{at:1800,layer:form})
  send('next day',{at:3000})
  send('next day again',{at:3150,detail:2})
  send('elsewhere',{at:3300,layer:form,x:300})
  send('keyboard',{at:3310,x:300,detail:0})
  assert.deepEqual(passed,['delete','confirm','next day','next day again','elsewhere','keyboard'])
})
