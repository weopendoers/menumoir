import assert from 'node:assert/strict'
import test from 'node:test'
import {bundle} from '../build.mjs'
import {combine} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'
import {changeMaximum,manualRequired,maximumSuffix} from '../src/maximum-privacy.mjs'
import {usageCounts} from '../src/usage-counts.mjs'
import {deletionKey} from '../src/deletion-flow.mjs'

const key='od.counts.v1',root='menumoir-pwa-v1:/',slot=root+':account:fictional'
const pref='od.basic.v2',veto='od.basic.off.v2',state='od.counts.days.v1'
function browser(items=new Map(),policy){
  const controls=new Map(),posts=[]
  const get=id=>{
    if(!controls.has(id))controls.set(id,{})
    return controls.get(id)
  }
  const w=Object.assign(new EventTarget(),{
    document:Object.assign(new EventTarget(),{getElementById:get,visibilityState:'visible',
      referrer:'https://www.google.com/search?q=fictional-secret'}),
    location:new URL('https://menumoir.weopendoers.org/#daily'),
    navigator:{onLine:true},AbortSignal,
    localStorage:{get length(){return items.size},key:i=>[...items.keys()][i],
      getItem:key=>items.get(key)??null,setItem:(key,value)=>items.set(key,value),removeItem:key=>items.delete(key)},
    fetch:async(url,options)=>{posts.push({url,...options})
      if(options.method==='GET')return policy
      throw Error('unreachable')},
    unlocked:true
  })
  const counts=usageCounts({active:()=>w.unlocked,restricted:()=>manualRequired(w.localStorage,root)},w)
  const basic=get('countsBasic'),box=get('countsEnabled')
  const change=input=>on=>{input.checked=on;input.onchange()}
  return {w,items,posts,counts,basic,box,get,choose:change(box),share:change(basic),
    storage(key){w.dispatchEvent(Object.assign(new Event('storage'),{key,newValue:w.localStorage.getItem(key)}))}}
}

test('the sample has an inert control and no data collection code, both personal routes disclose before the choice',()=>{
  const files=bundle()
  for(const route of ['index.html','vip/index.html','demo.html']){
    const page=files[route]
    assert.match(page,/id="countsScope"[^]*?Cloudflare[^]*?90 days[^]*?id="countsBasic" disabled[^]*?180 days[^]*?id="countsEnabled" disabled/)
  }
  assert(!Object.keys(files).some(path=>/^sample-assets\/(usage-)?counts\.js$/.test(path)))
})

test('only new journals check the regional default and skipping it persists without a check',async()=>{
  const {counts,posts,basic,box,items,w,get}=browser(new Map(),{status:204})
  assert(counts.canDefault())
  counts.start(false)
  assert.match(get('countsStatus').textContent,/Checking/)
  await new Promise(setImmediate)
  assert(basic.checked&&!box.checked&&!box.disabled)
  assert.deepEqual(posts.map(p=>[p.method,p.headers['X-OD-Count'],p.body]),[
    ['GET','policy',undefined],['POST','2-auto','page_view via_search']
  ])
  for(const post of posts){
    assert.equal(post.url,'https://menumoir.weopendoers.org/_od/count')
    assert.equal(post.credentials,'omit')
    assert.equal(post.referrerPolicy,'no-referrer')
    assert.equal(post.redirect,'error')
  }
  counts.record('workflow_complete')
  assert.equal(posts[2].body,'workflow_complete')
  w.location.hash='#fictional-fragment'
  counts.record('workflow_complete')
  assert.equal(posts.length,3)
  assert.deepEqual([...items],[[pref,'auto']])
  const skipped=browser()
  skipped.counts.start(true)
  assert.deepEqual([...skipped.items],[[veto,'1']])
  const reopened=browser(skipped.items)
  reopened.counts.start()
  assert(!reopened.basic.checked&&reopened.box.disabled)
  assert.deepEqual([...skipped.posts,...reopened.posts],[])
})

test('a late policy response cannot undo a refusal or Maximum Privacy and unknown regions require a choice',async()=>{
  for(const refusal of ['other tab','here','maximum','unknown']){
    let resolve
    const {counts,posts,items,storage,basic,box,get}=browser(new Map(),new Promise(done=>{resolve=done}))
    counts.start(false)
    if(refusal==='here'){
      assert(!get('countsDecline').hidden)
      get('countsDecline').onclick()
      assert(get('countsDecline').hidden)
    }
    if(refusal==='other tab')browser(items).counts.clear()
    if(refusal==='maximum'){
      items.set(slot+maximumSuffix,'invalid')
      storage(slot+maximumSuffix)
    }
    resolve({status:refusal==='unknown'?403:204})
    await new Promise(setImmediate)
    assert(!basic.checked&&box.disabled)
    counts.record('workflow_complete')
    assert.deepEqual(posts.map(p=>p.method),['GET'])
    assert.equal(items.get(refusal==='unknown'?pref:veto),refusal==='unknown'?'auto':'1')
  }
})

test('older journals remain off without prior consent and keep only valid grants',()=>{
  const {counts,posts,items,box,basic,w,share,choose}=browser()
  counts.start()
  counts.record('workflow_complete')
  assert.deepEqual([basic.checked,box.disabled,items.size,posts.length],[false,true,0,0])
  choose(true)
  assert(!box.checked)
  share(true)
  assert.equal(posts[0].headers['X-OD-Count'],'2-basic')
  assert.deepEqual([...items],[[pref,'on']])
  choose(true)
  counts.start()
  assert.equal(posts.length,1)
  counts.record('workflow_complete')
  assert.equal(posts[1].headers['X-OD-Count'],'2-return')
  assert.match(posts[1].body,/session_start source_search .*first_seen .*activated/)
  assert.deepEqual([...items.keys()].sort(),[pref,state,key])
  w.location.pathname='/vip/'
  counts.refresh()
  counts.record('workflow_complete')
  assert(box.checked&&!box.disabled)
  choose(false)
  assert.deepEqual([...items],[[pref,'on']])
  assert(box.disabled)
  share(false)
  assert.deepEqual([...items],[[veto,'1']])
  w.location.pathname='/'
  w.navigator.globalPrivacyControl=true
  share(true)
  assert(!basic.checked)
  assert.equal(posts.length,2)
  for(const days of [1,180]){
    const legacy=browser(new Map([[key,JSON.stringify({yes:true,since:Date.now()-days*86400000})]]))
    legacy.counts.start()
    assert.equal(legacy.posts.length,days===1?1:0)
    assert.equal(legacy.box.checked,days===1)
    assert.equal(legacy.basic.checked,days===1)
  }
})

test('failed withdrawal pauses this tab, reports the problem and allows retry without clearing journal data',()=>{
  const {counts,posts,w,get,basic,items,share,choose}=browser()
  counts.start()
  share(true)
  choose(true)
  const remove=w.localStorage.removeItem
  w.localStorage.removeItem=()=>{throw Error('Storage blocked')}
  choose(false)
  assert(basic.checked&&!basic.disabled)
  assert.match(get('countsStatus').textContent,/paused.*turn this off again/)
  counts.record('workflow_complete')
  assert.equal(posts.length,1)
  w.localStorage.removeItem=remove
  share(false)
  assert(!basic.checked)
  assert.deepEqual([...items],[[veto,'1']])
})

test('a stale return event cannot survive reauthorization and expiry leaves only basic counts',t=>{
  let now=Date.UTC(2026,0,1,12)
  t.mock.method(Date,'now',()=>now)
  const {counts,posts,w,items,share,choose}=browser()
  counts.start()
  share(true)
  choose(true)
  let queued
  w.navigator.locks={request:async(_,work)=>{queued=work}}
  counts.record('workflow_failed')
  delete w.navigator.locks
  choose(false)
  now+=1000
  choose(true)
  queued()
  assert.equal(posts.length,1)
  counts.record('workflow_complete')
  now+=86400000
  w.document.dispatchEvent(new Event('visibilitychange'))
  assert.match(posts.at(-1).body,/source_direct .*return_day retained_d1/)
  now+=179*86400000
  w.document.dispatchEvent(new Event('visibilitychange'))
  counts.record('workflow_complete')
  assert.equal(posts.length,4)
  assert.equal(posts.at(-1).body,'workflow_complete')
  assert.deepEqual([...items],[[pref,'on']])
})

test('Maximum Privacy in any journal blocks queued saves and disables both choices across tabs and mode changes',async()=>{
  const {w,box,basic,share,choose,items,counts,posts,storage}=browser()
  counts.start()
  share(true)
  choose(true)
  let delayed
  w.navigator.locks={request:async(_,work)=>{delayed=work}}
  counts.record('workflow_complete')
  const change=(action,previous)=>changeMaximum({storage:w.localStorage,slot,previous,action,
    check(){},manualOnly(){},makeLocal(){}})
  const enabled=await change('enable')
  delayed()
  assert.equal(posts.length,1)
  storage(slot+maximumSuffix)
  assert(!items.has(key)&&!items.has(state)&&basic.disabled&&box.disabled&&!box.checked)
  await change('disable',enabled)
  storage(slot+maximumSuffix)
  assert(!basic.checked&&!basic.disabled&&box.disabled)
  share(true)
  assert.equal(items.get(pref),'on')
  items.set(deletionKey,'pending')
  storage(deletionKey)
  assert.equal(items.get(veto),'1')
})

test('a stale activity write cannot revive withdrawn consent after either tab reloads',()=>{
  const first=browser(),second=browser(first.items)
  first.counts.start()
  second.counts.start()
  first.share(true)
  first.choose(true)
  second.counts.record('feature_used')
  assert.match(second.posts[0].body,/feature_used .*adopted/)
  const save=second.w.localStorage.setItem
  second.w.localStorage.setItem=(name,value)=>{
    if(name===state)first.share(false)
    save(name,value)
  }
  second.counts.record('workflow_complete')
  assert.deepEqual([...first.items],[[veto,'1']])
  assert.equal(second.posts.length,1)
  for(const tab of [first,second]){
    const reload=browser(tab.items)
    reload.counts.start()
    reload.counts.record('workflow_complete')
    assert.equal(reload.posts.length,0)
  }
})

test('entry save and favorite actions report only durable outcomes and never wait for the collector',async()=>{
  const {counts,posts,items,share,w}=browser()
  counts.start()
  share(true)
  let events=[],fail=true
  const {api}=journal({history:()=>events,record:counts.record,model:()=>null,save:async changes=>{
    if(fail)throw Error('fictional storage issue')
    events=combine(events,changes)
  }})
  const entry={id:crypto.randomUUID(),local:'2026-02-05T09:00',zone:'UTC',source:'manual',
    version:0,name:'Fictional pie',notes:'fictional notes',nutrients:{kcal:200}}
  await assert.rejects(api('entry',entry),/storage issue/)
  assert.equal(events.length,0)
  fail=false
  await api('entry',entry)
  const data={id:entry.id,version:events[0].rev,favorite:true}
  await api('meal-favorite',data)
  await api('meal-favorite',data)
  await api('meal-favorite',{...data,favorite:false})
  assert.deepEqual(posts.map(post=>post.body.split(' ')[0]),['page_view','workflow_failed','workflow_complete','feature_used'])
  assert.doesNotMatch(JSON.stringify([posts,...items]),/fictional|pie|2026-02-05/i)
  counts.record('fictional secret')
  w.unlocked=false
  counts.record('workflow_complete')
  w.unlocked=true
  w.navigator.onLine=false
  counts.record('workflow_complete')
  w.navigator.onLine=true
  items.set(veto,'1')
  counts.record('workflow_complete')
  assert.equal(posts.length,4)
})

test('a saved return grant stays visible and revocable while the regional default is paused',async()=>{
  const items=new Map([[pref,'auto'],[key,JSON.stringify({yes:true,since:Date.now()})]])
  const {counts,basic,box,posts,choose,get}=browser(items,{status:403})
  counts.start()
  await new Promise(setImmediate)
  assert(!basic.checked&&box.checked&&!box.disabled)
  assert.match(get('countsStatus').textContent,/Return visits paused/)
  choose(false)
  assert(!box.checked&&box.disabled)
  assert.deepEqual([...items],[[pref,'auto']])
  get('countsDecline').onclick()
  assert.deepEqual([...items],[[veto,'1']])
  assert.deepEqual(posts.map(p=>p.method),['GET'])
})
