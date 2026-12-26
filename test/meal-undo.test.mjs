import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {today} from '../src/web/ui.mjs'

const value={name:'Fictional soup',notes:'Lentils',local:today()+'T12:10',zone:'UTC',offset:'+00:00',source:'photo',
  amounts:{kcal:320,fiber:0},followUp:{turns:[{text:'I ate half',photos:0,change:'Halved'}],fixed:['fiber'],original:'Soup'}}
function device(events){
  const box={events}
  box.store=journal({history:()=>box.events,save:async changes=>{box.events=combine(box.events,changes)},
    sync(){},status:()=>({}),analyze(){},model:()=>null})
  return box
}

test('undoing a deletion restores the same meal, with its details, on every synced device',async()=>{
  const original=change([],crypto.randomUUID(),value)
  const phone=device([original])
  const {deleted}=await phone.store.api('remove',{id:original.id,version:original.rev})
  // The other device has already received the deletion.
  const laptop=device(combine([original],phone.events))
  assert.deepEqual(view(laptop.events).entries,[])
  await phone.store.api('restore',{id:original.id,version:original.rev,deleted})
  laptop.events=combine(laptop.events,phone.events)
  for(const {events} of [phone,laptop]){
    const {entries,conflicts}=view(events)
    assert.equal(conflicts.size,0)
    assert.equal(entries.length,1)
    assert.equal(entries[0].id,original.id)
    assert.deepEqual(events.at(-1).value,original.value)
    assert.deepEqual(events.at(-1).parents,[deleted])
  }
  await assert.rejects(phone.store.api('restore',{id:original.id,version:original.rev,deleted}),/Journal changed/)
})

test('the latest version of a meal is available after an edit, a deletion and a conflict',async()=>{
  const original=change([],crypto.randomUUID(),value),{id}=original
  const f=device([original])
  await f.store.api('entry',{id,version:original.rev,...value,name:'Edited in another tab',nutrients:value.amounts})
  const {version,meal}=await f.store.api('latest-meal',{id})
  assert.equal(meal.name,'Edited in another tab')
  assert.equal(meal.version,version)
  const {deleted}=await f.store.api('remove',{id,version})
  assert.deepEqual(await f.store.api('latest-meal',{id}),{version:deleted,meal:undefined})
  await f.store.api('entry',{id,version:deleted,...value,nutrients:value.amounts})
  assert.equal(view(f.events).entries[0].name,value.name)
  f.events=combine(f.events,[change([original],id,{...value,name:'Edited on another device'})])
  assert.deepEqual(await f.store.api('latest-meal',{id}),{})
})

test('undo works after another device deleted the same meal, and never overrides a competing edit',async()=>{
  const original=change([],crypto.randomUUID(),value)
  for(const [other,restored] of [[null,true],[{...value,name:'Edited elsewhere'},false]]){
    const phone=device([original])
    const {deleted}=await phone.store.api('remove',{id:original.id,version:original.rev})
    phone.events=combine(phone.events,[original,change([original],original.id,other)])
    const undo=phone.store.api('restore',{id:original.id,version:original.rev,deleted})
    if(restored){
      await undo
      assert.equal(view(phone.events).entries[0].name,value.name)
    }else{
      await assert.rejects(undo,/Journal changed/)
      assert.equal(view(phone.events).conflicts.size,1)
    }
  }
})
