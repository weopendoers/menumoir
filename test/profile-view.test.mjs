import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {journal} from '../src/journal.mjs'
import {combine,change} from '../src/core.mjs'
import {yummaryView} from '../src/web/health-summaries.mjs'

async function fixture(){
  let events=['2023-12-31','2024-01-01','2024-02-10','2024-02-11','2024-02-12'].map((day,i)=>
    change([],crypto.randomUUID(),{local:day+'T09:00',zone:'UTC',name:['Rice','Apple','Eggs','Eggs and milk','Milk and eggs'][i],
      notes:'Private note',source:'manual',amounts:{protein:6}}))
  let calls=0
  const store=journal({history:()=>events,save:updates=>{events=combine(events,updates)},model:()=>null,status:()=>({}),
    analyze:({prompt})=>{
      calls++
      const {weeklyFoods}=JSON.parse(prompt.split('\nFacts: ')[1])
      const card=(name,zh,group)=>({name,zh,group,tip:'Check the label.',tipZh:'查看标签。',
        refs:weeklyFoods.filter(f=>f.name.toLowerCase().includes(name.toLowerCase())).map(f=>f.ref)})
      return {foodCards:[card('Eggs','鸡蛋','Meat, seafood & eggs'),card('Milk','牛奶','Dairy')],
        foodProfile:'Eggs and milk appeared together.',overview:'Example.',riskAction:'Check coverage.',
        patterns:[],riskAnalysis:['Limited data.'],nextSteps:[]}
    }})
  await store.api('state')
  for(const from of ['2024-02-05','2024-02-12'])await store.api('health-reports',{kind:'weekly',from})
  return {calls:()=>calls,api:store.api,select:async(kind,from='')=>(await store.api('state?view=summaries&kind='+kind+'&from='+from)).selected}
}

test('report navigation shows the selected period and keeps food profiles out of daily reports',async()=>{
  const {select,calls}=await fixture()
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
  assert.match(html,/data-food="ai-1"/)
  assert.equal(calls(),2)
  assert.doesNotMatch(html,/Private note|NaN|undefined|Half-year/)
  assert.match(yummaryView(await select('quarterly')),/Q1 · 2024/)
  assert.match(yummaryView(await select('annual')),/Yearly overview/)
  assert.match(yummaryView({kind:'weekly'}),/No weekly summary yet/)
})
test('edits refresh local totals, invalidate weekly cards and preserve outdated reports in Archive',async()=>{
  const {select,api}=await fixture()
  const month=await select('monthly')
  const {entries:rows,foods}=await api('guide-entries')
  assert.equal(foods.length,2)
  assert.equal(rows.length,5)
  assert(!rows.some(r=>'notes' in r||'version' in r))
  const entry=(await api('log?from=2024-02-10&to=2024-02-10')).entries[0]
  await api('remove',entry)
  const next=await select('monthly')
  assert.equal(next.profile.foods[0].days,1)
  assert.equal(next.profile.recognizedMeals,1)
  assert.equal((await api('guide-entries')).foods[0].logs[0].local.slice(0,10),'2024-02-12')
  const week=await select('weekly','2024-02-05')
  assert(week.stale)
  assert.match(yummaryView(week,true),/No current AI food cards/)
  assert.doesNotMatch(yummaryView(week,true),/Eggs and milk appeared together/)
  assert.equal(month.profile.foods[0].days,3)
  assert.equal(next.stale,false)
  assert.equal(next.report.meals,2)
  const earlier=await api('health-reports?kind=monthly&from=2024-02-01&version=1')
  assert(earlier.stale)
  assert.equal(earlier.report.meals,3)
  const report={...earlier.report,analysis:{foodRevision:'',foodProfile:'Stale <script>'}}
  assert.doesNotMatch(yummaryView({...next,report,stale:earlier.stale},true),/Stale/)
  assert.match(yummaryView({...month,report,outdatedFoods:false,stale:false},true),/Stale &#60;script&#62;/)
})
test('both guides and report views ship in the offline bundle',()=>{
  const files=bundle()
  for(const name of ['food-profile','profile-view','food-guide'])assert(files['sw.js'].includes('web/'+name+'.mjs'))
  for(const cls of ['.guide-pair','.food-guide','.report-periods'])assert(files['style.css'].includes(cls))
})
