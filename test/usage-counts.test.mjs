import assert from 'node:assert/strict'
import test from 'node:test'
import {bundle} from '../build.mjs'
import {combine} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'
import {changeMaximum,manualRequired,maximumSuffix} from '../src/maximum-privacy.mjs'
import {usageCounts} from '../src/usage-counts.mjs'
import {deletionKey} from '../src/deletion-flow.mjs'

const key='od.counts.v1',root='menumoir-pwa-v1:/',slot=root+':account:fictional'
function browser(){
  const items=new Map(),controls=new Map(),posts=[]
  const get=id=>{
    if(!controls.has(id))controls.set(id,{})
    return controls.get(id)
  }
  const w=Object.assign(new EventTarget(),{
    document:Object.assign(new EventTarget(),{getElementById:get,visibilityState:'visible',
      referrer:'https://www.google.com/search?q=fictional-secret'}),
    location:new URL('https://menumoir.weopendoers.org/#fictional-fragment'),
    navigator:{onLine:true},AbortSignal,
    localStorage:{get length(){return items.size},key:i=>[...items.keys()][i],
      getItem:key=>items.get(key)??null,setItem:(key,value)=>items.set(key,value),removeItem:key=>items.delete(key)},
    fetch:async(url,options)=>{posts.push({url,...options});throw Error('unreachable')},
    unlocked:true
  })
  const counts=usageCounts({active:()=>w.unlocked,restricted:()=>manualRequired(w.localStorage,root)},w)
  const box=get('countsEnabled')
  return {w,items,posts,counts,box,get,choose(on){box.checked=on;box.onchange()},
    storage(key){w.dispatchEvent(Object.assign(new Event('storage'),{key,newValue:w.localStorage.getItem(key)}))}}
}

test('the sample has an inert control and no data collection code, both personal routes disclose before the choice',()=>{
  const files=bundle()
  for(const route of ['index.html','vip/index.html','demo.html']){
    const page=files[route]
    assert.match(page,/id="countsScope"[^]*?Cloudflare[^]*?90 days[^]*?180 days[^]*?id="countsEnabled" disabled/)
  }
  assert(!Object.keys(files).some(path=>/^sample-assets\/(usage-)?counts\.js$/.test(path)))
})

test('consent is local and revocable, including in the VIP route or when a privacy signal blocks sends',()=>{
  const {counts,posts,items,box,w,choose}=browser()
  counts.start()
  counts.record('workflow_complete')
  assert.deepEqual([box.checked,items.size,posts.length],[false,0,0])
  choose(true)
  counts.start()
  assert.equal(posts.length,1)
  assert.match(posts[0].body,/page_view .*source_search/)
  assert.equal(posts[0].url,'https://menumoir.weopendoers.org/_od/count')
  assert.equal(posts[0].credentials,'omit')
  assert.equal(posts[0].referrerPolicy,'no-referrer')
  assert.equal(posts[0].redirect,'error')
  assert.equal(posts[0].headers['X-OD-Count'],'1')
  assert.deepEqual([...items.keys()].sort(),['od.counts.days.v1',key])
  w.location.pathname='/vip/'
  counts.refresh()
  counts.record('workflow_complete')
  assert(box.checked&&!box.disabled)
  choose(false)
  assert.equal(items.size,0)
  assert(box.disabled)
  w.location.pathname='/'
  w.navigator.globalPrivacyControl=true
  choose(true)
  assert(!box.checked)
  assert.equal(posts.length,1)
})

test('failed withdrawal pauses this tab, reports the problem and allows retry without clearing journal data',()=>{
  const {counts,posts,w,get,box,items,choose}=browser()
  counts.start()
  choose(true)
  const remove=w.localStorage.removeItem
  w.localStorage.removeItem=()=>{throw Error('Storage blocked')}
  choose(false)
  assert(box.checked&&!box.disabled)
  assert.match(get('countsStatus').textContent,/paused.*turn this off again/)
  counts.record('workflow_complete')
  assert.equal(posts.length,1)
  w.localStorage.removeItem=remove
  choose(false)
  assert(!box.checked)
  assert.equal(items.size,0)
})

test('a queued observation cannot survive a new consent and a long-running tab stops at 180 days',t=>{
  let now=Date.UTC(2026,0,1,12)
  t.mock.method(Date,'now',()=>now)
  const {counts,posts,w,items,choose}=browser()
  counts.start()
  choose(true)
  let queued
  w.navigator.locks={request:async(_,work)=>{queued=work}}
  counts.record('workflow_failed')
  delete w.navigator.locks
  choose(false)
  now+=1000
  choose(true)
  queued()
  assert.deepEqual(posts.map(post=>post.body.split(' ')[0]),['page_view','page_view'])
  now+=86400000
  w.document.dispatchEvent(new Event('visibilitychange'))
  assert.match(posts.at(-1).body,/source_direct .*return_day retained_d1/)
  now+=179*86400000
  w.document.dispatchEvent(new Event('visibilitychange'))
  counts.record('workflow_complete')
  assert.equal(posts.length,3)
  assert.equal(items.size,0)
})

test('Maximum Privacy in any journal blocks a queued save and withdraws approval even across tabs and mode changes',async()=>{
  const {w,box,choose,items,counts,posts,storage}=browser()
  counts.start()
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
  assert(!items.has(key)&&!items.has('od.counts.days.v1')&&box.disabled&&!box.checked)
  await change('disable',enabled)
  storage(slot+maximumSuffix)
  assert(!box.checked&&!box.disabled)
  choose(true)
  assert(items.has(key))
  items.set(deletionKey,'pending')
  storage(deletionKey)
  assert(!items.has(key))
})

test('entry save and favorite actions report only durable outcomes and never wait for the collector',async()=>{
  const {counts,posts,items,choose,w}=browser()
  counts.start()
  choose(true)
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
  items.delete(key)
  counts.record('workflow_complete')
  assert.equal(posts.length,4)
})
