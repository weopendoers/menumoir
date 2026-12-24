import test from 'node:test'
import assert from 'node:assert/strict'
import {reloadReason,trackRequests} from '../src/reload-guard.mjs'
import {chatView} from '../src/chat.mjs'
import {bundle} from '../build.mjs'
import {derive} from '../src/core.mjs'

function page(){
  const fields=[],dialogs=[],ids={offlineSettings:{hidden:false}}
  return {fields,dialogs,ids,getElementById:id=>ids[id],
    querySelectorAll:selector=>selector==='dialog[open]'?dialogs:fields}
}
const modal=id=>({id,querySelector(){return null}})

test('the installed app supplies the same live blocker to update controls on both entry routes',()=>{
  const site=bundle('')
  for(const name of ['index.html','vip/index.html'])assert.match(site[name],/app\.mjs/)
  assert.match(site['app.mjs'],/setupInstall\(value=>settings.status\('offlineSettings',value\),reloadBlocker,updatePrivacy\.required,updateAccess\)/)
  assert.match(site['install.mjs'],/setupUpdates\(report,\(\)=>show\(\),reloadBlocker,manualRequired,updateAccess\)/)
  assert.match(site['sw.js'],/reload-guard\.mjs/)
})

test('login and update settings are safe, but a new draft, secret or protection step blocks the final check',()=>{
  const doc=page(),check=()=>reloadReason(doc,{})
  doc.dialogs.push(modal('install'))
  const secret={value:'',closest:()=>null}
  doc.fields.push(secret)
  assert.equal(check(),'')
  secret.value='Fictional secret'
  assert.match(check(),/clear/)
  assert(!check().includes(secret.value))
  secret.value=''
  doc.dialogs[0]=modal('options')
  assert.equal(check(),'')
  doc.ids.offlineSettings.hidden=true
  assert.match(check(),/dialog/)
  doc.ids.offlineSettings.hidden=false
  doc.ids['goal-note']={elements:{note:{value:'Saved\ntext'}},dataset:{saved:'Saved\r\ntext'}}
  assert.equal(check(),'')
  doc.ids['goal-note'].elements.note.value=''
  assert.match(check(),/Goal/)
  doc.ids['goal-note'].dataset.saved=''
  for(const id of ['protect','restore','devicePanel','screenLock','autoNotice','invitations','']){
    doc.dialogs.push(modal(id))
    assert(check(),id)
    doc.dialogs.pop()
  }
  doc.dialogs.push({querySelector:s=>s==='.photo-list li'})
  assert.match(check(),/photos/)
  doc.dialogs.pop()
  doc.fields.push({value:'previous-file',closest:()=>true})
  assert.equal(check(),'')
  doc.hidden=true
  assert.match(check(),/Return/)
})

test('active work blocks reload without treating durable drafts or offline sync backlogs as active work',()=>{
  const doc=page()
  for(const flag of ['busy','writing','syncing','ai','transfer','targets']){
    assert(reloadReason(doc,{[flag]:true}),flag)
    assert.equal(reloadReason(doc,{[flag]:false}),'')
  }
  assert.equal(reloadReason(doc,{chat:undefined}),'')
})

test('overlapping manual requests block until both settle, even if their original dialog closed',async()=>{
  const a=Promise.withResolvers(),b=Promise.withResolvers()
  const work=trackRequests(path=>path==='photo'?a.promise:path==='health-reports'?b.promise:Promise.reject(Error('Canceled')))
  const archive=work.request('health-reports?kind=daily')
  assert(!work.running())
  await assert.rejects(archive,/Canceled/)
  const meal=work.request('photo',{}),report=work.request('health-reports',{})
  assert(work.running())
  a.resolve('saved')
  assert.equal(await meal,'saved')
  assert(work.running())
  b.reject(Error('Review usage'))
  await assert.rejects(report,/Review usage/)
  assert(!work.running())
  const targets=work.request('suggest-targets',{})
  assert(work.running())
  await assert.rejects(targets,/Canceled/)
  assert(!work.running())
})

// The view keeps the composer even when its root leaves the page.
function element(){
  const nodes=new Map()
  return {ownerDocument:{defaultView:{}},dataset:{},classList:{toggle(){}},options:[],value:'',childNodes:[],
    setAttribute(){},addEventListener(){},close(){},remove(){},querySelectorAll(){return []},
    get parentElement(){return this},
    querySelector(name){
      if(!nodes.has(name))nodes.set(name,element())
      return nodes.get(name)
    },
    replaceChildren(){this.options=[]},append(option){this.options.push(option)}
  }
}
test('detached Chat protects drafts, conversions, attachments, live replies, temporary turns and failed saves',async t=>{
  const keys=await derive('Fictional journal')
  let root,stored,fail=false
  const db={close(){},transaction(){
    const tx={objectStore:()=>({get(){
      const request={result:stored}
      queueMicrotask(()=>{request.onsuccess();tx.oncomplete()})
      return request
    },put(value){stored=value}})}
    if(fail)throw Error('Cannot save')
    return tx
  }}
  const env={document:{createElement:element},indexedDB:{open(){
    const request={result:db}
    queueMicrotask(()=>request.onsuccess())
    return request
  }},FileReader:class{readAsDataURL(){this.result='data:image/jpeg;base64,AA==';this.onload()}},
  confirm:()=>true}
  for(const [name,value] of Object.entries(env)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>{if(previous)Object.defineProperty(globalThis,name,previous);else delete globalThis[name]})
  }
  const online=Object.getOwnPropertyDescriptor(navigator,'onLine')
  Object.defineProperty(navigator,'onLine',{configurable:true,value:true})
  t.after(()=>{if(online)Object.defineProperty(navigator,'onLine',online);else delete navigator.onLine})
  const client={chat:async(_,options)=>options.append('Example reply')}
  const view=chatView({profile:()=>({slot:'sample',keys,cache:{}}),read:()=>({values:{},entries:[]}),check(){},
    provider:()=>({names:{mock:'Mock'},model:'mock',effort:'low',clientFor:()=>client})})
  const check=()=>reloadReason(page(),{chat:view.reloadState()})
  assert.equal(check(),'')
  view.show({contains:()=>false,replaceChildren:node=>{root=node}},async f=>f)
  await view.privacy()
  assert.equal(check(),'')
  const find=s=>root.querySelector(s)
  const text=find('textarea')
  text.value='Example draft'
  assert.match(check(),/draft/)
  assert(!JSON.stringify(view.reloadState()).includes(text.value))
  text.value=''
  const picker=find('[multiple]')
  picker.files=[{type:'image/jpeg',size:12}]
  picker.onchange()
  assert.match(check(),/Wait/)
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(check(),/photos/)
  find('.chat-attachments').options[0].onclick()
  assert.equal(check(),'')
  async function send(){
    text.value='Fictional question'
    const sending=find('.send').onclick()
    assert.match(check(),/Wait/)
    await sending
  }
  await send()
  assert(stored)
  assert.equal(check(),'')
  fail=true
  await send()
  assert.match(check(),/not saved/)
  find('.new-chat').onclick()
  find('.temporary').onclick()
  assert.equal(check(),'')
  await send()
  assert.match(check(),/temporary chat/)
  find('.new-chat').onclick()
  assert.equal(check(),'')
  view.reset()
  assert.equal(check(),'')
})
