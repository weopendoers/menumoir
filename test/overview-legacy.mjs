// Run with a trusted older checkout. All journals and saves are synthetic and in memory.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mergeHistory,openJournalFile,seal} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'

const day='2021-01-16', daily='state?view=daily&day='+day
const layout={primary:'sodium',secondary:['protein','carbs','fat'],additional:['fiber']}
const pass='Synthetic Overview round trip'

async function rehearse(root){
  const load=name=>import(pathToFileURL(resolve(root,'src',name+'.mjs')))
  const old=await load('core'), legacy=await load('journal')
  let events=[]
  const history=()=>events
  const options={history,status:()=>({}),model:()=>null}
  const oldStore=()=>legacy.journal({...options,save:async edits=>{events=old.combine(events,edits)}})
  const original=oldStore()
  const previous=(await original.api('state')).reportSchedule
  await original.api('report-schedule',{...previous,previous,time:'08:30',zone:'UTC',autoAI:false})
  await original.api('goals',{expected:{fiber:null},changes:{fiber:30}})
  const meal={local:day+'T10:00:00',zone:'UTC',source:'manual',name:'Sample oats',notes:'',
    nutrients:{kcal:180,fiber:0},id:crypto.randomUUID(),version:0}
  await original.api('entry',meal)
  await original.api('entry',{...meal,version:events.at(-1).rev,nutrients:{kcal:210,fiber:0}})
  await original.api('entry',{...meal,id:crypto.randomUUID(),name:'Deleted sample'})
  await original.api('remove',{id:events.at(-1).id,version:events.at(-1).rev})
  const baseline=await original.api(daily)
  const file=await old.seal(events,await old.derive(pass))
  const originalEvents=(await old.unseal(file,pass)).events
  const before=legacy.view(originalEvents)
  assert.equal(before.entries.length,1)
  assert(before.reports.length>0)
  assert.equal(baseline.reportSchedule.time,'08:30')
  const opened=await openJournalFile(file,pass)
  events=opened.events
  const current=save=>journal({...options,save,deferReports:()=>true})
  const store=current(async edits=>{events=mergeHistory(events,edits)})
  const state=await store.api(daily)
  assert.equal(state.overview.layout.primary,'kcal')
  assert.deepEqual(events,originalEvents)
  const update={previous:state.overview.revisions,layout}
  const interrupted=current(async()=>{throw Error('Simulated storage failure')})
  await assert.rejects(interrupted.api('overview',update),/Simulated storage failure/)
  assert.deepEqual(events,originalEvents)
  const trends={previous:[],layout:['kcal','protein','saturatedFat']}
  await assert.rejects(interrupted.api('trends',trends),/Simulated storage failure/)
  assert.deepEqual(events,originalEvents)
  await store.api('overview',update)
  await store.api('trends',trends)
  assert.deepEqual(events.slice(0,originalEvents.length),originalEvents)
  const saved=events
  const upgraded=await seal(saved,opened.keys)
  const fallback=await old.unseal(upgraded,pass)
  events=fallback.events
  assert.deepEqual(events,saved)
  const reader=oldStore()
  const back=await reader.api(daily)
  assert.deepEqual(back.reportSchedule,baseline.reportSchedule)
  assert.deepEqual(back.entries,baseline.entries)
  assert.deepEqual(back.goals,baseline.goals)
  assert.deepEqual(legacy.view(events).reports,before.reports)
  assert.equal(legacy.view(events).conflicts.size,0)
  await reader.api('entry',{...back.entries[0],nutrients:{kcal:225,fiber:0}})
  const reopened=await openJournalFile(await old.seal(events,fallback.keys),pass)
  events=mergeHistory(saved,reopened.events)
  assert.deepEqual(events,reopened.events)
  const after=await current(assert.fail).api(daily)
  assert.deepEqual(after.overview.layout,layout)
  const restored=await current(assert.fail).api('state?view=trends&day='+day)
  assert.deepEqual(restored.trends.layout,trends.layout)
  assert.deepEqual(after.reportSchedule,state.reportSchedule)
  assert.deepEqual(after.goals,state.goals)
  assert.equal(after.entries.length,1)
  assert.deepEqual(after.entries[0].nutrients,{kcal:225,fiber:0})
  assert.equal(view(events).conflicts.size,0)
  console.log('PASS v1 Overview and Trends round trip, failed save, legacy read and edit, schedule, goals, reports and deletion')
}

if(import.meta.main){
  assert(process.argv[2],'Pass a trusted previous checkout path')
  await rehearse(process.argv[2])
}
