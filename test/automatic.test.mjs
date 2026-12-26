import test from 'node:test'
import assert from 'node:assert/strict'
import {journal,view} from '../src/journal.mjs'
import {combine,change} from '../src/core.mjs'
import {candidates,reserveReport,waitingNote} from '../src/automatic.mjs'
import {reportKinds} from '../src/web/reports.mjs'
import {reportContent} from '../src/web/health-summaries.mjs'
import {fixtureDB} from './memory-db.mjs'
import {handle} from '../vip/worker.mjs'
import {addDays,today} from '../src/web/ui.mjs'

const sunday=addDays(today(),-((new Date(today()).getUTCDay()+6)%7+1))
const meal=change([],crypto.randomUUID(),{name:'Synthetic oats',notes:'',local:sunday+'T08:00',zone:'UTC',source:'manual',amounts:{kcal:200}})
const env={DB:fixtureDB(),MEMBERSHIP_SECRET:'d'.repeat(64)}
const member={state:{},async request(action,input){
  assert.deepEqual(Object.keys(input).sort(),['period','retry'])
  return (await handle(new Request('https://example.org/api/'+action,{method:'POST',
    headers:{Authorization:'Bearer '+env.MEMBERSHIP_SECRET,'X-Member':'b'.repeat(64),'Content-Type':'application/json'},
    body:JSON.stringify(input)}),env)).json()
}}
const reserve=report=>reserveReport(report,{account:'fixture',drive:true,member,check(){}})
function device(seed,analyze){
  let history=seed
  const store=journal({history:()=>history,save:async e=>{history=combine(history,e)},status:()=>({}),model:()=>null,analyze,reserve})
  return {...store,events:()=>history}
}
test('Monday at 06:00 Pacific catches both local reports, excludes completed AI, opt-out and conflicts',()=>{
  const reports=['weekly','daily'].map(kind=>({kind,from:kind==='daily'?'2026-12-20':'2026-12-14',to:'2026-12-20',due:'2026-12-21'}))
  const state={entries:[{local:'2026-12-20T19:00'}],reports,conflicts:new Set()}
  const schedule={zone:'America/Los_Angeles',time:'06:00'}
  const now=new Date('2026-12-21T14:00:00Z')
  assert.equal(candidates(state,schedule,new Date(now-1)).length,0)
  assert.equal(candidates(state,schedule,now).length,2)
  assert.equal(candidates(state,{...schedule,autoAI:false},now).length,0)
  reports.push({...reports[0],analysis:{}})
  assert.equal(candidates(state,schedule,now).length,1)
  state.conflicts.add('a')
  assert.equal(candidates(state,schedule,now).length,0)
})
test('two devices, open and reload, no duplicated AI charges, goals inform but never appear as sections',async()=>{
  const a=device([meal])
  await a.api('goal',{previous:'',note:'Synthetic goal'})
  await a.api('report-schedule',{...(await a.api('state')).reportSchedule,time:'00:00',autoAI:true,previous:(await a.api('state')).reportSchedule})
  for(const kind of reportKinds){
    const {selected}=await a.api('state?view=summaries&kind='+kind)
    if(['daily','weekly'].includes(kind))assert.equal(selected.report.kind,kind)
    if(selected.report)assert.doesNotMatch(reportContent(selected.report),/Your goal|Synthetic goal|Goal at generation/)
  }
  const queue=a.automatic().reports.filter(r=>['weekly','daily'].includes(r.kind))
  assert.equal(queue.length,2)
  let calls=0
  const generate=input=>{
    assert.match(input.prompt,/Synthetic goal/)
    const facts=JSON.parse(input.prompt.split('\nFacts: ')[1])
    assert.deepEqual(facts.dailyFoods,facts.kind==='daily'?[{name:'Synthetic oats',records:1}]:undefined)
    calls++
    return {overview:'Example.',riskAction:'Check coverage before drawing conclusions.',patterns:[],riskAnalysis:['Limited coverage.'],nextSteps:[]}
  }
  const b=device(a.events(),generate),c=device(a.events(),generate)
  for(const report of queue){
    const runs=(await Promise.all([b,c].map(d=>d.prepareAuto(report)))).filter(Boolean)
    assert.equal(runs.length,1)
    await runs[0]()
    assert.equal(await device(a.events(),generate).prepareAuto(report),undefined)
  }
  const combined=combine(b.events(),c.events())
  const results=view(combined).reports.filter(r=>r.analysis)
  assert.equal(results.length,2)
  for(const report of results)assert.doesNotMatch(reportContent(report),/Your goal|Synthetic goal|Goal at generation/)
  assert.equal(calls,2)
  assert.equal(device(combined).automatic().reports.filter(r=>['weekly','daily'].includes(r.kind)).length,0)
})
test('Drive failures never fall back to local and local claims survive reopening',async()=>{
  const report={kind:'daily',from:sunday}
  const map=new Map()
  const context={check(){},slot:'fixture',storage:{getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)}}
  await assert.rejects(reserveReport(report,{...context,drive:true}),/Reconnect/)
  assert.equal(map.size,0)
  assert(await reserveReport(report,context))
  assert(!await reserveReport(report,context))
  assert(!await reserveReport(report,context,true))
})

test('reconnection resumes before reservation, but a lost provider response never auto-bills twice',async()=>{
  const report={kind:'weekly',from:'2024-01-01'}
  let online=false,submitted=0
  const context={account:'interrupted',drive:true,member,check(){if(!online)throw Error('offline')}}
  async function attempt(){
    if(await reserveReport(report,context)){
      submitted++
      throw Error('provider response lost')
    }
  }
  await assert.rejects(attempt(),/offline/)
  assert.equal(submitted,0)
  online=true
  await assert.rejects(attempt(),/response lost/)
  await attempt()
  assert.equal(submitted,1)
})

test('concurrent matching choices keep automatic reporting active and a later opt-out persists',async()=>{
  const first=device([meal]),second=device([meal])
  const schedule=first.automatic().schedule
  await Promise.all([first.autoChoice(true,schedule),second.autoChoice(true,schedule)])
  const merged=device(combine(first.events(),second.events()))
  assert.equal(merged.automatic().conflicts,0)
  assert.equal(merged.automatic().schedule.autoAI,true)
  const previous=merged.automatic().schedule
  await merged.api('report-schedule',{...previous,previous,autoAI:false})
  const reopen=device(merged.events())
  assert.equal(reopen.automatic().schedule.autoAI,false)
  assert.equal(reopen.automatic().conflicts,0)
  assert.equal(reopen.automatic().reports.length,0)
})
test('an older automatic schedule needs review before sending meal names and retains its start date',async()=>{
  const schedule=change([],'00000000-0000-4000-8000-000000000003',{type:'setting',kind:'schedule',
    data:{autoAI:true,autoFrom:'2026-01-01',zone:'UTC',time:'00:00'}})
  const seed=device([meal,schedule])
  await seed.api('state')
  const before=seed.automatic()
  assert(before.reports.length)
  assert.equal(await seed.prepareAuto(before.reports[0]),undefined)
  await seed.autoChoice(true,before.schedule)
  assert.equal(seed.automatic().schedule.dailyFoods,true)
  assert.equal(seed.automatic().schedule.foodProfile,true)
  assert.equal(seed.automatic().schedule.weeklyFoods,true)
  assert.match(seed.automatic().schedule.quarterlyFrom,/^\d{4}-\d\d-\d\d$/)
  assert.equal(seed.automatic().schedule.autoFrom,before.schedule.autoFrom)
})

test('daily-only authorization cannot silently enable longer food profiles',async()=>{
  const schedule=change([],'00000000-0000-4000-8000-000000000003',{type:'setting',kind:'schedule',
    data:{autoAI:true,dailyFoods:true,autoFrom:'2026-01-01',zone:'UTC',time:'00:00'}})
  const seed=device([meal,schedule])
  await seed.api('state')
  const before=seed.automatic()
  const week=before.reports.find(r=>r.kind==='weekly')
  assert(week)
  assert.equal(await seed.prepareAuto(week),undefined)
  await seed.autoChoice(true,before.schedule)
  assert.equal(seed.automatic().schedule.foodProfile,true)
  assert.equal(seed.automatic().schedule.weeklyFoods,true)
})

test('legacy keyword-based profiles do not authorize weekly names, even after a schedule-only edit',async()=>{
  const schedule=change([],'00000000-0000-4000-8000-000000000003',{type:'setting',kind:'schedule',
    data:{autoAI:true,dailyFoods:true,foodProfile:true,autoFrom:'2026-01-01',zone:'UTC',time:'00:00'}})
  const seed=device([meal,schedule],()=>assert.fail('No request without new consent'))
  await seed.api('state')
  const {schedule:previous,reports}=seed.automatic()
  const week=reports.find(r=>r.kind==='weekly')
  assert(week)
  assert.equal(await seed.prepareAuto(week),undefined)
  await seed.api('report-schedule',{previous,time:'00:01',zone:previous.zone,model:previous.model,effort:previous.effort})
  assert.equal(await seed.prepareAuto(week),undefined)
  await seed.autoChoice(false,seed.automatic().schedule)
  assert.equal(seed.automatic().reports.length,0)
})

test('remembered browser approvals do not replay a lost report or suppress a later request',async t=>{
  const {scheduleConsent}=await import('../src/ai-privacy.mjs')
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,25)})
  const map=new Map(),slot='fixture'
  const storage={getItem:key=>map.get(key)??null,setItem:(k,v)=>map.set(k,v)}
  const route={provider:'openai',background:false,drive:false,repair:false,deviceRevision:'fixture',connection:'original'}
  scheduleConsent(storage,slot).save('plan',route,true)
  const report={kind:'daily',from:'2026-12-23'}
  let attempts=0,accepted=0,saved=0
  async function request(connection,lose=false,retry=false){
    const consent=scheduleConsent(storage,slot)
    const check=()=>assert(consent.allows('plan',{...route,connection}))
    if(!await reserveReport(report,{slot,storage,check},retry))return
    attempts++
    accepted++
    if(lose)throw Error('Lost reply')
    saved++
  }
  const race=await Promise.allSettled([request('first',true),request('first',true),request('second',true)])
  assert.deepEqual(race.filter(r=>r.status==='rejected').map(r=>r.reason.message),['Lost reply'])
  t.mock.timers.tick(301000)
  await request('reopened')
  assert.deepEqual([attempts,accepted,saved],[1,1,0])
  await request('reopened',false,true)
  assert.deepEqual([attempts,accepted,saved],[2,2,1])
})

test('only a journal with automatic AI on is told why its AI summaries wait',()=>{
  const waiting={conflicts:0,due:2,syncing:false,ready:false,online:true}
  for(const autoAI of [undefined,false])for(const change of [{},{conflicts:1},{syncing:true},{online:false}])
    assert.equal(waitingNote({...waiting,...change,schedule:{autoAI}}),'')
  const note=change=>waitingNote({...waiting,...change,schedule:{autoAI:true}})
  assert.match(note(),/Connect the scheduled AI provider/)
  assert.match(note({online:false}),/^Offline/)
  assert.match(note({syncing:true}),/Google Drive sync/)
  assert.match(note({conflicts:1,due:0}),/^Resolve conflicting edits/)
  assert.equal(note({due:0}),'')
  assert.equal(note({ready:true}),'')
})
