import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {appVersion} from '../src/versions.mjs'
import {nextVersion} from './next-version.mjs'
import {installation} from './update-worker.mjs'
import {setupUpdates} from '../src/updates.mjs'
import {setupInstall} from '../src/install.mjs'
import {protectUpdates,changeMaximum} from '../src/maximum-privacy.mjs'

function control(tag){
  return {tag,hidden:true,children:[],textContent:'',append(child){
      if(child.parent)child.parent.children=child.parent.children.filter(node=>node!==child)
      child.parent=this
      this.children.push(child)
    },
    replaceChildren(){this.children=[]},focus(){document.activeElement=this},contains(node){return this.all().includes(node)},
    removeAttribute(name){delete this[name]},scrollIntoView(){this.scrolled=true},
    all(){return [this,...this.children.flatMap(child=>child.all())]},
    querySelectorAll(selector){return this.all().filter(el=>selector.split(',').includes(el.tag))},
    querySelector(selector){return this.querySelectorAll(selector)[0]}}
}
function view(t,app,site,{blocker,manualRequired,online=false,href='https://example.org/',storage=new Map()}={}){
  const events={},navigation=[]
  const location={href,replace:url=>navigation.push(url)}
  const sessionStorage={getItem:key=>storage.get(key),setItem:(key,item)=>storage.set(key,item),removeItem:key=>storage.delete(key)}
  const nodes={},get=id=>nodes[id]??=control(id)
  get('updateNotice').append(control('button'))
  get('updateNotice').append(control('span'))
  get('updateProgress').append(control('progress'))
  get('updateBanner').append(control('button'))
  get('updateBanner').append(control('span'))
  get('preferences').append(get('offlineSettings'))
  get('install').append(get('installContent'))
  get('install').showModal=()=>{get('install').open=true}
  get('installContent').append(get('appUpdates'))
  get('appUpdates').append(get('updateDetails'))
  for(const id of ['checkUpdate','verifyUpdate','updateMode']){
    get(id).tag=id==='updateMode'?'select':'button'
    get('appUpdates').append(get(id))
  }
  const select=site['index.html'].match(/<select id="updateMode"[^>]*>([\s\S]*?)<\/select>/)[1]
  const mode=get('updateMode')
  mode.options=Array.from(select.matchAll(/<option value="(\w+)"/g),match=>({value:match[1]}))
  get('preferences').reset=()=>{
    if(get('preferences').all().includes(mode))
      mode.value=(mode.options.find(option=>option.defaultSelected)||mode.options[0]).value
  }
  const service={controller:app.worker,addEventListener:(name,fn)=>events[name]=fn}
  const env={
    matchMedia:()=>({matches:false}),
    navigator:{serviceWorker:service,onLine:online},
    window:{isSecureContext:true,location,sessionStorage,history:{replaceState:(_,title,url)=>{location.href=url}},
      addEventListener:(name,fn)=>events[name]=fn},
    document:{getElementById:get,createElement:control,addEventListener(){},
      querySelector:()=>({content:JSON.parse(site['release.txt']).build})}
  }
  for(const [key,value] of Object.entries(env)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  const ready=Promise.withResolvers()
  const install=blocker?setupUpdates(ready.resolve,()=>{},blocker):setupInstall(ready.resolve,undefined,manualRequired)
  return {get,install,events,navigation,storage,location,ready:ready.promise,text:()=>get('updateDetails').all().map(el=>el.textContent).join(' '),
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

for(const initial of ['ask','automatic','manual'])test('Maximum Privacy updates this window from '+initial+' without polling',async t=>{
  const site=bundle(''),app=installation(site)
  await app.cycle()
  if(initial!=='ask')await app.send('mode',await app.send(),{mode:initial})
  if(initial==='automatic'){
    app.release(bundle('123-demo.apps.googleusercontent.com'))
    const checked=await app.send('check',await app.send())
    await app.send('accept',checked,{hash:checked.pending.hash})
    app.release(site)
  }
  const {get,install,ready,navigation}=view(t,app,site)
  await ready
  await new Promise(setImmediate) // Let the initial offline status check finish.
  const slot='fictional',data=new Map()
  const storage={get length(){return data.size},key:i=>[...data.keys()][i],getItem:k=>data.get(k)??null,
    setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
  const mode=get('updateMode')
  mode.addEventListener=()=>{}
  assert.equal(get('checkUpdate').disabled,initial==='automatic')
  const policy=protectUpdates(storage,slot,mode,navigator.serviceWorker)
  policy.onManual=install.onManual
  const start=app.requests.length
  navigator.onLine=true
  await changeMaximum({storage,slot,action:'enable',manualOnly:policy.manualOnly,makeLocal(){},check(){}})
  policy.display()
  install(get('offlineSettings'))
  assert.equal((await app.send()).mode,'manual')
  assert.equal(mode.value,'manual')
  assert.equal(app.requests.length,start)
  assert.match(get('modeHint').textContent,/Only check for app releases when you ask/)
  assert.equal(get('checkUpdate').disabled,false)
  await get('checkUpdate').onclick()
  assert.equal(get('updateResult').textContent,'You have the latest build.')
  assert.deepEqual(app.requests.slice(start).map(r=>r.path),['release.txt'])
  assert.deepEqual(navigation,[])
})

test('locking a journal keeps the saved installation mode when reopening Install & updates',async t=>{
  const site=bundle(''),app=installation(site)
  await app.cycle()
  const {get,install,ready}=view(t,app,site)
  await ready
  const mode=get('updateMode')
  for(const choice of ['automatic','manual','ask']){
    install(get('offlineSettings'))
    assert(get('preferences').all().includes(mode))
    mode.value=choice
    await mode.onchange()
    assert.equal((await app.send()).mode,choice)
    get('preferences').reset()
    get('installLink').onclick()
    assert(get('install').all().includes(mode))
    assert.equal(mode.value,choice)
    assert.equal(mode.value,(await app.send()).mode)
  }
})

const site=bundle('')
const current={...JSON.parse(site['release.txt']),hash:'a'.repeat(64)}
const next=nextVersion(current.history.at(-1))
const pending={...current,build:'f'.repeat(20),hash:'b'.repeat(64),history:[...current.history,
  {...next,title:'New tools',changes:'Better controls.',privacy:'No new sharing.',cost:'No additional fees.'}]}
const state={mode:'ask',current,pending,revision:7,skipped:[]}
const target={version:next.version,build:pending.build,hash:pending.hash}
const updated={...state,current:pending,pending:null,previous:current}
const newSite={...site,'release.txt':JSON.stringify(pending)}
const href='https://example.org/vip/?demo=1#daily'
const destination='https://example.org/vip/?demo=1&mm-reload=one-time#daily'
const targetKey='menumoir-reload-target-v1'
function worker(snapshot=state,handle){
  const messages=[]
  return {messages,worker:{postMessage(data,[port]){
    messages.push(data)
    if(data.action==='status'||data.action==='poll')port.postMessage({state:snapshot})
    else handle(data,port)
  }}}
}

test('review and rollback show public versions for old and new notes together',async t=>{
  const old={...current,history:current.history.slice(0,9)}
  const {get,ready,text}=view(t,worker({...state,current:old}),site)
  await ready
  assert.equal(get('updateBanner').querySelector('span').textContent,'Version '+next.displayVersion+' is ready to review.')
  assert(text().includes('Current version 0.9 · '+old.build))
  assert(text().includes('Version 1 · '+current.history[9].title))
  assert(text().includes('Version '+next.displayVersion+' · New tools'))
  await t.test('previous version',async t=>{
    const {get,ready,text}=view(t,worker({...updated,previous:old,planned:'previous'}),newSite)
    await ready
    assert.equal(get('updateBanner').querySelector('span').textContent,'Version 0.9 scheduled for next launch.')
    assert(text().includes('Next launch · Version 0.9'))
    assert(text().includes('Previous version 0.9 · '+old.build))
    assert(text().includes('Current version '+next.displayVersion+' · '+pending.build))
  })
})

test('recovery shows public versions beside exact build IDs',async t=>{
  const {get,ready}=view(t,worker(updated),newSite)
  await ready
  const status=control('p')
  document.querySelector=()=>status
  await import('../src/update.js')
  await t.waitFor(()=>assert(!get('previous').hidden))
  assert.equal(status.textContent,'Current version '+next.displayVersion+' · Build '+pending.build+
    '. Previous version '+appVersion(current)+' · Build '+current.build+'. Switching back enables manual checks.')
})

test('an unlabeled update from an older worker never shows the sequence as a version',async t=>{
  const download=structuredClone(pending)
  delete download.history.at(-1).displayVersion
  const {get,ready,text}=view(t,worker({...state,pending:download}),site)
  await ready
  assert.equal(get('updateBanner').querySelector('span').textContent,'Update is ready to review.')
  assert(text().includes('Version unavailable · New tools'))
})

test('file progress does not complete a request or enable duplicate clicks',async t=>{
  const started=Promise.withResolvers()
  const app=worker(state,(_,port)=>started.resolve(port))
  const {get,ready}=view(t,app,site)
  await ready
  const check=get('checkUpdate'),panel=get('updateProgress'),bar=panel.querySelector('progress')
  const done=check.onclick(),port=await started.promise
  assert(!panel.hidden&&panel.scrolled)
  assert.match(get('updatePhase').textContent,/Checking/)
  for(const [phase,count] of [['downloading',2],['verifying',3]]){
    port.postMessage({progress:{phase,done:count,total:4}})
    await t.waitFor(()=>assert.equal(bar.value,count))
    assert.equal(bar.max,4)
    assert.equal(get('updatePhase').textContent.toLowerCase(),phase+' files')
    assert.equal(get('updateCount').textContent,count+' of 4 files')
    assert(get('appUpdates').querySelectorAll('button,select').every(el=>el.disabled))
    await check.onclick()
  }
  assert.deepEqual(app.messages.map(m=>m.action),['status','check'])
  assert(app.messages.every(m=>m.progress===true))
  port.postMessage({error:'Download failed. Retry.'})
  await done
  assert(panel.hidden&&!check.disabled)
  assert.match(get('updateResult').textContent,/Download failed/)
})

test('reload checks for unsaved work before requesting a ticket and again just before navigation',async t=>{
  let reason='Save the meal first.'
  const app=worker(state,(_,port)=>{
    reason='Finish syncing first.'
    port.postMessage({state:{...state,reloadTicket:'one-time'}})
  })
  const {get,click,ready,navigation,storage}=view(t,app,site,{blocker:()=>reason})
  await ready
  await click('Update & Reload')
  assert.equal(app.messages.length,1)
  assert.equal(get('updateResult').textContent,reason)
  reason=''
  await click('Update & Reload')
  assert.equal(app.messages.length,2)
  assert.equal(get('updateResult').textContent,reason)
  assert.equal(document.activeElement,get('updateResult'))
  assert.equal(storage.size,0)
  assert.deepEqual(navigation,[])
  assert(get('updateProgress').hidden)
})

test('a queued release can reload once, preserving the route and saving only the exact release identity',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const queued={...state,planned:'pending'}
  const app=worker(queued,(_,port)=>port.postMessage({state:{...queued,reloadTicket:'one-time'}}))
  const {get,click,ready,navigation,storage}=view(t,app,site,{href})
  await ready
  const action=get('updateDetails').querySelectorAll('button').find(el=>el.className==='primary')
  assert.equal(action.textContent,'Update & Reload')
  await Promise.all([click('Update & Reload'),click('Update & Reload')])
  await click('Update & Reload')
  assert.deepEqual(app.messages.slice(1),[{action:'reload',type:'app-choice-v1',revision:7,hash:pending.hash,progress:true}])
  assert.deepEqual(navigation,[destination])
  assert.equal(storage.size,1)
  assert.deepEqual(JSON.parse(storage.get(targetKey)),target)
  assert(action.disabled&&get('updateNotice').hidden)
  assert.match(get('updatePhase').textContent,/Reloading/)
  t.mock.timers.tick(20000)
  assert(!action.disabled)
  assert.equal(storage.size,0)
  assert.match(get('updateResult').textContent,/try again/)
})

test('only the first matching startup shows success, and poll, status and opening settings cannot repeat it',async t=>{
  const storage=new Map([[targetKey,JSON.stringify(target)]])
  const app=worker(updated)
  const {get,install,location,ready,events}=view(t,app,newSite,{href:destination,storage})
  await ready
  assert.equal(location.href,href)
  assert.equal(storage.size,0)
  assert.equal(get('installStatus').textContent,'Current version '+next.displayVersion+' · Previous version '+appVersion(current)+' · Ready offline')
  const notice=get('updateNotice')
  assert(!notice.hidden)
  assert.equal(notice.querySelector('span').textContent,'Menumoir updated. You’re now using Version '+next.displayVersion+'.')
  notice.querySelector('button').onclick()
  install(get('offlineSettings'))
  navigator.onLine=true
  events.online()
  await t.waitFor(()=>assert(app.messages.some(m=>m.action==='poll')&&!get('verifyUpdate').disabled))
  assert(notice.hidden)
})

test('a legacy switch shows the release history without claiming a fresh reload',async t=>{
  const {get,ready}=view(t,worker(updated),newSite)
  await ready
  assert.match(get('installStatus').textContent,/Current version .*Previous version/)
  assert(get('updateNotice').hidden)
})

test('a ticket alone, a stale marker or a partial match can never report success',async t=>{
  for(const [name,marker,url,page] of [
    ['no target',null,destination,newSite],['no ticket',target,href,newSite],
    ['different hash',{...target,hash:current.hash},destination,newSite],
    ['different number',{...target,version:0},destination,newSite],
    ['different page build',target,destination,site]
  ])await t.test(name,async t=>{
    const storage=new Map(marker?[[targetKey,JSON.stringify(marker)]]:[])
    const {get,ready,location}=view(t,worker(updated),page,{storage,href:url})
    await ready
    assert.equal(location.href,href)
    assert.equal(storage.size,0)
    const notice=get('updateNotice')
    if(marker&&url===destination)assert.match(notice.querySelector('span').textContent,/Could not confirm/)
    else assert(notice.hidden)
  })
})

test('old workers, stale tickets and unavailable tab storage keep the next launch path available',async t=>{
  for(const [name,response] of [
    ['legacy error',{error:'Unsupported or damaged release information.'}],
    ['no ticket',{state}],
    ['another window',{error:'Close other Menumoir windows and try again.'}],
    ['wrong target',{state:{...state,pending:current,reloadTicket:'one-time'}}],
    ['storage',{state:{...state,reloadTicket:'one-time'}}]
  ])await t.test(name,async t=>{
    const app=worker(state,(_,port)=>port.postMessage(response))
    const {get,click,ready,navigation,text,storage}=view(t,app,site)
    await ready
    if(name==='storage')window.sessionStorage.setItem=()=>{throw Error()}
    await click('Update & Reload')
    if(name==='another window')assert.equal(get('updateResult').textContent,response.error)
    else if(name==='wrong target')assert.match(get('updateResult').textContent,/Review the latest/)
    else assert.match(get('updateResult').textContent,/Use on next launch/)
    assert.match(text(),/Use on next launch/)
    assert.equal(navigation.length,0)
    assert.equal(storage.size,0)
  })
})

test('incompatible downloads and queued rollbacks cannot reload a pending release',async t=>{
  for(const snapshot of [{...state,pending:{...pending,compatibility:99}},{...state,previous:pending,planned:'previous'}])
    await t.test(snapshot.planned||'incompatible',async t=>{
      const {ready,get}=view(t,worker(snapshot),site)
      await ready
      // Historical release notes can mention the action even when it is unavailable.
      const buttons=get('updateDetails').querySelectorAll('button')
      assert(!buttons.some(button=>button.textContent==='Update & Reload'))
    })
})

for(const initial of ['ask','automatic'])test('Maximum Privacy blocks polls if the worker still uses '+initial,async t=>{
  const site=bundle(''),app=installation(site)
  await app.cycle()
  if(initial==='automatic')await app.send('mode',await app.send(),{mode:initial})
  app.advance(600000)
  const start=app.requests.length,actions=[]
  const send=app.worker.postMessage
  app.worker.postMessage=(message,ports)=>{actions.push(message.action);send(message,ports)}
  app.full(true)
  const {get,ready,events}=view(t,app,site,{manualRequired:()=>true,online:true})
  await ready
  await new Promise(setImmediate)
  assert.deepEqual(actions,['status'])
  assert.equal(get('updateMode').value,'manual')
  assert.match(get('modeHint').textContent,/Automatic checks paused/)
  events.online()
  await t.waitFor(()=>assert(actions.length>=2&&!get('checkUpdate').disabled))
  assert.deepEqual(actions,['status','status'])
  await get('checkUpdate').onclick()
  await t.waitFor(()=>assert(!get('checkUpdate').disabled))
  assert(!actions.includes('check'))
  assert.equal(app.requests.length,start)
  assert.equal((await app.send()).mode,initial)
  app.full(false)
  await get('checkUpdate').onclick()
  assert.equal((await app.send()).mode,'manual')
  assert.match(get('modeHint').textContent,/Only check for app releases when you ask/)
  assert.deepEqual(app.requests.slice(start).map(r=>r.path),['release.txt'])
  assert(!actions.includes('poll'))
})

test('manual recovery explains and respects an existing queued change',async t=>{
  const site=bundle(''),app=installation(site)
  await app.cycle()
  await app.send('mode',await app.send(),{mode:'automatic'})
  app.release(bundle('123-demo.apps.googleusercontent.com'))
  const next=await app.send('check',await app.send())
  if(!next.planned)await app.send('accept',next,{hash:next.pending.hash})
  app.full(true)
  const start=app.requests.length
  const {ready,get,click}=view(t,app,site,{manualRequired:()=>true,online:true})
  await ready
  await new Promise(setImmediate)
  assert(get('checkUpdate').disabled)
  assert.match(get('modeHint').textContent,/Cancel version change first.*Then choose Check for updates/)
  assert.equal((await app.send()).planned,'pending')
  app.full(false)
  await click('Cancel version change')
  assert(!get('checkUpdate').disabled)
  assert.doesNotMatch(get('modeHint').textContent,/Cancel version change/)
  assert.equal(app.requests.length,start)
  await get('checkUpdate').onclick()
  const final=await app.send()
  assert.equal(final.mode,'manual')
  assert(!final.planned)
  assert.deepEqual(app.requests.slice(start).map(r=>r.path),['release.txt'])
})

test('version history labels signed legacy notes without renumbering the manifest',async t=>{
  const site=bundle(''),app=installation(site)
  await app.cycle()
  const {get,ready}=view(t,app,site)
  await ready
  const history=get('updateDetails').children.find(child=>child.children[0]?.textContent==='Version history')
  const labels=history.all().filter(el=>el.tag==='strong').map(el=>el.textContent.split(' · ')[0])
  assert.deepEqual(labels.slice(-10),['Version 1',...Array.from({length:9},(_,i)=>'Version 0.'+(9-i))])
  assert.deepEqual((await app.send()).current.history.slice(0,10).map(x=>x.version),[1,2,3,4,5,6,7,8,9,10])
})

test('without an offline copy the window starts with Reload now, which never drops open work',async t=>{
  const site=bundle(''),nodes={},get=id=>nodes[id]??=control(id)
  get('installContent').append(get('appUpdates'))
  get('install').showModal=()=>{}
  for(const id of ['updateNotice','updateBanner'])get(id).append(control('button'))
  let reloads=0,reason='Save your changes first.'
  const labels=[],env={matchMedia:()=>({matches:false}),
    navigator:{onLine:false,serviceWorker:{controller:null,addEventListener(){},register:async()=>{throw Error('Blocked')}}},
    window:{isSecureContext:true,location:{href:'https://example.org/',reload:()=>reloads++},sessionStorage:{getItem(){},removeItem(){}},history:{},addEventListener(){}},
    document:{getElementById:get,createElement:control,addEventListener(){},querySelector:()=>({content:'fixture'})}}
  for(const [key,value] of Object.entries(env)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  const show=setupInstall(label=>labels.push(label),()=>reason)
  await new Promise(resolve=>setTimeout(resolve))
  assert.deepEqual(labels,['Unavailable'])
  assert.match(get('installStatus').textContent,/^To get the latest version, reload while online\./)
  assert.equal(get('reloadNow').hidden,false)
  get('reloadNow').onclick()
  assert.match(get('reloadRefused').textContent,/offline/)
  env.navigator.onLine=true
  get('reloadNow').onclick()
  assert.equal(get('reloadRefused').textContent,reason)
  assert.equal(reloads,0)
  show()
  assert.equal(get('reloadRefused').textContent,'')
  reason=''
  get('reloadNow').onclick()
  assert.equal(reloads,1)
  assert.match(site['index.html'],/id="reloadNow" hidden>Reload now</)
  // The Password typed on the unlock page must not hold back the reload it led to.
  assert.match(site['app.mjs'],/\$\('loginUpdate'\)\.onclick=\(\)=>\{\s*\$\('password'\)\.value=''/)
})
