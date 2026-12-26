import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine,derive,seal,summary,unseal} from '../src/core.mjs'
import {idOf,journal,view} from '../src/journal.mjs'
import {sampleJournal} from '../src/sample-journal.mjs'
import {yummaryView} from '../src/web/health-summaries.mjs'
import {reportEvents as importReports} from '../scripts/archive-events.mjs'

const dec='2023-12-31',jan='2024-01-01'
const meal=(day,kcal)=>change([],crypto.randomUUID(),{
  name:'Fictional oats',notes:'',source:'manual',local:day+'T09:00',zone:'UTC',amounts:{kcal,fiber:5,sodium:2500},
})
const archive=(kind,from)=>`health-reports?kind=${kind}&from=${from}`
const daily=from=>`state?view=daily&day=${from}`
const yummary=from=>`state?view=summaries&kind=daily&from=${from}`
const amount=(report,key='kcal')=>report.coverage.find(metric=>metric.key===key)?.average

function device(seed,options={}){
  let events=seed
  const writes=[]
  const store=journal({history:()=>events,model:()=>null,status:()=>({state:'offline'}),
    analyze:()=>assert.fail('Unexpected AI request'),reserve:()=>assert.fail('Unexpected AI reservation'),
    ...options,save:async changes=>{
      options.beforeSave?.(changes)
      writes.push(changes)
      events=combine(events,changes)
    }})
  return {...store,events:()=>events,reportWrites:()=>writes.filter(batch=>batch[0].value?.kind==='report').length}
}

test('Yummary falls back to daily for missing or unsupported periods and keeps the requested date',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2025-01-03T12:00:00Z')})
  const empty=device([]),saved=device([meal(dec,140),meal(jan,180)])
  for(const suffix of ['','&kind=','&kind=unknown','&kind=half-year']){
    const path='state?view=summaries'+suffix
    assert.match(yummaryView((await empty.api(path)).selected),/No daily summary yet/)
    const {selected}=await saved.api(path+'&from='+dec)
    assert.equal(selected.kind,'daily')
    assert.equal(selected.report.from,dec)
    assert.equal(selected.newer,jan)
    assert.match(yummaryView(selected),/Daily summary/)
  }
  for(const kind of ['daily','weekly','monthly','quarterly','annual']){
    const {selected}=await empty.api('state?view=summaries&kind='+kind)
    assert.equal(selected.kind,kind)
    assert.match(yummaryView(selected),new RegExp('data-report-kind="'+kind+'" aria-pressed="true"'))
  }
})

test('an offline correction refreshes local facts while preserving the AI source and approved schedule',async()=>{
  const old=meal(jan,180),prior=meal(dec,140)
  const schedule=change([],idOf('schedule'),{type:'setting',kind:'schedule',data:{
    time:'06:00',zone:'UTC',autoFrom:'2023-12-31',autoAI:true,dailyFoods:true,foodProfile:true,weeklyFoods:true,
  }})
  const requests=[],reservations=[]
  const transport={
    async reserve(report,settings,retry){reservations.push({from:report.from,retry});return true},
    async analyze({prompt},activity,claim){
      if(!activity.automatic)assert(await claim())
      requests.push(JSON.parse(prompt.split('\nFacts: ')[1]))
      return {overview:'Fictional AI observation '+requests.length+'.',riskAction:'Review missing values.',
        patterns:[],riskAnalysis:['Coverage is limited.'],nextSteps:[]}
    },
  }
  const first=device([old,prior,schedule],transport),path=archive('daily',jan)
  await first.api('state')
  const before=await first.api(path)
  assert.equal(amount(before.report),180)
  assert.deepEqual(requests,[])
  await first.api('health-reports',{kind:'daily',from:jan})
  const saved=JSON.parse(JSON.stringify((await first.api(path)).report))
  const due=app=>app.automatic().reports.map(r=>r.kind+'/'+r.from)
  const scheduled=due(first)
  assert(scheduled.includes('daily/'+dec))
  assert(!scheduled.includes('daily/'+jan))
  const [row]=(await first.api(daily(jan))).entries
  await first.api('entry',{...row,nutrients:{kcal:240,fiber:0}})

  const keys=await derive('Fictional reports test')
  const reopened=device((await unseal(await seal(first.events(),keys),keys)).events,transport)
  const [a,b]=await Promise.all([reopened.api(path),reopened.api(path)])
  assert.deepEqual(a,b)
  assert.equal(amount(a.localReport??a.report),240)
  assert.equal(reopened.reportWrites(),1)
  assert.deepEqual(a.report,saved)
  assert.deepEqual(a.versionKinds,['AI','Local','Local'])
  assert.equal(a.stale,true)
  assert.equal(a.canRefresh,true)
  assert.equal(amount(a.localReport),240)
  assert.equal(amount(a.localReport,'fiber'),0)
  assert.equal(amount(a.localReport,'sodium'),undefined)
  assert.deepEqual(a.localReport.previous.metrics.kcal,[140,1,1])
  assert.equal(amount((await reopened.api(path+'&version=2')).report),180)
  assert.equal(summary(reopened.events(),jan).total.kcal.value,240)
  assert.deepEqual(due(reopened),scheduled)
  const {selected}=await reopened.api(yummary(jan))
  const html=yummaryView(selected)
  const local=html.slice(html.indexOf('Latest local statistics'),html.indexOf('Saved AI analysis and data at generation'))
  assert.match(local,/Calories · 240 kcal/)
  assert.match(local,/Fiber · 0 g/)
  assert.doesNotMatch(local,/Calories · 180 kcal|Sodium ·/)
  assert.match(html,/Saved AI analysis and data at generation[\s\S]*Fictional AI observation 1[\s\S]*Calories · 180 kcal/)
  assert.equal(reopened.reportWrites(),1)
  assert.equal(requests.length,1)
  assert.deepEqual(reservations,[{from:jan,retry:true}])

  await reopened.api('health-reports',{kind:'daily',from:jan})
  const refreshed=await reopened.api(path)
  assert.equal(refreshed.stale,false)
  assert.equal(requests.length,2)
  assert.equal(reservations.length,2)
  assert.equal(requests[1].metrics.find(row=>row.nutrient==='Calories').average,240)
  assert.deepEqual((await reopened.api(path+'&version=1')).report,saved)

  const scheduledDay=reopened.automatic().reports.find(r=>r.kind==='daily'&&r.from===dec)
  const run=await reopened.prepareAuto(scheduledDay)
  await run()
  assert.deepEqual(reservations.at(-1),{from:dec,retry:false})
  assert.equal(requests.length,3)
  assert(!due(reopened).includes('daily/'+dec))
})

test('older imported AI reports can flag edits to their recorded comparison',async()=>{
  const prior=meal(dec,140),current=meal(jan,180),seed=[prior,current],path=archive('daily',jan)
  const source=device(seed)
  await source.api('state')
  const {report}=await source.api(path)
  const {stamp,...base}=report
  const imported={...base,model:'Fixture',effort:'medium',analysis:{overview:'Preserved AI text',patterns:[],nextSteps:[]}}
  const versions=await importReports(view(seed).entries,[{report:imported,stale:false}])
  const app=device(combine(seed,versions))
  assert.equal((await app.api(path)).stale,false)
  const [row]=(await app.api(daily(dec))).entries
  await app.api('entry',{...row,nutrients:{kcal:120}})
  const updated=await app.api(path)
  assert.equal(updated.stale,true)
  assert.deepEqual(updated.report.previous.metrics.kcal,[140,1,1])
  assert.deepEqual(updated.localReport.previous.metrics.kcal,[120,1,1])
  assert.equal(updated.report.analysis.overview,imported.analysis.overview)
})

test('moving a meal across years refreshes both periods and comparisons despite clock skew',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2025-02-02T14:00:00Z')})
  const app=device([meal(dec,180),meal(jan,70)])
  await app.api('state')
  const [row]=(await app.api(daily(dec))).entries
  t.mock.timers.setTime(Date.parse('2025-02-01T14:00:00Z'))
  await app.api('entry',{...row,local:jan+'T12:00:00'})
  const moved=app.events().at(-1)
  const periods=[['daily',dec,jan],['weekly','2023-12-25',jan],['monthly','2023-12-01',jan],
    ['quarterly','2023-10-01',jan],['annual','2023-01-01',jan]]
  for(const [kind,from,to] of periods){
    const oldPath=archive(kind,from),newPath=archive(kind,to)
    const emptied=await app.api(oldPath),updated=await app.api(newPath)
    assert.equal(emptied.report.meals,0,kind)
    assert.equal(emptied.report.generatedAt,moved.edited,kind)
    assert.equal(emptied.canRefresh,false,kind)
    assert.equal(amount((await app.api(oldPath+'&version=1')).report),180,kind)
    assert.equal(updated.report.meals,2,kind)
    assert.equal(amount(updated.report),250,kind)
    assert.equal(updated.report.previous.loggedDays,0,kind)
    assert.equal((await app.api(newPath+'&version=1')).report.previous.loggedDays,1,kind)
  }
  assert.equal(app.reportWrites(),2)
  const reopened=device(app.events())
  assert.equal(amount((await reopened.api(yummary(jan))).selected.report),250)
  assert.equal(reopened.reportWrites(),0)
})

test('unresolved meal edits do not archive provisional totals, and delete resolution converges',async()=>{
  const initial=meal(jan,180),control=meal(jan,70)
  const first=device([initial,control]),path=archive('daily',jan)
  await first.api(path)
  const baseline=first.events()
  const deleted=change(baseline,initial.id,null)
  const edited=change(baseline,initial.id,{...initial.value,amounts:{kcal:260}})
  const left=device(combine(baseline,[deleted,edited])),right=device(combine(baseline,[edited,deleted]))
  for(const replica of [left,right]){
    const {selected}=await replica.api(yummary(jan))
    assert.equal(selected.stale,true)
    assert.equal(selected.liveLocal,true)
    assert.equal(amount(selected.localReport),70)
    assert.equal(replica.reportWrites(),0)
    assert.match(yummaryView(selected),/Meals with unresolved edits are excluded/)
    assert.equal((await replica.api(path)).canRefresh,false)
  }
  await left.resolveConflict([deleted,edited],deleted)
  const resolution=left.events().at(-1)
  const other=device(combine(right.events(),[resolution]))
  for(const replica of [left,other]){
    const {report,versions,stale}=await replica.api(path)
    assert.equal(stale,false)
    assert.equal(amount(report),70)
    assert.equal(versions.length,2)
    assert.equal(amount((await replica.api(path+'&version=1')).report),250)
    const [remaining]=(await replica.api(daily(jan))).entries
    assert.equal(remaining.id,control.id)
  }
  assert.deepEqual(combine(left.events(),other.events()),left.events())
  const replay=device(combine(other.events(),[edited,deleted]))
  assert.equal(amount((await replay.api(path)).report),70)
  assert.equal(replay.reportWrites(),0)
})

test('merging parallel deletes reuses a saved local revision in either delivery order',async()=>{
  const row=meal(jan,180),path=archive('daily',jan)
  const first=device([row])
  await first.api(path)
  const offlineA=device(first.events()),offlineB=device(first.events())
  for(const replica of [offlineA,offlineB]){
    await replica.api('remove',{id:row.id,version:row.rev})
    assert.equal((await replica.api(path)).report.meals,0)
  }
  for(const [a,b] of [[offlineA,offlineB],[offlineB,offlineA]]){
    const joined=device(combine(a.events(),b.events()))
    const {report,versions}=await joined.api(path)
    assert.equal(report.meals,0)
    assert.equal(versions.length,3)
    assert.equal(joined.reportWrites(),0)
  }
})

test('failed local report storage still shows corrected statistics and retries after reopen',async()=>{
  const source=device([meal(jan,180)]),path=archive('daily',jan)
  await source.api(path)
  let writes=0
  const offline=device(source.events(),{beforeSave(changes){
    if(changes[0].value?.kind==='report'){writes++;throw Error('Fictional storage full')}
  }})
  const row=view(offline.events()).entries[0]
  await offline.api('entry',{...row,nutrients:{kcal:240}})
  for(let n=0;n<2;n++){
    const {selected,archiveWarning}=await offline.api(yummary(jan))
    assert.equal(selected.liveLocal,true)
    assert.equal(amount(selected.localReport),240)
    assert.match(yummaryView(selected),/Calculated from the current journal/)
    assert.match(archiveWarning,/could not be archived/)
  }
  assert.equal(writes,1)
  const reopened=device(offline.events())
  const {report,versions}=await reopened.api(path)
  assert.equal(amount(report),240)
  assert.equal(versions.length,2)
  assert.equal(reopened.reportWrites(),1)
  assert.match(yummaryView((await reopened.api(yummary(jan))).selected),/Saved local version/)
})

test('sample reports use the same refresh path within one guest session',async()=>{
  const guest=sampleJournal('2024-01-02'),path=archive('daily',jan)
  await guest.api('state')
  const before=await guest.api(path)
  const [row]=(await guest.api(daily(jan))).entries
  await guest.api('entry',{...row,nutrients:{...row.nutrients,kcal:row.nutrients.kcal+100}})
  const after=await guest.api(path)
  assert.equal(amount(after.report),amount(before.report)+100)
  assert.equal(after.versions.length,2)
  assert.deepEqual(await guest.api(path),after)
  assert.equal(amount((await sampleJournal('2024-01-02').api(path)).report),amount(before.report))
  await assert.rejects(guest.api('health-reports',{kind:'daily',from:jan}),/AI is off in the sample/)
})

const setGoals=(app,changes,expected={})=>app.api('goals',{changes,expected})
const history=from=>archive('daily',from)

test('local summaries follow a changed target without saving another version',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2024-01-03T12:00:00Z')})
  const app=device([meal(dec,140),meal(jan,180)])
  const {selected:before}=await app.api(yummary(jan))
  assert.match(yummaryView(before),/5 g, below the reference \(28 g\)/)
  const writes=app.reportWrites()
  await setGoals(app,{fiber:30})
  const {selected}=await app.api(yummary(jan))
  assert.equal(selected.stale,false)
  assert.match(yummaryView(selected),/5 g, below your target \(30 g\)/)
  assert.doesNotMatch(yummaryView(selected),/28 g|have changed/)
  assert.match(yummaryView(selected),/Current daily targets.*Fiber · 30 g/s)
  assert.equal(app.reportWrites(),writes)
  // The page repaints only when this value changes, so time must not alter it.
  t.mock.timers.tick(8000)
  assert.deepEqual((await app.api(yummary(jan))).selected,selected)
  const weekly=(await app.api('state?view=summaries&kind=weekly')).selected
  assert.deepEqual(weekly.localReport.targetSnapshot,{fiber:30})
  const saved=await app.api(history(jan))
  assert.equal(saved.report.targetSnapshot.fiber,undefined)
  assert.equal(saved.localReport.targetSnapshot.fiber,30)
  // Returning to the saved targets shows the saved version again.
  await setGoals(app,{fiber:null},{fiber:30})
  assert.equal((await app.api(yummary(jan))).selected.localReport,undefined)
})

test('a changed target marks an AI report but never requests another one',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2024-01-03T12:00:00Z')})
  let requests=0
  const app=device([meal(dec,140),meal(jan,180)],{
    async reserve(){return true},
    async analyze(){
      requests++
      return {overview:'Fictional overview.',riskAction:'Review values.',patterns:[],riskAnalysis:['Limited.'],nextSteps:[],
        brief:{highlights:[],concerns:[],patterns:[],actions:[]}}
    },
  })
  await app.api('state')
  await app.api('health-reports',{kind:'daily',from:jan})
  assert.equal(requests,1)
  assert.doesNotMatch(yummaryView((await app.api(yummary(jan))).selected),/daily targets changed/)
  assert.equal((await app.api(history(jan))).canRefresh,false)
  await setGoals(app,{fiber:30})
  const {selected}=await app.api(yummary(jan))
  const html=yummaryView(selected)
  assert.match(html,/Your daily targets changed after this AI report/)
  assert.match(html,/Fictional overview/)
  assert.equal(selected.localReport,undefined)
  assert.equal((await app.api(history(jan))).canRefresh,true)
  assert(!app.automatic().reports.some(r=>r.kind==='daily'&&r.from===jan))
  assert.equal(requests,1)
})

test('an imported report that rounded a trace amount to zero is not marked as changed',async()=>{
  const trace=(day,iron)=>change([],crypto.randomUUID(),{
    name:'Fictional oats',notes:'',source:'manual',local:day+'T09:00',zone:'UTC',amounts:{kcal:100,iron},
  })
  const seed=[trace(dec,0.004),trace(jan,0.3)],path=archive('daily',jan)
  const source=device(seed)
  await source.api('state')
  const {stamp,...base}=(await source.api(path)).report
  assert.equal(base.previous.metrics.iron[0],0.004)
  base.previous.metrics.iron[0]=0
  const imported={...base,model:'Fixture',effort:'medium',analysis:{overview:'Preserved AI text',patterns:[],nextSteps:[]}}
  const app=device(combine(seed,await importReports(view(seed).entries,[{report:imported,stale:false}])))
  assert.equal((await app.api(path)).stale,false)
})

test('Yummary opens on the latest period that still has meals',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2025-01-03T12:00:00Z')})
  const october=meal('2024-10-10',140),november=meal('2024-11-10',180)
  const app=device([october,november])
  const open=async(from='')=>(await app.api('state?view=summaries&kind=monthly&from='+from)).selected
  assert.equal((await open()).report.from,'2024-11-01')
  const [row]=(await app.api(daily('2024-11-10'))).entries
  await app.api('remove',row)
  const selected=await open()
  assert.equal(selected.report.from,'2024-10-01')
  assert.equal(selected.newer,'2024-11-01')
  assert.equal((await open('2024-11-01')).report.from,'2024-11-01')
})
