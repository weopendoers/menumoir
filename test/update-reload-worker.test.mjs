import test from 'node:test'
import {on} from 'node:events'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {installation,scope} from './update-worker.mjs'

const first=bundle('')
const second=bundle('',files=>{
  files['app.mjs']+='\n// Synthetic updated application'
  files['index.html']=files['index.html'].replace('<title>','<title>New ')
})
const count=Object.keys(JSON.parse(second['release.txt']).resources).length

// Exercise the wire format independently of either version of the UI.
async function exchange(app,action,state,extra={}){
  const {port1,port2}=new MessageChannel()
  const messages=[]
  try{
    app.worker.postMessage({type:'app-choice-v1',action,revision:state?.revision,...extra},[port2])
    for await(const [message] of on(port1,'message',{signal:AbortSignal.timeout(5000)})){
      if(!message.progress)return {...message,messages}
      messages.push(message.progress)
    }
  }finally{port1.close()}
}

function expectProgress(messages,phases){
  const expected=[]
  for(const [phase,total] of Object.entries(phases)){
    for(let done=0;done<=total;done++)expected.push({phase,done,total})
  }
  assert.deepEqual(messages,expected)
}
async function setup(options,site=second){
  const app=installation(first,options)
  await app.cycle()
  app.release(site)
  const state=await app.send('check',await app.send())
  return {app,state}
}
const request=(app,state,hash=state.pending?.hash)=>exchange(app,'reload',state,{hash,progress:true})
async function issue(app,state){
  const result=await request(app,state)
  assert(!result.error,result.error)
  expectProgress(result.messages,{verifying:count})
  const {reloadTicket,...saved}=result.state
  assert.equal(typeof reloadTicket,'string')
  assert(reloadTicket.length>=32)
  assert.deepEqual(saved,state)
  assert.deepEqual(await app.send(),state)
  return reloadTicket
}
const destination={replacesClientId:'app',resultingClientId:'new',destination:'document'}
const reload=(app,token,route='',options=destination)=>app.serve(route+'?keep=1&mm-reload='+token+'#daily',options)
const body=async response=>await (await response).text()

test('progress is opt-in, ordered and complete, and errors terminate the stream',async()=>{
  for(const progress of [undefined,false,'true',true]){
    const app=installation(first)
    await app.cycle()
    app.release(second)
    const checked=await exchange(app,'check',await app.send(),{progress})
    assert(checked.state.pending)
    expectProgress(checked.messages,progress===true?{checking:1,downloading:count,verifying:count}:{})
    const verified=await exchange(app,'verify',checked.state,{progress})
    assert.deepEqual(verified.state,checked.state)
    expectProgress(verified.messages,progress===true?{verifying:2*count}:{})
    app.online(false)
    const error=await exchange(app,'check',checked.state,{progress})
    assert.match(error.error,/Reconnect/)
    assert.deepEqual(error.messages,progress===true?[{phase:'checking',done:0,total:1}]:[])
    assert(!error.state)
  }
})

test('a verified ticket switches the exact main or VIP entry offline and supports a queued update',async()=>{
  for(const route of ['','vip/']){
    const {app,state}=await setup()
    app.source.url=scope+route+'?keep=1#daily'
    const saved=route?await app.send('accept',state,{hash:state.pending.hash}):state
    app.windows.push(app.source,'privacy.html','update.html')
    app.online(false)
    app.requests.length=0
    const token=await issue(app,saved)
    assert.equal(await body(app.serve('app.mjs')),first['app.mjs'])
    for(const store of app.stores.values()){
      for(const [key,value] of store){
        assert(!key.includes(token))
        assert(!Buffer.from(value.body).includes(token))
      }
    }
    app.windows.push({id:'new',url:scope+route+'?mm-reload='+token})
    const options=route?destination:{...destination,replacesClientId:''}
    assert.equal(await body(reload(app,token,route,options)),second[route+'index.html'])
    assert.equal(await body(app.serve('app.mjs')),second['app.mjs'])
    const current=await app.send('verify')
    assert.equal(current.current.hash,state.pending.hash)
    assert.equal(current.previous.hash,state.current.hash)
    assert.equal(current.revision,saved.revision+1)
    assert(!current.pending&&!current.planned&&!current.reloadTicket)
    assert.equal(app.requests.length,0)
    assert.equal(app.notifications.length,0)
    app.boot()
    assert.equal((await app.send()).current.hash,state.pending.hash)
  }
})

test('an old queued decision cannot activate through lost, stale, malformed or replayed tickets',async()=>{
  for(const problem of ['restart','expired','clock reversal','owner','unknown owner','path','iframe','empty','duplicate','other token']){
    const {app,state}=await setup()
    const queued=await app.send('accept',state,{hash:state.pending.hash})
    const token=await issue(app,queued)
    let query=token,route=''
    const options={...destination}
    if(problem==='restart')app.boot()
    if(problem==='expired')app.advance(15000)
    if(problem==='clock reversal')app.advance(-1)
    if(problem==='owner')options.replacesClientId='someone-else'
    if(problem==='unknown owner')options.replacesClientId=''
    if(problem==='path')route='vip/'
    if(problem==='iframe')options.destination='iframe'
    if(problem==='empty')query=''
    if(problem==='duplicate')query+='&mm-reload='+token
    if(problem==='other token')query='wrong'
    assert.equal(await body(reload(app,query,route,options)),first[route+'index.html'],problem)
    assert.deepEqual(await app.send(),queued,problem)
    if(!['duplicate','empty','other token'].includes(problem)){
      assert.equal(await body(reload(app,token)),first['index.html'],problem)
      assert.deepEqual(await app.send(),queued,problem)
    }
    app.source.id='new'
    assert.match((await app.send()).warning,/expired/,problem)
  }
})

test('issue checks the exact pending hash, revision, entry, storage format and prior rollback',async()=>{
  const {app,state}=await setup()
  assert.match((await request(app,state,'wrong')).error,/Check for updates/)
  app.source.url=scope+'update.html'
  assert.match((await request(app,state)).error,/main or VIP/)
  app.source.url=scope
  const manual=await app.send('mode',state,{mode:'manual'})
  assert.match((await request(app,state)).error,/changed/)
  const token=await issue(app,manual)
  const skipped=await app.send('skip',manual,{hash:manual.pending.hash})
  assert.equal(await body(reload(app,token)),first['index.html'])
  assert.deepEqual(await app.send(),skipped)
  assert.equal(await body(reload(app,await issue(app,skipped))),second['index.html'])
  const current=await app.send()
  const rollback=await app.send('rollback',current,{hash:current.previous.hash})
  assert.match((await request(app,rollback,'wrong')).error,/rollback/)
  const manifest=JSON.parse(second['release.txt'])
  manifest.compatibility++
  const other=await setup({}, {...second,'release.txt':JSON.stringify(manifest)})
  assert.match((await request(other.app,other.state)).error,/storage format/)
})

test('another app client at issue, after verification or during navigation blocks switching',async()=>{
  for(const route of ['','vip/'])for(const at of [1,2,3,4]){
    let lists=0
    const {app,state}=await setup({onList(windows,options){
      if(options.includeUncontrolled&&++lists===at)windows.push(route+'?other=1#log')
    }})
    app.windows.push(app.source)
    const result=await request(app,state)
    if(at<=2)assert.match(result.error,/close other Menumoir tabs/)
    else{
      assert.equal(await body(reload(app,result.state.reloadTicket)),first['index.html'])
      app.source.id='new'
      assert.match((await app.send()).warning,/close other Menumoir tabs/)
      app.source.id='app'
    }
    assert.deepEqual(await app.send(),state)
    assert.equal(app.notifications.length,0)
  }
})

test('concurrent navigation cannot race a ticket or fall through to a queued activation',async()=>{
  const {app,state}=await setup()
  const queued=await app.send('accept',state,{hash:state.pending.hash})
  const token=await issue(app,queued)
  const [one,two]=await Promise.all([body(reload(app,token)),body(app.serve('vip/'))])
  assert.equal(one,first['index.html'])
  assert.equal(two,first['vip/index.html'])
  assert.deepEqual(await app.send(),queued)
  assert.equal(await body(reload(app,token)),first['index.html'])
})

test('damaged files and storage failures preserve the current app and allow a clean retry',async()=>{
  for(const problem of ['before','after','storage']){
    const {app,state}=await setup()
    if(problem==='before'){
      app.corrupt(state.pending)
      assert.match((await request(app,state)).error,/verification failed/)
    }else{
      const token=await issue(app,state)
      if(problem==='after')app.corrupt(state.pending)
      if(problem==='storage')app.full(true)
      assert.equal(await body(reload(app,token)),first['index.html'])
      app.source.id='new'
      assert.match((await app.send()).warning,problem==='storage'?/storage/:/verification failed/)
      app.source.id='app'
    }
    assert.deepEqual(await app.send(),state)
    assert.equal(await body(app.serve('app.mjs')),first['app.mjs'])
    app.full(false)
    const fixed=await app.send('check',state)
    assert.equal(await body(reload(app,await issue(app,fixed))),second['index.html'])
  }
})

test('only the latest ticket can be consumed and a missing ticket cannot schedule a future switch',async()=>{
  const {app,state}=await setup()
  const older=await issue(app,state),latest=await issue(app,state)
  assert.notEqual(older,latest)
  assert.equal(await body(reload(app,older)),first['index.html'])
  assert.deepEqual(await app.send(),state)
  app.boot()
  assert.equal(await body(reload(app,latest)),first['index.html'])
  assert.equal(await body(app.serve('')),first['index.html'])
  assert.deepEqual(await app.send(),state)
  const retry=await issue(app,state)
  assert.equal(await body(reload(app,retry,'',{clientId:'app'})),second['index.html'])
  const changed=await app.send()
  assert.equal(await body(reload(app,retry)),second['index.html'])
  assert.deepEqual(await app.send(),changed)
})

test('a broken download reports partial progress and leaves the installed selection intact',async()=>{
  const app=installation(first)
  await app.cycle()
  app.release({...second,'app.mjs':'truncated'})
  const before=await app.send()
  const {messages,error}=await exchange(app,'check',before,{progress:true})
  assert.match(error,/verification failed/)
  assert(messages.some(m=>m.phase==='downloading'))
  assert(messages.every(m=>m.phase==='checking'||m.phase==='downloading'&&m.done<m.total))
  assert.deepEqual(await app.send(),before)
  assert.equal(await body(app.serve('')),first['index.html'])
})
