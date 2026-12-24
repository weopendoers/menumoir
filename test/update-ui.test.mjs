import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {installation} from './update-worker.mjs'
import {setupUpdates} from '../src/updates.mjs'

function control(tag){
  return {tag,hidden:true,children:[],textContent:'',append(child){this.children.push(child)},
    replaceChildren(){this.children=[]},focus(){},contains(){return false},
    all(){return [this,...this.children.flatMap(child=>child.all())]},
    querySelectorAll(selector){return this.all().filter(el=>selector.split(',').includes(el.tag))},
    querySelector(selector){return this.querySelectorAll(selector)[0]}}
}
function view(t,app,site){
  const nodes={},get=id=>nodes[id]??=control(id)
  get('updateBanner').append(control('button'))
  get('updateBanner').append(control('span'))
  get('appUpdates').append(get('updateDetails'))
  const service={controller:app.worker,addEventListener(){}}
  const env={
    navigator:{serviceWorker:service,onLine:false},
    window:{isSecureContext:true,addEventListener(){}},
    document:{getElementById:get,createElement:control,addEventListener(){},
      querySelector:()=>({content:JSON.parse(site['release.txt']).build})}
  }
  for(const [key,value] of Object.entries(env)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  const ready=Promise.withResolvers()
  setupUpdates(ready.resolve,()=>{})
  return {get,ready:ready.promise,text:()=>get('updateDetails').all().map(el=>el.textContent).join(' '),
    click:label=>get('updateDetails').querySelectorAll('button').find(el=>el.textContent===label).onclick()}
}

test('update controls render verified notes, allow a skipped build to be selected and surface errors',async t=>{
  const first=bundle(''),second=bundle('123-demo.apps.googleusercontent.com')
  const app=installation(first)
  await app.cycle()
  app.release(second)
  const {get,text,click,ready}=view(t,app,first)
  assert.equal(await ready,'Ready')
  assert.equal(get('updateMode').value,'ask')
  await get('checkUpdate').onclick()
  assert(!get('updateBanner').hidden)
  for(const label of ['Verified download','Privacy ·','Cost ·','Source commit','SHA-256'])assert(text().includes(label))
  await click('Remind tomorrow')
  assert(get('updateBanner').hidden)
  await click('Skip this version')
  assert.match(text(),/Skipped update/)
  app.online(false)
  await click('Use on next launch')
  assert.match(text(),/Next launch/)
  assert(get('checkUpdate').disabled)
  await click('Cancel version change')
  get('updateMode').value='manual'
  await get('updateMode').onchange()
  assert.equal((await app.send()).mode,'manual')
  await get('checkUpdate').onclick()
  assert.match(get('updateResult').textContent,/Reconnect/)
  await get('verifyUpdate').onclick()
  assert.match(get('updateResult').textContent,/passed SHA-256/)
})
