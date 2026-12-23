import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {journal} from '../src/journal.mjs'
import {combine,change} from '../src/core.mjs'
import {yummaryView} from '../src/web/health-summaries.mjs'

function fixture(){
  let events=['2023-12-31','2024-01-01','2024-02-10','2024-02-11','2024-02-12'].map((day,i)=>
    change([],crypto.randomUUID(),{local:day+'T09:00',zone:'UTC',name:['Rice','Apple','Eggs','Eggs and milk','Milk and eggs'][i],
      notes:'Private note',source:'manual',amounts:{protein:6}}))
  const store=journal({history:()=>events,save:updates=>{events=combine(events,updates)},model:()=>null,status:()=>({}),
    analyze:()=>assert.fail('Browsing must not use AI')})
  return {api:store.api,select:async(kind,from='')=>(await store.api('state?view=summaries&kind='+kind+'&from='+from)).selected}
}

test('report navigation shows the selected period and keeps food profiles out of daily reports',async()=>{
  const {select}=fixture()
  const daily=await select('daily','2024-02-10')
  assert.equal(daily.profile,undefined)
  assert.doesNotMatch(yummaryView(daily,true),/Food Profile|Latest daily|Half-year/)
  const month=await select('monthly')
  assert.equal(month.older,'2024-01-01')
  assert.equal(month.newer,undefined)
  assert.equal((await select('monthly',month.older)).newer,month.report.from)
  assert.equal(month.profile.foods[0].days,3)
  const html=yummaryView(month,true)
  assert.match(html,/February 2024/)
  assert.match(html,/33.33%/)
  assert.match(html,/Common combinations/)
  assert.match(html,/data-food="milk"/)
  assert.doesNotMatch(html,/Private note|NaN|undefined|Half-year/)
  assert.match(yummaryView(await select('quarterly')),/Q1 · 2024/)
  assert.match(yummaryView(await select('annual')),/Yearly overview/)
  assert.match(yummaryView({kind:'weekly'}),/No weekly summary yet/)
})
test('edits refresh local profiles, mark the archive stale and suppress outdated AI profile text',async()=>{
  const {select,api}=fixture()
  const month=await select('monthly')
  const rows=await api('guide-entries')
  assert.equal(rows.length,5)
  assert(!rows.some(r=>'notes' in r||'version' in r))
  const entry=(await api('log?from=2024-02-10&to=2024-02-10')).entries[0]
  await api('remove',entry)
  const next=await select('monthly')
  assert.equal(next.profile.foods[0].days,2)
  assert.equal(month.profile.foods[0].days,3)
  assert(next.stale)
  next.report.analysis={foodProfile:'Stale <script>'}
  assert.doesNotMatch(yummaryView(next,true),/Stale/)
  assert.match(yummaryView({...next,stale:false},true),/Stale &#60;script&#62;/)
})
test('both guides and report views ship in the offline bundle',()=>{
  const files=bundle()
  for(const name of ['food-profile','profile-view','food-guide'])assert(files['sw.js'].includes('web/'+name+'.mjs'))
  for(const cls of ['.guide-pair','.food-guide','.report-periods'])assert(files['style.css'].includes(cls))
})
