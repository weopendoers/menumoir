import test from 'node:test'
import assert from 'node:assert/strict'
import {mount} from '../src/web/app.mjs'
import {bundle} from '../build.mjs'
import {goalDraft} from '../src/web/goal-draft.mjs'

const flush=()=>new Promise(resolve=>setImmediate(resolve))

// A small page that rebuilds the Goal form whenever the view is redrawn.
function fixture(t,save){
  const doc=new EventTarget(),window=new EventTarget()
  const location={pathname:'/demo',search:'',hash:'#goal'}
  const element=()=>Object.assign(new EventTarget(),{dataset:{},setAttribute(){},focus(){},replaceChildren(){this.innerHTML=''},
    append(node){this.button=node},querySelector:()=>null,querySelectorAll:()=>[]})
  let form,goal='Eat beans'
  const main=element()
  Object.defineProperty(main,'innerHTML',{set(html){
    if(form)form.isConnected=false
    form=null
    const text=html?.match(/<textarea id="personal-goal"[^>]*>([^<]*)/)?.[1]
    if(text===undefined)return
    const parts={'[role=status]':element(),'[role=alert]':element(),'#discard-goal':element(),'[type=submit]':element()}
    form=Object.assign(element(),{isConnected:true,elements:{note:Object.assign(element(),{value:text})},querySelector:key=>parts[key]})
  }})
  const elements={main,header:element(),dialog:Object.assign(element(),{close(){}}),'#archiveWarning':element(),'#toast':element()}
  doc.createElement=element
  doc.querySelector=key=>key==='#goal-note'?form:elements[key]??null
  const globals={document:doc,window,location,scrollTo(){}}
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]))
  Object.assign(globalThis,globals)
  t.after(()=>Object.assign(globalThis,original))
  t.mock.method(globalThis,'setInterval',()=>0)
  t.mock.method(globalThis,'setTimeout',()=>0)
  const calls=[]
  const sync={state:'local',message:'Saved'}
  const resume=mount({api:async(path,data)=>{
    if(path==='goal'){
      calls.push(data)
      await save?.()
      goal=data.note
      return {note:goal}
    }
    if(path==='status')return {sync,revision:goal,reportModels:[]}
    return {goalNote:goal,goals:{},entries:[],chart:'',reportModels:[],revision:goal,sync}
  }})
  const visit=async hash=>{
    location.hash=hash
    window.onhashchange()
    await flush()
  }
  return {resume,visit,calls,elements,form:()=>form,setGoal:value=>{goal=value},
    type(value){form.elements.note.value=value;form.elements.note.oninput()},
    status:()=>form.querySelector('[role=status]').textContent,
    submit:()=>form.onsubmit(new Event('submit',{cancelable:true})),
    leaving:()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))}
}

test('goal text survives other tabs, blocks reload and can be discarded',async t=>{
  const f=fixture(t)
  await f.resume()
  assert.equal(f.leaving(),false)
  f.type('Eat more lentils')
  await f.visit('#trends')
  assert.equal(f.form(),null)
  assert.equal(f.resume.unsavedGoal(),true)
  assert.equal(f.leaving(),true)
  await f.visit('#goal')
  assert.equal(f.form().elements.note.value,'Eat more lentils')
  assert.equal(f.status(),'Not saved yet.')
  assert.equal(f.form().querySelector('#discard-goal').hidden,false)
  assert.equal(f.calls.length,0)
  f.form().querySelector('#discard-goal').onclick()
  assert.equal(f.form().elements.note.value,'Eat beans')
  assert.equal(f.leaving(),false)
  f.type('Eat more lentils')
  f.type('Eat beans')
  assert.equal(f.resume.unsavedGoal(),false)
  assert.equal(f.status(),'')
})

test('discarding goal text can be undone but never replaces newer text',async t=>{
  const f=fixture(t),toast=f.elements['#toast']
  await f.resume()
  const discard=async()=>{
    f.form().querySelector('#discard-goal').onclick()
    assert.equal(toast.textContent,'Goal changes discarded.')
    return toast.button.onclick
  }
  f.type('Eat more lentils')
  let undo=await discard()
  undo()
  await flush()
  assert.equal(f.form().elements.note.value,'Eat more lentils')
  assert.equal(f.status(),'Not saved yet.')
  assert.equal(f.leaving(),true)
  undo=await discard()
  await f.visit('#trends')
  undo()
  await flush()
  await f.visit('#goal')
  assert.equal(f.form().elements.note.value,'Eat more lentils')
  undo=await discard()
  f.type('Something newer')
  undo()
  await flush()
  assert.equal(f.form().elements.note.value,'Something newer')
  undo=await discard()
  f.resume.reset()
  undo()
  await flush()
  assert.equal(f.resume.unsavedGoal(),false)
})

test('Save goal keeps its place when Discard changes appears beside it',()=>{
  const css=bundle('')['style.css']
  assert.match(css,/^\.goal-card \.actions\{justify-content:flex-start;/m)
})

test('a restored draft keeps its original version for conflict checks and clears once saved',async t=>{
  const f=fixture(t)
  await f.resume()
  f.type('My draft')
  await f.visit('#trends')
  f.setGoal('Changed on another device')
  await f.visit('#goal')
  assert.equal(f.form().elements.note.value,'My draft')
  await f.submit()
  assert.deepEqual(f.calls,[{note:'My draft',previous:'Eat beans'}])
  assert.equal(f.leaving(),false)
  await f.visit('#trends')
  await f.visit('#goal')
  assert.equal(f.form().elements.note.value,'My draft')
  assert.equal(f.status(),'')
})

test('leaving during a save shows the result, and locking forgets the draft',async t=>{
  let finish
  const f=fixture(t,()=>new Promise(resolve=>{finish=resolve}))
  await f.resume()
  f.type('First draft')
  let saving=f.submit()
  await f.visit('#trends')
  await f.visit('#goal')
  finish()
  await saving
  assert.equal(f.resume.unsavedGoal(),false)
  assert.equal(f.status(),'')
  assert(f.elements['#toast'].textContent)
  f.type('Second draft')
  saving=f.submit()
  await f.visit('#trends')
  f.resume.reset()
  finish()
  await saving
  assert.equal(f.leaving(),false)
  await f.resume()
  await f.visit('#goal')
  assert.notEqual(f.status(),'Not saved yet.')
})

test('line endings alone are not a change, and later typing stays unsaved',t=>{
  const original=globalThis.window
  globalThis.window=new EventTarget()
  t.after(()=>{globalThis.window=original})
  const draft=goalDraft()
  draft.change('One\ntwo','One\r\ntwo')
  assert.equal(draft.get(),null)
  draft.change('Sent','Old')
  draft.change('Sent and more','Old')
  draft.saved('Sent','Sent')
  assert.deepEqual(draft.get(),{note:'Sent and more',saved:'Sent'})
})
