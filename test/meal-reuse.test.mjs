import assert from 'node:assert/strict'
import test from 'node:test'
import {change,choices,combine,importMaterial,openJournalFile,seal} from '../src/core.mjs'
import {readableJournal} from '../src/exports.mjs'
import {journalDeletionCount,planRestore} from '../src/journal-backup.mjs'
import {journal} from '../src/journal.mjs'
import {sampleJournal} from '../src/sample-journal.mjs'
import {addDays,today} from '../src/web/ui.mjs'

const food={name:'Oat bowl',notes:'Fictional portion',source:'manual',zone:'UTC',amounts:{kcal:300,sugar:0}}
const row=(age,extra={})=>change([],crypto.randomUUID(),{...food,local:addDays(today(),-age)+'T08:45',...extra})
const path=mode=>'meal-search?mode='+mode
const identity=({id,rev})=>({id,version:rev})
function fixture(start){
  let events=combine([],start)
  const {api}=journal({history:()=>events,save:changes=>{events=combine(events,changes)},model:()=>null})
  return {api,history:()=>events,merge:incoming=>{events=combine(events,incoming)},
    flag:(meal,favorite)=>api('meal-favorite',{...identity(meal),favorite}),
    list:async mode=>(await api(path(mode))).entries}
}

test('stars follow source edits, disappear with unavailable sources, and unstar from matching copies',async()=>{
  const a=row(4),b=row(2),other=row(1,{notes:'Bigger portion'})
  const store=fixture([a,b,other])
  await store.flag(a,true)
  const [favorite]=await store.list('favorites')
  assert.equal(favorite.id,a.id)
  assert.equal(favorite.favorite,true)
  assert.equal((await store.api(path('recent')+'&q=Oat')).entries.find(e=>e.id===b.id).favorite,true)
  await store.flag(b,false)
  assert.deepEqual(await store.list('favorites'),[])
  await store.flag(a,true)
  const edited=change(store.history(),a.id,{...a.value,amounts:{kcal:325}})
  store.merge([edited])
  await assert.rejects(store.api('meal-repeat',identity(a)),{status:409})
  assert.deepEqual((await store.list('favorites'))[0].nutrients,{kcal:325})
  const competing=change([a],a.id,other.value)
  store.merge([competing])
  assert.deepEqual(await store.list('favorites'),[])
  await assert.rejects(store.flag(edited,true),{status:409})
  const resolved=change(store.history(),a.id,edited.value)
  store.merge([resolved])
  assert.equal((await store.list('favorites'))[0].version,resolved.rev)
  await store.api('remove',identity(resolved))
  assert.deepEqual(await store.list('favorites'),[])
  await assert.rejects(store.api('meal-repeat',identity(resolved)),{status:409})
})

test('offline stars merge independently and stay out of readable exports and reference results',async()=>{
  const a=row(2),copy=row(1),b=row(0,{name:'Pear'})
  const base=[a,copy,b],left=fixture(base),right=fixture(base)
  await left.flag(a,true)
  await right.flag(copy,true)
  await right.flag(b,true)
  left.merge(right.history())
  assert.deepEqual((await left.list('favorites')).map(e=>e.id),[b.id,copy.id])
  await left.flag(copy,false)
  right.merge(left.history())
  assert.deepEqual((await right.list('favorites')).map(e=>e.id),[b.id])
  assert.deepEqual(choices(left.history()).filter(e=>e.value),choices(base))
  for(const format of ['json','csv'])assert.equal(readableJournal(left.history(),format),readableJournal(base,format))
  const refs=await left.api('meal-search')
  assert.doesNotMatch(JSON.stringify(refs),/favorite|days/i)
  const keys=await importMaterial({raw:btoa('a'.repeat(32)),salt:btoa('b'.repeat(16))})
  const restored=await openJournalFile(await seal(left.history(),keys),keys)
  assert.deepEqual(await fixture(restored.events).list('favorites'),await left.list('favorites'))
  assert.deepEqual(await fixture(base).list('favorites'),[])
})

test('backup previews distinguish favorite markers from real deletions',async()=>{
  const oats=row(1),pear={...row(0,{name:'Pear'}),id:'fa701701-0020-4000-8000-000000000001'}
  const base=[oats,pear],store=fixture(base)
  const keys=await importMaterial({raw:btoa('c'.repeat(32)),salt:btoa('d'.repeat(16))})
  await Promise.all([store.flag(oats,true),store.flag(oats,true)])
  assert.equal(store.history().length,base.length+2)
  const favorited=await planRestore(base,await seal(store.history(),keys),keys)
  assert.match(favorited.message,/no new meals.*favorites/)
  assert.match(favorited.message,/Meals in this journal stay as they are/)
  assert.doesNotMatch(favorited.message,/deleted/)
  assert.equal((await fixture(favorited.next).list('favorites'))[0].id,oats.id)

  await Promise.all([store.flag(oats,false),store.flag(oats,false)])
  await store.api('remove',identity(pear))
  const restored=await planRestore(favorited.next,await seal(store.history(),keys),keys)
  assert.match(restored.message,/1 meal already here will be deleted[^]*All other meals in this journal stay/)
  assert.equal(journalDeletionCount(restored.next),1)
  assert.deepEqual(await fixture(restored.next).list('favorites'),[])
  assert.deepEqual((await fixture(restored.next).list('recent')).map(e=>e.id),[oats.id])
})

test('frequent ranks variants on distinct local days across an inclusive 30-day window',async()=>{
  const other={name:'Pear'},once={name:'Carrots'},aged={name:'Earlier'}
  const events=[row(29),row(5),row(1),row(30),row(-1),row(1),row(1,{notes:'Other serving'}),
    row(0,other),row(3,other),row(5,other),row(0,once),row(0,once),
    row(30,aged),row(29,aged),row(1,{...aged,needsEstimate:true})]
  const store=fixture(events)
  const entries=await store.list('frequent')
  assert.deepEqual(entries.map(e=>[e.name,e.days]),[['Pear',3],['Oat bowl',3]])
  assert.deepEqual((await store.api(path('frequent')+'&q=oat')).entries,[entries[1]])
  assert.deepEqual((await store.api(path('frequent')+'&offset=1')).entries,[entries[1]])
  await assert.rejects(store.api(path('frequent')+'&offset=-1'),/page/)
  const fresh=await store.api('meal-repeat',entries[1])
  assert.equal(fresh.favorite,undefined)
  assert.equal(fresh.days,undefined)
  assert.equal(fresh.nutrients.sugar,0)
  assert.equal(fresh.nutrients.fiber,undefined)
  assert.deepEqual(store.history(),combine([],events))
})

test('sample stars are editable in memory and repeats use the normal single entry save',async()=>{
  const guest=sampleJournal(),other=sampleJournal()
  const [item]=(await guest.api(path('favorites'))).entries
  assert.equal(item.name,'Blueberry oats')
  await guest.api('meal-favorite',{...item,favorite:false})
  assert.deepEqual((await guest.api(path('favorites'))).entries,[])
  assert.equal((await other.api(path('favorites'))).entries.length,1)
  const {id,version}=item
  const count=guest.read().entries.length
  const picked=await guest.api('meal-repeat',{id,version})
  assert.equal(guest.read().entries.length,count)
  const saved={...picked,id:crypto.randomUUID(),version:0,local:addDays(today(),-1)+'T16:24',name:'Edited bowl'}
  await guest.api('entry',saved)
  await assert.rejects(guest.api('entry',saved),{status:409})
  assert.equal(guest.read().entries.length,count+1)
  assert.equal(guest.read().entries.find(e=>e.id===saved.id).local,saved.local+':00')
  assert.equal(guest.read().entries.find(e=>e.id===id).name,item.name)
})
