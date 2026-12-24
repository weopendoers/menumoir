import test from 'node:test'
import assert from 'node:assert/strict'
import {mount} from '../src/web/app.mjs'
import {defaultLayout} from '../src/overview.mjs'
import {local} from '../src/web/ui.mjs'

const saved={id:'saved-meal',version:1,source:'manual',name:'Test soup',notes:'Made at home',
  local:local(),zone:'UTC',offset:'+00:00',nutrients:{kcal:0}}
const inputs=(html)=>[...html.matchAll(/<(input|textarea)\b([^>]*)(?:>([^<]*)<\/textarea>|>)/g)]
  .map(([,tag,attrs,text])=>{
    const name=attrs.match(/\bname="([^"]+)"/)?.[1]
    const type=attrs.match(/\btype="([^"]+)"/)?.[1]
    let value=tag==='textarea'?text??'':attrs.match(/\bvalue="([^"]*)"/)?.[1]??''
    if(type==='datetime-local')value=value.replace(/(:\d{2}):00$/,'$1')
    return {name,type,value,defaultValue:value,checked:attrs.includes('checked'),validity:{},files:[],
      setSelectionRange(){},scrollIntoView(){}}
  })

function fixture(t,{entries=[],estimate,save,photos}={}){
  const requests=[],prompts=[]
  const doc=new EventTarget()
  class Element extends EventTarget{
    isConnected=true
    disabled=false
    dataset={}
    focus(){doc.activeElement=this}
    setAttribute(){}
    insertAdjacentHTML(){}
    replaceChildren(){}
    scrollIntoView(){}
  }
  function formOf(html){
    const elements=inputs(html).map(field=>Object.assign(new Element(),field))
    const form=Object.assign(new Element(),{elements,reportValidity:()=>true})
    for(const field of elements)if(field.name)elements[field.name]=field
    const parts=new Map()
    form.querySelector=selector=>{
      if(selector==='input[type=file]')return elements.find(field=>field.type==='file')
      if(selector==='#back-entry'&&!html.includes('id="back-entry"'))return null
      if(selector==='#save-draft'&&!html.includes('id="save-draft"'))return null
      if(selector==='#save-pending'&&!html.includes('id="save-pending"'))return null
      if(selector==='#discard-draft'||selector==='.meal-question + button')return null
      if(!parts.has(selector)){
        const part=new Element()
        part.querySelector=()=>new Element()
        part.querySelectorAll=()=>[]
        parts.set(selector,part)
      }
      return parts.get(selector)
    }
    form.querySelectorAll=selector=>selector==='input[name^="n."]'?elements.filter(field=>field.name?.startsWith('n.')):[]
    return form
  }
  class Dialog extends Element{
    buttons=new Map()
    showModal(){this.open=true;this.querySelector('[autofocus]')?.focus()}
    close(){
      this.open=false
      this.dispatchEvent(new Event('close'))
    }
    remove(){prompts.splice(prompts.indexOf(this),1)}
    contains(element){return this.form?.elements.includes(element)||[...this.buttons.values()].includes(element)}
    replaceChildren(){this.innerHTML=''}
    set innerHTML(html){
      if(this.form){
        this.form.isConnected=false
        for(const field of this.form.elements)field.isConnected=false
      }
      this.html=html
      this.buttons.clear()
      this.form=html.includes('<form')?formOf(html):null
      if(this.form)this.form.insertAdjacentHTML=(_where,content)=>{this.html+=content}
    }
    querySelector(selector){
      if(selector==='form')return this.form
      if(selector===':scope > .meal-picker')return null
      if(selector==='[name=name], [name=description]')return this.form?.elements.name||this.form?.elements.description
      const attr=selector.slice(1,-1).replace(/=(.+)$/,'="$1"')
      if(!this.html?.includes(attr))return null
      if(!this.buttons.has(selector))this.buttons.set(selector,new Element())
      return this.buttons.get(selector)
    }
  }
  const dialog=new Dialog()
  const window=new EventTarget()
  const location={pathname:'/demo',search:'',hash:'#daily'}
  const history={pushState(_state,_title,url){location.hash=new URL(url,'https://example.test').hash}}
  doc.body={append(node){prompts.push(node)}}
  doc.createElement=()=>new Dialog()
  const elements={main:new Element(),header:new Element(),dialog,'#archiveWarning':new Element(),'#toast':new Element()}
  doc.querySelector=selector=>elements[selector]||
    (selector==='dialog form'?dialog.form:selector.startsWith('[data-do=')?dialog.querySelector(selector):null)
  const globals={document:doc,window,location,history,scrollTo(){},FormData:class extends FormData{
    constructor(form){
      super()
      if(!form)return
      for(const field of form.elements)if(field.name&&!field.disabled&&(field.type!=='checkbox'||field.checked))
        this.append(field.name,field.type==='checkbox'?'on':field.value)
    }
  }}
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]))
  Object.assign(globalThis,globals)
  t.after(()=>{
    for(const [key,value] of Object.entries(original)){
      if(value===undefined)delete globalThis[key]
      else globalThis[key]=value
    }
  })
  t.mock.method(globalThis,'setInterval',()=>0)
  t.mock.method(globalThis,'setTimeout',()=>0)
  const resume=mount({api:async(path,data)=>{
    requests.push({path,data})
    if(path.startsWith('state?'))return {goals:{},overview:{layout:defaultLayout,conflicts:[]},entries,chart:'',
      sync:{state:'local',sample:true,message:'Saved'}}
    if(path==='status')return {sync:{state:'local',message:'Saved'}}
    if(path==='photo')return estimate(data)
    if(path==='entry')return save?save(data):data
    assert.fail('Unexpected request '+path)
  },featureModel:()=>({model:'synthetic'}),readDraft:()=>null,photos})
  function click(dataset){
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:()=>({dataset})}})
    doc.dispatchEvent(event)
  }
  const cancel=target=>!target.dispatchEvent(new Event('cancel',{cancelable:true}))
  return {resume,dialog,doc,location,window,requests,click,cancel,prompt:()=>prompts[0],
    leavePage:()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))

test('manual form confirms Close and Escape, preserves input and restores focus',async t=>{
  const f=fixture(t)
  await f.resume()
  assert.match(f.doc.querySelector('main').innerHTML,/Add manually/)
  f.click({do:'manual'})
  const form=f.dialog.form
  const name=form.elements.name
  name.value='Fictional oats'
  name.focus()
  assert.equal(f.leavePage(),true)
  f.click({do:'close'})
  const prompt=f.prompt()
  assert.match(prompt.html,/Keep editing[\s\S]*Discard changes/)
  assert.equal(f.doc.activeElement,prompt.querySelector('[autofocus]'))
  assert.equal(f.cancel(prompt),true)
  assert.equal(f.dialog.form,form)
  assert.equal(name.value,'Fictional oats')
  assert.equal(f.doc.activeElement,name)
  assert.equal(f.cancel(f.dialog),true)
  f.prompt().querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.open,false)
  assert.equal(f.leavePage(),false)
  assert.equal(f.requests.filter(({path})=>path==='entry').length,0)
})

test('untouched, reverted and committed changes close without prompting',async t=>{
  const f=fixture(t,{entries:[saved]})
  await f.resume()
  f.click({do:'manual'})
  f.click({do:'close'})
  assert.equal(f.dialog.open,false)
  assert.equal(f.prompt(),undefined)

  f.click({edit:saved.id})
  let form=f.dialog.form
  form.elements.notes.value='Changed notes'
  form.elements.notes.value=saved.notes
  form.elements['n.kcal'].value='0.0'
  assert.equal(f.leavePage(),false)
  f.click({do:'close'})
  assert.equal(f.dialog.open,false)
  assert.equal(f.prompt(),undefined)

  f.click({edit:saved.id})
  form=f.dialog.form
  form.elements['n.kcal'].value=''
  assert.equal(f.leavePage(),true)
  await form.onsubmit({preventDefault(){}})
  assert.equal(f.requests.filter(({path})=>path==='entry').length,1)
  assert.deepEqual(f.requests.find(({path})=>path==='entry').data.nutrients,{})
  assert.equal(f.dialog.open,false)
  assert.equal(f.prompt(),undefined)
  assert.equal(f.leavePage(),false)
})

test('failed save preserves a dirty form, and forced privacy reset bypasses confirmation',async t=>{
  const f=fixture(t,{save:()=>{throw Error('Could not save this fictional meal')}})
  await f.resume()
  f.click({do:'manual'})
  const form=f.dialog.form
  form.elements.name.value='Fictional oats'
  await form.onsubmit({preventDefault(){}})
  assert.match(form.querySelector(':scope > [role=alert]').textContent,/Could not save/)
  assert.equal(f.dialog.form,form)
  assert.equal(f.leavePage(),true)
  f.click({do:'close'})
  assert.ok(f.prompt())
  f.resume.reset()
  assert.equal(f.prompt(),undefined)
  assert.equal(f.dialog.open,false)
  assert.equal(f.dialog.form,null)
  assert.equal(f.leavePage(),false)
})

test('same-document navigation can retain the editor or discard and continue',async t=>{
  const f=fixture(t,{entries:[saved]})
  await f.resume()
  f.click({edit:saved.id})
  const form=f.dialog.form
  form.elements.notes.value='Unsaved fictional notes'
  f.location.hash='#trends'
  f.window.onhashchange()
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.location.hash,'#daily')
  assert.equal(f.dialog.form,form)
  assert.equal(form.elements.notes.value,'Unsaved fictional notes')
  assert.equal(f.requests.filter(({path})=>path.startsWith('state?')).length,1)
  f.location.hash='#trends'
  f.window.onhashchange()
  f.prompt().querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.open,false)
  assert.match(f.requests.at(-1).path,/view=trends/)
  await flush()
})

test('keeping an in-flight estimate and its edited result never resubmits it',async t=>{
  const reply=Promise.withResolvers()
  const f=fixture(t,{estimate:()=>reply.promise})
  await f.resume()
  f.click({do:'photo'})
  const upload=f.dialog.form
  upload.elements.description.value='Fictional bowl of oats'
  upload.elements.description.oninput()
  const request=upload.onsubmit({preventDefault(){}})
  await upload.onsubmit({preventDefault(){}})
  f.click({do:'close'})
  assert.ok(f.prompt())
  reply.resolve({name:'Test oats',notes:'Estimated serving',nutrients:{kcal:170}})
  await request
  f.prompt().querySelector('[autofocus]').onclick()
  const form=f.dialog.form
  assert.equal(form.elements.name.value,'Test oats')
  form.elements['n.kcal'].value='185'
  f.click({do:'close'})
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.dialog.form,form)
  assert.equal(form.elements['n.kcal'].value,'185')
  assert.equal(f.requests.filter(({path})=>path==='photo').length,1)
  await form.onsubmit({preventDefault(){}})
  const saves=f.requests.filter(({path})=>path==='entry')
  assert.equal(saves.length,1)
  assert.equal(saves[0].data.nutrients.kcal,185)
  assert.equal(f.prompt(),undefined)

  f.click({do:'photo'})
  const next=f.dialog.form
  next.elements.description.value='Fictional bowl of oats'
  next.elements.description.oninput()
  await next.onsubmit({preventDefault(){}})
  assert.equal(f.requests.filter(({path})=>path==='photo').length,2)
  assert.equal(f.requests.filter(({path})=>path==='entry').length,1)
})

test('returning from follow-up preserves the entry and confirms only abandoned changes',async t=>{
  const meal={...saved,local:local().slice(0,16)+':00',source:'text',notes:'Meal description: bowl of soup'}
  const f=fixture(t,{entries:[meal]})
  await f.resume()
  f.click({edit:meal.id})
  await f.dialog.querySelector('[data-do=follow-up]').onclick()
  f.dialog.form.querySelector('#back-entry').onclick()
  assert.equal(f.prompt(),undefined)
  assert.equal(f.leavePage(),false)

  f.dialog.form.elements.notes.value='Unsaved amount correction'
  await f.dialog.querySelector('[data-do=follow-up]').onclick()
  const followUp=f.dialog.form
  followUp.elements.description.value='Also added fictional bread'
  followUp.elements.description.oninput()
  followUp.querySelector('#back-entry').onclick()
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.dialog.form,followUp)
  assert.equal(followUp.elements.description.value,'Also added fictional bread')
  followUp.querySelector('#back-entry').onclick()
  f.prompt().querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.form.elements.notes.value,'Unsaved amount correction')
  assert.equal(f.leavePage(),true)
  assert.equal(f.requests.filter(({path})=>path==='photo').length,0)

  f.dialog.querySelector('[data-do=copy]').onclick()
  assert.ok(f.prompt())
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.dialog.form.elements.notes.value,'Unsaved amount correction')
})

test('a late photo lookup retains edits the user made while it was pending',async t=>{
  const cache=Promise.withResolvers()
  const meal={...saved,source:'text',notes:'Meal description: bowl of soup'}
  const f=fixture(t,{entries:[meal],photos:()=>({get:()=>cache.promise})})
  await f.resume()
  f.click({edit:meal.id})
  const opening=f.dialog.querySelector('[data-do=follow-up]').onclick()
  f.dialog.form.elements.notes.value='\nCorrected while photos load'
  cache.resolve([])
  await opening
  f.dialog.form.querySelector('#back-entry').onclick()
  assert.equal(f.prompt(),undefined)
  assert.equal(f.dialog.form.elements.notes.value,'\nCorrected while photos load')
  assert.equal(f.leavePage(),true)
})
