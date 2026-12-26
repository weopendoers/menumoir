import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogBack} from '../src/web/dialog-back.mjs'
import {fakeBrowser} from './fake-history.mjs'

const settle=async()=>{for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve))}

function fixture(t,{state}={}){
  const window={}
  const browser=fakeBrowser(window,'#chat')
  browser.visit('#trends')
  if(state)browser.history.replaceState(state)
  const globals={window,document:{},history:browser.history,location:browser.location,MutationObserver:browser.MutationObserver}
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true})
  t.after(()=>{
    for(const [key,value] of Object.entries(original)){
      if(value)Object.defineProperty(globalThis,key,value)
      else delete globalThis[key]
    }
  })
  let view='#trends'
  const visits=[]
  const back=dialogBack(()=>'/demo'+view)
  window.onhashchange=()=>{
    if(browser.location.hash===view)return
    const target=browser.location.hash
    if(back.hold()){
      if(back.closeAll())back.visit(target)
      return
    }
    view=target
    visits.push(view)
  }
  class Dialog extends EventTarget{
    nodeName='DIALOG'
    isConnected=true
    show(){this.open=true;browser.changed(this);return this}
    close(){if(this.open){this.open=false;browser.changed(this)}}
  }
  return {...browser,visits,back,dialog:()=>new Dialog(),view:()=>view,
    press:async()=>{browser.history.back();await settle()}}
}

test('Back closes nested dialogs from the top and then leaves the page',async t=>{
  const f=fixture(t)
  const page=f.dialog().show(),nested=f.dialog()
  await settle()
  nested.show()
  await settle()
  assert.equal(f.entries.length,3)
  await f.press()
  assert.deepEqual([page.open,nested.open,f.view()],[true,false,'#trends'])
  await f.press()
  assert.deepEqual([page.open,f.view()],[false,'#trends'])
  await f.press()
  assert.equal(f.view(),'#chat')
})

test('closing a dialog another way removes its history entry',async t=>{
  const f=fixture(t),dialog=f.dialog().show()
  await settle()
  dialog.close()
  await settle()
  assert.equal(f.index(),1)
  // Replacing one dialog with another at once keeps a single entry.
  dialog.show()
  await settle()
  dialog.close()
  const next=f.dialog().show()
  await settle()
  assert.equal(f.index(),2)
  next.close()
  dialog.show()
  await settle()
  await f.press()
  assert.equal(dialog.open,false)
  await f.press()
  assert.equal(f.view(),'#chat')
})

test('a dialog opened while the previous entry is being removed keeps its protection',async t=>{
  const f=fixture(t),first=f.dialog().show(),second=f.dialog()
  await settle()
  first.close()
  await Promise.resolve()
  await Promise.resolve()
  second.show()
  await settle()
  assert.equal(second.open,true)
  await f.press()
  assert.equal(second.open,false)
  assert.equal(f.view(),'#trends')
})

test('a dialog that refuses to close stays open and keeps catching Back',async t=>{
  const f=fixture(t),lock=f.dialog().show()
  lock.addEventListener('cancel',event=>event.preventDefault())
  await settle()
  for(let i=0;i<3;i++)await f.press()
  assert.equal(lock.open,true)
  assert.equal(f.view(),'#trends')
  f.location.hash='#goal'
  await settle()
  assert.equal(lock.open,true)
  assert.equal(f.location.hash,'#trends')
  assert.deepEqual(f.visits,[])
})

test('a skipped entry still closes the dialog and stays on its page',async t=>{
  const f=fixture(t),dialog=f.dialog().show()
  await settle()
  f.skipNext()
  await f.press()
  assert.equal(dialog.open,false)
  assert.equal(f.location.hash,'#trends')
  assert.deepEqual(f.visits,[])
  await f.press()
  assert.equal(f.view(),'#chat')
})

test('a new address closes the open dialogs before changing page',async t=>{
  const f=fixture(t),dialog=f.dialog().show()
  await settle()
  f.location.hash='#goal'
  await settle()
  assert.equal(dialog.open,false)
  assert.equal(f.location.hash,'#goal')
  assert.deepEqual(f.visits,['#goal'])
})

test('app navigation from a dialog replaces its entry, and a reload clears it',async t=>{
  const f=fixture(t,{state:{menumoirDialog:true}})
  assert.equal(f.history.state,null)
  const dialog=f.dialog().show()
  await settle()
  dialog.close()
  f.back.visit('#log')
  await settle()
  assert.equal(f.view(),'#log')
  assert.equal(f.entries.length,3)
  await f.press()
  assert.equal(f.view(),'#trends')
})
