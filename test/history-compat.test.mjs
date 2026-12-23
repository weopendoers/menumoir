import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine,derive,mergeHistory,openJournalFile,seal,unseal} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {readableJournal} from '../src/exports.mjs'

const keys=await derive('Synthetic journal test')
const uid=()=>crypto.randomUUID()
const setting=(kind,data)=>({type:'setting',kind,data})
const scheduleId='00000000-0000-4000-8000-000000000003'
const valid=change([],scheduleId,setting('schedule',{zone:'UTC',time:'06:00',autoAI:false}))
const invalid={...valid,value:setting('schedule',{zone:'Invalid/Example',time:'67:45',autoAI:true,dailyFoods:true})}
const oats=change([],uid(),{local:'2023-01-01T08:00',zone:'UTC',offset:'+00:00',
  name:'Fictional oats',notes:'',amounts:{kcal:200,fiber:0},source:'manual'})

test('an incompatible active schedule is preserved, visible as a warning and never used',async()=>{
  const seed=[oats,invalid]
  const blob=await seal(seed,keys)
  await assert.rejects(unseal(blob,keys))
  assert.throws(()=>change([],scheduleId,invalid.value))
  assert.throws(()=>combine([],seed))
  let {events}=await openJournalFile(blob,keys)
  const store=journal({history:()=>events,model:()=>null,status:()=>({}),
    save:async changes=>{events=mergeHistory(events,changes)}})
  const state=await store.api('state')
  assert.match(state.archiveWarning,/schedule/)
  assert.doesNotMatch(state.archiveWarning,/Invalid\/Example/)
  assert.equal(state.reportSchedule.autoAI,undefined)
  assert.deepEqual(store.automatic().reports,[])
  assert.equal(events.length,2)
  await store.api('entry',{...state.entries[0],name:'Updated oats'})
  assert.equal(view(events).entries[0].name,'Updated oats')
  assert.deepEqual(events[1],invalid)
  await store.api('report-schedule',{...state.reportSchedule,previous:state.reportSchedule,autoAI:false,zone:'UTC'})
  assert.deepEqual(events.at(-1).parents,[invalid.rev])
  const repaired=await store.api('state')
  assert.equal(repaired.archiveWarning,'')
  assert.equal(repaired.reportSchedule.autoAI,false)
  assert(repaired.hasSummaryArchive)
  // Only JSON values are part of the v1 format. Optional report fields
  // absent in JSON may still be undefined in the live report object.
  const restored=await openJournalFile(await seal(events,keys),keys)
  assert.deepEqual(restored.events,JSON.parse(JSON.stringify(events)))
  assert.deepEqual(restored.events[1],invalid)
})

test('incompatible historical values survive segmented storage without leaking into active settings or reports',async()=>{
  const rows=[oats,invalid,change([invalid],scheduleId,valid.value)]
  for(const [kind,data] of [['goals',{fiber:-1}],['goal',{}],['photo',{model:77}],
    ['draft',{text:88}],['report',{kind:'daily',generatedAt:'bad date'}]]){
    rows.push({...valid,id:uid(),rev:uid(),value:setting(kind,data)})
  }
  const blocks=new Map(),io={write:async parts=>parts.forEach(([k,v])=>blocks.set(k,v)),
    read:async ids=>ids.map(id=>blocks.get(id)),remove:async()=>{}}
  let snapshot=''
  const storage={getItem:()=>snapshot,setItem:(_,value)=>{snapshot=value}}
  await saveLocal({storage,io,slot:'test',snapshot,events:rows,keys,threshold:1,metadata:{mode:'local'}})
  for(const access of [undefined,{keys,history:[]}]){
    const {events}=await openLocal(snapshot,keys,io,access)
    assert.deepEqual(events,rows)
    const result=view(events)
    assert.deepEqual(result.values,{schedule:valid.value.data})
    assert.deepEqual([...result.unusable],['goals','goal','photo','draft','report'])
    assert.deepEqual(result.reports,[])
    assert.equal(JSON.parse(readableJournal(events,'json')).entries.length,1)
  }
})

test('historical compatibility rejects invalid meals, unknown settings, broken ancestry and divergent revisions',async()=>{
  for(const rows of [
    [{...oats,value:{...oats.value,amounts:{fiber:-1}}}],
    [{...invalid,value:setting('unknown',{})}],
    [{...invalid,value:setting('schedule',null)}],
    [{...invalid,parents:[uid()]}],
    [invalid,valid]
  ])await assert.rejects(openJournalFile(await seal(rows,keys),keys))
  const boxed=await seal([oats,invalid],keys)
  await assert.rejects(openJournalFile(boxed,'Wrong test passphrase'))
  const envelope=JSON.parse(boxed)
  envelope.data=(envelope.data[0]==='A'?'B':'A')+envelope.data.slice(1)
  await assert.rejects(openJournalFile(JSON.stringify(envelope),keys))
})
