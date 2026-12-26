import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {bundle} from '../build.mjs'
import {nextVersion} from './next-version.mjs'
import {installation,scope} from './update-worker.mjs'
import {changes,requestChoice} from '../src/updates.mjs'

const first=bundle('')
function release(n,compatibility=1,variant=''){
  const site=bundle('',files=>{
    files['app.mjs']+='\n// Fixture '+n+variant
    files['index.html']=files['index.html'].replace('<title>','<title>Fixture '+n+' ')
  })
  const manifest=JSON.parse(site['release.txt'])
  for(let i=1;i<n;i++)manifest.history.push({...manifest.history.at(-1),...nextVersion(manifest.history.at(-1)),title:'Test '+(i+1)})
  manifest.compatibility=compatibility
  site['release.txt']=JSON.stringify(manifest)
  return site
}
const second=release(2),third=release(3)
async function setup(){
  const app=installation(first)
  await app.cycle()
  app.release(second)
  return app
}
const hashOf=site=>createHash('sha256').update(site['release.txt']).digest('hex')
const body=async(app,path)=>await (await app.serve(path)).text()
async function stage(app){
  const state=await app.send('check',await app.send())
  return app.send('accept',state,{hash:state.pending.hash})
}

test('both routes request the updated stylesheet after a switch and still work offline after rollback',async()=>{
  const prior=bundle('',files=>{
    files['index.html']=files['index.html'].replace('?build=BUILD_ID','')
    files['style.css']='/* old layout */'
  })
  const app=installation(prior)
  await app.cycle()
  app.release(first)
  await stage(app)
  app.online(false)
  app.boot()
  const path='style.css?build='+JSON.parse(first['release.txt']).build
  const css=async path=>(await app.serve(path,{mode:'no-cors',destination:'style'})).text()
  for(const route of ['','vip/']){
    const html=await body(app,route)
    assert(html.includes('href="./'+path+'"'))
    assert(!html.includes('BUILD_ID'))
    assert.equal(await css(path),first['style.css'])
  }
  const state=await app.send('verify')
  await app.send('rollback',state,{hash:state.previous.hash})
  app.boot()
  assert.equal(await body(app,'vip/'),prior['vip/index.html'])
  assert.equal(await css('style.css'),prior['style.css'])
})

test('Ask pins both routes and all assets across browser worker upgrades, reminders and durable skips',async()=>{
  const app=await setup()
  let state=await app.send()
  assert.equal(state.mode,'ask')
  assert.equal(state.current.hash,hashOf(first))
  app.requests.length=0
  app.boot(second)
  await app.cycle()
  assert.equal(app.requests.length,0)
  app.source.url=scope+'vip/#daily'
  state=await app.send('poll',state)
  assert.equal(state.pending.hash,hashOf(second))
  app.verifyRequests()
  const hash=state.pending.hash
  state=await app.send('later',state,{hash})
  app.boot()
  assert.equal((await app.send()).later,state.later)
  app.advance(86400001)
  state=await app.send('poll',state)
  assert(state.later<state.checked)
  state=await app.send('skip',state,{hash})
  app.boot()
  await app.cycle()
  state=await app.send('mode',state,{mode:'automatic'})
  state=await app.send('check',state)
  assert.deepEqual(state.skipped,[hash])
  assert(!state.planned)
  assert.equal(await body(app,'vip/#daily'),first['vip/index.html'])
  assert.equal(await body(app,'?query=1'),first['index.html'])
  assert.equal(await body(app,'app.mjs'),first['app.mjs'])
  app.release(third)
  state=await app.send('check',state)
  assert.equal(state.planned,'pending')
  assert.deepEqual(changes(state.current,state.pending).map(item=>item.title),['Test 2','Test 3'])
  state=await app.send('cancel',state)
  assert.equal(state.mode,'ask')
  assert.equal(await body(app,''),first['index.html'])
})

test('manual avoids checks, approval requires exact revision and hash, active tabs defer a switch, rollback works offline',async()=>{
  const app=await setup()
  app.requests.length=0
  let state=await app.send('mode',await app.send(),{mode:'manual'})
  app.boot()
  state=await app.send('poll',state)
  assert.equal(app.requests.length,0)
  const old=state
  state=await app.send('check',state)
  await assert.rejects(app.send('accept',old,{hash:state.pending.hash}),/changed/)
  await assert.rejects(app.send('accept',state,{hash:'wrong'}),/changed/)
  app.windows.push('vip/#daily','')
  app.online(false)
  state=await app.send('accept',state,{hash:state.pending.hash})
  assert.equal(state.planned,'pending')
  assert.equal(await body(app,''),first['index.html'])
  app.windows.pop()
  assert.equal(await body(app,'vip/'),first['vip/index.html'])
  assert.equal(await body(app,'app.mjs'),first['app.mjs'])
  assert(app.notifications.some(item=>item.type==='app-choice-changed'))
  app.windows.length=0
  app.boot()
  const pages=await Promise.all(['vip/',''].map(path=>body(app,path)))
  assert.deepEqual(pages,[second['vip/index.html'],second['index.html']])
  assert.equal(await body(app,'app.mjs'),second['app.mjs'])
  state=await app.send('verify')
  assert.equal(state.previous.hash,hashOf(first))
  app.source.url=scope+'update.html'
  await app.send('rollback',state,{hash:state.previous.hash})
  app.boot()
  assert.equal(await body(app,''),first['index.html'])
  state=await app.send()
  assert.equal(state.mode,'manual')
  assert.deepEqual(state.skipped,[hashOf(second)])
  assert.equal(state.previous.hash,hashOf(second))
})

test('workers reject legacy key requests and never force a reload or replace the worker of another version',async()=>{
  const app=await setup()
  assert(!Object.hasOwn(first,'update-session.mjs'))
  // Only a press on Reload now may reload the page.
  const pressed=/reload\.onclick=\(\)=>\{[^}]*window\.location\.reload\(\)\s*\}/
  assert.match(first['install.mjs'],pressed)
  for(const code of ['app.mjs','sw.js','install.mjs','updates.mjs']){
    assert.doesNotMatch(first[code].replace(pressed,''),/menumoirUpdate|prepare-update|take-update|location.reload/)
    if(code!=='sw.js')assert.doesNotMatch(first[code],/skipWaiting/)
  }
  // One place only, for the release that the page already runs.
  assert.equal(first['sw.js'].split('skipWaiting').length,2)
  const {build}=JSON.parse(first['release.txt'])
  for(const other of [undefined,'','0'.repeat(20)])app.worker.postMessage({type:'match-worker-v1',build:other})
  assert.equal(app.skipped(),0)
  app.worker.postMessage({type:'match-worker-v1',build})
  assert.equal(app.skipped(),1)
  assert.match(first['app.mjs'],/const unlocked=continued\|\|await verifyDevice\(slot,record\)/)
  for(const type of ['prepare-update','take-update']){
    app.worker.postMessage({type,id:'test',keys:{key:{extractable:false}}},[{postMessage:()=>assert.fail('unexpected key exchange')}])
  }
  await assert.rejects(requestChoice({postMessage(){throw Error()}},'status'),/unavailable/)
  for(const field of [{url:'https://other.example/'},{url:scope+'connect.html'},{frameType:'nested'},{type:'worker'}]){
    const original={...app.source}
    Object.assign(app.source,field)
    app.worker.postMessage({type:'app-choice-v1',action:'status'},[{postMessage:()=>assert.fail('untrusted client')}])
    Object.assign(app.source,original)
  }
})

test('offline, bad files, invalid releases and quota errors cannot replace the installed app',async()=>{
  const app=await setup(),state=await app.send()
  app.online(false)
  await assert.rejects(app.send('check',state),/Reconnect/)
  app.online(true)
  app.full(true)
  await assert.rejects(app.send('check',state),/storage/)
  app.full(false)
  app.release({...second,'style.css':'tampered'})
  await assert.rejects(app.send('check',state),/verification failed/)
  for(const change of [m=>m.schema=2,m=>m.history[0].privacy='',m=>m.resources['../app.mjs']=m.resources['app.mjs'],
    m=>m.resources['app.mjs'].bytes=2**24,m=>m.commit='unknown',m=>delete m.resources['vip/index.html']]){
    const manifest=JSON.parse(second['release.txt'])
    change(manifest)
    app.release({...second,'release.txt':JSON.stringify(manifest)})
    await assert.rejects(app.send('check',state),/Unsupported/)
  }
  app.release({...second,'release.txt':'x'.repeat(262145)})
  await assert.rejects(app.send('check',state),/verification/)
  assert.equal((await app.send()).revision,state.revision)
  assert.equal(await body(app,''),first['index.html'])
  assert.equal(app.stores.size,2)
  app.release(release(4,2))
  const incompatible=await app.send('check',state)
  await assert.rejects(app.send('accept',incompatible,{hash:incompatible.pending.hash}),/storage format/)
})

test('damaged candidate is rejected again at launch and a damaged rollback cannot run',async()=>{
  const app=await setup()
  let state=await stage(app)
  app.corrupt(state.pending)
  await assert.rejects(app.send('verify'),/verification/)
  assert.equal(await body(app,''),first['index.html'])
  assert.match((await app.send()).warning,/failed verification/)
  await stage(app)
  assert.equal(await body(app,'vip/'),second['vip/index.html'])
  state=await app.send()
  app.corrupt(state.previous)
  await assert.rejects(app.send('rollback',state,{hash:state.previous.hash}),/verification/)
  assert.equal(await body(app,''),second['index.html'])
})

test('racing windows cannot approve an unseen version or overwrite a newer preference',async()=>{
  const app=await setup()
  const state=await app.send('check',await app.send())
  app.release(third)
  const [next,stale]=await Promise.allSettled([
    app.send('check',state),app.send('accept',state,{hash:state.pending.hash})
  ])
  assert.equal(next.value.pending.hash,hashOf(third))
  assert.equal(stale.status,'rejected')
  assert.equal((await app.send()).current.hash,hashOf(first))
  assert.equal(app.stores.size,3)
})

test('missing or modified installed code fails closed instead of loading the latest from the network',async()=>{
  const app=await setup()
  const state=await app.send()
  app.requests.length=0
  app.corrupt(state.current)
  assert.equal((await app.serve('app.mjs?new')).status,503)
  assert.equal((await app.serve('missing.mjs')).status,503)
  assert.equal(await body(app,'update.html'),first['update.html'])
  assert.equal(app.requests.length,0)
  await assert.rejects(app.send('verify'),/verification failed/)
})

test('a worker with only the legacy protocol cannot leave the update view waiting indefinitely',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const error=assert.rejects(requestChoice({postMessage(){}},'status'),/close all Menumoir windows/)
  t.mock.timers.tick(6000)
  await error
})

test('quota failure writing a launch decision leaves the original app usable until a successful retry',async()=>{
  const app=await setup()
  await stage(app)
  app.full(true)
  assert.equal(await body(app,'vip/'),first['vip/index.html'])
  assert.equal(await body(app,'app.mjs'),first['app.mjs'])
  assert.equal((await app.send()).current.hash,hashOf(first))
  app.full(false)
  assert.equal(await body(app,''),second['index.html'])
})

test('a manifest cannot claim the wrong build ID for a verified document',async()=>{
  const app=await setup()
  const manifest=JSON.parse(second['release.txt'])
  manifest.build='f'.repeat(20)
  app.release({...second,'release.txt':JSON.stringify(manifest)})
  await assert.rejects(app.send('check',await app.send()),/verification failed/)
  assert.equal((await app.send()).current.hash,hashOf(first))
})

test('Automatic requires confirmation for different content under an installed or already offered number',async()=>{
  for(const skipped of [false,true]){
    const app=await setup()
    let state=await app.send()
    if(skipped){
      state=await app.send('check',state)
      state=await app.send('skip',state,{hash:state.pending.hash})
    }
    state=await app.send('mode',state,{mode:'automatic'})
    const rebuilt=release(skipped?2:1,1,' modified')
    if(skipped){
      app.release(first)
      state=await app.send('check',state)
      assert(!state.pending)
    }
    app.release(rebuilt)
    for(let attempt=0;attempt<2;attempt++){
      app.boot()
      await app.cycle()
      state=await app.send('check',state)
      assert.equal(state.pending.hash,hashOf(rebuilt))
      assert(!state.planned)
      assert.equal(await body(app,'vip/'),first['vip/index.html'])
    }
    await app.send('accept',state,{hash:state.pending.hash})
    assert.equal(await body(app,''),rebuilt['index.html'])
  }
})

test('Manual cancels a queued automatic switch and persists across subsequent worker installations',async()=>{
  const app=await setup()
  let state=await app.send('mode',await app.send(),{mode:'automatic'})
  state=await app.send('check',state)
  assert.equal(state.planned,'pending')
  state=await app.send('mode',state,{mode:'manual'})
  assert(!state.planned)
  app.release(third)
  app.requests.length=0
  app.boot()
  await app.cycle()
  app.advance(86400000)
  state=await app.send('poll',await app.send())
  assert.equal(state.mode,'manual')
  assert.equal(app.requests.length,0)
  assert.equal(await body(app,''),first['index.html'])
  assert.equal(await body(app,'vip/'),first['vip/index.html'])
  state=await app.send('check',state)
  assert(!state.planned)
  assert.equal(state.pending.hash,hashOf(third))
  await app.send('accept',state,{hash:state.pending.hash})
  assert.equal(await body(app,'vip/'),third['vip/index.html'])
  assert.equal((await app.send()).mode,'manual')
})

test('legacy queues without an exact approval cannot override Manual at launch',async()=>{
  const app=await setup()
  let state=await app.send('mode',await app.send(),{mode:'manual'})
  state=await app.send('check',state)
  const store=app.stores.get('menumoir-pwa:'+scope+':choices-v1')
  store.set(scope+'.app-choice',{body:JSON.stringify({...state,planned:'pending'})})
  app.boot()
  await app.cycle()
  assert.equal(await body(app,''),first['index.html'])
  assert(!(await app.send()).planned)
})

test('a compatible higher release still activates automatically after all tabs close, even offline',async()=>{
  const app=await setup()
  let state=await app.send('mode',await app.send(),{mode:'automatic'})
  state=await app.send('poll',state)
  assert.equal(state.planned,'pending')
  assert(!state.approved)
  app.online(false)
  app.windows.push('vip/')
  assert.equal(await body(app,''),first['index.html'])
  app.windows.length=0
  app.boot()
  await app.cycle()
  assert.equal(await body(app,'vip/'),second['vip/index.html'])
  state=await app.send()
  assert.equal(state.mode,'automatic')
  assert.equal(state.previous.hash,hashOf(first))
})
