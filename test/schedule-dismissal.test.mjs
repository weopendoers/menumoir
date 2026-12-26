import test from 'node:test'
import assert from 'node:assert/strict'
import {mount} from '../src/web/app.mjs'

const flush=()=>new Promise(resolve=>setImmediate(resolve))
const schedule={model:'synthetic',effort:'low',zone:'UTC',time:'06:00',autoAI:false,periods:['daily']}

function fixture(t,save){
  const doc=new EventTarget(),window=new EventTarget(),prompts=[],requests=[]
  const element=()=>Object.assign(new EventTarget(),{dataset:{},value:'',setAttribute(){},focus(){},replaceChildren(){},
    append(){},scrollIntoView(){},closest:()=>({}),querySelectorAll:()=>[]})
  const parts=()=>{
    const found=new Map()
    return key=>{
      if(!found.has(key))found.set(key,Object.assign(element(),{querySelector:parts()}))
      return found.get(key)
    }
  }
  let form
  const dialog=Object.assign(element(),{open:false,contains:()=>false,showModal(){this.open=true},close(){this.open=false},
    querySelector:key=>key.startsWith(':scope')?null:key==='.report-settings'?form:form.querySelector(key)})
  Object.defineProperty(dialog,'innerHTML',{set(html){
    if(!html.includes('report-settings'))return
    form=Object.assign(element(),{isConnected:true,insertAdjacentHTML(){},querySelector:parts()})
    form.querySelector('[data-time]').value=html.match(/data-time type="time" value="([^"]*)"/)[1]
    form.querySelector('[data-model]').value=schedule.model
    form.querySelector('[data-auto]').checked=false
  }})
  const elements={main:element(),header:element(),dialog,'#archiveWarning':element(),'#toast':element()}
  doc.body={append:node=>prompts.push(node)}
  doc.createElement=()=>Object.assign(element(),{querySelector:parts(),showModal(){},close(){},remove(){prompts.pop()}})
  doc.querySelector=key=>key==='dialog form'?form:elements[key]??null
  const globals={document:doc,window,location:{pathname:'/demo',search:'',hash:'#goal'},scrollTo(){},FormData:class{*[Symbol.iterator](){}}}
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]))
  Object.assign(globalThis,globals)
  t.after(()=>Object.assign(globalThis,original))
  t.mock.method(globalThis,'setInterval',()=>0)
  t.mock.method(globalThis,'setTimeout',()=>0)
  const sync={state:'local',message:'Saved'}
  const resume=mount({api:async(path,data)=>{
    if(path==='report-schedule'){requests.push(data);return save?.()}
    if(path==='status')return {sync,reportModels:[]}
    return {goalNote:'',goals:{},entries:[],chart:'',sync,reportSchedule:schedule,
      reportDefaults:schedule,reportModels:['synthetic'],reportEfforts:['low']}
  }})
  const click=action=>{
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:()=>({dataset:{do:action}})}})
    doc.dispatchEvent(event)
  }
  return {resume,dialog,prompts,requests,click,form:()=>form,
    cancel:()=>dialog.dispatchEvent(new Event('cancel',{cancelable:true}))}
}

test('an untouched schedule closes at once and an edited one asks on X, Escape and Back',async t=>{
  const f=fixture(t)
  await f.resume()
  f.click('report-schedule')
  // Back sends the same cancel event as Escape.
  f.cancel()
  assert.equal(f.dialog.open,false)
  f.click('report-schedule')
  f.click('close')
  assert.equal(f.dialog.open,false)
  assert.equal(f.prompts.length,0)

  f.click('report-schedule')
  const time=f.form().querySelector('[data-time]')
  time.value='07:30'
  assert.equal(f.cancel(),false)
  assert.equal(f.prompts.length,1)
  assert.match(f.prompts[0].innerHTML,/Your unsaved schedule changes will be lost\./)
  f.prompts[0].querySelector('[autofocus]').onclick()
  assert.equal(f.dialog.open,true)
  assert.equal(time.value,'07:30')
  f.click('close')
  f.prompts[0].querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.open,false)
  assert.equal(f.requests.length,0)

  f.click('report-schedule')
  const choice=f.form().querySelector('[data-auto]')
  choice.checked=true
  f.click('close')
  assert.equal(f.prompts.length,1)
  choice.checked=false
  f.prompts[0].querySelector('[autofocus]').onclick()
  f.click('close')
  assert.equal(f.dialog.open,false)
})

test('a saved schedule closes without a question',async t=>{
  const f=fixture(t,()=>({}))
  await f.resume()
  f.click('report-schedule')
  f.form().querySelector('[data-time]').value='07:30'
  await f.form().onsubmit(new Event('submit',{cancelable:true}))
  await flush()
  assert.equal(f.requests[0].time,'07:30')
  assert.equal(f.dialog.open,false)
  assert.equal(f.prompts.length,0)
})
