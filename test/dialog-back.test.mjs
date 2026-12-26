import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogBack} from '../src/web/dialog-back.mjs'
import {fakeBrowser,forceClose} from './fake-history.mjs'

const settle=async()=>{for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve))}

function fixture(t,{state}={}){
  const window={},document=new EventTarget()
  const browser=fakeBrowser(window,'#chat')
  browser.visit('#trends')
  if(state)browser.history.replaceState(state)
  const globals={window,document,history:browser.history,location:browser.location,MutationObserver:browser.MutationObserver}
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
    scrollTop=0
    fields=[]
    focus(){document.activeElement=this}
    querySelectorAll(){return this.fields}
    show(){this.open=true;browser.changed(this);return this}
    showModal(){this.show();this.scrollTop=0;document.activeElement=this}
    closeSilently(){this.open=false;browser.changed(this)}
    close(){if(this.open){this.closeSilently();this.dispatchEvent(new Event('close'))}}
  }
  return {...browser,visits,back,document,force:(...dialogs)=>forceClose(document,...dialogs),dialog:()=>new Dialog(),view:()=>view,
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

test('Back pressed again without a touch reuses the same entry',async t=>{
  // Browsers skip a page that adds an entry without a touch, and then leave the app.
  const f=fixture(t),form=f.dialog().show(),question=f.dialog()
  let added=0
  const push=f.history.pushState
  form.addEventListener('cancel',event=>{event.preventDefault();question.show()})
  await settle()
  f.history.pushState=(...entry)=>{added++;push(...entry)}
  await f.press()
  assert.deepEqual([form.open,question.open,f.index()],[true,true,2])
  await f.press()
  assert.deepEqual([form.open,question.open,f.index()],[true,false,2])
  await f.press()
  assert.equal(question.open,true)
  assert.equal(added,0)
  question.closeSilently()
  form.closeSilently()
  await settle()
  assert.equal(f.index(),1)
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

test('a dialog the browser closes in spite of a refusal comes back as it was',async t=>{
  const f=fixture(t),lock=f.dialog().show(),closed=[]
  lock.addEventListener('cancel',event=>event.preventDefault())
  lock.addEventListener('close',()=>closed.push('lock'))
  const pane={scrollTop:40},field={focus(){f.document.activeElement=this}}
  lock.fields=[pane]
  await settle()
  for(let i=0;i<3;i++){
    lock.scrollTop=25
    f.document.activeElement=field
    f.force(lock)
    assert.deepEqual([lock.open,lock.scrollTop,pane.scrollTop],[true,25,40])
    assert.equal(f.document.activeElement,field)
    await settle()
  }
  assert.deepEqual(closed,[],'Nothing cleans up a dialog that stays')
  assert.equal(f.entries.length,3,'Back still has its entry')
  await f.press()
  assert.equal(lock.open,true)
})

test('one forced Escape takes one step, even when the browser closes several dialogs',async t=>{
  const f=fixture(t),settings=f.dialog().show(),steps=[]
  settings.addEventListener('cancel',event=>{
    if(steps.push('settings')<3)event.preventDefault()
  })
  await settle()
  const top=f.dialog().show()
  top.addEventListener('close',()=>steps.push('top closed'))
  await settle()
  f.force(top,settings)
  await settle()
  assert.deepEqual([top.open,settings.open,steps],[false,true,['top closed']])
  f.force(settings)
  assert.equal(settings.open,true,'It went back one level')
  f.force(settings)
  await settle()
  assert.equal(settings.open,false,'It agreed to close')
  assert.equal(f.index(),1)
  // A dialog that is allowed to close can open again.
  settings.show()
  assert.equal(settings.open,true)
})
