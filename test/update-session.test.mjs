import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {bundle} from '../build.mjs'
import {seal,unseal} from '../src/core.mjs'

const site=bundle()
const scope='https://example.org/'
const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
const keys={key,salt:btoa('0123456789abcdef')}
const session={revision:crypto.randomUUID(),lock:null,keys}

// Run the shipped page helper and worker with real MessagePorts and a
// non-exportable key. Each navigation creates a different window client.
function setup(path='/'){
  const listeners={},timers=new Set()
  let now=100,reloads=0
  const self={location:new URL(scope),registration:{scope},addEventListener:(name,fn)=>listeners[name]=fn}
  vm.runInNewContext(site['sw.js'],{self,URL,Date:{now:()=>now},
    setTimeout:fn=>{timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn)})
  const source={type:'window',frameType:'top-level',id:'old',url:new URL(path,scope).href}
  const controller={postMessage:(data,ports)=>listeners.message({data:structuredClone(data),ports,source})}
  const history={state:{view:'daily'},replaceState(state){this.state=state}}
  const navigation={type:'reload'}
  const env={crypto,navigator:{serviceWorker:{controller}},history,document:{hidden:false},
    performance:{getEntriesByType:()=>[navigation]},location:{reload(){reloads++}},
    MessageChannel,setTimeout,clearTimeout}
  vm.runInNewContext(site['update-session.mjs'].replaceAll('export ',''),env)
  const prepare=async(current=()=>session)=>{
    await env.reloadUpdate(current)
    return history.state.menumoirUpdate
  }
  const take=(id,record=session)=>env.takeUpdate(id,record.revision,record.lock)
  return {prepare,take,source,env,navigation,timers,advance:ms=>now+=ms,reloads:()=>reloads}
}

test('banner reload continues a verified session once on either entry route',async()=>{
  for(const path of ['/#daily','/vip/']){
    const {prepare,take,source,env,timers,reloads}=setup(path)
    const id=await prepare()
    assert.equal(reloads(),1)
    assert.match(id,/^[a-f0-9-]{36}$/)
    assert.deepEqual({...env.history.state},{view:'daily',menumoirUpdate:id})
    source.id='new'
    assert.equal(env.updateReference(),id)
    assert.equal(env.updateReference(),undefined)
    assert.deepEqual({...env.history.state},{view:'daily'})
    const result=await take(id)
    assert.equal(result.key.extractable,false)
    assert.deepEqual((await unseal(await seal([],keys),result)).events,[])
    assert.equal(await take(id),null)
    assert.equal(timers.size,0)
  }
})

test('old client, wrong route, lock, new enrollment, timeout and clock reversal fail closed',async()=>{
  for(const change of ['same client','route','lock','revision','expired','rollback','timer']){
    const {prepare,take,source,advance,timers}=setup()
    const id=await prepare()
    const record={...session}
    if(change!=='same client')source.id='new'
    if(change==='route')source.url=scope+'vip/'
    if(change==='lock'||change==='revision')record[change]=crypto.randomUUID()
    if(change==='expired')advance(10000)
    if(change==='rollback')advance(-1)
    if(change==='timer')for(const expire of timers)expire()
    assert.equal(await take(id,record),null,change)
    assert.equal(await take(id),null,change)
  }
})

test('only visible reloads consume an update reference and ordinary visits never receive it',async()=>{
  for(const type of ['navigate','back_forward','hidden']){
    const {prepare,env,navigation}=setup()
    await prepare()
    if(type==='hidden')env.document.hidden=true
    else navigation.type=type
    assert.equal(env.updateReference(),undefined)
    assert.equal(env.history.state.menumoirUpdate,undefined)
  }
})

test('locked sessions and missing or incompatible workers use the regular reload path',async()=>{
  for(const mode of ['locked','missing','unsupported']){
    const {prepare,env,reloads,timers}=setup()
    if(mode==='missing')env.navigator.serviceWorker.controller=null
    if(mode==='unsupported')env.navigator.serviceWorker.controller.postMessage=()=>{throw Error()}
    assert.equal(await prepare(()=>mode==='locked'?undefined:session),undefined)
    assert.equal(reloads(),1)
    assert.equal(timers.size,0)
  }
  const {prepare,reloads}=setup()
  let calls=0
  assert.equal(await prepare(()=>++calls===1?session:null),undefined)
  assert.equal(reloads(),0)
})
