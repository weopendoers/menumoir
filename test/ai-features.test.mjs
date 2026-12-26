import test from 'node:test'
import assert from 'node:assert/strict'
import {journal,view} from '../src/journal.mjs'
import {change,combine,derive,seal,unseal} from '../src/core.mjs'
import {candidates,initialStart} from '../src/automatic.mjs'
import {modelNames,geminiNames} from '../src/api.mjs'
import {autoApproved} from '../src/privacy-summary.mjs'
import {reportKinds} from '../src/web/reports.mjs'
import {modelFields,scheduleFields} from '../src/web/ai-features.mjs'
import {addDays,today} from '../src/web/ui.mjs'

const [first,second]=Object.keys(modelNames)
const food={model:Object.keys(geminiNames)[0],effort:'low'}
const chat={model:second,effort:'high'}
const targets={model:first,effort:'high'}
const scheduleId='00000000-0000-4000-8000-000000000003'
const legacySchedule=data=>change([],scheduleId,{type:'setting',kind:'schedule',data})
const ago=addDays(today(),-3)
const meal=change([],crypto.randomUUID(),{name:'Test porridge',notes:'',local:ago+'T09:00',zone:'UTC',source:'manual',amounts:{kcal:230}})
function fixture(events=[],options={}){
  const history=()=>events
  const store=journal({history,save:async changes=>{events=combine(events,changes)},status:()=>({}),model:()=>first,
    analyze:()=>assert.fail('Unexpected request'),...options})
  const schedule=patch=>{
    const previous=store.scheduleNow()
    return store.api('report-schedule',{...previous,previous,...patch})
  }
  const select=overrides=>store.api('ai-features',{previous:store.featureConfig(),overrides})
  return {...store,history,schedule,select}
}

test('feature models follow defaults until overridden, round-trip encrypted and route only their own requests',async()=>{
  const a=fixture()
  const defaults=a.modelSettings(),original=a.featureConfig()
  for(const key of ['food','chat','targets'])assert.deepEqual(a.featureModel(key),defaults)
  await a.select({food,chat,targets})
  await a.api('meal-mode',{previous:'balanced',mode:'detailed'})
  await assert.rejects(a.api('ai-features',{previous:original,overrides:{food:null}}),{status:409})
  await assert.rejects(a.select({unknown:food}),/Unknown AI feature/)
  await assert.rejects(a.select({food:{...food,effort:'random'}}),/thinking level/)
  assert.equal(a.history().length,2)
  const pass='Synthetic test passphrase'
  const encrypted=await seal(a.history(),await derive(pass))
  assert(!encrypted.includes(food.model))
  const calls=[]
  const b=fixture((await unseal(encrypted,pass)).events,{analyze:input=>{calls.push(input);return {}}})
  assert.deepEqual(b.featureConfig().overrides,{food,chat,targets})
  assert.deepEqual(b.modelSettings(),defaults)
  assert.equal(b.scheduleNow().model,defaults.model)
  assert.deepEqual(b.featureModel('chat'),chat)
  const form=new FormData()
  form.set('description','Fictional meal')
  form.set('settings',JSON.stringify(food))
  await b.api('photo',form)
  await b.api('suggest-targets',{settings:targets,goal:'Example'})
  assert.deepEqual(calls.map(({model,effort})=>({model,effort})),[food,targets])
  assert.equal(calls[0].guidanceMode,'detailed')
  assert(!('features' in calls[0]))
  assert(!('features' in calls[1]))
  await b.select({food:null,targets:null})
  await b.setModel({...chat,previous:defaults})
  assert.deepEqual(b.featureModel('food'),chat)
  assert.deepEqual(b.featureModel('targets'),chat)
  assert.deepEqual(b.featureConfig().overrides,{food:null,targets:null,chat})
  await assert.rejects(b.api('photo',form),{status:409})
  await assert.rejects(b.api('suggest-targets',{settings:targets,goal:'Example'}),{status:409})
  assert.equal(calls.length,2)
})

test('a disconnected override stays selected and cannot be sent through another provider',async()=>{
  const a=fixture()
  await a.select({food})
  await a.schedule({...food,autoAI:false})
  const b=fixture(a.history(),{connectedModels:()=>modelNames})
  const config=b.featureConfig()
  assert.match(modelFields('Food logging',config,food),/selected>Gemini .+ · not connected/)
  assert.match(scheduleFields(config.schedule,config,'fixture'),/selected>Gemini .+ · not connected/)
  await assert.rejects(b.api('photo',new FormData()),/connected/)
  await assert.rejects(b.select({chat:food}),/connected/)
  await b.select({chat})
  assert.deepEqual(b.featureModel('food'),food)
  await b.select({food:null})
  assert.deepEqual(b.featureModel('food'),b.modelSettings())
  assert.equal(b.scheduleNow().model,food.model)
})

test('automatic periods default to all, are shared by both editors and limit only paid automatic reports',async()=>{
  const a=fixture([meal])
  const {schedule,...config}=a.featureConfig()
  assert.equal((scheduleFields(schedule,config,'fixture').match(/value="[a-z]+" checked/g)||[]).length,5)
  await assert.rejects(a.schedule({periods:[],autoAI:true}),/at least one/)
  await assert.rejects(a.schedule({periods:['daily','daily'],autoAI:true}),/periods/)
  await assert.rejects(a.schedule({periods:['never'],autoAI:true}),/periods/)
  await a.schedule({periods:['weekly','annual'],time:'00:00',autoAI:true})
  assert.equal(view(a.history()).values.schedule.autoAI,false)
  assert(autoApproved(a.scheduleNow()))
  const state=await a.api('state?view=summaries&kind=daily')
  assert.deepEqual(state.reportSchedule,a.featureConfig().schedule)
  assert.deepEqual(state.reportSchedule.periods,['weekly','annual'])
  const report=state.selected.report
  const calls=[]
  let blocked=true
  const b=fixture(a.history(),{
    checkBudget:meta=>{calls.push(['budget',meta]);if(blocked)throw Error('Over budget')},
    reserve:async (r,s,retry)=>{calls.push(['reserve',retry]);return true},
    analyze:async(input,meta,claim)=>{
      if(!meta.automatic)await claim()
      assert(!('automatic' in input||'feature' in input))
      calls.push(['analyze',meta])
      return {overview:'Test.',riskAction:'Check for missing entries.',patterns:[],riskAnalysis:['Limited coverage.'],nextSteps:[]}
    },
  })
  assert.equal(await b.prepareAuto(report),undefined)
  assert.deepEqual(calls,[])
  await b.schedule({periods:['daily']})
  await assert.rejects(b.prepareAuto(report),/Over budget/)
  assert.deepEqual(calls,[['budget',{model:first,automatic:true}]])
  blocked=false
  const run=await b.prepareAuto(report)
  await run()
  assert.deepEqual(calls.slice(1),[['budget',{model:first,automatic:true}],['reserve',false],['analyze',{feature:'daily',automatic:true}]])
  await b.schedule({periods:['weekly'],autoAI:false})
  await b.api('health-reports',{kind:'daily',from:ago})
  assert.deepEqual(calls.slice(4),[['budget',{model:first,automatic:false}],['reserve',true],['analyze',{feature:'daily',automatic:false}]])
})

test('re-enabling a period caps catch-up without dropping earlier due dates for other periods',async()=>{
  const original={autoAI:false,selectiveAI:true,periods:['weekly'],dailyFoods:true,foodProfile:true,weeklyFoods:true,
    model:first,effort:'medium',time:'00:00',zone:'UTC',autoFrom:'2020-01-01'}
  const a=fixture([legacySchedule(original)])
  await a.schedule({periods:reportKinds})
  const schedule=a.scheduleNow()
  assert.equal(schedule.autoFrom,original.autoFrom)
  assert.equal(schedule.periodStarts.daily,initialStart(schedule))
  const before=addDays(initialStart(schedule),-1)
  const state={entries:[{local:before+'T00:00'}],conflicts:new Set(),reports:reportKinds.map(kind=>({kind,from:before,to:before,due:before}))}
  assert.deepEqual(candidates(state,schedule).map(r=>r.kind),['weekly'])
  assert.equal(view(a.history()).values.schedule.autoAI,false)
  await a.schedule({autoAI:false})
  assert.deepEqual(candidates(state,a.scheduleNow()),[])
})

test('new consent and existing approved legacy schedules pin the provider before changing defaults',async()=>{
  for(const seed of [[],[legacySchedule({autoAI:true,dailyFoods:true,weeklyFoods:true,foodProfile:true})]]){
    const a=fixture(seed)
    if(!seed.length)await a.autoChoice(true,a.scheduleNow())
    const previous=a.modelSettings()
    await a.setModel({...food,previous})
    assert.equal(a.scheduleNow().model,previous.model)
    assert.equal(a.scheduleNow().effort,previous.effort)
    assert(autoApproved(a.scheduleNow()))
    assert.deepEqual(a.modelSettings(),food)
  }
})

test('both schedule views require explicit consent and an opt-out survives older readers and re-enabling',async()=>{
  const a=fixture()
  for(const scope of ['feature','schedule']){
    const markup=scheduleFields(a.scheduleNow(),a.featureConfig(),scope)
    assert.doesNotMatch(markup,/data-auto[^>]*checked/)
    assert.match(markup,/Weekly reports send/)
  }
  await a.schedule({autoAI:true,periods:['daily']})
  assert.match(scheduleFields(a.scheduleNow(),a.featureConfig(),'feature'),/data-auto[^>]*checked/)
  await a.schedule({autoAI:false})
  const off=view(a.history()).values.schedule
  assert.equal(off.autoAI,false)
  assert(!off.selectiveAI)
  assert.deepEqual(off.periods,['daily'])
  const b=fixture(a.history())
  assert.equal(b.scheduleNow().autoAI,false)
  await b.schedule({autoAI:true})
  assert.deepEqual(b.scheduleNow().periods,['daily'])
  assert(autoApproved(b.scheduleNow()))
  assert.equal(view(b.history()).values.schedule.autoAI,false)
  assert.equal(b.scheduleNow().autoFrom,initialStart(b.scheduleNow()))
})

test('a browser reviews the selected route without rewriting another device’s unchanged schedule',async()=>{
  const route={provider:'vip',notice:'Via the VIP service'}
  const grants=[]
  const a=fixture([],{scheduleRoutes:()=>({[first]:route}),scheduleSaved:(rev,value)=>grants.push([rev,value])})
  await assert.rejects(a.schedule({autoAI:true,route:{provider:'openai'}}),/changed/)
  assert.equal(grants.length,0)
  await a.schedule({autoAI:true,route})
  const revision=a.scheduleRevision()
  await a.autoChoice(true,a.scheduleNow(),route)
  assert.deepEqual(grants,[[revision,route],[revision,route]])
  assert.equal(a.history().length,1)
  assert.doesNotMatch(JSON.stringify(a.history()),/VIP service/)
  await a.schedule({autoAI:false})
  assert.equal(grants.at(-1)[1],null)
})

test('a canceled manual report releases the in-flight guard without claiming the period',async()=>{
  let claims=0,reviews=0
  const a=fixture([meal],{reserve:()=>{claims++;return true},analyze:async(input,meta,claim)=>{
    if(++reviews===1)throw Error('Canceled')
    await claim()
    return {overview:'Example.',riskAction:'Check coverage.',patterns:[],riskAnalysis:['Sparse.'],nextSteps:[]}
  }})
  await a.api('state?view=summaries&kind=daily')
  const request=()=>a.api('health-reports',{kind:'daily',from:ago})
  await assert.rejects(request(),/Canceled/)
  assert.equal(claims,0)
  await request()
  assert.equal(claims,1)
})

test('remembering and restoring automatic review stay local and reject stale editor choices',async()=>{
  const grants=[]
  let route={provider:'openai',deviceRevision:'fictional revision',connection:'tab',remembered:false}
  const a=fixture([],{scheduleRoutes:()=>({[first]:route}),scheduleSaved:(...args)=>grants.push(args)})
  await a.autoChoice(true,a.scheduleNow(),route,true)
  const revision=a.scheduleRevision()
  assert.deepEqual(grants.at(-1),[revision,route,true])
  const stale=route
  route={...route,remembered:true}
  await assert.rejects(a.schedule({route:stale,remember:true}),/changed/)
  await a.schedule({route,remember:false})
  assert.deepEqual(grants.at(-1),[revision,route,false])
  assert.equal(a.history().length,1)
  await a.schedule({route,time:'09:45'})
  assert.notEqual(a.scheduleRevision(),revision)
  assert.deepEqual(grants.at(-1),[a.scheduleRevision(),route,false])
  assert.doesNotMatch(JSON.stringify(a.history()),/remember|deviceRevision|fictional revision/)
  await a.autoChoice(false,a.scheduleNow(),route)
  assert.equal(grants.at(-1)[1],null)
  assert.equal(a.scheduleNow().autoAI,false)
})
