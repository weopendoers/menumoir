import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,change,combine,seal,unseal} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {addDays} from '../src/web/ui.mjs'
import {saveLocal,openLocal} from '../src/local-journal.mjs'
import {checkEnvelope} from '../src/api.mjs'

const keys=await derive('Synthetic storage example')
const slot='test'
function fixture(){
  const records=new Map(),blocks=new Map()
  const io={
    async read(ids){return ids.map(id=>blocks.get(id))},
    async write(rows){for(const [id,value] of rows)blocks.set(id,value)},
    async remove(ids){for(const id of ids)blocks.delete(id)}
  }
  const storage={setItem:(key,v)=>records.set(key,v),getItem:key=>records.get(key)}
  const save=(events,overrides={})=>saveLocal({slot,storage,io,events,keys,metadata:{mode:'local'},
    snapshot:records.get(slot)||'',threshold:1,...overrides})
  return {save,io,blocks,records,storage}
}
const sample=(i=0,h=8)=>change([],crypto.randomUUID(),{local:addDays('2010-01-01',i)+'T'+String(h).padStart(2,'0')+':00',
  name:'Synthetic oats',notes:'',zone:'UTC',offset:'+00:00',source:'manual',amounts:{kcal:180,protein:5,carbs:32,fat:4,fiber:3}})
test('small journals keep the old envelope, large ones restore and only append changed blocks',async()=>{
  const f=fixture(),first=sample()
  const legacy=await f.save([first],{threshold:100000})
  assert.deepEqual((await unseal(JSON.parse(legacy).blob,keys)).events,[first])
  const lots=Array.from({length:600},(_,i)=>sample(i))
  const snapshot=await f.save(lots)
  assert(!snapshot.includes('Synthetic oats'))
  const before=[...f.blocks.keys()]
  assert(before.length>1)
  const more=[...lots,change(lots,lots[0].id,null)]
  const next=await f.save(more,{previous:lots,prior:keys})
  assert(f.blocks.has(before[0]))
  const reopened=await openLocal(next,'Synthetic storage example',f.io)
  assert.deepEqual(reopened.events,more)
  const updated=await derive('Another synthetic example')
  const rotated=await f.save(more,{keys:updated,previous:more,prior:keys})
  assert.deepEqual((await openLocal(rotated,updated,f.io)).events,more)
  await assert.rejects(openLocal(rotated,keys,f.io))
  f.blocks.clear()
  await assert.rejects(openLocal(rotated,updated,f.io))
})
test('quota, failed verification and competing writes leave the last committed copy readable',async()=>{
  const f=fixture(),rows=[sample()],snapshot=await f.save(rows)
  const more=[...rows,sample(2)]
  await assert.rejects(f.save(more,{io:{...f.io,read:async ids=>ids.map(()=>'damaged')}}))
  await assert.rejects(f.save(more,{storage:{...f.storage,setItem(){throw new DOMException('Full','QuotaExceededError')}}}))
  await assert.rejects(f.save(more,{snapshot:''}),/another tab/)
  assert.equal(f.records.get(slot),snapshot)
  assert.deepEqual((await openLocal(snapshot,keys,f.io)).events,rows)
})
test('ten years of meals and local reports survive append, merge and v1 backup restore',async()=>{
  const rows=Array.from({length:3652},(_,i)=>[8,12,18].map(h=>sample(i,h))).flat()
  const device=()=>{
    let events=rows
    const store=journal({history:()=>events,save:async changes=>{events=combine(events,changes)},status:()=>({}),model:()=>null})
    return {store,history:()=>events}
  }
  const a=device(),b=device()
  await a.store.api('state?view=daily')
  await b.store.api('state?view=daily')
  const merged=combine(a.history(),b.history())
  assert.equal(merged.length,a.history().length)
  assert.equal(view(merged).reports.filter(r=>r.kind==='daily').length,3652)
  const f=fixture(),snapshot=await f.save(merged)
  const opened=await openLocal(snapshot,keys,f.io)
  const backup=await seal(opened.events,keys)
  assert(backup.length>3500000)
  checkEnvelope(backup)
  const restored=await unseal(backup,keys)
  assert.equal(combine(merged,restored.events).length,merged.length)
  assert.equal(view(restored.events).entries.length,10956)
})

test('an interrupted migration does not replace the inline v1 copy and missing blocks never open as empty',async()=>{
  const f=fixture(),first=sample()
  const inline=await f.save([first],{threshold:100000})
  await assert.rejects(f.save([first,sample(1)],{io:{...f.io,write:async()=>{throw Error('write failed')}}}))
  assert.equal(f.records.get(slot),inline)
  assert.deepEqual((await openLocal(inline,keys,f.io)).events,[first])
  const large=await f.save([first,sample(1)])
  const [id]=f.blocks.keys()
  f.blocks.set(id,await seal([first],keys))
  await assert.rejects(openLocal(large,keys,f.io))
})
