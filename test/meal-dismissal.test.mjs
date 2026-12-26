import test from 'node:test'
import assert from 'node:assert/strict'
import {mount} from '../src/web/app.mjs'
import {defaultLayout} from '../src/overview.mjs'
import {local} from '../src/web/ui.mjs'
import {fakeBrowser,forceClose as browserClose} from './fake-history.mjs'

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

function fixture(t,{entries=[],estimate,save,photos,sample=false,aiEnabled=()=>true,preferences,
  goals={},undecided=[],mouse=true,saveGoals,latest,remove,restore,readDraft=()=>null,writeDraft,clearDraft,online=()=>true,suggest}={}){
  const requests=[],prompts=[]
  const doc=new EventTarget()
  class Element extends EventTarget{
    isConnected=true
    disabled=false
    dataset={}
    children=[]
    set innerHTML(html){
      this.html=html
      this.children=Array.from(html.matchAll(/<li>/g),()=>({prepend(){}}))
    }
    get innerHTML(){return this.html}
    focus(){doc.activeElement=this}
    blur(){}
    setAttribute(){}
    removeAttribute(){}
    insertAdjacentHTML(){}
    closest(selector){return ['label','details'].includes(selector)?{scrollIntoView(){},parentElement:{closest(){}},querySelector(){},insertAdjacentHTML:(_where,html)=>{this.error=html}}:null}
    append(...nodes){[this.appended]=this.added=nodes}
    replaceChildren(){}
    scrollIntoView(){}
    remove(){this.isConnected=false}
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
      if(selector==='#discard-draft'&&!html.includes('id="discard-draft"'))return null
      if(selector==='.meal-question + button')return null
      if(!parts.has(selector)){
        const part=new Element()
        part.querySelector=()=>new Element()
        part.querySelectorAll=()=>[]
        parts.set(selector,part)
      }
      return parts.get(selector)
    }
    form.querySelectorAll=selector=>selector==='input'?elements.filter(field=>field.type):selector==='input[name^="n."]'?elements.filter(field=>field.name?.startsWith('n.')):[]
    return form
  }
  class Dialog extends Element{
    buttons=new Map()
    nodeName='DIALOG'
    querySelectorAll(){return []}
    showModal(){this.open=true;browser.changed(this);this.querySelector('[autofocus]')?.focus()}
    closeSilently(){
      this.open=false
      browser.changed(this)
    }
    close(){
      this.closeSilently()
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
    get innerHTML(){return this.html}
    querySelector(selector){
      if(selector==='form.upload'||selector==='.upload')return this.html?.includes('class="upload"')?this.form:null
      if(selector==='form')return this.form
      if(selector.startsWith(':scope > .meal-picker'))
        return selector.includes(':not(#meal-log-picker)')?null:this.querySelector('#meal-log-picker')
      if(selector==='[name=name], [name=description]')return this.form?.elements.name||this.form?.elements.description
      const attr=selector.startsWith('#')?'id="'+selector.slice(1)+'"':selector.slice(1,-1).replace(/=(.+)$/,'="$1"')
      if(!this.html?.includes(attr))return null
      if(!this.buttons.has(selector)){
        const part=new Element()
        part.hidden=this.html.includes(attr+' class="meal-picker" hidden')
        part.setAttribute=(key,value)=>{part[key]=String(value)}
        if(selector==='#meal-log-picker'){
          part.closest=selector=>selector==='dialog'?this:null
          const children=new Map()
          part.querySelector=key=>{
            if(!children.has(key))children.set(key,Object.assign(new Element(),{value:'',querySelectorAll:()=>[],replaceChildren(){this.innerHTML=''},insertAdjacentHTML(_,html){this.innerHTML+=html}}))
            return children.get(key)
          }
        }
        this.buttons.set(selector,part)
      }
      return this.buttons.get(selector)
    }
  }
  const dialog=new Dialog()
  const window=new EventTarget()
  const browser=fakeBrowser(window)
  const {location,history,MutationObserver}=browser
  doc.body={append(node){prompts.push(node)}}
  doc.createElement=()=>new Dialog()
  const conflict=Object.assign(new Element(),{heading:new Element(),querySelector(){return this.heading}})
  const elements={'#personal-goal':{value:'Fictional goal'},'#options':new Element(),main:new Element(),header:new Element(),dialog,'#archiveWarning':new Element(),'#toast':new Element()}
  doc.querySelector=selector=>elements[selector]||(selector.startsWith('#conflicts')?conflict:null)||
    (selector==='#target-form'&&dialog.html?.includes('id="target-form"')?dialog.form:null)||(selector==='#retry-targets'?dialog.form?.querySelector(selector):null)||
    (selector==='dialog form'?dialog.form:selector.startsWith('[data-do=')?dialog.querySelector(selector):null)
  const globals={document:doc,window,matchMedia:()=>({matches:mouse}),location,history,MutationObserver,scrollTo(){},FormData:class extends FormData{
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
    window.onpopstate=window.onhashchange=null
    for(const [key,value] of Object.entries(original)){
      if(value===undefined)delete globalThis[key]
      else globalThis[key]=value
    }
  })
  t.mock.method(globalThis,'setInterval',()=>0)
  t.mock.method(globalThis,'setTimeout',()=>0)
  Object.defineProperty(navigator,'onLine',{get:online,configurable:true})
  t.after(()=>delete navigator.onLine)
  const resume=mount({api:async(path,data)=>{
    requests.push({path,data})
    if(path.startsWith('state?'))return {goals:{...goals},undecided:[...undecided],overview:{layout:defaultLayout,conflicts:[]},entries,chart:'',
      sync:{state:'local',sample,message:'Saved'}}
    if(path==='status')return {revision:requests.length,reportModels:[],sync:{state:'local',message:'Saved'}}
    if(path.startsWith('meal-search?'))return {entries,more:false}
    if(path==='draft-entry')return data.entry?entries.find(e=>e.id===data.entry.id):null
    if(path==='photo')return estimate(data)
    if(path==='ai-features')return {defaults:{model:'gpt-6-luna',effort:'low'},overrides:{}}
    if(path==='suggest-targets')return suggest()
    if(path==='remove')return remove(data)
    if(path==='restore')return restore(data)
    if(path==='goals')return saveGoals(data)
    if(path==='entry')return save?save(data):data
    if(path==='latest-meal')return latest(data)
    assert.fail('Unexpected request '+path)
  },asksFirst:()=>true,featureModel:()=>({model:'synthetic',effort:'low'}),readDraft,photos,aiEnabled,preferences,writeDraft,clearDraft})
  function click(dataset,{at,keyboard}={}){
    const event=new Event('click',{cancelable:true})
    const place=at?{clientX:9,clientY:9,timeStamp:at}:{}
    for(const [key,value] of Object.entries({detail:keyboard?0:1,...place}))Object.defineProperty(event,key,{value})
    Object.defineProperty(event,'target',{value:{closest:selector=>selector==='dialog'?null:{dataset}}})
    doc.dispatchEvent(event)
  }
  const cancel=target=>!target.dispatchEvent(new Event('cancel',{cancelable:true}))
  return {resume,dialog,doc,toast:elements['#toast'],location,history,browser,window,requests,click,cancel,prompt:()=>prompts[0],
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
  await flush()
  assert.equal(f.location.hash,'#daily')
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.location.hash,'#daily')
  assert.equal(f.dialog.form,form)
  assert.equal(form.elements.notes.value,'Unsaved fictional notes')
  assert.equal(f.requests.filter(({path})=>path.startsWith('state?')).length,1)
  f.location.hash='#trends'
  await flush()
  f.prompt().querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.open,false)
  await flush()
  assert.equal(f.location.hash,'#trends')
  assert.match(f.requests.at(-1).path,/view=trends/)
})

test('Back protects an edited meal, then closes it on the same page',async t=>{
  const f=fixture(t,{entries:[saved]})
  f.browser.visit('#log')
  f.browser.visit('#daily')
  await f.resume()
  f.click({edit:saved.id})
  const form=f.dialog.form
  form.elements.notes.value='Unsaved fictional notes'
  await flush()
  f.history.back()
  await flush()
  assert.ok(f.prompt())
  assert.equal(f.dialog.form,form)
  f.history.back()
  await flush()
  assert.equal(f.prompt(),undefined)
  assert.equal(f.dialog.form,form)
  assert.equal(form.elements.notes.value,'Unsaved fictional notes')
  f.history.back()
  await flush()
  f.prompt().querySelector('[data-discard]').onclick()
  await flush()
  assert.equal(f.dialog.open,false)
  assert.equal(f.location.hash,'#daily')
  f.history.back()
  await flush()
  assert.equal(f.location.hash,'#log')
})

test('Escape and Back in Log food ask before losing text or photos, and a closed file chooser changes nothing',async t=>{
  const f=fixture(t)
  await f.resume()
  const steps={text:form=>{form.elements.description.value='Fictional rice soup'},
    photo:form=>{
      const picker=form.querySelector('input[type=file]')
      picker.files=[new File(['synthetic'],'meal.jpg',{type:'image/jpeg'})]
      picker.onchange()
    }}
  const ways={Escape:()=>f.cancel(f.dialog),Back:()=>f.history.back()}
  for(const [step,fill] of Object.entries(steps))for(const [way,go] of Object.entries(ways)){
    f.click({do:'add'})
    await flush()
    const form=f.dialog.form
    fill(form)
    go()
    await flush()
    assert.ok(f.prompt(),step+' '+way)
    f.prompt().querySelector('[autofocus]').onclick()
    assert.equal(f.dialog.form,form)
    f.click({do:'close'})
    f.prompt().querySelector('[data-discard]').onclick()
    await flush()
    assert.equal(f.dialog.open,false)
  }
  f.click({do:'add'})
  const closed=new Event('cancel',{cancelable:true})
  Object.defineProperty(closed,'target',{value:f.dialog.form.querySelector('input[type=file]')})
  f.dialog.dispatchEvent(closed)
  assert.equal(closed.defaultPrevented,false)
  assert.equal(f.dialog.open,true)
  assert.equal(f.cancel(f.dialog),true)
  assert.equal(f.dialog.open,false)
  assert.equal(f.prompt(),undefined)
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
  assert.equal(f.prompt(),undefined,'The result replaces the question')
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

// Browsers ignore a page that blocks Escape twice without a click in between.
const forceClose=f=>browserClose(f.doc,f.dialog)
test('a close the browser forces puts the meal back and asks',async t=>{
  const f=fixture(t)
  await f.resume()
  f.click({do:'manual'})
  forceClose(f)
  assert.equal(f.dialog.open,false,'Nothing to lose, so it closes')
  assert.equal(f.prompt(),undefined)
  f.click({do:'manual'})
  const form=f.dialog.form
  form.elements.name.value='Fictional oats'
  form.elements.name.focus()
  forceClose(f)
  assert.equal(f.dialog.open,true)
  assert.ok(f.prompt())
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.dialog.form,form)
  assert.equal(f.doc.activeElement,form.elements.name)
  forceClose(f)
  f.prompt().querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.open,false)
})

const exits={
  'A forced close':forceClose,
  close:f=>f.click({do:'close'}),
  Escape:f=>f.cancel(f.dialog),
  Back:async f=>{f.history.back();await flush()}
}
for(const [name,exit] of Object.entries(exits))test(name+' asks before dropping suggestions that are still loading',async t=>{
  const replies=[]
  const f=fixture(t,{suggest:()=>{
    const reply=Promise.withResolvers()
    replies.push(reply)
    return reply.promise
  }})
  await f.resume()
  f.click({do:'suggest'})
  await flush()
  assert.equal(replies.length,1)
  assert.equal(f.leavePage(),true)
  await exit(f)
  assert.match(f.prompt().html,/may still cost money[\s\S]*you lose the suggestions[\s\S]*Keep waiting[\s\S]*Leave anyway/)
  assert.equal(f.dialog.open,true)
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.dialog.open,true)

  // The answer arrives behind the question and replaces it.
  await exit(f)
  assert.ok(f.prompt())
  replies[0].resolve({note:'Fictional target note',targets:[]})
  await flush()
  assert.equal(f.prompt(),undefined)
  assert.equal(f.dialog.open,true)
  assert.match(f.dialog.html,/Fictional target note/)
  f.click({do:'close'})
  await flush()
  assert.equal(f.dialog.open,false)

  // Leaving works at once, and the late answer stays out of the way.
  f.click({do:'suggest'})
  await flush()
  await exit(f)
  f.prompt().querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.open,false)
  assert.equal(f.leavePage(),false)
  replies[1].resolve({note:'Late note',targets:[]})
  await flush()
  assert.equal(f.dialog.open,false)
  assert.equal(replies.length,2)
})

test('leaving an estimate or follow-up in progress names the possible cost, and an error clears the question',async t=>{
  let reply
  const meal={...saved,local:local().slice(0,16)+':00',source:'text',notes:'Meal description: bowl of soup'}
  const f=fixture(t,{entries:[meal],estimate:()=>(reply=Promise.withResolvers()).promise})
  await f.resume()
  const send=async()=>{
    const form=f.dialog.form
    form.elements.description.value='Also added fictional bread'
    form.elements.description.oninput()
    const request=form.onsubmit({preventDefault(){}})
    await flush()
    return {form,request}
  }
  f.click({do:'photo'})
  const estimate=await send()
  f.click({do:'close'})
  assert.match(f.prompt().html,/may still cost money[\s\S]*the estimate and anything you have not saved/)
  reply.reject(Error('Fictional stop'))
  await estimate.request
  assert.equal(f.prompt(),undefined)
  assert.equal(f.dialog.form,estimate.form)
  assert.equal(estimate.form.querySelector('[role=alert]').textContent,'Fictional stop')
  // Nothing is running now, so the usual question returns.
  f.click({do:'close'})
  assert.match(f.prompt().html,/Your unsaved meal changes will be lost/)
  assert.doesNotMatch(f.prompt().html,/cost money/)
  f.prompt().querySelector('[data-discard]').onclick()

  f.click({edit:meal.id})
  await f.dialog.querySelector('[data-do=follow-up]').onclick()
  const followUp=await send()
  f.cancel(f.dialog)
  assert.match(f.prompt().html,/may still cost money[\s\S]*this follow-up\. The meal and its amounts stay/)
  f.prompt().querySelector('[data-discard]').onclick()
  assert.equal(f.dialog.form.elements.name.value,meal.name)
  reply.resolve({mode:'clarify',change:'Late question'})
  await followUp.request
  assert.equal(f.dialog.form.elements.name.value,meal.name)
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
  assert.match(f.prompt().html,/Only this follow-up will be lost\. The meal and its amounts stay\./)
  assert.doesNotMatch(f.prompt().html,/meal changes will be lost/)
  f.prompt().querySelector('[autofocus]').onclick()
  // Closing the window from here still loses the edited meal, so it says so.
  f.click({do:'close'})
  assert.match(f.prompt().html,/Your unsaved meal changes will be lost/)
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

test('a follow-up can use only the earlier photo, and says so in the request and the history',async t=>{
  const photo=new File(['synthetic'],'photo.jpg',{type:'image/jpeg'}),sent=[]
  const f=fixture(t,{entries:[{...saved,nutrients:{}}],photos:()=>({get:async()=>[photo],inspect:async()=>({meal:true,items:[]})}),
    estimate:data=>{sent.push(data);return {mode:'revise',change:'Read from the photo.',name:'Test soup',notes:'',nutrients:{kcal:240}}}})
  await f.resume()
  f.click({edit:saved.id})
  await f.dialog.querySelector('[data-do=follow-up]').onclick()
  const form=f.dialog.form,update=form.querySelector('[type=submit]'),earlier=form.elements.previousPhotos
  assert.equal(update.disabled,true)
  earlier.checked=true
  earlier.onchange()
  assert.equal(update.disabled,false)
  earlier.checked=false
  earlier.onchange()
  assert.equal(update.disabled,true)
  earlier.checked=true
  earlier.onchange()
  await form.onsubmit(new Event('submit',{cancelable:true}))
  assert.equal(sent.length,1)
  assert.match(sent[0].get('description'),/whole meal again from the earlier photos/)
  assert.equal(sent[0].getAll('photos').length,1)
  assert.equal(JSON.parse(sent[0].get('meal')).previousPhotos,1)
  assert.match(f.dialog.html,/whole meal again from the earlier photos/)
})

test('Back and Escape in a follow-up ask about it alone and return to the entry',async t=>{
  const f=fixture(t,{entries:[{...saved,source:'text'}]})
  await f.resume()
  for(const go of [()=>f.cancel(f.dialog),()=>f.history.back()])for(const typed of ['Also fictional bread','']){
    f.click({edit:saved.id})
    f.dialog.form.elements.notes.value='Unsaved correction'
    await f.dialog.querySelector('[data-do=follow-up]').onclick()
    await flush()
    const followUp=f.dialog.form
    followUp.elements.description.value=typed
    go()
    await flush()
    if(typed){
      assert.match(f.prompt().html,/Only this follow-up will be lost/)
      f.prompt().querySelector('[autofocus]').onclick()
      assert.equal(f.dialog.form,followUp)
      go()
      await flush()
      f.prompt().querySelector('[data-discard]').onclick()
    }
    assert.equal(f.prompt(),undefined)
    assert.equal(f.dialog.open,true)
    assert.equal(f.dialog.form.elements.notes.value,'Unsaved correction')
    await flush()
    // The entry itself still has unsaved work.
    go()
    await flush()
    assert.match(f.prompt().html,/Your unsaved meal changes will be lost/)
    f.prompt().querySelector('[data-discard]').onclick()
    await flush()
    assert.equal(f.dialog.open,false)
  }
})

test('a pending entry says whether its photos are kept',async t=>{
  const pending={...saved,needsEstimate:true}
  const at=new Date('2026-12-25T22:11').getTime(),photo=new File(['fictional'],'meal.jpg',{type:'image/jpeg',lastModified:at})
  let kept={meal:true,items:[]},cached=[photo]
  const f=fixture(t,{entries:[pending],photos:()=>({get:async()=>{
    if(!cached)throw Error('Photo cache unavailable.')
    return cached
  },inspect:async()=>{
    if(!kept)throw Error('Photo cache unavailable.')
    return kept
  }})})
  await f.resume()
  const note=()=>f.dialog.form.querySelector('.entry-photos').textContent
  const edit=async()=>{f.click({edit:saved.id});await flush();return note()}
  assert.equal((await edit()).replace(/\s/g,' '),'Photo kept in this browser until Saturday 10:11 PM at the latest. Choose Estimate this entry to use it.')
  for(cached of [[],null])assert.equal(await edit(),undefined)
  for(const [state,files,text] of [[{meal:true,items:[]},[photo],/^1 photo stays in this browser for up to 24 hours after you save/],
    [{meal:true,items:[]},[photo,new File(['two'],'two.jpg')],/^2 photos stay/],
    [{meal:false,items:[]},[photo],/^This photo is not kept after you save\. Estimate this entry first to use it/]]){
    kept=state
    f.click({do:'add'})
    await flush()
    const form=f.dialog.form,input=form.querySelector('input[type=file]')
    input.files=files
    input.onchange()
    await flush()
    form.querySelector('#save-pending').onclick()
    await flush()
    assert.match(note(),text)
    f.click({do:'close'})
    f.prompt()?.querySelector('[data-discard]').onclick()
    await flush()
  }
})

test('a saved meal shows its cached photos with their time limit and never writes to the cache',async t=>{
  const at=new Date('2026-12-25T09:05').getTime(),photo=name=>new File([name],name,{type:'image/jpeg',lastModified:at})
  let cached=[photo('one.jpg'),photo('two.jpg')]
  const reads=[]
  // Only reading is offered, so any attempt to store or inspect fails.
  const f=fixture(t,{entries:[saved],photos:()=>({get:async(...args)=>{reads.push(args);return cached}})})
  await f.resume()
  const open=async()=>{f.click({edit:saved.id});await flush();return f.dialog.form.querySelector('.entry-photos')}
  let note=await open()
  assert.equal(note.textContent.replace(/\s/g,' '),'2 photos kept in this browser until Saturday 9:05 AM at the latest.')
  assert.deepEqual(reads,[['meal',saved.id,saved.id]])
  assert.equal(note.appended.appended.alt,'Meal photo 2')
  assert.match(note.appended.appended.src,/^blob:/)
  assert.equal(f.leavePage(),false)
  cached=[]
  note=await open()
  assert.equal(note.textContent,undefined)
  assert.equal(note.appended,undefined)
})

test('a portion change is undone under a name that fits it',async t=>{
  const f=fixture(t,{entries:[{...saved,source:'text',nutrients:{kcal:400}}]})
  await f.resume()
  f.click({edit:saved.id})
  const panel=new EventTarget()
  panel.closest=()=>f.dialog.form
  const find=document.querySelector
  document.querySelector=selector=>selector==='.meal-guidance'?panel:find(selector)
  f.click({edit:saved.id})
  document.querySelector=find
  const button={dataset:{portion:'50'}}
  panel.onclick({target:{closest:()=>button}})
  assert.equal(f.dialog.form.elements['n.kcal'].value,'200')
  assert.match(f.dialog.innerHTML,/Whole meal adjusted to 50%[^]*Undo this change/)
  assert.doesNotMatch(f.dialog.innerHTML,/Undo follow-up/)
  f.dialog.querySelector('[data-do=undo-update]').onclick()
  assert.equal(f.dialog.form.elements['n.kcal'].value,'400')
})

test('Enter manually on a phone moves focus to the form, not the keyboard or Close',async t=>{
  const f=fixture(t,{mouse:false})
  await f.resume()
  f.click({do:'add'})
  f.click({do:'manual'})
  assert.equal(document.activeElement,f.dialog.form)
  assert.match(f.dialog.innerHTML,/<form class="meal-editor" tabindex="-1" aria-label="Meal details"/)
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

test('the sharing reminder and both meal tools follow Estimate nutrients without submitting',async t=>{
  const f=fixture(t)
  await f.resume()
  f.click({do:'add'})
  assert.doesNotMatch(f.dialog.innerHTML,/References and leftovers|<details class="estimate-extras"/)
  const actions=f.dialog.innerHTML.split('Estimate nutrients</button>')[1].split('Save text draft')[0]
  assert.match(actions.split('<div class="estimate-extras">')[0],
    /AI sees text and photos\. It can be wrong\. <span>API credits or quota may apply\./)
  const extras=actions.match(/<div class="estimate-extras">([\s\S]*?)<\/div>/)[1]
  assert.deepEqual([...extras.matchAll(/<button type="button" class="outline ([^"]+)"/g)].map(m=>m[1]),
    ['reference-open','meal-leftovers'])
  assert.match(extras,/Leftovers<\/button>/)
  assert.equal(f.requests.some(({path})=>path.startsWith('meal-search?')),false)

  const composer=f.dialog.form
  assert.match(composer.querySelector('.reference-open').innerHTML,/References/)
  assert.equal(composer.querySelector('.meal-references').hidden,true)
  let opened=0
  composer.elements.after.click=()=>opened++
  composer.querySelector('.meal-leftovers').onclick()
  assert.equal(opened,1)
  assert.equal(f.requests.some(({path})=>path==='photo'),false)
  composer.elements.after.files=[new File(['sample'],'left.jpg',{type:'image/jpeg'})]
  composer.elements.after.onchange()
  assert.match(composer.querySelector('[role=alert]').textContent,/before photo/)
  assert.equal(composer.querySelector('[type=submit]').disabled,true)
  assert.equal(f.requests.some(({path})=>path==='photo'),false)
})

test('log food starts with the AI composer and keeps a local Log again shortcut',async t=>{
  const f=fixture(t,{entries:[saved]})
  await f.resume()
  f.click({do:'add'})
  assert.match(f.dialog.innerHTML,/Log food[\s\S]*Log again[\s\S]*Enter manually[\s\S]*Describe your meal/)
  assert.equal(f.requests.some(({path})=>path.startsWith('meal-search?')),false)
  const composer=f.dialog.form
  composer.elements.description.value='Fictional cereal'
  composer.elements.description.oninput()
  const picker=f.dialog.querySelector('#meal-log-picker')
  const toggle=f.dialog.querySelector('#meal-reuse')
  assert.equal(picker.hidden,true)
  toggle.onclick()
  await flush()
  assert.equal(toggle['aria-expanded'],'true')
  assert.equal(picker.hidden,false)
  assert.equal(picker.querySelector('.pick-status').textContent,'Recent meals')
  toggle.onclick()
  assert.equal(picker.hidden,true)
  toggle.onclick()
  assert.equal(f.requests.filter(({path})=>path.startsWith('meal-search?')).length,1)
  assert.equal(composer.elements.description.value,'Fictional cereal')

  assert.equal(f.requests.some(({path})=>path==='photo'),false)
})

test('Enter manually keeps the described meal, its photo and an unrelated saved draft',async t=>{
  const cache={inspect:async()=>({meal:false,items:[]}),put:async()=>false}
  const f=fixture(t,{photos:()=>cache,readDraft:()=>({text:'Fictional pizza',id:'other'})})
  await f.resume()
  const describe=text=>{
    f.click({do:'add'})
    f.dialog.form.elements.description.value=text
    f.dialog.form.elements.description.oninput()
  }
  describe('Tomato soup')
  f.click({do:'manual'})
  assert.equal(f.prompt(),undefined)
  assert.equal(f.dialog.form.elements.name.value,'Tomato soup')
  assert.equal(f.dialog.form.elements.notes.value,'')
  // The words are not saved yet, so leaving still asks.
  assert.equal(f.leavePage(),true)
  await f.dialog.form.onsubmit({preventDefault(){}})
  const [{data}]=f.requests.filter(({path})=>path==='entry')
  assert.deepEqual([data.name,data.source,data.needsEstimate,data.draft],['Tomato soup','manual',false,null])

  describe('Rice with tofu. Half a bowl')
  const picker=f.dialog.form.querySelector('input[type=file]')
  picker.files=[new File(['synthetic'],'rice.jpg',{type:'image/jpeg'})]
  picker.onchange()
  f.click({do:'manual'})
  await flush()
  assert.equal(f.dialog.form.elements.name.value,'Rice with tofu')
  assert.equal(f.dialog.form.elements.notes.value,'Rice with tofu. Half a bowl')
  assert.match(f.dialog.form.querySelector('.entry-photos').textContent,/not kept after you save/)
  f.dialog.querySelector('[data-do=estimate-entry]').onclick()
  await flush()
  assert.equal(f.dialog.form.elements.description.value,'Rice with tofu. Half a bowl')
  assert.match(f.dialog.form.querySelector('.photo-count').textContent,/1 of 8/)
})

test('a second text draft never replaces the first and the message names the way to keep both',async t=>{
  const first={text:'Fictional pizza',id:'first',revision:'one'},writes=[]
  const f=fixture(t,{readDraft:()=>first,writeDraft:async(...args)=>{
    writes.push(args)
    throw Object.assign(Error('Journal changed.'),{status:409})
  }})
  await f.resume()
  f.click({do:'add'})
  const form=f.dialog.form,pending=form.querySelector('#save-pending')
  form.elements.description.value='Tomato soup'
  form.elements.description.oninput()
  assert.equal(pending.hidden,true)
  await form.querySelector('#save-draft').onclick()
  assert.match(form.querySelector('[role=alert]').textContent,/not changed.*Review pending entry, then Save as pending/)
  assert.equal(pending.hidden,false)
  assert.equal(form.elements.description.value,'Tomato soup')
  await form.querySelector('#save-draft').onclick()
  assert.deepEqual(writes.map(([,,previous])=>previous),[null,null])
  pending.onclick()
  await f.dialog.form.onsubmit({preventDefault(){}})
  const [{data}]=f.requests.filter(({path})=>path==='entry')
  assert.deepEqual([data.name,data.needsEstimate,data.draft],['Tomato soup',true,null])
})

test('AI settings and offline reconnect leave the composer mounted and never start a request',async t=>{
  let connected=false, online=true
  const opened=[]
  const f=fixture(t,{aiEnabled:()=>connected,online:()=>online,preferences:section=>opened.push(section)})
  await f.resume()
  f.click({do:'add'})
  const form=f.dialog.form
  const submit=form.querySelector('[type=submit]')
  const message=form.querySelector('.estimate-availability p')
  assert.match(message.textContent,/Set up AI/)
  assert.equal(submit.hidden,true)
  form.elements.description.value='Fictional apple'
  form.elements.description.oninput()
  await form.onsubmit({preventDefault(){}})
  form.querySelector('#connect-meal').onclick()
  assert.deepEqual(opened,['aiSettings'])

  connected=true
  f.doc.querySelector('#options').dispatchEvent(new Event('close'))
  assert.equal(f.doc.activeElement,form.elements.description)
  assert.equal(submit.hidden,false)
  assert.equal(submit.disabled,false)
  online=false
  f.window.dispatchEvent(new Event('offline'))
  assert.match(message.textContent,/offline/)
  assert.equal(submit.hidden,true)
  assert.equal(form.querySelector('#connect-meal').hidden,true)
  await form.onsubmit({preventDefault(){}})
  online=true
  f.window.dispatchEvent(new Event('online'))
  assert.equal(submit.hidden,false)
  assert.equal(f.dialog.form,form)
  assert.equal(form.elements.description.value,'Fictional apple')
  assert.equal(f.requests.some(({path})=>path==='photo'),false)
})

test('the sample can review and save a photo-only pending entry without AI',async t=>{
  const f=fixture(t,{sample:true})
  await f.resume()
  f.click({do:'add'})
  const composer=f.dialog.form
  const pending=composer.querySelector('#save-pending')
  assert.match(composer.querySelector('.estimate-availability p').textContent,/sample/)
  assert.equal(composer.querySelector('[type=submit]').hidden,true)
  assert.equal(composer.querySelector('#connect-meal').hidden,true)
  assert.equal(pending.disabled,true)
  assert.equal(composer.querySelector('#leftover-hint').hidden,true)

  const input=composer.querySelector('input[type=file]')
  input.files=[new File(['fictional bytes'],'sample.jpg',{type:'image/jpeg'})]
  input.onchange()
  assert.equal(composer.querySelector('#leftover-hint').hidden,false)
  assert.equal(pending.disabled,false)
  pending.onclick()
  assert.match(f.dialog.innerHTML,/Review pending entry/)
  assert.equal((f.dialog.innerHTML.match(/Save as pending/g)||[]).length,1)
  assert.equal(f.dialog.form.elements.name.value,'Meal photo')
  await f.dialog.form.onsubmit({preventDefault(){}})
  const saves=f.requests.filter(({path})=>path==='entry')
  assert.equal(saves.length,1)
  assert.equal(saves[0].data.needsEstimate,true)
  assert.equal(f.requests.some(({path})=>path==='photo'),false)
})

test('saving a text draft allows close and resume without an AI request',async t=>{
  let draft
  const f=fixture(t,{aiEnabled:()=>false,readDraft:()=>draft,
    writeDraft:(text,time)=>draft={text,time,revision:'synthetic'},
    clearDraft:()=>{draft=null}})
  await f.resume()
  f.click({do:'add'})
  const form=f.dialog.form
  form.elements.description.value='Fictional oatmeal'
  form.elements.description.oninput()
  await form.querySelector('#save-draft').onclick()
  assert.match(form.querySelector('.photo-count').textContent,/Text draft saved/)
  assert.equal(f.leavePage(),false)
  f.click({do:'close'})
  f.click({do:'add'})
  assert.match(f.dialog.innerHTML,/Resume meal draft/)
  f.click({do:'resume-draft'})
  await flush()
  assert.equal(f.dialog.form.elements.description.value,'Fictional oatmeal')
  await f.dialog.form.querySelector('#discard-draft').onclick()
  assert.equal(draft,null)
  assert.equal(f.dialog.form.elements.description.value,'Fictional oatmeal')
  assert.equal(f.leavePage(),true)
  assert.equal(f.requests.some(({path})=>path==='photo'),false)
})

test('failed estimate keeps text and only sends again after Retry estimate',async t=>{
  let attempts=0
  const f=fixture(t,{estimate:()=>{
    if(!attempts++)throw Error('Test provider did not respond')
    return {name:'Fictional rice',notes:'Estimated serving',nutrients:{kcal:125,protein:0,carbs:28}}
  }})
  await f.resume()
  f.click({do:'add'})
  const form=f.dialog.form
  form.elements.description.value='Half a bowl of fictional rice'
  form.elements.description.oninput()
  await form.onsubmit({preventDefault(){}})
  assert.match(form.querySelector('[role=alert]').textContent,/did not respond/)
  assert.equal(form.querySelector('[type=submit]').textContent,'Retry estimate')
  assert.equal(form.querySelector('#save-pending').hidden,false)
  f.window.dispatchEvent(new Event('online'))
  assert.match(form.querySelector('[role=alert]').textContent,/did not respond/)
  assert.equal(attempts,1)

  await form.onsubmit({preventDefault(){}})
  const requests=f.requests.filter(({path})=>path==='photo')
  assert.equal(requests.length,2)
  assert.equal(requests[0].data.get('description'),requests[1].data.get('description'))
  assert.match(f.dialog.innerHTML,/Review text estimate/)
  assert.match(f.dialog.innerHTML,/data-macro="protein">0 g/)
  assert.match(f.dialog.innerHTML,/data-macro="fat">—/)
  assert.equal(f.requests.some(({path})=>path==='entry'),false)
})

test('a meal amount that cannot be read stops saving and closing instead of disappearing',async t=>{
  const f=fixture(t)
  await f.resume()
  f.click({do:'manual'})
  const form=f.dialog.form,fat=form.elements['n.fat']
  form.elements.name.value='Fictional oats'
  fat.value='5–10'
  await form.onsubmit({preventDefault(){}})
  assert.match(fat.error,/Enter one number for Fat/)
  assert.equal(f.doc.activeElement,fat)
  fat.value='10000001'
  await form.onsubmit({preventDefault(){}})
  assert.match(fat.error,/Fat can be up to 10,000,000 g/)
  assert.equal(f.requests.filter(({path})=>path==='entry').length,0)

  form.elements.name.value=''
  fat.value='5–10'
  f.click({do:'close'})
  assert.ok(f.prompt())
  f.prompt().querySelector('[autofocus]').onclick()
  form.elements.name.value='Fictional oats'
  fat.value='5'
  await form.onsubmit({preventDefault(){}})
  assert.deepEqual(f.requests.find(({path})=>path==='entry').data.nutrients,{fat:5})
})

test('daily targets keep unreadable text, save good values and ask before discarding',async t=>{
  const goals={fiber:30}
  const f=fixture(t,{goals,saveGoals:({changes})=>({goals:Object.assign(goals,changes)})})
  f.location.hash='#goal'
  await f.resume()
  assert.match(f.doc.querySelector('main').innerHTML,/an amount, a range or a limit for each nutrient.*for past days too/)
  f.click({do:'goals'})
  // Backups & export holds the only downloads.
  assert.doesNotMatch(f.dialog.innerHTML,/Download|Export/)
  assert.match(f.dialog.html,/Enter one amount, or a range such as 90–120\. Limits take one amount.*Changes also apply to past days/s)
  const form=f.dialog.form,{elements}=form
  elements['n.fiber'].value='10–5'
  form.onchange({target:elements['n.fiber']})
  assert.match(elements['n.fiber'].error,/lower amount first/)
  const status=form.querySelector('[role=status]')
  assert.equal(status.textContent,'Marked amounts are not saved.')
  elements['n.protein'].value='80 to 100'
  form.onchange({target:elements['n.protein']})
  await flush()
  await flush()
  assert.deepEqual(goals,{fiber:30,protein:[80,100]})
  assert.equal(status.textContent,'Marked amounts are not saved.')
  assert.equal(elements['n.fiber'].value,'10–5')
  f.click({do:'close'})
  assert.match(f.prompt().html,/keeps the target you had before/)
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.doc.activeElement,elements['n.fiber'])
  assert.equal(f.dialog.open,true)
  elements['n.fiber'].value='31'
  form.onchange({target:elements['n.fiber']})
  await flush()
  await flush()
  assert.equal(status.textContent,'Saved')
  f.click({do:'close'})
  assert.equal(f.dialog.open,false)
  assert.deepEqual(goals,{fiber:31,protein:[80,100]})
})

test('closing the targets window says they are saved and offers to restore the earlier ones',async t=>{
  const goals={fiber:30}
  let refuse=false
  const f=fixture(t,{goals,saveGoals:async({changes,expected})=>{
    if(refuse)throw Object.assign(Error('Journal changed. Refresh and try again.'),{status:409})
    for(const [key,value] of Object.entries(expected))assert.deepEqual(goals[key]??null,value)
    return {goals:Object.assign(goals,changes)}
  }})
  await f.resume()
  const edit=async values=>{
    f.click({do:'goals'})
    const {form}=f.dialog
    form.elements['n.fiber'].focus()
    for(const [key,value] of Object.entries(values)){
      form.elements['n.'+key].value=value
      form.onchange({target:form.elements['n.'+key]})
    }
    return form
  }
  await edit({})
  f.click({do:'close'})
  assert.equal(f.toast.textContent,undefined)
  // Changed back before closing.
  await edit({fiber:'31'})
  await flush()
  await edit({fiber:'30'})
  await flush()
  f.click({do:'close'})
  assert.equal(f.toast.textContent,undefined)
  // Closing before the save has finished.
  await edit({fiber:'15-20',protein:'90'})
  f.click({do:'close'})
  assert.equal(f.toast.textContent,undefined)
  await flush()
  await flush()
  assert.deepEqual(goals,{fiber:[15,20],protein:90})
  assert.equal(f.toast.textContent,'Targets saved, also for past days.')
  f.toast.appended.onclick()
  await flush()
  assert.deepEqual(goals,{fiber:30,protein:null})
  assert.equal(f.toast.textContent,'Earlier targets restored.')
  // Another device changed them since. Nothing is replaced.
  await edit({fiber:'25'})
  await flush()
  f.click({do:'close'})
  refuse=true
  f.toast.appended.onclick()
  await flush()
  assert.match(f.toast.textContent,/Journal changed/)
  assert.equal(goals.fiber,25)
})

test('a deleted meal can be undone from the message, including its cached photos',async t=>{
  const steps=[],photo=new File(['synthetic'],'photo.jpg')
  const photos=()=>({get:async()=>[photo],remove:async()=>steps.push('clear photos'),
    put:async(kind,owner,id,files)=>{steps.push(['keep photos',kind,id,files]);return true}})
  const f=fixture(t,{entries:[saved],photos,remove:async()=>({ok:true,deleted:'removal'}),
    restore:async data=>{steps.push(data);return {ok:true}}})
  await f.resume()
  f.click({edit:saved.id})
  const button=f.dialog.querySelector('[data-do=remove]')
  await button.onclick({currentTarget:button})
  assert.equal(button.textContent,'Delete entry?')
  assert.equal(f.requests.some(({path})=>path==='remove'),false)
  await button.onclick({currentTarget:button})
  await flush()
  assert.equal(f.toast.textContent,'Entry deleted')
  assert.deepEqual(steps,['clear photos'])
  const undo=f.toast.appended
  assert.equal(undo.textContent,'Undo')
  undo.onclick()
  await flush()
  assert.deepEqual(steps.slice(1),[{id:saved.id,version:1,deleted:'removal'},['keep photos','meal',saved.id,[photo]]])
  assert.equal(f.toast.textContent,'Entry restored')
})

test('Undo waits for the next message or its close button, and a double tap leaves the page alone',async t=>{
  let restored=0
  const f=fixture(t,{entries:[saved],photos:()=>({get:async()=>[],remove:async()=>{}}),
    remove:async()=>({deleted:'removal'}),restore:async()=>{restored++}})
  await f.resume()
  const timers=t.mock.method(globalThis,'setTimeout',()=>0).mock
  const remove=async()=>{
    f.click({edit:saved.id})
    const button=f.dialog.querySelector('[data-do=remove]')
    await button.onclick({currentTarget:button})
    await button.onclick({currentTarget:button})
    await flush()
    assert.equal(f.toast.textContent,'Entry deleted')
  }
  await remove()
  assert.equal(timers.callCount(),0)
  const [,close]=f.toast.added
  assert.equal(close.ariaLabel,'Close message')
  close.onclick()
  assert.equal(f.toast.textContent,'')
  await remove()
  f.click({},{at:5000})
  f.toast.appended.onclick()
  f.click({edit:saved.id},{at:5200})
  assert.equal(f.dialog.open,false)
  await flush()
  assert.equal(restored,1)
  assert.equal(f.toast.textContent,'Entry restored')
  f.click({edit:saved.id},{at:6000})
  assert.equal(f.dialog.open,true)
})

test('Enter manually with the keyboard puts the cursor in Food on any device, also with described text',async t=>{
  const f=fixture(t,{mouse:false})
  await f.resume()
  for(const text of ['','Fictional oats']){
    f.click({do:'add'})
    f.dialog.form.elements.description.value=text
    f.click({do:'manual'},{keyboard:true})
    const {name}=f.dialog.form.elements
    assert.equal(name.value,text)
    assert.equal(f.doc.activeElement,name)
    f.click({do:'close'})
    f.prompt()?.querySelector('[data-discard]').onclick()
  }
})

test('manual entry starts in Food with a mouse and leaves a phone keyboard closed',async t=>{
  for(const mouse of [true,false])await t.test(mouse?'mouse':'touch',async t=>{
    const f=fixture(t,{entries:[saved],mouse})
    await f.resume()
    f.click({do:'manual'})
    assert.equal(f.doc.activeElement===f.dialog.form.elements.name,mouse)
    f.click({do:'close'})
    assert.equal(f.dialog.open,false)
    f.click({edit:saved.id})
    assert.notEqual(f.doc.activeElement,f.dialog.form.elements.name)
  })
})

test('a meal changed in another tab shows that version, keeps the typed text and can then be saved',async t=>{
  const changed={...saved,version:2,name:'Soup from the other tab',nutrients:{kcal:90}}
  let current=changed
  const f=fixture(t,{entries:[saved],latest:()=>({version:current?2:3,meal:current}),
    save:data=>{
      if(data.version===1||!current&&data.version!==3)throw Object.assign(Error('Journal changed.'),{status:409})
      return data
    }})
  await f.resume()
  const open=async()=>{
    f.click({edit:saved.id})
    const form=f.dialog.form,alert=form.querySelector(':scope > [role=alert]')
    alert.insertAdjacentHTML=(_where,html)=>{alert.view=html}
    form.elements.notes.value='Typed here'
    await form.onsubmit({preventDefault(){}})
    assert.match(alert.textContent,/What you typed is still here/)
    assert.equal(form.elements.notes.value,'Typed here')
    return {form,alert}
  }
  let {form,alert}=await open()
  assert.match(alert.view,/Food, saved: Soup from the other tab/)
  assert.match(alert.view,/notes, saved: Made at home/)
  assert.doesNotMatch(alert.view,/Time, saved/)
  assert.match(alert.view,/90 → 0 kcal/)
  // Opening the saved version drops the typed text, so it asks first.
  form.querySelector('[data-latest]').onclick()
  assert.ok(f.prompt())
  f.prompt().querySelector('[autofocus]').onclick()
  assert.equal(f.dialog.form,form)
  await form.onsubmit({preventDefault(){}})
  assert.equal(f.dialog.open,false)
  const sent=f.requests.findLast(({path})=>path==='entry').data
  assert.deepEqual([sent.version,sent.notes],[2,'Typed here'])

  current=undefined
  ;({form,alert}=await open())
  assert.match(alert.view,/This meal was deleted/)
  await form.onsubmit({preventDefault(){}})
  assert.equal(f.dialog.open,false)
})

test('deleting a meal with unsaved edits asks once and never talks about discarding',async t=>{
  const f=fixture(t,{entries:[saved],remove:async()=>({ok:true,deleted:'removal'})})
  await f.resume()
  f.click({edit:saved.id})
  f.dialog.form.elements.notes.value='Unsaved fictional notes'
  const button=f.dialog.querySelector('[data-do=remove]')
  await button.onclick({currentTarget:button})
  assert.equal(button.textContent,'Delete entry?')
  await button.onclick({currentTarget:button})
  await flush()
  assert.equal(f.prompt(),undefined)
  assert.equal(f.dialog.open,false)
  assert.equal(f.toast.textContent,'Entry deleted')
})

test('a blank manual form shows calories, offers no follow-up and keeps the exact logging time',async t=>{
  const f=fixture(t,{entries:[saved]})
  await f.resume()
  f.click({do:'manual'})
  const {html,form}=f.dialog
  assert.match(html,/<details open><summary>Nutrients/)
  assert.doesNotMatch(html,/Follow up|class="meal-actions"/)
  assert.match(form.elements.local.value,/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
  form.elements.name.value='Fictional oats'
  await form.onsubmit({preventDefault(){}})
  assert.match(f.requests.find(({path})=>path==='entry').data.local,/T\d\d:\d\d:\d\d$/)
  f.click({edit:saved.id})
  assert.match(f.dialog.html,/data-do="follow-up"/)
  const edited=f.dialog.form
  edited.elements.notes.value='New note'
  await edited.onsubmit({preventDefault(){}})
  assert.equal(f.requests.findLast(({path})=>path==='entry').data.local,saved.local)
})

test('an unlikely amount is saved only after a second, deliberate save',async t=>{
  const f=fixture(t)
  await f.resume()
  f.click({do:'manual'})
  const form=f.dialog.form,submit=form.querySelector('[type=submit]'),alert=form.querySelector(':scope > [role=alert]')
  const save=()=>form.onsubmit({preventDefault(){}}),entries=()=>f.requests.filter(({path})=>path==='entry')
  form.elements.name.value='Fictional feast'
  form.elements['n.kcal'].value='20001'
  await save()
  assert.match(alert.textContent,/Is this right\?/)
  assert.equal(submit.textContent,'Save anyway')
  assert.equal(entries().length,0)
  // Editing withdraws the question. A different slip asks again.
  form.elements['n.kcal'].value='30001'
  const event=new Event('input')
  Object.defineProperty(event,'target',{value:form.elements['n.kcal']})
  form.dispatchEvent(event)
  assert.equal(submit.textContent,'Save entry')
  assert.equal(alert.textContent,'')
  await save()
  assert.equal(entries().length,0)
  await save()
  assert.equal(entries()[0].data.nutrients.kcal,30001)
  assert.equal(f.dialog.open,false)
})

test('a file that is not a photo is refused when chosen, and an unreadable photo is named',async t=>{
  const f=fixture(t,{estimate:()=>assert.fail('No request expected')})
  await f.resume()
  f.click({do:'add'})
  const form=f.dialog.form,picker=form.querySelector('input[type=file]'),alert=form.querySelector('[role=alert]')
  picker.files=[new File(['words'],'notes.txt',{type:'text/plain'})]
  picker.onchange()
  assert.match(alert.textContent,/“notes\.txt” is not a photo/)
  assert.equal(form.querySelector('ul').children.length,0)
  t.after(()=>{delete globalThis.createImageBitmap})
  globalThis.createImageBitmap=async()=>{throw new DOMException('decode','InvalidStateError')}
  picker.files=[new File(['words'],'renamed.jpg',{type:'image/jpeg'})]
  picker.onchange()
  await form.onsubmit({preventDefault(){}})
  assert.match(alert.textContent,/Could not open “renamed\.jpg”/)
})
test('targets typed while two versions wait are kept, lead to the choice and save on top of the chosen version',async t=>{
  const goals={},undecided=['goals'],saved=[]
  const f=fixture(t,{goals,undecided,saveGoals({changes,expected}){
    if(undecided.length)throw Object.assign(Error('Two versions are waiting'),{status:409})
    for(const [key,value] of Object.entries(expected))assert.equal(goals[key]??null,value)
    saved.push(changes)
    return {goals:Object.assign(goals,changes)}
  }})
  await f.resume()
  f.click({do:'goals'})
  assert.match(f.dialog.html,/daily targets were saved differently on two devices/)
  const type=(key,value)=>{
    const input=f.dialog.form.elements['n.'+key]
    input.value=value
    f.dialog.form.onfocusin({target:input})
    f.dialog.form.onchange({target:input})
    return input
  }
  const protein=type('protein','82')
  await flush()
  assert.equal(f.requests.filter(({path})=>path==='goals').length,0)
  assert.equal(protein.value,'82')
  assert.match(f.dialog.form.querySelector('[role=alert]').textContent,/Choose which version.*Your amount is kept/)
  assert.equal(f.resume.pendingTargets(),true)

  const retry=f.doc.querySelector('#retry-targets'),heading=f.doc.querySelector('#conflicts').heading
  assert.equal(retry.textContent,'Choose a version')
  retry.onclick()
  assert.equal(f.dialog.open,false)
  assert.equal(f.doc.activeElement,heading)
  // Nothing opens before the choice.
  f.resume.chosen('goals')
  assert.equal(f.dialog.open,false)

  undecided.pop()
  Object.assign(goals,{kcal:2200,protein:60})
  await f.resume()
  f.resume.chosen('goals')
  assert.equal(f.dialog.open,true)
  assert.equal(f.dialog.form.elements['n.protein'].value,'82')
  await flush()
  assert.deepEqual([saved,goals],[[{protein:82}],{kcal:2200,protein:82}])
  assert.equal(f.resume.pendingTargets(),false)
})

test('a conflict that arrives while typing keeps the amount, and another tab changing the target still shows its value',async t=>{
  const goals={protein:60},undecided=[]
  let arrive=()=>undecided.push('goals')
  const f=fixture(t,{goals,undecided,async saveGoals(){
    arrive()
    throw Object.assign(Error('Journal changed.'),{status:409})
  }})
  await f.resume()
  f.click({do:'goals'})
  const type=()=>{
    const input=f.dialog.form.elements['n.protein']
    input.value='82'
    f.dialog.form.onfocusin({target:input})
    f.dialog.form.onchange({target:input})
  }
  type()
  await flush()
  await flush()
  assert.equal(f.dialog.form.elements['n.protein'].value,'82')
  assert.equal(f.resume.pendingTargets(),true)

  undecided.pop()
  arrive=()=>{goals.protein=95}
  await f.resume()
  f.doc.querySelector('#retry-targets').onclick()
  await flush()
  await flush()
  assert.equal(f.resume.pendingTargets(),false)
  assert.match(f.dialog.form.querySelector('[role=alert]').textContent,/Could not save targets/)
})
