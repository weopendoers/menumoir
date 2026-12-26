import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import test from 'node:test'
import {bundle} from '../build.mjs'
import {readAIPrivacy,saveAIPrivacy,checkAIPrivacy,scheduleConsent} from '../src/ai-privacy.mjs'
import {prepareSend} from '../src/ai-review.mjs'
import {defaultModel} from '../src/api.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {noContext,sharedJournal} from '../src/chat-context.mjs'
import {chatView} from '../src/chat.mjs'
import {historyStore} from '../src/chat-history.mjs'
import {derive} from '../src/core.mjs'
import {photoCache} from '../src/photo-cache.mjs'
import {maximumState,maximumSuffix,changeMaximum,guardPersonal,manualUpdates,manualRequired,protectUpdates,
  checkMaximum} from '../src/maximum-privacy.mjs'

const slot='journal'
function fixture(){
  const data=new Map()
  const storage={get length(){return data.size},key:i=>[...data.keys()][i],getItem:k=>data.get(k)??null,
    setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
  const state=()=>maximumState(storage,slot),read=()=>readAIPrivacy(storage,slot)
  const change=(action,extra={})=>changeMaximum({slot,storage,action,previous:state(),manualOnly(){},makeLocal(){},check(){},...extra})
  return {storage,state,read,change}
}

test('enable and exit revoke the exact old schedule, VIP, recovery and paid repair, even across an on/off cycle',async()=>{
  const {storage,state,read,change}=fixture()
  const old=saveAIPrivacy(storage,slot,read(),{background:true,manual:false,personal:false,repair:true})
  const consent=scheduleConsent(storage,slot)
  const route={provider:'vip',drive:true,repair:true,connection:'fixture'}
  consent.save('revision',route)
  const stale=storage.getItem(slot+':ai-schedule'),prefs=storage.getItem(slot+':ai-privacy')
  assert(consent.allows('revision',route))
  const enabled=await change('enable')
  assert.deepEqual(state(),enabled)
  assert.equal(manualRequired(storage,slot),true)
  assert.equal(manualRequired(storage,'other'),false)
  assert.equal(maximumState(storage,'other').enabled,false)
  assert.throws(()=>consent.save('revision',route))
  for(const flag of ['managed','background','automatic','synced','repair','drive'])
    assert.throws(()=>guardPersonal(enabled,{[flag]:true}),/Maximum Privacy/)
  for(const unsafe of [{personal:false},{background:true},{repair:true}])
    assert.throws(()=>saveAIPrivacy(storage,slot,read(),{...read(),...unsafe}),/Maximum Privacy/)
  const session=saveAIPrivacy(storage,slot,read(),{...read(),manual:false})
  assert.equal(session.manual,false)
  checkAIPrivacy(storage,slot,session)
  assert(read().manual)
  const off=await change('disable')
  assert(!off.enabled&&off.paused&&off.photosPaused&&off.keysPaused)
  assert(!manualRequired(storage,slot))
  storage.setItem(slot+':ai-schedule',stale)
  storage.setItem(slot+':ai-privacy',prefs)
  assert(!consent.allows('revision',route))
  assert.deepEqual(read(),{epoch:off.epoch,background:false,manual:true,personal:true,repair:false})
  assert.throws(()=>checkAIPrivacy(storage,slot,session),/another tab/)
  assert.throws(()=>saveAIPrivacy(storage,slot,old,old),/another tab/)
  await assert.rejects(change('enable',{previous:enabled}),/another tab/)
  const history=await change('paused')
  assert(!history.paused&&history.photosPaused&&history.keysPaused)
  const cache=await change('photosPaused')
  assert(!cache.paused&&!cache.photosPaused&&cache.keysPaused)
  assert(!(await change('keysPaused')).keysPaused)
  assert(read().personal&&read().manual)
})

test('manual updates and a successful local switch must precede activation, including stale and failed storage',async()=>{
  const {storage,state,change}=fixture()
  const order=[]
  await assert.rejects(change('enable',{manualOnly(){throw Error('Worker missing')},makeLocal(){order.push('unexpected')}}))
  assert(!state().enabled)
  await assert.rejects(change('enable',{manualOnly(){order.push('manual')},makeLocal(){order.push('local');throw Error('No space')}}))
  assert.deepEqual(order,['manual','local'])
  assert(!state().enabled)
  const save=storage.setItem
  storage.setItem=(k,v)=>{if(k.endsWith(maximumSuffix))throw Error('PRIVATE');save(k,v)}
  await assert.rejects(change('enable'),/Could not save the privacy change/)
  assert(!state().enabled)
  storage.setItem=save
  await assert.rejects(change('enable',{manualOnly:()=>change('enable'),makeLocal:()=>assert.fail()}),/another tab/)
  assert(state().enabled)
  storage.setItem(slot+maximumSuffix,'{')
  assert(state().invalid&&state().paused)
  assert.throws(()=>guardPersonal(state(),{}))
})

test('manual update enforcement uses the worker revision and covers both routes and tabs',async t=>{
  const {storage,change}=fixture()
  const worker={postMessage(msg,[port]){
    assert.equal(msg.type,'app-choice-v1')
    if(msg.action==='status')port.postMessage({state:{mode:'automatic',revision:12}})
    else{
      assert.equal(msg.action,'mode')
      assert.equal(msg.mode,'manual')
      assert.equal(msg.revision,12)
      port.postMessage({state:{mode:'manual',revision:13}})
    }
    port.close()
  }}
  await manualUpdates({controller:worker})
  await manualUpdates({getRegistration:async()=>({active:worker})})
  for(const service of [undefined,{},{getRegistration:async()=>{throw Error('Storage blocked')}}])
    await assert.rejects(manualUpdates(service),/store data, reload while online/)
  await assert.rejects(manualUpdates({controller:worker},async()=>({mode:'automatic'})),/could not be verified/)
  globalThis.window=new EventTarget()
  t.after(()=>delete globalThis.window)
  const select=Object.assign(new EventTarget(),{options:['manual','ask','automatic'].map(value=>({value}))})
  const policy=protectUpdates(storage,slot,select,{controller:worker,addEventListener(){}})
  let attempts=0
  select.addEventListener('change',()=>attempts++)
  await change('enable')
  select.value='automatic'
  select.dispatchEvent(new Event('change'))
  assert.equal(attempts,0)
  assert.equal(select.value,'manual')
  assert(select.options[1].disabled&&select.options[2].disabled)
  await change('disable')
  policy.display()
  assert.equal(select.value,'manual')
  select.dispatchEvent(new Event('change'))
  assert.equal(attempts,1)
})

test('each direct session request needs a fresh review and shares only the selected context',async()=>{
  const {change,state,read,storage}=fixture()
  await change('enable')
  const session=saveAIPrivacy(storage,slot,read(),{...read(),manual:false})
  const journal={values:{goal:'ExcludedGoal'},entries:[{id:'a',name:'SelectedOats',nutrients:{kcal:130}},
    {id:'b',name:'ExcludedRice',nutrients:{kcal:9321}}]}
  for(const google of [false,true]){
    const calls=[],reviews=[]
    const send=async(url,options)=>{
      calls.push([url,options.headers,JSON.parse(options.body)])
      return Response.json({},{status:429})
    }
    const api=google?gemini(send):openAI(send,{backgroundSetting:()=>session.background})
    api.configure((google?'':'sk-')+'Q'.repeat(25))
    const guard=()=>{checkAIPrivacy(storage,slot,session);guardPersonal(state(),{managed:api.managed,background:api.background?.()})}
    for(const selected of [true,false]){
      const {context}=sharedJournal(journal,selected?{...noContext(),period:'selected',ids:['a']}:noContext())
      const input={model:google?'gemini-3.8-flash':defaultModel,effort:'medium',text:'CurrentQuestion',images:[],context,history:[]}
      const options=await prepareSend(input,{api,feature:'chat',temporary:true,guard,
        review:view=>reviews.push(view),dispatch(){}})
      assert.equal(reviews.length,calls.length+1)
      await assert.rejects(api.chat(input,{...options,temporary:true,signal:new AbortController().signal,append(){}}),/quota/)
      const [url,headers,body]=calls.at(-1)
      assert.equal(new URL(url).host,google?'generativelanguage.googleapis.com':'api.openai.com')
      assert(headers[google?'x-goog-api-key':'Authorization'])
      if(!google)assert.equal(body.store,false)
      assert(!body.background)
      const text=JSON.stringify(body)
      assert.match(text,/CurrentQuestion/)
      assert.doesNotMatch(text,/Excluded|9321|QQQQQ/)
      assert.equal(text.includes('SelectedOats'),selected)
    }
    assert.equal(calls.length,2)
  }
})

test('paused caches keep earlier items inspectable and support expiry, deletion and clearing without new writes',async()=>{
  let now=1000
  const state={meal:true,chat:true,items:[]}
  for(const [owner,kind] of [['old','meal'],['deleted','chat'],['keep','chat']])
    state.items.push({owner,kind,id:owner,at:now,salt:'fixture',size:10})
  const cache=photoCache(slot,{salt:'fixture'},async(_,update)=>({state,...update(state)}),()=>now,()=>{},true)
  assert.equal(await cache.put('meal','new','new',[new Blob(['synthetic'])]),false)
  assert.deepEqual(await cache.get('meal','old','old'),[])
  assert.throws(()=>cache.configure(true,true),/paused/)
  const visible=await cache.inspect()
  assert(!visible.meal&&!visible.chat&&visible.items.length===3)
  assert(state.meal&&state.chat)
  await cache.remove('chat',new Set(['deleted']))
  assert.deepEqual(state.items.map(r=>r.owner),['old','keep'])
  now+=86400000
  assert.deepEqual((await cache.inspect()).items.map(r=>r.owner),['keep'])
  await cache.clear()
  assert.equal(state.items.length,0)
})

test('stale photo and history writers cannot commit after a mode change, imports require explicit resumption',async()=>{
  const {change,state,storage}=fixture()
  const keys=await derive('Fictional journal')
  const previous=state()
  const guard=()=>checkMaximum(storage,slot,previous)
  const history=await historyStore(slot,keys,async(_,before,after)=>{assert(!after)},guard)
  const saving=history.save({limit:5,chats:[]})
  await change('enable')
  await assert.rejects(saving,/another tab/)
  const cache=photoCache(slot,keys,async(_,update)=>update({meal:true,chat:true,items:[]}),Date.now,guard)
  await assert.rejects(cache.put('meal','id','id',[new Blob(['Fictional'])]),/another tab/)
  const view=chatView({profile:()=>({slot,keys,paused:true})})
  assert.deepEqual(await view.privacy(),{limit:0,local:true})
  await assert.rejects(view.review('fictional','fictional'),/Resume Chat history/)
})

test('both shells include privacy controls and the offline worker includes their module',()=>{
  const site=bundle('')
  for(const name of ['index.html','vip/index.html']){
    assert.match(site[name],/id="maximumPrivacy"/)
    assert.match(site[name],/id="maximumResume"/)
    assert.match(site[name],/id="maximumKeys"/)
  }
  assert.match(site['sw.js'],/maximum-privacy\.mjs/)
})

test('a paused Chat session forces temporary turns even with a positive saved history limit',async t=>{
  function element(){
    const nodes=new Map()
    return {ownerDocument:{defaultView:{}},dataset:{},classList:{toggle(){}},options:[],childNodes:[],value:'',
      setAttribute(){},addEventListener(){},querySelectorAll:()=>[],close(){},remove(){},
      get parentElement(){return this},
      querySelector(selector){
        if(!nodes.has(selector))nodes.set(selector,element())
        return nodes.get(selector)
      },
      replaceChildren(){this.options=[]},append(node){this.options.push(node)}
    }
  }
  const access=[]
  const db={close(){},transaction(name,mode){
    access.push(mode)
    const tx={objectStore:()=>({get(){
      const request={}
      queueMicrotask(()=>{request.onsuccess();tx.oncomplete()})
      return request
    }})}
    return tx
  }}
  globalThis.document={createElement:element}
  globalThis.matchMedia=()=>({matches:false})
  globalThis.indexedDB={open(){
    const request={result:db}
    queueMicrotask(()=>request.onsuccess())
    return request
  }}
  const online=Object.getOwnPropertyDescriptor(navigator,'onLine')
  Object.defineProperty(navigator,'onLine',{configurable:true,value:true})
  t.after(()=>{
    delete globalThis.document
    delete globalThis.matchMedia
    delete globalThis.indexedDB
    if(online)Object.defineProperty(navigator,'onLine',online)
    else delete navigator.onLine
  })
  let root,temporary=false,syncs=0
  const client={async chat(_,options){temporary=options.temporary;options.append('Fictional reply')}}
  const view=chatView({profile:()=>({slot,keys:{},cache:{},paused:true}),drive:()=>true,
    syncHistory:()=>syncs++,read:()=>({values:{},entries:[]}),check(){},
    provider:()=>({names:{mock:'Mock'},model:'mock',effort:'low',clientFor:()=>client})})
  view.show({contains:()=>false,replaceChildren:el=>{root=el}})
  await view.privacy()
  assert(root.querySelector('.history').disabled)
  root.querySelector('textarea').value='Fictional question'
  await root.querySelector('.send').onclick()
  assert(temporary&&view.reloadState().temporary)
  assert.deepEqual(access,['readonly'])
  assert.equal(syncs,0)
  view.reset()
})

test('a browser that cannot turn the mode on says why beside the box, before any question',async()=>{
  const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
  const code=app.slice(app.indexOf('async function changeProtection('),app.indexOf("$('maximumPrivacy').onchange="))
  const page=readFileSync(new URL('../src/index.html',import.meta.url),'utf8')
  assert(page.indexOf('id="maximumError"')<page.indexOf('What Maximum Privacy changes'))
  const elements={},asked=[],started=[]
  const ctx={mode:'drive',keys:{},busy:false,recipient:null,autoRunning:false,elements,
    $:id=>elements[id]??={open:id==='options',hidden:false,focus(options){this.focused=options}},
    document:{hidden:false},maximum:()=>({}),showMaximum(){},checkTab(){},chat:{reloadState:()=>({})},
    manualAI:{running:()=>false},background:{running:()=>false},confirm:text=>{asked.push(text);return false},
    updatePrivacy:{ready:async()=>{throw Error('Fictional reason')}},task:async()=>started.push('task')}
  runInNewContext(code+';this.change=changeProtection',ctx)
  await ctx.change('enable')
  assert.deepEqual([asked,started,elements.maximumError.textContent],[[],[],'Fictional reason'])
  assert.equal(elements.maximumPrivacy.focused.preventScroll,true)
  ctx.updatePrivacy.ready=async()=>{}
  await ctx.change('enable')
  assert.equal(asked.length,1)
  assert.equal(elements.maximumError.textContent,'')
  // Leaving the page during the check stops there too.
  ctx.updatePrivacy.ready=async()=>{elements.options.open=false}
  await ctx.change('enable')
  assert.match(elements.maximumError.textContent,/Return to Privacy/)
  assert.equal(asked.length,1)
})
