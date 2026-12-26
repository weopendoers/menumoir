import test from 'node:test'
import assert from 'node:assert/strict'
import {change,derive,mergeHistory,seal} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {planRestore} from '../src/journal-backup.mjs'
import {readableJournal} from '../src/exports.mjs'
import {defaultLayout,overviewChanges,overviewState} from '../src/overview.mjs'
import {customize,highlights,ordered,selectMetric} from '../src/web/overview.mjs'
import {nutrients} from '../src/web/nutrients.mjs'
import {trendData} from '../src/web/charts.mjs'
import {reviewDay} from '../src/web/daily-review.mjs'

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
  assert.match(html,/1,200 <span>mg/)
  assert.match(html,/Reference limit ≤ 2,300 mg/)
  assert.match(html,/Your range 5–10 g/)
  assert.match(html,/aim near 0 g/)
  assert.match(html,/class="progress-coverage">Partial/)
  assert.match(html,/<strong>—<\/strong>/)
  assert.deepEqual(html.match(/class="bar"[^]*?width:\d+/g).map(bar=>bar.replace(/ aria.*:/s,' ')),['class="bar" data-partial 52'])
})

test('daily highlights distinguish empty, unknown, known zero, partial and complete totals',()=>{
  const zero={nutrients:{kcal:0,protein:0,carbs:0,fat:0}}
  const unknown={nutrients:{}}
  const render=rows=>highlights(rows,{},defaultLayout)
  for(const rows of [[],[unknown]]){
    const html=render(rows)
    assert.match(html,/<div class="big">— <span>kcal<\/span>/)
    assert.equal([...html.matchAll(/<strong>—<\/strong>/g)].length,3)
    assert.doesNotMatch(html,/class="bar"|<b>0%|class="progress-coverage">Partial/)
  }
  const known=render([zero])
  assert.match(known,/<div class="big">0 <span>kcal<\/span>/)
  assert.equal([...known.matchAll(/<strong>0<\/strong>/g)].length,3)
  assert.match(known,/<b>0%<\/b>/)
  assert.equal([...known.matchAll(/class="bar"/g)].length,4)
  assert.doesNotMatch(known,/class="progress-coverage">Partial/)

  for(const rows of [[zero,unknown],[{...zero,needsEstimate:true}]]){
    const partial=render(rows)
    assert.match(partial,/>0 <span>kcal/)
    assert.match(partial,/<strong>0<\/strong>/)
    assert.match(partial,/class="progress-coverage">Partial/)
    assert.match(partial,/<b>0% recorded<\/b>/)
    assert.equal([...partial.matchAll(/class="bar" data-partial/g)].length,4)
    assert.doesNotMatch(partial,/below reference|to target/)
  }

  const complete=render([{nutrients:{kcal:400,protein:15,carbs:60,fat:11}}])
  assert.match(complete,/>400 <span>kcal/)
  assert.match(complete,/<b>20%<\/b>/)
  assert.equal([...complete.matchAll(/class="bar"/g)].length,4)
  assert.doesNotMatch(complete,/class="progress-coverage">Partial/)
})

test('Trends and daily review agree on which values are known and complete',()=>{
  const date='2026-12-24'
  const meal={local:date+'T12:00:00',name:'Test meal',nutrients:{}}
  const zero={...meal,nutrients:{kcal:0}}
  const cases=[
    {rows:[],value:null,complete:false},
    {rows:[meal],value:null,complete:false},
    {rows:[zero],value:0,complete:true},
    {rows:[zero,meal],value:0,complete:false},
    {rows:[{...zero,needsEstimate:true}],value:0,complete:false},
    {rows:[{...meal,nutrients:{kcal:400}}],value:400,complete:true},
  ]
  for(const {rows,value,complete} of cases){
    const trend=trendData(rows,date,7,'kcal')
    const daily=reviewDay(rows,{kcal:2000})
    assert.equal(trend.items.at(-1).value,value)
    assert.equal(trend.known.length,value==null?0:1)
    assert.equal(trend.known[0]?.complete??false,complete)
    assert.equal(Object.hasOwn(daily.values,'kcal'),value!=null)
    assert.equal(daily.values.kcal??null,value)
    assert.equal(daily.complete.includes('kcal'),complete)
    assert.equal(daily.flags.some(f=>f.key==='kcal'),complete)
  }
})

test('Customize asks before losing a changed layout and not after undoing it or saving',async()=>{
  const open=({layout:shown=layout,conflicts=[],trends=false}={})=>{
    const slots={querySelector:()=>null},save={disabled:false},alert={}
    const form={isConnected:true,inert:false,querySelectorAll:()=>[],
      querySelector:key=>({'.layout-slots':slots,'[type=submit]':save,'[role=alert]':alert})[key]}
    const dialog={open:true,querySelector:()=>form,close(){this.open=false}}
    const f={slots,form,dialog,fail:null}
    const state={layout:shown,conflicts,revisions:[]}
    customize({[trends?'trends':'overview']:state,modal(){},dialog,refresh:async()=>{},toast(){},
      api:async()=>{if(f.fail)throw f.fail},track(changed,busy,options){Object.assign(f,{changed,busy,options})}})
    f.press=(flag,data={},index)=>form.onclick({target:{closest:()=>({dataset:data,hasAttribute:name=>name===flag,
      setAttribute(){},closest:()=>index==null?null:{dataset:{index}}})}})
    return f
  }
  const original=globalThis.document
  globalThis.document={querySelector:()=>null}
  try{
    const f=open()
    assert.equal(f.changed(),false)
    f.slots.onchange({target:{value:'kcal',hasAttribute:()=>false,dataset:{slot:'0'}}})
    assert.equal(f.changed(),true)
    assert.match(f.options.detail,/layout changes will be lost/)
    f.slots.onchange({target:{value:'sodium',hasAttribute:()=>false,dataset:{slot:'0'}}})
    assert.equal(f.changed(),false)
    f.press('data-reset')
    assert.equal(f.changed(),true)
    f.fail=Error('Not saved')
    await f.form.onsubmit({preventDefault(){}})
    assert.equal(f.changed(),true)
    assert.equal(f.busy(),false)
    f.fail=null
    const saving=f.form.onsubmit({preventDefault(){}})
    assert.equal(f.busy(),true)
    await saving
    assert.equal(f.changed,null)
    assert.equal(f.dialog.open,false)

    const removed=open({layout:['kcal','fiber'],trends:true})
    removed.press('data-remove',{},'1')
    assert.equal(removed.changed(),true)

    const conflict=open({conflicts:[layout,defaultLayout]})
    assert.equal(conflict.changed(),false)
    conflict.press('data-choice',{choice:'0'})
    assert.equal(conflict.changed(),true)
  }finally{globalThis.document=original}
})
