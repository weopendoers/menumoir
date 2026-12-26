import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {change,combine,derive,seal,unseal,summary} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'
import {journalSync,syncRetries} from '../src/journal-sync.mjs'
import {addDays,today} from '../src/web/ui.mjs'

const day=addDays(today(),-3)
const meal={local:day+'T10:00',zone:'UTC',source:'manual',name:'Test oats',notes:'',amounts:{kcal:180}}
const base=change([],crypto.randomUUID(),meal)
const keys=await derive('Fictional passphrase')
const row=name=>({...meal,name,id:crypto.randomUUID(),version:0,nutrients:meal.amounts})
function device(history=[base]){
  let events=history,disk,opening=true,failWrite=false
  const requests=[],pending=[],errors=[]
  const second=Promise.withResolvers()
  const persist=async next=>{
    const blob=await seal(next,keys)
    if(failWrite)throw Error('No space')
    disk=blob
    events=next
  }
  const store=journal({history:()=>events,status:()=>({}),model:()=>null,deferReports:()=>opening,
    sync:()=>sync.request(),save:async changes=>{
      await persist(combine(events,changes))
      void sync.request()
    }})
  const sync=journalSync({history:()=>events,serial:store.serial,
    exchange(snapshot){
      const {promise,resolve,reject}=Promise.withResolvers()
      requests.push({snapshot,reply:remote=>resolve({events:combine(snapshot,remote)}),reject})
      if(requests.length===2)second.resolve()
      return promise
    },
    async commit(next,result,more){
      if(next.length!==events.length)await persist(next)
      pending.push(more)
    },
    failed:error=>errors.push(error.message),updated:()=>{opening=false}})
  return {store,sync,requests,pending,errors,second:second.promise,history:()=>events,read:async()=>(await unseal(disk,keys)).events,
    setFull:value=>{failWrite=value}}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve))

test('only the explicitly requested exchange may ask for a Drive folder',async()=>{
  const observed=[]
  const sync=journalSync({serial:fn=>fn(),history:()=>[],
    async exchange(events,check,interactive){
      observed.push(interactive)
      if(observed.length===1)void sync.request(true)
      if(observed.length===2)void sync.request()
      return {events}
    },commit(){},failed:assert.fail,updated(){}})
  await sync.request()
  await sync.request(true)
  await sync.request()
  assert.deepEqual(observed,[false,true,false,true,false])
})

test('slow sync never holds the view or save queue, even during manual sync',async()=>{
  const d=device()
  const done=d.store.api('sync')
  const state=await d.store.api('state?view=daily&day='+day)
  assert.equal(state.entries[0].name,meal.name)
  assert.equal(state.hasSummaryArchive,false)
  assert.equal(d.history().length,1)
  await d.store.api('entry',row('Coffee'))
  await d.store.api('goal',{previous:'',note:'Example goal'})
  assert.equal((await d.read()).length,3)
  assert.equal(d.requests.length,1)
  const remote=change([],crypto.randomUUID(),{...meal,name:'Toast'})
  d.requests[0].reply([remote])
  await d.second
  assert.equal(d.requests.length,2)
  assert.equal(d.requests[1].snapshot.length,4)
  assert.deepEqual(d.pending,[true])
  d.requests[1].reply([remote])
  await done
  assert.deepEqual(d.pending,[true,false])
  assert.equal((await d.read()).length,4)
  assert.deepEqual(d.errors,[])
  assert.equal(d.sync.running(),false)
  assert.equal((await d.store.api('state')).hasSummaryArchive,true)
  d.sync.cancel()
})

test('equal length histories retain both edits or a delete and an edit, even after reopening',async()=>{
  for(const deleting of [true,false]){
    const d=device()
    const done=d.sync.request()
    const original=(await d.store.api('state')).entries[0]
    await d.store.api(deleting?'remove':'entry',{...original,name:'Local edit'})
    const remote=change([base],base.id,{...meal,name:'Remote edit'})
    d.requests[0].reply([base,remote])
    await d.second
    const persisted=await d.read()
    assert.equal(persisted.length,3)
    const {meals,conflicts}=summary(persisted,day)
    assert.equal(meals.length,0)
    assert.deepEqual(conflicts[0].map(e=>e.value?.name),[deleting?undefined:'Local edit','Remote edit'])
    await assert.rejects(d.store.api('remove',original),/Journal changed/)
    d.requests[1].reply([base,remote])
    await done
    assert.deepEqual(d.errors,[])
  }
})

test('failed upload survives refresh and a retry includes saves made during the retry',async()=>{
  const first=device()
  const done=first.sync.request()
  await first.store.api('entry',row('Juice'))
  first.requests[0].reject(Error('Offline'))
  await done
  assert.deepEqual(first.errors,['Offline'])
  const d=device(await first.read())
  const retry=d.sync.request()
  await d.store.api('entry',row('Bread'))
  assert.equal(d.requests[0].snapshot.length,2)
  d.requests[0].reply([base])
  await d.second
  assert.equal(d.requests[1].snapshot.length,3)
  d.requests[1].reply([])
  await retry
  assert.deepEqual(d.history().map(e=>e.value.name),['Test oats','Juice','Bread'])
  assert.deepEqual(d.pending,[true,false])
})

test('offline Trends edits survive restart and a second reorder while the retry is in flight',async()=>{
  const {trendChanges,trendState}=await import('../src/overview.mjs')
  const original=['kcal','fiber'],added=['kcal','fiber','sodium'],reordered=['sodium','kcal','fiber']
  const baseline=[base,...trendChanges([],original)]
  let remote=baseline
  const first=device(baseline)
  const trends=async d=>(await d.store.api('state?view=trends&day='+day)).trends
  await first.store.api('trends',{layout:added,previous:trendState(remote).revisions})
  const done=first.sync.request()
  first.requests[0].reject(Error('Offline'))
  await done
  assert.deepEqual(first.errors,['Offline'])
  assert.deepEqual(trendState(remote).layout,original)
  const d=device(await first.read())
  const saved=await trends(d)
  assert.deepEqual(saved.layout,added)
  assert.deepEqual(saved,trendState(first.requests[0].snapshot))
  const retry=d.sync.request()
  await tick()
  await d.store.api('trends',{layout:reordered,previous:saved.revisions})
  const latest=await trends(d)
  assert.deepEqual(latest.layout,reordered)
  remote=combine(remote,d.requests[0].snapshot)
  assert.deepEqual(trendState(remote),saved)
  d.requests[0].reply(remote)
  await d.second
  assert.deepEqual(d.pending,[true])
  remote=combine(remote,d.requests[1].snapshot)
  d.requests[1].reply(remote)
  await retry
  assert.deepEqual(d.pending,[true,false])
  assert.deepEqual(d.errors,[])
  assert.deepEqual(trendState(remote),latest)
  assert.equal(remote.length,baseline.length+4) // Each layout save adds two revisions.
  const persisted=await d.read()
  assert.deepEqual(persisted,remote)
  assert.deepEqual(await trends(device(persisted)),latest)
})

test('a late response cannot enter another session or replace a newer snapshot',async()=>{
  const d=device()
  const old=d.sync.request()
  await tick()
  d.sync.cancel()
  const next=d.sync.request()
  await tick()
  d.requests[0].reply([change([],crypto.randomUUID(),meal)])
  await old
  assert.equal(d.sync.running(),true)
  assert.deepEqual(d.pending,[])
  d.requests[1].reply([])
  await next
  assert.deepEqual(d.history(),[base])
  assert.deepEqual(d.errors,[])
})

test('a local storage error never confirms a save or marks a failed merge as synced',async()=>{
  const d=device()
  const done=d.sync.request()
  await d.store.api('entry',row('Bread'))
  d.setFull(true)
  await assert.rejects(d.store.api('entry',row('Toast')),/No space/)
  d.requests[0].reply([change([],crypto.randomUUID(),meal)])
  await done
  assert.deepEqual(d.errors,['No space'])
  assert.deepEqual(d.pending,[])
  assert.deepEqual(await d.read(),d.history())
  assert.equal(d.history().length,2)
})

test('an old conflict choice cannot silently resolve a third version arriving later',async()=>{
  const local=change([base],base.id,null)
  const remote=change([base],base.id,{...meal,name:'Granola'})
  const earlier=[base,local,remote]
  const shown=summary(earlier,day).conflicts[0]
  const extra=change([base],base.id,{...meal,name:'Cereal'})
  const d=device([...earlier,extra])
  await assert.rejects(d.store.resolveConflict(shown,local),/Journal changed/)
  const current=summary(d.history(),day).conflicts[0]
  assert.equal(current.length,3)
  await d.store.resolveConflict(current,remote)
  const reopened=await d.read()
  assert.equal(reopened.length,5)
  assert.deepEqual(reopened.at(-1).parents,[local.rev,remote.rev,extra.rev])
  assert.equal(summary(reopened,day).meals[0].value.name,'Granola')
  d.sync.cancel()
})

test('a provider waiting for a response cannot block a local meal save',async()=>{
  const slow=Promise.withResolvers()
  let events=[]
  const store=journal({history:()=>events,model:()=>null,analyze:()=>slow.promise,
    save:async rows=>{events=combine(events,rows)}})
  const photo=store.api('photo',new FormData())
  await store.api('entry',row('Toast'))
  assert.equal(events.length,1)
  slow.resolve(meal)
  await photo
  assert.equal(events.length,1)
})

test('temporary failures retry with growing waits, a save tries at once and other errors stay paused',()=>{
  const calls=[],jobs=new Map()
  let id=0
  const retries=syncRetries(()=>calls.push('sync'),{
    setTimeout(fn,ms){jobs.set(++id,{fn,ms});return id},
    clearTimeout(key){jobs.delete(key)}
  })
  const network={retryable:true}
  for(const seconds of [15,30,60,120,300,600,600,600]){
    assert.equal(retries.failed(network),seconds)
    assert(retries.blocked())
    retries.failed(network)
    assert.equal(jobs.size,1)
    const job=jobs.get(id)
    assert.equal(job.ms,seconds*1000)
    jobs.delete(id)
    job.fn()
    assert(!retries.blocked())
  }
  assert.equal(calls.length,8)
  retries.reset()
  assert.equal(retries.failed(network),15)
  retries.wake()
  assert(!retries.blocked())
  assert.equal(jobs.size,0)
  assert.equal(retries.failed(network),30,'Saving often does not shorten the waits')
  retries.reset()
  assert.equal(jobs.size,0)
  retries.failed(Error('Sync paused. Keep the Menumoir folder private.'))
  assert(retries.blocked())
  assert.equal(jobs.size,0)
  retries.wake()
  assert(retries.blocked(),'A save never ends a pause that protects the journal')
  retries.reset()
  assert(!retries.blocked())
})

test('a saved meal and a new connection end the wait in the app',()=>{
  const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
  assert.match(app,/async function save\(changes\)[^]*?await cache\([^]*?retries\.wake\(\)\n {2}if\(mode==='drive'\)void requestSync\(\)/)
  assert.match(app,/addEventListener\('online',\(\)=>\{retries\.wake\(\);pull\(\)/)
})

test('version hints only wake the same idle session and never confirm a sync',async()=>{
  const {journalWatch}=await import('../src/journal-sync.mjs')
  let session,reply,calls=0,syncs=0
  const failures=[]
  const probe=journalWatch({current:()=>session,changed:()=>{
    calls++
    reply=Promise.withResolvers()
    return reply.promise
  },refresh:()=>syncs++,failed:error=>failures.push(error.message)})
  await probe()
  assert.equal(calls,0)
  session={}
  const stale=probe()
  await probe()
  assert.equal(calls,1)
  session={}
  reply.resolve(true)
  await stale
  const quiet=probe()
  reply.resolve(false)
  await quiet
  assert.equal(syncs,0)
  const active=probe()
  reply.resolve(true)
  await active
  assert.equal(syncs,1)
  const lost=probe()
  session=null
  reply.reject(Error('Old connection'))
  await lost
  session={}
  const retry=probe()
  reply.reject(Error('Temporary failure'))
  await retry
  assert.deepEqual(failures,['Temporary failure'])
})
