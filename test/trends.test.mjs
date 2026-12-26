import test from 'node:test'
import assert from 'node:assert/strict'
import {change,derive,mergeHistory} from '../src/core.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {exportBackup,planRestore} from '../src/journal-backup.mjs'
import {journal,view} from '../src/journal.mjs'
import {overviewChanges,overviewState,defaultLayout,trendState,trendChanges} from '../src/overview.mjs'
import {charts,trendData} from '../src/web/charts.mjs'
import {addDays,today} from '../src/web/ui.mjs'
import {bindTrendDrag,shiftEnd,trendRange,windowStart} from '../src/web/trend-window.mjs'

const end='2024-02-29',layout=['kcal','protein','saturatedFat']
const meal={name:'Oats',local:end+'T23:59',zone:'UTC',offset:'+00:00',source:'manual',notes:'',
  amounts:{kcal:225,protein:11,saturatedFat:0}}
const state='state?view=trends&day='+end
function device(initial=[]){
  let events=initial
  const history=()=>events
  const {api}=journal({history,model:()=>null,status:()=>({}),deferReports:()=>true,
    save:async edits=>{events=mergeHistory(events,edits)}})
  return {api,history}
}

test('a custom window equal to a preset selects the preset instead of adding a second button',()=>{
  const labels=range=>[...charts([],end,trendRange(range),'protein').matchAll(/<button data-(?:range|window)[^>]*class="(\w*)">([^<]+)</g)]
    .map(([,active,text])=>text+(active?'*':''))
  assert.deepEqual(labels('7D'),['7D*','30D','90D','6M','1Y','All','Custom'])
  assert.deepEqual(labels('90D'),['7D','30D','90D*','6M','1Y','All','Custom'])
  assert.deepEqual(labels('45D'),['7D','30D','90D','6M','1Y','All','45D*'])
  assert.deepEqual(labels('180D'),['7D','30D','90D','6M','1Y','All','180D*'])
})

test('fixed day counts include both endpoints and keep calendar presets distinct',()=>{
  for(const n of [1,7,14,90,91,120,180,210,211,365,366,10000]){
    const range=trendRange(n+'D')
    const data=trendData([],end,range,'protein')
    assert.equal(data.days,n)
    assert.equal(data.items.at(-1).to,end)
    assert.equal(data.items[0].from,data.start)
    assert.equal(data.items.reduce((sum,d)=>sum+(Date.parse(d.to)-Date.parse(d.from))/86400000+1,0),n)
    const next=shiftEnd(end,range,-14,end)
    assert.equal(shiftEnd(next,range,15,end),end)
    assert.equal(trendData([],next,range,'protein').days,n)
  }
  assert.equal(windowStart(end,trendRange('365')),'2023-03-01')
  assert.equal(windowStart(end,trendRange('365D')),'2023-03-02')
  assert.equal(windowStart('2024-08-31',180),'2024-03-01')
  assert.equal(windowStart('2024-03-11','3D'),'2024-03-09')
  for(const invalid of ['0D','-1','2.5','1e4','Infinity','9999999999D','4x','']){
    assert.throws(()=>trendRange(invalid))
  }
  assert.throws(()=>windowStart('0001-01-01','2D'))
  assert.equal(shiftEnd('0001-01-02','2D',-1,end),'0001-01-02')
  assert.equal(shiftEnd(end,0,-5),end)
  // The dates keep their place for All, so the period buttons do not move.
  const all=charts([],end,0,'protein')
  assert.doesNotMatch(all,/pannable/)
  assert.match(all,/class="trend-dates"/)
  assert.equal(all.match(/data-shift="-?1"[^>]*disabled/g).length,2)
})

test('saved charts share dates, preserve units, known zeros and one timing chart, and open their own details',async()=>{
  const {api,history}=device([change([],crypto.randomUUID(),meal)])
  assert.deepEqual((await api(state)).trends.layout,['kcal'])
  await api('trends',{previous:[],layout:['kcal']})
  assert.equal(history().length,1)
  await api('trends',{previous:[],layout})
  const result=await api(state+'&range=14D')
  assert.deepEqual(result.trends.layout,layout)
  assert.equal(result.chart.match(/<button data-day="2024-02-16"/g).length,4)
  assert.equal(result.chart.match(/<button data-day="2024-02-29"/g).length,4)
  assert.equal(result.chart.match(/data-day="2024-02-29" aria-label="See logged meals/g).length,3)
  assert.equal(result.chart.match(/Meal timing/g).length,1)
  assert.match(result.chart,/data-chart="kcal".*225 kcal.*data-chart="protein".*11 g.*data-chart="saturatedFat".*0 g/s)
  const longer=await api(state+'&range=91D')
  assert.match(longer.chart,/data-days="91"/)
  assert.match(longer.chart,/dot-density/)
  assert.equal(longer.chart.match(/data-period="2024-02-23,2024-02-29"/g).length,4)
  const detail=await api('period?from=2024-02-23&to='+end+'&metric=protein')
  assert.match(detail.detail,/Protein and meal times/)
  assert.match(detail.detail,/11 <small>g/)
  const quick=await api(state+'&metric=protein')
  assert.equal(quick.chart.match(/data-chart="protein"/g).length,1)
  assert.deepEqual(quick.trends.layout,layout)
  assert.equal(history().length,3)
  await assert.rejects(api('trends',{layout:['fiber'],previous:[]}),{status:409})
})

test('invalid and future layouts are protected and conflicting offline choices remain selectable',async()=>{
  const {api,history}=device()
  for(const invalid of [null,{},[],['bad'],['constructor'],['count','count'],['fiber',1]])
    await assert.rejects(api('trends',{layout:invalid,previous:[]}),/Choose at least/)
  assert.equal(history().length,0)
  const future=trendChanges([],layout)
  future[0].value.data.trends.version=2
  const old=device(future)
  const unknown=await old.api(state)
  assert.match(unknown.chart,/Update Menumoir/)
  await assert.rejects(old.api('trends',{layout,previous:unknown.trends.revisions}),/Update/)
  const other=['count','fiber']
  const edits=[...trendChanges([],layout),...trendChanges([],other)]
  const joined=device([...edits,change(edits,edits[0].id,null)])
  const both=await joined.api(state)
  assert.match(both.chart,/Different charts/)
  assert.deepEqual(new Set(both.trends.conflicts),new Set([layout,other]))
  await joined.api('trends',{layout:other,previous:both.trends.revisions})
  assert.deepEqual((await joined.api(state)).trends.layout,other)
})

test('Trends and Overview independently survive encrypted backup, restart and duplicate import',async()=>{
  const a=change([],crypto.randomUUID(),meal),b=change([],crypto.randomUUID(),{...meal,amounts:{protein:7}})
  const extra=change([],crypto.randomUUID(),meal)
  const events=[a,b,extra,change([extra],extra.id,null),change([a],a.id,{...meal,amounts:{...meal.amounts,kcal:250}}),
    ...overviewChanges([],defaultLayout),...trendChanges([],layout)]
  const expected=structuredClone(events)
  let disk=''
  const storage={getItem:()=>disk,setItem:(_,v)=>{disk=v}}
  async function persist(rows,keys){
    disk=''
    await saveLocal({storage,slot:'test',snapshot:'',events:rows,keys,metadata:{mode:'local'}})
  }
  const keys=await derive('Synthetic original'),dest=await derive('Synthetic restored')
  await persist(events,keys)
  const file=await exportBackup(disk,events,keys)
  const restore=await planRestore([],file,keys)
  await persist(restore.next,dest)
  const reopened=(await openLocal(disk,dest)).events
  assert.deepEqual(reopened,expected)
  assert.deepEqual(view(reopened).entries,view(expected).entries)
  assert.equal(view(reopened).entries.length,2)
  assert.deepEqual(trendState(reopened).layout,layout)
  assert.deepEqual(overviewState(reopened).layout,defaultLayout)
  assert.equal((await planRestore(reopened,file,keys)).added,0)
  assert.deepEqual(events,expected)
})

test('drag from a bar is proportional, respects today, suppresses click and leaves taps and vertical scrolling alone',()=>{
  const preview={},changes=[],plot={querySelector:q=>q==='output'?preview:{clientWidth:280}}
  const target={closest:()=>({setPointerCapture(){}})}
  const pointer=(x,y=30)=>({target,button:0,isPrimary:true,pointerId:1,clientX:x,clientY:y})
  const drag=(x,y)=>{
    plot.onpointerdown(pointer(100))
    plot.onpointermove(pointer(x,y))
    plot.onpointerup(pointer(x,y))
    let blocked=false
    plot.onclick({detail:1,stopPropagation(){blocked=true}})
    return blocked
  }
  bindTrendDrag(plot,end,'14D',14,date=>changes.push(date))
  assert.equal(drag(160),true)
  assert.equal(drag(60),true)
  assert.equal(drag(101),false)
  drag(140,135)
  plot.onpointerdown(pointer(100))
  plot.onpointermove(pointer(222))
  assert.equal(preview.hidden,false)
  plot.onpointercancel()
  plot.onpointerup(pointer(222))
  assert.equal(preview.hidden,true)
  assert.deepEqual(changes,['2024-02-26','2024-03-02'])
})

test('Trends says when a meal is dated after today, except in All',()=>{
  const day=today(),row=date=>({local:date+'T12:10:00',name:'Ramen',nutrients:{kcal:500}})
  const rows=[row(day),row(addDays(day,1))]
  assert.match(charts(rows,day,7,'kcal'),/1 meal dated after today is not shown\. Choose All to include it\./)
  assert.doesNotMatch(charts(rows,day,0,'kcal'),/dated after today/)
  assert.doesNotMatch(charts(rows,addDays(day,-1),7,'kcal'),/dated after today/)
  assert.doesNotMatch(charts([row(day)],day,7,'kcal'),/dated after today/)
})
