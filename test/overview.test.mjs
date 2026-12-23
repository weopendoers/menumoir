import test from 'node:test'
import assert from 'node:assert/strict'
import {change,derive,mergeHistory,seal} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {planRestore} from '../src/journal-backup.mjs'
import {readableJournal} from '../src/exports.mjs'
import {defaultLayout,overviewChanges,overviewState} from '../src/overview.mjs'
import {highlights,ordered,selectMetric} from '../src/web/overview.mjs'
import {nutrients} from '../src/web/nutrients.mjs'

const layout={primary:'sodium',secondary:['fiber','solubleFiber','transFat'],additional:[]}
const daily='state?view=daily'
function client(initial=[]){
  let events=initial
  const history=()=>events
  const store=journal({history,save:async edits=>{events=mergeHistory(events,edits)},
    model:()=>null,status:()=>({}),deferReports:()=>true})
  return {history,api:store.api}
}

test('no implicit writes, stale editor guard, reset, encrypted backup and independent schedule',async()=>{
  const {api,history}=client()
  const before=await api(daily)
  assert.deepEqual(before.overview.layout,defaultLayout)
  await api('overview',{layout:defaultLayout,previous:[]})
  assert.deepEqual(history(),[])
  await api('report-schedule',{previous:before.reportSchedule,...before.reportSchedule,time:'08:15',zone:'UTC',autoAI:false})
  const exported=readableJournal(history(),'json')
  await api('overview',{layout,previous:[]})
  const after=await api(daily)
  assert.equal(after.reportSchedule.time,'08:15')
  assert.deepEqual(after.overview.layout,layout)
  assert.equal(readableJournal(history(),'json'),exported)
  await assert.rejects(api('overview',{layout:defaultLayout,previous:[]}),{status:409})
  const keys=await derive('Synthetic layout')
  const blob=await seal(history(),keys)
  const restored=await planRestore([],blob,'Synthetic layout')
  assert.deepEqual(overviewState(restored.next),after.overview)
  assert.equal((await planRestore(restored.next,blob,'Synthetic layout')).added,0)
  await api('overview',{layout:defaultLayout,previous:after.overview.revisions})
  assert.deepEqual((await api(daily)).overview.layout,defaultLayout)
})

test('unknown layout versions and invalid nutrients cannot replace working settings',async()=>{
  const {api,history}=client()
  for(const l of [null,{}, {...layout,primary:'constructor'},{...layout,secondary:['fiber']},
    {...layout,additional:['fiber']},{...layout,additional:[null]}]){
    await assert.rejects(api('overview',{layout:l,previous:[]}),/different nutrient/)
  }
  assert.deepEqual(history(),[])
  const future=overviewChanges([],layout)
  future[0].value.data.overview.version=2
  const state=overviewState(future)
  assert.equal(state.incompatible,true)
  assert.deepEqual(state.layout,defaultLayout)
  assert.equal(view(future).unusable.size,0)
  await assert.rejects(client(future).api('overview',{layout,previous:state.revisions}),/Update/)
})

test('equal edits agree and legacy conflict resolution leaves both distinct options available',async()=>{
  const equal=[...overviewChanges([],layout),...overviewChanges([],layout)]
  assert.deepEqual(overviewState(equal).conflicts,[])
  const both=[...equal,...overviewChanges([],defaultLayout)]
  const merged=[...both,change(both,both[0].id,null)]
  const {api}=client(merged)
  const state=(await api(daily)).overview
  assert.equal(state.conflicts.length,2)
  await api('overview',{layout,previous:state.revisions})
  assert.deepEqual((await api(daily)).overview.conflicts,[])
})

test('swaps across groups, reorders and renders every metric with its own units',()=>{
  const keys=ordered(defaultLayout)
  const swapped=selectMetric(keys,0,'fiber')
  assert.deepEqual(swapped.slice(0,5),['fiber','protein','carbs','fat','kcal'])
  assert.deepEqual(selectMetric(swapped,1,'fat').slice(1,4),['fat','carbs','protein'])
  for(const [key,n] of Object.entries(nutrients)){
    const [primary,...rest]=selectMetric(keys,0,key)
    const html=highlights([{nutrients:{[key]:0}}],{},{primary,secondary:rest.slice(0,3)})
    assert(html.includes('data-explain="'+key+'"'))
    assert(html.includes('0 <span>'+n.unit+'</span>'))
    assert.doesNotMatch(html,/NaN|undefined|Infinity/)
  }
})

test('limits, ranges, partial totals and unknown values never look like complete goals',()=>{
  const html=highlights([{nutrients:{sodium:1200,solubleFiber:2}},{nutrients:{}}],
    {solubleFiber:[5,10],transFat:0},layout)
  assert.match(html,/1,200 \* <span>mg/)
  assert.match(html,/Limit ≤ 2,300 mg/)
  assert.match(html,/Range 5–10 g/)
  assert.match(html,/Aim near 0 g/)
  assert.match(html,/Partial total/)
  assert.match(html,/<strong>—<\/strong>/)
  assert.equal(html.match(/class="bar"/g).length,1)
})
