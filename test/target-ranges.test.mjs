import test from 'node:test'
import assert from 'node:assert/strict'
import {change,derive,mergeHistory,openJournalFile,seal,summary} from '../src/core.mjs'
import {idOf,journal,view} from '../src/journal.mjs'
import {usableSetting} from '../src/journal-settings.mjs'
import {journalDeletionCount} from '../src/journal-backup.mjs'
import {readableJournal} from '../src/exports.mjs'
import {sharedJournal,defaults} from '../src/chat-context.mjs'
import {readTargetPlan,targetRequest} from '../src/daily-targets.mjs'
import {targetRanges} from '../src/target-ranges.mjs'
import {charts} from '../src/web/charts.mjs'
import {reviewMeals} from '../src/web/daily-review.mjs'
import {reportContent} from '../src/web/health-summaries.mjs'
import {nutrientProgress} from '../src/web/nutrient-progress.mjs'
import {nutrients,takesRange} from '../src/web/nutrients.mjs'
import {settingConflict} from '../src/web/setting-conflict.mjs'
import {targetReview} from '../src/web/target-review.mjs'

const id=idOf('goals'),day='2021-01-16'
const setting=data=>({type:'setting',kind:'goals',data})
function device(events=[]){
  const store=journal({history:()=>events,model:()=>null,status:()=>({}),save:async edits=>{events=mergeHistory(events,edits)}})
  return {store,events:()=>events,receive:other=>{events=mergeHistory(events,other)},
    goals:()=>view(events).values.goals,
    set:changes=>store.api('goals',{changes,expected:Object.fromEntries(Object.keys(changes).map(key=>[key,view(events).values.goals?.[key]??null]))})}
}
// What a client up to 1.17 does: it copies the amounts it can see and adds its own edit.
const olderEdit=(events,changes)=>{
  const {data}=events.findLast(e=>e.value?.kind==='goals').value
  return mergeHistory(events,[change(events,id,setting({...data,...changes}))])
}
const amounts=events=>events.findLast(e=>e.value?.kind==='goals').value.data

test('a range is kept whole here while older clients still find one valid amount',async()=>{
  const d=device()
  const saved=await d.set({protein:[90,120],fiber:[25,35],fat:70,solubleFiber:[5,10]})
  assert.deepEqual(saved.goals,{protein:[90,120],fiber:[25,35],fat:70,solubleFiber:[5,10]})
  assert.deepEqual(d.goals(),saved.goals)
  assert.deepEqual(amounts(d.events()),{protein:90,fiber:25,fat:70,solubleFiber:[5,10]})
  // The format older clients check stays as strict as it was.
  assert.equal(usableSetting(setting({protein:[90,120]})),false)
  assert.equal(view(d.events()).conflicts.size,0)
  assert.equal(journalDeletionCount(d.events()),0)
  const keys=await derive('Synthetic range test')
  const {events}=await openJournalFile(await seal(d.events(),keys),keys)
  assert.deepEqual(events,d.events())
  assert.deepEqual(view(events).values.goals,saved.goals)
  assert.deepEqual(JSON.parse(readableJournal(events,'json')).goals,saved.goals)
})

test('amounts without new ranges add one revision, as before',async()=>{
  const d=device()
  await d.set({protein:90,solubleFiber:[5,10]})
  assert.equal(d.events().length,1)
  await d.set({protein:[90,120]})
  assert.equal(d.events().length,4)
  // An edit elsewhere keeps the range without repeating it.
  await d.set({fat:60})
  assert.equal(d.events().length,5)
  assert.deepEqual(d.goals().protein,[90,120])
  await d.set({protein:90})
  assert.equal(d.goals().protein,90)
  await d.set({protein:[90,130]})
  await d.set({protein:null})
  assert.equal(d.goals().protein,undefined)
})

test('an edit in an older client keeps other ranges and replaces only an amount it changed',async()=>{
  const d=device()
  await d.set({protein:[90,120],fiber:[25,35],fat:70})
  let events=olderEdit(d.events(),{fat:60})
  assert.deepEqual(view(events).values.goals,{protein:[90,120],fiber:[25,35],fat:60})
  events=olderEdit(events,{protein:100})
  assert.deepEqual(view(events).values.goals,{protein:100,fiber:[25,35],fat:60})
  // Returning to the old low end later is a new choice of one amount.
  events=olderEdit(events,{protein:90})
  assert.equal(view(events).values.goals.protein,90)
})

test('two different ranges with the same low end conflict, show both ends and keep the chosen one',async()=>{
  const base=device()
  await base.set({protein:80})
  const a=device(base.events()),b=device(base.events())
  await a.set({protein:[90,120]})
  await b.set({protein:[90,140]})
  a.receive(b.events())
  b.receive(a.events())
  const [list]=summary(a.events(),day).conflicts
  const html=settingConflict(list,targetRanges(a.events()))
  assert.match(html,/90–120 g/)
  assert.match(html,/90–140 g/)
  const chosen=list.find(e=>targetRanges(a.events()).get(e.rev).protein[1]===140)
  await a.store.resolveConflict(list,chosen)
  assert.deepEqual(a.goals(),{protein:[90,140]})
  b.receive(a.events())
  assert.deepEqual(b.goals(),{protein:[90,140]})
})

test('an older client that settles two ranges it cannot see leaves one range on every device',async()=>{
  const base=device()
  await base.set({protein:80})
  const a=device(base.events()),b=device(base.events())
  await a.set({protein:[90,120]})
  await b.set({protein:[90,140]})
  a.receive(b.events())
  const settled=change(a.events(),id,setting({protein:90}))
  a.receive([settled])
  b.receive(a.events())
  assert.deepEqual(a.goals(),{protein:[90,120]})
  assert.deepEqual(b.goals(),a.goals())
})

test('a damaged range record is ignored and never changes the saved amount',async()=>{
  for(const ranges of [{protein:[90]},{protein:[90,80]},{protein:[80,120]},{protein:'90–120'},{sodium:[90,120]},{unknown:[1,2]},null]){
    const goals=change([],id,setting({protein:90,sodium:90}))
    const record=change([],'00000000-0000-5000-8000-000000000009',
      {type:'setting',kind:'schedule',data:{targetRangesV1:{goals:goals.rev,ranges}}})
    assert.deepEqual(view([goals,record,change([record],record.id,null)]).values.goals,{protein:90,sodium:90})
  }
})

test('a report keeps the range beside a snapshot that older clients accept',async()=>{
  const d=device()
  await d.store.api('entry',{local:day+'T10:00:00',zone:'UTC',source:'manual',name:'Sample oats',notes:'',
    nutrients:{kcal:180,protein:9},id:crypto.randomUUID(),version:0})
  await d.set({protein:[90,120]})
  await d.store.api('state')
  const raw=d.events().filter(e=>e.value?.kind==='report').map(e=>e.value)
  assert(raw.length)
  for(const value of raw){
    assert.deepEqual([value.data.targetSnapshot,value.data.targetRanges],[{protein:90},{protein:[90,120]}])
    assert.equal(usableSetting(value),true)
  }
  const {reports,values,entries}=view(d.events())
  const report=reports.find(r=>r.kind==='daily')
  assert.deepEqual(report.targetSnapshot,{protein:[90,120]})
  assert.equal(report.targetRanges,undefined)
  assert.match(reportContent(report),/Protein · 90–120 g/)
  // The range itself does not make the report look outdated.
  const {retargeted}=await d.store.api('state?view=summaries&kind=daily')
  assert(!retargeted)
  const shared=sharedJournal({values,entries},{...defaults(),period:'none'},day)
  assert.deepEqual(JSON.parse(shared.context).dailyTargets,{protein:{value:[90,120],unit:'g',kind:'range'}})
})

test('progress, Trends and the daily review treat both ends as a range',()=>{
  const progress=value=>nutrientProgress([{nutrients:{protein:value}}],'protein',{protein:[90,120]})
  assert.deepEqual([45,90,110,120,150].map(value=>[progress(value).percent,progress(value).difference]),[
    [50,'45 g below range'],[100,'Within range'],[100,'Within range'],[100,'Within range'],[125,'30 g above range']])
  assert.equal(progress(45).caption,'Your range 90–120 g')
  const html=charts([{local:day+'T10:00:00',name:'Sample',nutrients:{protein:100}}],day,7,'protein',{protein:[90,120]})
  assert.match(html,/At least 90 g/)
  assert.match(html,/At most 120 g/)
  const review=value=>reviewMeals([{name:'Sample',nutrients:{protein:value}}],{protein:[90,120]},Infinity).findings
    .filter(f=>f.key==='protein').map(f=>[f.comparison,f.bound])
  assert.deepEqual([80,100,130].map(review),[[['below the range',90]],[],[['above the range',120]]])
})

test('AI suggestions may hold a range only when the client asks and never for a limit',()=>{
  const goal='90-120 g protein, 1500-2000 mg sodium and 28 g fiber a day'
  const keys=Object.keys(nutrients)
  const plan=patch=>({note:'Example',reasons:[],targets:{...Object.fromEntries(keys.map(k=>[k,nutrients[k].reference??null])),...patch}})
  const {targets}=readTargetPlan(plan({protein:[90,120]}),goal,true)
  const protein=targets.find(t=>t.key==='protein')
  assert.deepEqual([protein.value,protein.fromGoal],[[90,120],true])
  assert.throws(()=>readTargetPlan(plan({protein:[90,120]}),goal),/invalid daily targets/)
  for(const patch of [{sodium:[1500,2000]},{protein:[120,90]},{protein:[90,130]},{protein:[90]},{copper:[90,120]}])
    assert.throws(()=>readTargetPlan(plan(patch),goal,true),/invalid daily targets/)
  const fields=ranges=>targetRequest(goal,ranges).text.format.schema.properties.targets.properties
  for(const key of keys){
    assert.equal(fields(false)[key].anyOf,undefined)
    assert.equal(!!fields(true)[key].anyOf,takesRange(key)&&nutrients[key].kind!=='range',key)
  }
  const html=targetReview(targets,{protein:[80,100]})
  assert.match(html,/Protein range<small>From your goal<br>Your target: 80–100 g/)
  assert.match(html,/name="n.protein"[^>]*value="90–120"/)
  assert.doesNotMatch(html.match(/<input[^>]*name="n.protein"[^>]*>/)[0],/inputmode/)
  assert.match(html.match(/<input[^>]*name="n.sodium"[^>]*>/)[0],/inputmode="decimal"/)
})
