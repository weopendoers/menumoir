import test from 'node:test'
import assert from 'node:assert/strict'
import {historySwipe} from '../src/chat-swipe.mjs'

function setup(){
  const view={innerWidth:390,getSelection:()=>({isCollapsed:true})}
  const root=Object.assign(new EventTarget(),{ownerDocument:{defaultView:view},closest:()=>null})
  const button={disabled:false}
  const dialog=Object.assign(new EventTarget(),{
    open:false,offsetWidth:340,classList:{contains:()=>true},
    getBoundingClientRect:()=>({right:340}),
    style:{setProperty:(_,n)=>dialog.reveal=n,removeProperty:()=>delete dialog.reveal},
    setAttribute(){},removeAttribute(){},getAnimations:()=>[],
    close(){this.open=false;this.dispatchEvent(new Event('close'))}
  })
  let opens=0
  historySwipe(root,dialog,button,()=>dialog.open=true,()=>opens++)
  function touch(type,x,y=100,time=0,count=1){
    const event=new Event('touch'+type,{cancelable:true})
    Object.defineProperty(event,'timeStamp',{value:time})
    event.touches=Array(count).fill({clientX:x,clientY:y})
    return !root.dispatchEvent(event)
  }
  const click=x=>dialog.dispatchEvent(Object.assign(new Event('click'),{clientX:x}))
  return {root,view,dialog,button,touch,click,opens:()=>opens}
}

test('history follows the finger, commits once and supports left swipe and backdrop dismissal',()=>{
  const {dialog,touch,click,opens}=setup()
  touch('start',65)
  assert.equal(touch('move',235),true)
  assert.equal(dialog.reveal,.5)
  assert.equal(opens(),0)
  touch('end',235,100,420)
  assert.equal(dialog.open,true)
  assert.equal(opens(),1)
  touch('start',300)
  touch('move',130)
  assert.equal(dialog.reveal,.5)
  touch('end',130)
  assert.equal(dialog.open,false)
  touch('start',60)
  touch('move',110)
  touch('end',110,100,120)
  assert.equal(opens(),2)
  click(320)
  assert.equal(dialog.open,true)
  click(360)
  assert.equal(dialog.open,false)
})

test('short drags, direction reversals, cancelled and multi-touch gestures restore either starting state',()=>{
  for(const open of [false,true]){
    const {dialog,touch,opens}=setup()
    dialog.open=open
    const sign=open?-1:1
    for(const end of ['end','cancel','second']){
      touch('start',185)
      touch('move',185+sign*140)
      if(end==='second')touch('start',150,100,100,2)
      if(end==='end')touch('move',185+sign*50)
      touch(end==='cancel'?'cancel':'end',185,100,500)
      assert.equal(dialog.open,open)
      assert.equal(dialog.reveal,undefined)
      assert.equal(opens(),0)
    }
  }
})

test('history yields to edges, scrolling, long presses, text selection, controls and busy states',()=>{
  const {button,dialog,touch,root,view}=setup()
  for(const [x,next,y,time] of [[12,180],[370,380],[150,40],[60,72,130],[60,190,100,450]]){
    touch('start',x)
    assert.equal(touch('move',next,y,time),false)
    assert.equal(touch('move',300),false)
    touch('end',300)
  }
  for(const block of [()=>button.disabled=true,()=>root.closest=()=>root,
    ()=>view.getSelection=()=>({isCollapsed:false})]){
    block()
    touch('start',80)
    assert.equal(touch('move',270),false)
    touch('end',270)
    button.disabled=false
    root.closest=()=>null
  }
  assert.equal(dialog.open,false)
})
