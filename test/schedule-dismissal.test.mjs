import test from 'node:test'
import assert from 'node:assert/strict'
import {mount} from '../src/web/app.mjs'

const flush=()=>new Promise(resolve=>setImmediate(resolve))
const schedule={model:'synthetic',effort:'low',zone:'UTC',time:'06:00',autoAI:false,periods:['daily']}
let saved=schedule

function fixture(t,save,undecided=[]){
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
    querySelector:key=>key.startsWith(':scope')?null:key.startsWith('[data-choose')?choose:key==='.report-settings'?form:form.querySelector(key)})
  const choose=element(),heading=element()
  Object.defineProperty(dialog,'innerHTML',{set(html){
    dialog.html=html
    if(!html.includes('report-settings'))return
    form=Object.assign(element(),{isConnected:true,insertAdjacentHTML(){},querySelector:parts()})
    form.querySelector('[data-time]').value=html.match(/data-time type="time" value="([^"]*)"/)[1]
    form.querySelector('[data-zone]').value=schedule.zone
    form.querySelector('[data-model]').value=schedule.model
    form.querySelector('[data-effort]').value=schedule.effort
    form.querySelector('[data-auto]').checked=false
  }})
  const elements={main:element(),header:element(),dialog,'#archiveWarning':element(),'#toast':element()}
  doc.body={append:node=>prompts.push(node)}
  doc.createElement=()=>Object.assign(element(),{querySelector:parts(),showModal(){},close(){},remove(){prompts.pop()}})
  doc.querySelector=key=>key==='dialog form'?form:elements[key]??(key.startsWith('#conflicts')?{querySelector:()=>heading,scrollIntoView(){}}:null)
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
    return {undecided:[...undecided],goalNote:'',goals:{},entries:[],chart:'',sync,reportSchedule:saved,
      reportDefaults:schedule,reportModels:['synthetic'],reportEfforts:['low']}
  }})
  const click=action=>{
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:()=>({dataset:{do:action}})}})
    doc.dispatchEvent(event)
  }
  return {choose,resume,dialog,prompts,requests,click,form:()=>form,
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

test('a schedule error goes away once the field is corrected',async t=>{
  const f=fixture(t,()=>{throw Error('Choose a time zone from the list.')})
  await f.resume()
  f.click('report-schedule')
  await f.form().onsubmit(new Event('submit',{cancelable:true}))
  const alert=f.form().querySelector(':scope > [role=alert]')
  assert.equal(alert.textContent,'Choose a time zone from the list.')
  f.form().dispatchEvent(new Event('input'))
  assert.equal(alert.textContent,'')
  await f.form().onsubmit(new Event('submit',{cancelable:true}))
  assert.equal(alert.textContent,'Choose a time zone from the list.')
})

test('a schedule typed while two versions wait comes back unsaved after the choice',async t=>{
  t.after(()=>{saved=schedule})
  const undecided=['schedule'],f=fixture(t,()=>({}),undecided)
  await f.resume()
  f.click('report-schedule')
  assert.match(f.dialog.html,/schedule was saved differently on two devices/)
  f.form().querySelector('[data-time]').value='07:30'
  f.form().querySelector('[data-auto]').checked=true
  f.choose.onclick()
  assert.equal(f.dialog.open,false)
  assert.equal(f.prompts.length,0)
  assert.equal(f.resume.pendingTargets(),true)

  undecided.pop()
  saved={...schedule,time:'21:30',periods:['weekly','monthly']}
  await f.resume()
  f.resume.chosen('goals')
  assert.equal(f.dialog.open,false)
  f.resume.chosen('schedule')
  assert.equal(f.dialog.open,true)
  assert.doesNotMatch(f.dialog.html,/two devices/)
  // Untouched parts follow the chosen version.
  assert.match(f.dialog.html,/value="weekly" checked/)
  assert.doesNotMatch(f.dialog.html,/value="daily" checked/)
  assert.equal(f.form().querySelector('[data-time]').value,'07:30')
  assert.equal(f.form().querySelector('[data-auto]').checked,true)
  assert.equal(f.requests.length,0)
  // The restored text still counts as unsaved.
  f.cancel()
  assert.equal(f.prompts.length,1)
  f.prompts[0].querySelector('[autofocus]').onclick()
  await f.form().onsubmit(new Event('submit',{cancelable:true}))
  await flush()
  assert.equal(f.requests[0].time,'07:30')
  assert.equal(f.resume.pendingTargets(),false)
})

test('a mistyped time zone is marked at its field and nothing is sent',async t=>{
  const f=fixture(t,()=>({}))
  await f.resume()
  f.click('report-schedule')
  const zone=f.form().querySelector('[data-zone]'),attributes={},label=[]
  Object.assign(zone,{value:'Californa',name:'',getAttribute:()=>'schedule-zones',
    setAttribute(key,value){attributes[key]=value},removeAttribute(key){delete attributes[key]},focus(){label.push('focus')},
    closest:()=>({querySelector:()=>null,insertAdjacentHTML:(place,html)=>label.push(html),scrollIntoView(){}})})
  await f.form().onsubmit(new Event('submit',{cancelable:true}))
  assert.equal(attributes['aria-invalid'],'true')
  assert.equal(attributes['aria-describedby'],'error-schedule-zones')
  assert.match(label[0],/id="error-schedule-zones">Choose a time zone from the list/)
  assert.equal(label[1],'focus')
  assert.equal(f.requests.length,0)
  zone.dispatchEvent(new Event('input'))
  assert.deepEqual(attributes,{})
  zone.value='California'
  await f.form().onsubmit(new Event('submit',{cancelable:true}))
  assert.equal(f.requests[0].zone,'America/Los_Angeles')
})
