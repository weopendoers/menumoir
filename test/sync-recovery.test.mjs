import test from 'node:test'
import assert from 'node:assert/strict'
import {authorizedDrive,insert,listing} from './drive-fixture.mjs'
import {drive} from '../src/drive.mjs'
import {journalSync} from '../src/journal-sync.mjs'
import {saveLocal,openLocal} from '../src/local-journal.mjs'
import {exportBackup} from '../src/journal-backup.mjs'
import {change,derive,openJournalFile,sameHistory,summary} from '../src/core.mjs'

const day='2026-12-01'
const meal={name:'Fictional rice',notes:'',amounts:{kcal:210},local:day+'T12:00',zone:'UTC',source:'manual'}
const add=()=>change([],crypto.randomUUID(),meal)
const check=()=>{}

// Run the real local commit, Drive transport and background merge together.
// The only simulated boundaries are storage, network and the edit queue.
function network(){
  const files=authorizedDrive(),sizes=[]
  let intercept,onChangesRead
  async function request(url,options){
    const target=new URL(url)
    const id=target.pathname.split('/').at(-1)
    if(!options.method){
      if(!target.searchParams.has('alt'))return Response.json({files:listing(files,target)})
      const f=files.get(id)
      if(f.appProperties?.changes&&onChangesRead){
        const run=onChangesRead
        onChangesRead=null
        await run()
      }
      return new Response(f.contents,{headers:{etag:'"'+f.version+'"'}})
    }
    const multipart=target.searchParams.get('uploadType')==='multipart'
    if(options.method==='PATCH'||multipart&&JSON.parse(options.body.split('\r\n')[3]).appProperties?.role==='journal'){
      const once=intercept
      intercept=null
      if(once&&await once()===false)return new Response('',{status:503})
      sizes.push(options.body.length)
    }
    if(options.method==='POST'){
      const created=insert(files,options.body,multipart)
      return Response.json({...created,version:'1'})
    }
    const f=files.get(id)
    if(options.headers['If-Match']!=='"'+f.version+'"')return new Response('',{status:412})
    f.version=String(Number(f.version)+1)
    f.contents=options.body
    return Response.json({id,version:f.version})
  }
  return {sizes,files,whenReadingChanges:fn=>{onChangesRead=fn},beforeWrite:fn=>{intercept=fn},client(){
    const api=drive(request)
    api.authorize('synthetic',3600)
    return api
  }}
}

test('an offline edit and a save during retry reach a fresh reader and full backup exactly once',{timeout:15000},async t=>{
  const keys=await derive('Fictional journal only'),writer=crypto.randomUUID()
  const remote=network(),initial=Array.from({length:1200},add)
  const {anchor}=await remote.client().sync({events:initial,keys,writer,check})
  let disk=''
  const storage={getItem:()=>disk,setItem:(_,value)=>{disk=value}}
  async function persist(events){
    await saveLocal({slot:'example',storage,snapshot:disk,events,keys,metadata:{writer,anchor}})
  }
  await persist(initial)
  const edit=change(initial,initial[0].id,{...meal,name:'Updated rice'})
  const extra=add()
  async function resume(){
    let {events}=await openLocal(disk,keys)
    const cloud=remote.client(),states=[]
    const queue=journalSync({
      history:()=>events,serial:fn=>fn(),
      exchange:(snapshot,guard)=>cloud.sync({events:snapshot,keys,writer,anchor,check:guard}),
      async commit(next,result,pending){
        await persist(next)
        events=next
        states.push(pending?'pending':'verified')
      },
      failed:e=>states.push(e.retryable?'retry':'blocked'),updated:()=>{}
    })
    return {queue,states,events:()=>events,async save(row){
      await persist([...events,row])
      events=[...events,row]
      void queue.request()
    }}
  }
  const first=await resume()
  remote.beforeWrite(()=>false)
  await first.save(edit)
  await first.queue.request()
  assert.deepEqual(first.states,['retry'])
  assert.ok(sameHistory((await remote.client().inspect(keys,anchor)).events,initial))
  const second=await resume()
  assert.deepEqual(second.events().at(-1),edit)
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  remote.beforeWrite(()=>{started.resolve();return release.promise})
  const retry=second.queue.request()
  await started.promise
  await second.save(extra)
  assert.deepEqual(second.states,[])
  release.resolve()
  await retry
  assert.deepEqual(second.states,['pending','verified'])
  const recovered=await resume()
  const fresh=(await remote.client().inspect(keys,anchor)).events
  const backup=await exportBackup(disk,recovered.events(),keys)
  const expected=[...initial,edit,extra]
  for(const rows of [recovered.events(),fresh,(await openJournalFile(backup,keys)).events]){
    assert.ok(sameHistory(rows,expected))
    assert.equal(summary(rows,day).meals.length,initial.length+1)
    assert.equal(rows.filter(e=>e.rev===edit.rev||e.rev===extra.rev).length,2)
  }
  t.diagnostic('Journal upload bytes (initial, retry, overlapping save) '+remote.sizes.join(', '))
  assert.equal(remote.sizes.length,3)
  assert.ok(remote.sizes.slice(1).every(size=>size<remote.sizes[0]/10))
})

test('a foreground version hint sees new, changed and missing journal files without opening them',async()=>{
  const remote=network(),reader=remote.client(),writer=remote.client()
  const keys=await derive('Fictional version check')
  const options={keys,writer:crypto.randomUUID(),check,events:Array.from({length:300},add)}
  const {anchor}=await writer.sync(options)
  assert.equal(await writer.journalChanged(1),false)
  const before=await reader.sync({...options,anchor})
  assert.equal(await reader.journalChanged(before.verified.count),false)
  options.events.push(add())
  await writer.sync({...options,anchor})
  assert.equal(await reader.journalChanged(before.verified.count),true)
  const after=await reader.sync({...options,anchor})
  assert.equal(await reader.journalChanged(after.verified.count),false)
  const original=remote.files.get(anchor)
  original.version='222'
  assert.equal(await reader.journalChanged(after.verified.count),true)
  original.trashed=true
  assert.equal(await reader.journalChanged(after.verified.count),true)
  await assert.rejects(reader.sync({...options,anchor}),/The Menumoir journal file is in Trash/)
})

test('a checkpoint rollover during a read cannot confirm an incomplete journal',async()=>{
  const remote=network(),writer=remote.client(),reader=remote.client()
  const keys=await derive('Fictional concurrent reader')
  const options={keys,writer:crypto.randomUUID(),check,events:[add()]}
  const {anchor}=await writer.sync(options)
  await reader.inspect(keys,anchor)
  options.events.push(add())
  await writer.sync({...options,anchor})
  remote.whenReadingChanges(async()=>{
    options.events.push(...Array.from({length:130},add))
    await writer.sync({...options,anchor})
    options.events.push(add())
    await writer.sync({...options,anchor})
  })
  await assert.rejects(reader.inspect(keys,anchor),error=>error.retryable===true)
  assert.ok(sameHistory((await reader.inspect(keys,anchor)).events,options.events))
})
