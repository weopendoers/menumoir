import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {installation,scope} from './update-worker.mjs'
import {keepForRefresh,offerAccess,receiveAccess,receiveRefresh} from '../src/reload-access.mjs'

const first=bundle(''),second=bundle('',files=>{files['app.mjs']+='\n// synthetic next'})
const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
const meta={slot:'fictional-journal',revision:'fictional-device',lock:null,salt:'fictional-salt'}
const active=()=>({...meta,key,other:'never-copy-me'})
const navigation={destination:'document',replacesClientId:'app',resultingClientId:'replacement'}

async function setup(route=''){
  const app=installation(first)
  Object.assign(app.source,{visibilityState:'visible',url:scope+route})
  await app.cycle()
  app.release(second)
  const state=await app.send('check',await app.send())
  const {reloadTicket:token}=await app.send('reload',state,{hash:state.pending.hash})
  const build=state.pending.build
  const path=route+'?mm-reload='+token
  const claim=(extra={})=>new Promise(resolve=>{
    app.worker.postMessage({type:'reload-access-v1',action:'claim',token,build,...extra},[{postMessage:resolve}])
  })
  async function switchPage(options={}){
    const result=await app.serve(path,{...navigation,...options})
    Object.assign(app.source,{id:navigation.resultingClientId,url:scope+path})
    return result.text()
  }
  return {app,token,build,claim,switchPage,state}
}

for(const route of ['','vip/'])test('only the verified replacement receives one non-exportable key on /'+route,async()=>{
  const {app,token,claim,switchPage}=await setup(route)
  const start=app.requests.length
  await offerAccess(app.worker,token,active)
  assert.equal(await claim(),undefined)
  assert.equal(await switchPage(),second[route+'index.html'])
  app.source.id='different'
  assert.equal(await claim(),undefined)
  app.source.id=navigation.resultingClientId
  const result=await claim()
  assert.equal(result.key.extractable,false)
  assert.deepEqual(Object.keys(result).sort(),['key','lock','revision','salt','slot'])
  assert.equal(await claim(),undefined)
  const marker=new Uint8Array([1,2,3]),opts={name:'AES-GCM',iv:crypto.getRandomValues(new Uint8Array(12))}
  const sealed=await crypto.subtle.encrypt(opts,key,marker)
  assert.deepEqual(new Uint8Array(await crypto.subtle.decrypt(opts,result.key,sealed)),marker)
  assert.equal(app.requests.length,start)
  assert(!JSON.stringify([await app.send(),app.notifications]).includes(meta.revision))
  for(const cache of app.stores.values())for(const {body} of cache.values()){
    const text=new TextDecoder().decode(body)
    assert(!text.includes(meta.revision)&&!text.includes('never-copy-me'))
  }
})

for(const reason of ['expired','restart','corrupt','other build','other route','refresh','missing client','hidden','cancelled','wrong ticket'])
test('no unlock on '+reason,async()=>{
  const {app,token,claim,switchPage,state}=await setup()
  if(reason==='cancelled'){
    let calls=0
    await assert.rejects(offerAccess(app.worker,token,()=>calls++?null:active()),/session changed/)
  }else await offerAccess(app.worker,reason==='wrong ticket'?'unrelated':token,active)
  if(reason==='corrupt')app.corrupt(state.pending)
  await switchPage(reason==='missing client'?{resultingClientId:''}:{})
  if(reason==='expired')app.advance(15000)
  if(reason==='restart')app.boot(second)
  if(reason==='other route')app.source.url=scope+'vip/'
  if(reason==='refresh')await app.serve('')
  if(reason==='hidden')app.source.visibilityState='hidden'
  assert.equal(await claim(reason==='other build'?{build:'unrelated'}:{}),undefined)
})

test('new page accepts only the matching account, protection revision, salt and lock marker',async t=>{
  const {app,token,switchPage,build}=await setup()
  const service={controller:app.worker}
  const events={}
  const addEventListener=(name,fn)=>events[name]=fn
  t.after(()=>{delete globalThis.window;delete globalThis.document})
  globalThis.window={location:{href:scope},addEventListener}
  globalThis.document={hidden:false,hasFocus:()=>true,querySelector:()=>({content:build}),addEventListener}
  assert.equal(receiveAccess(service),undefined)
  const responses=[]
  const client={controller:{postMessage(data,[port]){responses.push(data);port.postMessage(active())}}}
  window.location.href=scope+'?mm-reload='+token
  for(const field of Object.keys(meta)){
    const receive=receiveAccess(client)
    assert.equal(await receive({...meta,[field]:'changed'}),undefined)
  }
  const background=receiveAccess(client)
  events.visibilitychange()
  assert.equal(await background(meta),undefined)
  assert.equal(responses.length,4)
  assert(!JSON.stringify(responses).includes(meta.slot))
  await offerAccess(app.worker,token,active)
  await switchPage()
  const receive=receiveAccess(service)
  const value=await receive(meta)
  assert.equal(value.key.extractable,false)
  assert.deepEqual(Object.keys(value),['key','salt'])
  assert.equal(await receive(meta),undefined)
})

// One tab that closes and loads again, over the real worker.
async function refreshing(t,{type='reload'}={}){
  const app=installation(first)
  Object.assign(app.source,{visibilityState:'visible',url:scope})
  await app.cycle()
  const values=new Map(),service={controller:app.worker}
  const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const names=['window','document'],real=performance.getEntriesByType
  globalThis.window=new EventTarget()
  globalThis.document={hidden:false}
  performance.getEntriesByType=()=>[{type}]
  t.after(()=>{for(const name of names)delete globalThis[name];performance.getEntriesByType=real})
  const state={access:{...active(),until:Date.now()+60000}}
  keepForRefresh(service,()=>state.access,storage)
  return {app,values,state,close:()=>window.dispatchEvent(new Event('pagehide')),load:()=>receiveRefresh(service,storage)}
}

test('a refresh returns the open key once, to the same tab and journal',async t=>{
  const {app,values,close,load}=await refreshing(t)
  const start=app.requests.length
  close()
  assert.equal(values.size,1)
  assert(![...values.values()].some(value=>value.includes(meta.slot)))
  const claim=load()
  assert.equal(values.size,0)
  const result=await claim(meta)
  assert.deepEqual(Object.keys(result),['key','salt'])
  assert.equal(result.key.extractable,false)
  assert.equal(await claim(meta),undefined)
  assert.equal(load(),undefined)
  assert.equal(app.requests.length,start)
  for(const field of Object.keys(meta)){
    close()
    assert.equal(await load()({...meta,[field]:'changed'}),undefined,field)
  }
})

test('the worker of this release takes over after an update, not one the person has not chosen',async t=>{
  const sent=[],globals={}
  const target=()=>{const list={};return {addEventListener:(name,fn)=>list[name]=fn,fire:name=>list[name]?.(),postMessage:data=>sent.push(data)}}
  const registration=target(),worker=target()
  const element=()=>new Proxy({querySelector:()=>element(),querySelectorAll:()=>[],classList:{},options:[]},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)})
  const service={controller:null,addEventListener(){},getRegistration:async()=>registration,register:async()=>registration}
  Object.assign(globals,{navigator:{onLine:false,serviceWorker:service},window:{isSecureContext:true,addEventListener(){},location:{href:scope}},
    document:{getElementById:element,querySelector:()=>({content:'this-build'}),addEventListener(){}}})
  for(const [name,value] of Object.entries(globals)){
    const original=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>original?Object.defineProperty(globalThis,name,original):delete globalThis[name])
  }
  const {setupUpdates}=await import('../src/updates.mjs')
  setupUpdates(()=>{},()=>{})
  await new Promise(resolve=>setTimeout(resolve))
  assert.deepEqual(sent,[])
  registration.installing=worker
  registration.fire('updatefound')
  worker.state='installing'
  worker.fire('statechange')
  assert.deepEqual(sent,[])
  Object.assign(registration,{waiting:worker,installing:null})
  worker.state='installed'
  worker.fire('statechange')
  assert.deepEqual(sent,[{type:'match-worker-v1',build:'this-build'}])
  // One already waiting when the page opens is asked at once.
  setupUpdates(()=>{},()=>{})
  await new Promise(resolve=>setTimeout(resolve))
  assert.equal(sent.length,2)
})

test('the closing page can be gone when its key arrives',async t=>{
  const {app,close,load}=await refreshing(t)
  const type=app.source.type
  app.source.type=undefined
  close()
  app.source.type=type
  assert(await load()(meta))
})

test('a refresh needs the Password again after the deadline, a worker restart or a locked page',async t=>{
  const {app,values,state,close,load}=await refreshing(t)
  close()
  app.advance(60000)
  assert.equal(await load()(meta),undefined)
  close()
  app.boot(first)
  assert.equal(await load()(meta),undefined)
  close()
  app.source.visibilityState='hidden'
  assert.equal(await load()(meta),undefined)
  app.source.visibilityState='visible'
  for(const access of [undefined,false,{...state.access,key:{extractable:true}}]){
    state.access=access
    close()
    assert.equal(values.size,0)
    assert.equal(load(),undefined)
  }
})

test('reopening a closed tab or following a link is not a refresh',async t=>{
  for(const type of ['navigate','back_forward']){
    const {close,load,values}=await refreshing(t,{type})
    close()
    assert.equal(load(),undefined)
    assert.equal(values.size,0)
  }
})

test('the worker never keeps a refresh key longer than a minute',async t=>{
  const {app,state,close,load}=await refreshing(t)
  state.access.until=Date.now()+3600000
  close()
  app.advance(59000)
  assert(await load()(meta))
  state.access.until=Date.now()+7200000
  close()
  app.advance(60000)
  assert.equal(await load()(meta),undefined)
})
