import test from 'node:test'
import assert from 'node:assert/strict'
import {change,derive,mergeHistory,openJournalFile,seal} from '../src/core.mjs'
import {drive} from '../src/drive.mjs'
import {exportBackup,planRestore} from '../src/journal-backup.mjs'
import {journalSync} from '../src/journal-sync.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {applyUpdate} from '../src/meal-follow-up.mjs'
import {authorizedDrive,insert,listing} from './drive-fixture.mjs'

const pass='Fictional storage source'
const keys=await derive(pass)
const meal={name:'Test oats',notes:'',local:'2026-12-19T23:55',zone:'America/Los_Angeles',
  offset:'-08:00',source:'text',amounts:{kcal:185,fiber:0}}
const followUp={original:'A bowl of oats',turns:[{text:'Added cinnamon',photos:0,change:'Included cinnamon'}],fixed:['fiber']}
const root=change([],crypto.randomUUID(),meal)
const full=change([root],root.id,{...meal,followUp})
const legacy={...full,value:meal}
const original=[root,legacy],complete=[root,full]
const check=()=>{}

function browserStore(keys){
  let snapshot='',writes=[],competing
  const blocks=new Map()
  const storage={getItem:()=>snapshot,setItem:(_,value)=>{snapshot=value}}
  const io={
    async read(ids){return ids.map(id=>blocks.get(id))},
    async write(rows){
      writes.push(rows.length)
      for(const [id,value] of rows)blocks.set(id,value)
      if(competing)snapshot=competing
    },
    async remove(ids){ids.forEach(id=>blocks.delete(id))}
  }
  const save=(events,previous=[],threshold=0)=>saveLocal({slot:'test',snapshot,storage,io,events,keys,
    previous,prior:keys,metadata:{mode:'local'},threshold})
  return {save,read:async()=>(await openLocal(snapshot,keys,io)).events,writes,
    snapshot:()=>snapshot,race:value=>{competing=value}}
}

test('an encrypted backup restores same-revision evidence and manual protections through reopen',async()=>{
  const target=await derive('Fictional storage destination')
  const source=browserStore(keys)
  await source.save(complete,[],Infinity)
  const file=await exportBackup(source.snapshot(),complete,keys)
  for(const threshold of [0,Infinity]){
    const destination=browserStore(target)
    await destination.save(original,[],threshold)
    assert.equal(!!JSON.parse(destination.snapshot()).segmented,threshold===0)
    const plan=await planRestore(await destination.read(),file,pass)
    assert.equal(plan.added,0)
    assert.equal(plan.enriched,1)
    assert.match(plan.message,/missing follow-up/)
    const before=destination.snapshot()
    const actions={check,read:destination.read,save:next=>destination.save(next,original,threshold)}
    await plan.commit(actions)
    assert.notEqual(destination.snapshot(),before)
    const reopened=await destination.read()
    assert.deepEqual(reopened,complete)
    const updated=applyUpdate({...reopened.at(-1).value,nutrients:reopened.at(-1).value.amounts},
      {mode:'revise',name:meal.name,notes:'',change:'Changed portion',nutrients:{kcal:150,fiber:3,protein:4}},'Smaller bowl',0)
    assert.equal(updated.nutrients.fiber,0)
    assert.equal(updated.nutrients.sodium,undefined)
    assert.equal(updated.followUp.turns.length,2)
    const saved=destination.snapshot()
    const retry=await planRestore(reopened,file,pass)
    assert.equal(retry.commit,undefined)
    assert.equal(retry.next,reopened)
    assert.equal(destination.snapshot(),saved)
  }
  assert.deepEqual(await source.read(),complete)
  const plan=await planRestore(original,file,pass)
  await assert.rejects(plan.commit({check,save:async()=>{},read:async()=>original}),/verification/i)
  await assert.rejects(plan.commit({check(){throw Error('Journal changed in another tab.')},
    save:async()=>assert.fail('a stale restore cannot save'),read:async()=>complete}),/another tab/)
})

test('large local history rewrites only the enriched block and stale saves leave the competing copy intact',async()=>{
  const destination=browserStore(keys)
  const others=Array.from({length:10956},()=>change([],crypto.randomUUID(),meal))
  const prior=[...others.slice(0,129),...original,...others.slice(129)]
  const next=[...prior]
  next[130]=full
  await destination.save(prior)
  const priorSnapshot=destination.snapshot()
  const winning=JSON.stringify({mode:'local',blob:await seal(prior,keys)})
  destination.race(winning)
  await assert.rejects(destination.save(next,prior),/another tab/)
  assert.equal(destination.snapshot(),winning)
  assert.deepEqual(await destination.read(),prior)
  assert.notEqual(priorSnapshot,winning)
  destination.race(undefined)

  const segmented=browserStore(keys)
  await segmented.save(prior)
  await segmented.save(next,await segmented.read())
  assert.deepEqual(segmented.writes,[86,1])
  const reopened=await segmented.read()
  assert.deepEqual(reopened,next)
  await segmented.save(next,reopened)
  assert.deepEqual(segmented.writes,[86,1,0])
})

function driveStore(){
  const files=authorizedDrive(),uploads=[]
  const request=async(url,options)=>{
    const target=new URL(url)
    const id=target.pathname.split('/').at(-1)
    if(options.method==='POST'){
      const multipart=target.searchParams.has('uploadType')
      const saved=insert(files,options.body,multipart)
      if(files.get(saved.id).appProperties?.role==='journal')uploads.push(saved.id)
      return Response.json(saved)
    }
    if(options.method==='PATCH'){
      const file=files.get(id)
      if(options.headers['If-Match']!=='"'+file.version+'"')return new Response('',{status:412})
      file.contents=options.body
      file.version=String(Number(file.version)+1)
      uploads.push(id)
      return Response.json({id})
    }
    if(target.searchParams.has('alt')){
      const file=files.get(id)
      return new Response(file.contents,{headers:{etag:'"'+file.version+'"'}})
    }
    return Response.json({files:listing(files,target)})
  }
  return {files,uploads,client(){
    const cloud=drive(request)
    cloud.authorize('synthetic-drive-token',3600)
    return cloud
  }}
}

test('Drive uploads richer same-ID revisions once, pulls them to another device and refuses stale review',async()=>{
  const remote=driveStore(),a=remote.client(),b=remote.client()
  const writer=crypto.randomUUID()
  const initial=await a.sync({events:original,keys,writer,check})
  const params={keys,writer,anchor:initial.anchor,check}
  assert.equal(remote.uploads.length,1)
  await assert.rejects(a.backup(complete,keys,initial.anchor,check),/Drive changed/)
  await assert.rejects(a.sync({...params,events:complete,expected:complete}),/Drive changed/)
  assert.equal(remote.uploads.length,1)
  await a.sync({...params,events:complete,expected:original})
  assert.deepEqual(remote.uploads,[initial.anchor,initial.anchor])
  assert.deepEqual((await openJournalFile(remote.files.get(initial.anchor).contents,keys)).events,complete)
  const pulled=await b.sync({...params,writer:crypto.randomUUID(),events:original})
  assert.deepEqual(pulled.events,complete)
  await assert.rejects(b.sync({...params,events:complete,expected:original}),/Drive changed/)
  await assert.rejects(b.backup(original,keys,initial.anchor,check),/Drive changed/)
  await b.sync({...params,events:complete})
  assert.equal(remote.uploads.length,2)
  assert.deepEqual((await remote.client().inspect(pass)).events,complete)
})

test('Drive consolidates complementary follow-up omissions spread across visible replicas',async()=>{
  const remote=driveStore(),writerA=crypto.randomUUID(),writerB=crypto.randomUUID()
  const second=change([],crypto.randomUUID(),{...meal,followUp})
  const oldSecond={...second,value:meal}
  const first=await remote.client().sync({events:[...complete,oldSecond],keys,writer:writerA,check})
  const id=crypto.randomUUID()
  remote.files.set(id,{...remote.files.get(first.anchor),id,
    appProperties:{...remote.files.get(first.anchor).appProperties,writer:writerB},
    contents:await seal([...original,second],keys)})
  const client=remote.client()
  const params={events:[],anchor:first.anchor,keys,writer:writerA,check}
  assert.deepEqual((await client.sync(params)).events,[...complete,second])
  assert.deepEqual((await openJournalFile(remote.files.get(first.anchor).contents,keys)).events,[...complete,second])
  await client.sync(params)
  assert.deepEqual(remote.uploads,[first.anchor,first.anchor])
})

test('an exchange started on a legacy copy retries a same-ID completion saved during the request',async()=>{
  const device=browserStore(keys)
  await device.save(original)
  let events=await device.read()
  const exchangeStarted=Promise.withResolvers(),late=Promise.withResolvers()
  const sent=[],pending=[],errors=[]
  const sync=journalSync({serial:fn=>fn(),history:()=>events,exchange(rows){
    sent.push(rows)
    if(sent.length>1)return {events:rows}
    exchangeStarted.resolve()
    return late.promise
  },async commit(next,result,more){
    pending.push(more)
    events=next
  },failed:error=>errors.push(error),updated:check})
  const done=sync.request()
  await exchangeStarted.promise
  await device.save(complete,events)
  events=await device.read()
  late.resolve({events:original})
  await done
  assert.deepEqual(errors,[])
  assert.deepEqual(pending,[true,false])
  assert.deepEqual(sent,[original,complete])
  assert.deepEqual(await device.read(),complete)
})

test('genuinely different same-ID revisions still fail before replacing either copy',async()=>{
  for(const value of [{...meal,amounts:{kcal:190,fiber:0}},
    {...meal,followUp:{...followUp,fixed:['kcal']}}]){
    const divergent=[root,{...full,value}]
    for(const [left,right] of [[complete,divergent],[divergent,complete]]){
      assert.throws(()=>mergeHistory(left,right),/Inconsistent revision/)
      await assert.rejects(planRestore(left,await seal(right,keys),keys),/Inconsistent revision/)
    }
    const remote=driveStore(),cloud=remote.client(),writer=crypto.randomUUID()
    const {anchor}=await cloud.sync({events:complete,keys,writer,check})
    await assert.rejects(cloud.sync({events:divergent,keys,writer,anchor,check}),/Inconsistent revision/)
    assert.equal(remote.uploads.length,1)
    assert.deepEqual((await remote.client().inspect(pass)).events,complete)
  }
})
