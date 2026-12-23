import test from 'node:test'
import assert from 'node:assert/strict'
import {previousPeriod,segments,comparisons,childSummaries} from '../src/web/report-context.mjs'
import {buildHealthReports,summaryPrompt} from '../src/web/reports.mjs'
import {reportContent} from '../src/web/health-summaries.mjs'
import {change,combine} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'
import {usableSetting} from '../src/journal-settings.mjs'
import {candidates} from '../src/automatic.mjs'

const meal=(day,nutrients={fiber:10})=>({local:day+'T12:00:00',name:'Fictional oats',notes:'Example',nutrients})
const build=entries=>buildHealthReports({entries,goals:{},goalNote:''},
  new Date('2027-01-01T16:00Z'),'2027-01-01T08:00:00','06:00')
const brief={highlights:['Short observation'],concerns:[],patterns:[],actions:[]}
const analysis={brief,overview:'Long observation.',riskAction:'Review missing values.',patterns:[],nextSteps:[],riskAnalysis:['Limited coverage.'],changes:['Higher <fiber>.']}

test('calendar boundaries, leap years and all four quarters are covered',()=>{
  assert.deepEqual(previousPeriod('monthly','2024-03-01'),{from:'2024-02-01',to:'2024-02-29',calendarDays:29})
  assert.equal(previousPeriod('annual','2025-01-01').calendarDays,366)
  assert.equal(previousPeriod('half-year','2026-01-01').from,'2025-07-01')
  assert.deepEqual(previousPeriod('quarterly','2024-04-01'),{from:'2024-01-01',to:'2024-03-31',calendarDays:91})
  assert.equal(previousPeriod('quarterly','2026-01-01').from,'2025-10-01')
  assert.equal(previousPeriod('daily','2027-01-01').from,'2026-12-31')
  const entries=['01-02','06-30','07-01','12-31'].map(day=>meal('2026-'+day))
  const reports=build(entries)
  assert(!Object.values(reports).some(report=>report.kind==='half-year'))
  const year=reports['annual/2026-01-01']
  assert.deepEqual(segments(year),[
    {kind:'quarterly',from:'2026-01-01',to:'2026-03-31',clipped:false},
    {kind:'quarterly',from:'2026-04-01',to:'2026-06-30',clipped:false},
    {kind:'quarterly',from:'2026-07-01',to:'2026-09-30',clipped:false},
    {kind:'quarterly',from:'2026-10-01',to:'2026-12-31',clipped:false},
  ])
  for(const {from,to} of segments(year)){
    const report=reports['quarterly/'+from]
    assert.equal(report.to,to)
    assert.equal(report.loggedDays,1)
    assert.equal(segments(report).length,3)
    assert.equal(usableSetting({kind:'report',data:report}),true)
  }
  const pending=candidates({entries,reports:Object.values(reports).reverse(),conflicts:new Set()},
    {time:'06:00',zone:'UTC',autoFrom:'2027-01-01'},new Date('2027-01-01T15:00Z'))
  assert.deepEqual(pending.map(r=>r.kind),['daily','monthly','quarterly','annual'])
})

test('quarterly billing starts at review, catches up after that and respects the local cutoff',()=>{
  const entries=[meal('2026-06-30'),meal('2026-09-30')]
  const reports=Object.values(build(entries)).filter(r=>r.kind==='quarterly')
  const state={entries,reports,conflicts:new Set()}
  const schedule={zone:'America/Los_Angeles',time:'06:00',autoFrom:'2026-01-01'}
  const when=new Date('2026-10-01T13:00:00Z')
  assert.deepEqual(candidates(state,schedule,new Date(when-1)),[])
  assert.deepEqual(candidates(state,schedule,when).map(r=>r.due),['2026-10-01'])
  const later=new Date('2027-01-01T16:00:00Z')
  assert.deepEqual(candidates(state,schedule,later),[])
  assert.deepEqual(candidates(state,{...schedule,quarterlyFrom:'2026-09-25'},later).map(r=>r.due),['2026-10-01'])
  assert.equal(usableSetting({kind:'schedule',data:{...schedule,quarterlyFrom:'2026-09-31'}}),false)
})

test('saved half-years remain available in Archive but cannot be billed, regenerated or used as quarters',async()=>{
  const entries=[meal('2026-12-31')]
  const reports=build(entries)
  const archived={...reports['quarterly/2026-10-01'],kind:'half-year',from:'2026-07-01',calendarDays:184}
  const events=[change([],crypto.randomUUID(),{type:'setting',kind:'report',data:archived})]
  const app=journal({history:()=>events,model:()=>null,status:()=>({})})
  const result=await app.api('health-reports?kind=half-year&from=2026-07-01')
  assert.deepEqual(result.report,archived)
  assert.equal(result.canRefresh,false)
  await assert.rejects(app.api('health-reports',{kind:'half-year',from:archived.from}),/Archive only/)
  assert.deepEqual(candidates({entries,reports:[archived],conflicts:new Set()},
    {zone:'UTC',time:'06:00'},new Date('2027-01-01T16:00Z')),[])
  const parts=await childSummaries(reports['annual/2026-01-01'],entries,[{...archived,analysis}],()=>false)
  assert.equal(parts.at(-1).source,'local')
})

test('averages use daily totals, including known zeros and excluding missing or partial days from differences',()=>{
  const rows=[meal('2026-11-01',{fiber:0,sodium:10}),meal('2026-11-02',{fiber:10}),
    meal('2026-11-02',{fiber:20}),meal('2026-11-03',{fiber:90}),meal('2026-11-03',{}),
    meal('2026-12-01',{fiber:30}),meal('2026-12-02',{fiber:30}),meal('2026-12-20',{fiber:60}),
    {...meal('2026-12-22',{fiber:120}),needsEstimate:true}]
  const month=build(rows)['monthly/2026-12-01']
  const data=comparisons(month)
  const row=data.find(m=>m.nutrient==='Fiber')
  assert.equal(row.previousAverage,40)
  assert.equal(row.previousCompleteAverage,15)
  assert.equal(row.currentCompleteAverage,40)
  assert.equal(row.currentCompleteDays,3)
  assert.equal(row.delta,25)
  assert.equal(data.find(m=>m.nutrient==='Sodium').delta,null)
})
test('monthly context clips cross-month weeks, handles stale and legacy summaries and skips unlogged intervals',async()=>{
  const rows=['11-30','12-01','12-07','12-14','12-31'].map(d=>meal('2026-'+d))
  const month=build(rows)['monthly/2026-12-01']
  const reports=segments(month).map(s=>({...s,analysis}))
  reports[1].analysis={...analysis,brief:undefined}
  const children=await childSummaries(month,rows,reports,r=>r.from==='2026-12-14')
  assert.deepEqual(children.map(c=>c.source),['partial week','legacy','local','unlogged','partial week'])
  assert.equal(children[0].loggedDays,1)
  assert.equal(children[0].to,'2026-12-06')
  assert.equal(children.at(-1).from,'2026-12-28')
  assert.equal(children.at(-1).to,'2026-12-31')
  assert.deepEqual(children[1].brief.highlights,[analysis.overview])
  assert(!JSON.stringify(children).includes('Fictional oats'))
})
test('weekly context contains seven fresh daily briefs without the full analyses',async()=>{
  const rows=Array.from({length:7},(_,i)=>meal('2026-12-'+(14+i)))
  const week=build(rows)['weekly/2026-12-14']
  const reports=segments(week).map(s=>({...s,analysis}))
  const children=await childSummaries(week,rows,reports,()=>false)
  assert.equal(children.length,7)
  assert(children.every(c=>c.source==='AI'&&c.brief.highlights[0]===brief.highlights[0]))
  assert(!JSON.stringify(children).includes(analysis.overview))
})
test('archived suggestions stay readable but unsupported meal labels do not enter the next report',async()=>{
  const rows=[meal('2026-12-14')]
  const reports=build(rows),day=reports['daily/2026-12-14']
  const actions=['Replace a sweetened snack.','Check labels.']
  const saved={...day,analysis:{...analysis,nextSteps:actions,brief:{...brief,actions}}}
  const [child]=await childSummaries(reports['weekly/2026-12-14'],rows,[saved],()=>false)
  assert.deepEqual(child.brief.actions,['Check labels.'])
  const html=reportContent(saved)
  assert.match(html,/summary data cannot confirm/)
  assert.match(html,/Replace a sweetened snack/)
})
test('journal passes the saved short version into the next call and retains the comparison in Archive',async()=>{
  let events=['2026-12-13','2026-12-19','2026-12-20'].map((day,i)=>change([],crypto.randomUUID(),{
    ...meal(day),source:'manual',zone:'UTC',amounts:{fiber:10+i*10}}))
  const inputs=[]
  const app=journal({history:()=>events,save:async changes=>{events=combine(events,changes)},
    model:()=>null,status:()=>({}),analyze:async input=>{
      inputs.push(JSON.parse(input.prompt.split('\nFacts: ')[1]))
      return analysis
    }})
  await app.api('state')
  await app.api('health-reports',{kind:'daily',from:'2026-12-20'})
  const day=await app.api('health-reports?kind=daily&from=2026-12-20')
  assert.deepEqual(day.report.analysis.changes,[])
  assert.equal(day.canRefresh,false)
  await app.api('health-reports',{kind:'weekly',from:'2026-12-14'})
  assert.equal(inputs.length,2)
  assert.equal(inputs[1].previousPeriod.from,'2026-12-07')
  assert.equal(inputs[1].comparisons[0].delta,15)
  assert.deepEqual(inputs[1].childSummaries.at(-1).brief,brief)
  assert.equal(inputs[1].childSummaries.at(-2).source,'local')
  const {report}=await app.api('health-reports?kind=weekly&from=2026-12-14')
  const html=reportContent(report)
  assert.match(html,/Compare with previous week/)
  assert.match(html,/Short version/)
  assert.match(html,/Higher &#60;fiber&#62;/)
  assert.match(html,/1 shorter AI summary and 1 local summary/)
  assert.equal(report.sources.length,7)
})
test('each longer request uses only its direct child briefs and excludes daily food context, including fallbacks',async()=>{
  const rows=[meal('2026-01-02'),meal('2026-12-14'),meal('2026-12-20'),meal('2026-12-31')]
  const reports=build(rows)
  const saved=Object.values(reports).map(r=>({...r,analysis:{...analysis,
    brief:{...brief,highlights:['From '+r.kind]}}}))
  for(const [id,kind] of [['weekly/2026-12-14','daily'],['monthly/2026-12-01','weekly'],
    ['quarterly/2026-10-01','monthly'],['annual/2026-01-01','quarterly']]){
    const parent=reports[id]
    for(const stale of [false,true]){
      const children=await childSummaries(parent,rows,saved,()=>stale)
      const data=JSON.parse(summaryPrompt(parent,children,rows).split('\nFacts: ')[1])
      assert(data.childSummaries.every(c=>c.kind===kind))
      const briefs=data.childSummaries.filter(c=>c.brief)
      assert.equal(briefs.length>0,!stale)
      assert(briefs.every(c=>c.brief.highlights[0]==='From '+kind))
      assert.doesNotMatch(JSON.stringify(data),/dailyFoods|loggedFoods|foodMentionsByDay|Fictional oats|Whole grains/)
      assert(data.metrics.some(m=>m.nutrient==='Fiber'))
    }
  }
})
