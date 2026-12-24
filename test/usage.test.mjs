import test from 'node:test'
import assert from 'node:assert/strict'
import {combine,derive,seal,choices} from '../src/core.mjs'
import {modelNames,geminiNames} from '../src/api.mjs'
import {planRestore} from '../src/journal-backup.mjs'
import {readableJournal} from '../src/exports.mjs'
import {view,journal} from '../src/journal.mjs'
import {priceAt,estimateCost,usageMeter,usageRecords,readBudget,budgetChanges,checkBudget,monthlySpend} from '../src/usage.mjs'

const request={feature:'food',automatic:false,provider:'openai',vip:false,model:'gpt-6.2-sol',effort:'medium'}
const data={input:1200,output:950,reasoning:550,cached:400,write:200}
const options={limit:.01,alerts:[50,80,100],action:'all'}
function fixture(){
  let events=[],session=1,day='2026-12-23',writes=0,fail
  const warnings=[]
  const history=()=>events
  const save=async changes=>{
    if(++writes===fail)throw Error('Storage full')
    events=combine(events,changes)
  }
  const store=journal({history,save,model:()=>request.model})
  const meter=usageMeter({history,save,serial:store.serial,session:()=>session,day:()=>day,warn:m=>warnings.push(m)})
  return {...meter,history,store,warnings,fail:n=>fail=n,day:value=>day=value,
    switch:()=>{session++;events=[];meter.reset()},budget:next=>save(budgetChanges(events,next,readBudget(events)))}
}
test('each supported model is priced once for output, with distinct cached, written and ordinary input',()=>{
  const at='2026-12-23'
  for(const model of Object.keys({...modelNames,...geminiNames}))assert.ok(priceAt(model,at))
  const rates=priceAt(request.model,at)
  assert.deepEqual(rates,{input:2,output:10,cached:.1,write:2.5})
  assert.equal(estimateCost({...data,rates}),.01124)
  assert.equal(estimateCost({...data,rates,reasoning:0}),.01124)
  assert.equal(estimateCost({input:1200,output:950,rates}),.0119)
  assert.equal(estimateCost({input:0,output:0,rates}),0)
  assert.equal(estimateCost({input:1,rates}),undefined)
  assert.equal(estimateCost({...data,rates:priceAt('new-model',at)}),undefined)
  assert.deepEqual(priceAt(request.model,at,272000),rates)
  assert.deepEqual(priceAt(request.model,at,272001),{input:4,output:15,cached:.2,write:5})
  assert.equal(priceAt('gemini-3.8-flash','2026-12-31T23:59:59.000Z',300000).output,3.75)
  assert.equal(priceAt('gemini-3.8-flash','2027-01-01T00:00:00.000Z').output,7.5)
})
test('one provider attempt stays one record through recovery, repeated sync, backup and readable export',async()=>{
  const a=fixture()
  await a.budget(options)
  let pending
  await a.track({...request,description:'private meal',images:['private photo'],secret:'private key'},report=>{
    pending=a.history()
    assert.equal(a.state().records[0].status,'pending')
    report(data)
    report({...data,answer:'private text',id:'resp_private'})
  })
  const events=a.history()
  const merged=combine(pending,combine(events,events))
  assert.equal(choices(merged).filter(e=>e.value).length,0)
  assert.deepEqual(view(merged).values,{})
  const pass='fictional backup test'
  const file=await seal(merged,await derive(pass))
  const {next}=await planRestore([],file,pass)
  assert.equal((await planRestore(next,file,pass)).added,0)
  const rows=usageRecords(next)
  assert.equal(rows.length,1)
  assert.equal(rows[0].total,2150)
  assert.equal(rows[0].status,'complete')
  assert.equal(rows[0].cost,.01124)
  assert.equal(readBudget(next).limit,.01)
  assert.deepEqual(JSON.parse(readableJournal(next,'json')).aiUsage.requests,rows)
  assert.doesNotMatch(JSON.stringify(events),/private/)
  // A historical rate is authoritative even if the current model price differs.
  next.find(e=>e.value?.data.usageV1?.rates).value.data.usageV1.rates.output=20
  assert.equal(usageRecords(next)[0].cost,.02074)
})
test('errors and stops preserve available usage and never repeat an attempt',async()=>{
  const a=fixture()
  let calls=0
  await assert.rejects(a.track(request,report=>{calls++;report(data);throw Error('Invalid reply')}),/Invalid reply/)
  await assert.rejects(a.track({...request,feature:'chat'},()=>{calls++;throw new DOMException('Stopped','AbortError')}))
  await a.store.serial(()=>a.track({...request,feature:'test'},()=>{calls++},{queued:true}))
  assert.equal(calls,3)
  assert.deepEqual(a.state().records.map(r=>[r.status,r.cost]),[['failed',.01124],['stopped',undefined],['complete',undefined]])
  assert.equal(a.state().cost,.01124)
})
test('storage failure before dispatch blocks it, failure after dispatch retains the result without retry',async()=>{
  const a=fixture()
  a.fail(1)
  let calls=0
  const send=report=>{calls++;report(data);return 'ok'}
  await assert.rejects(a.track(request,send),/Storage full/)
  assert.equal(calls,0)
  a.fail(3)
  assert.equal(await a.track(request,send),'ok')
  assert.equal(calls,1)
  assert.match(a.warnings[0],/final AI usage/)
  assert.equal(a.state().records[0].status,'pending')
  await a.track(request,report=>{a.switch();report(data)})
  assert.deepEqual(a.state().records,[])
})
test('overlapping generations complete out of order without losing usage or blocking journal writes',async()=>{
  const a=fixture()
  const started=Promise.withResolvers(),done=Promise.withResolvers()
  const slow=a.track(request,async report=>{started.resolve();await done.promise;report(data)})
  await started.promise
  await a.track({...request,feature:'chat'},report=>report({input:2,output:0}))
  assert.deepEqual(a.state().records.map(r=>r.status),['pending','complete'])
  done.resolve()
  await slow
  assert.deepEqual(a.state().records.map(r=>r.total),[2150,2])
})
test('thresholds use personal spend in the request month, and pause only the selected scope',async()=>{
  const a=fixture(),vip={...request,vip:true},auto={...request,feature:'weekly',automatic:true}
  await a.budget({...options,action:'automatic'})
  const send=report=>report(data)
  await a.track(vip,send)
  assert.equal(a.state().cost,0)
  await a.track(auto,send)
  assert.equal(a.state().alert,100)
  await assert.rejects(a.track(auto,send),/budget reached/)
  await a.track(request,send)
  await a.budget(options)
  await assert.rejects(a.track(request,send),/budget reached/)
  await a.track(vip,send)
  assert.equal(a.state().records.length,4)
  await a.budget({...options,action:'notify',alerts:[50,80]})
  await a.track(auto,send)
  assert.equal(a.state().alert,80)
  a.day('2027-01-01')
  assert.equal(a.state().cost,0)
  for(const [cost,alert] of [[.004,undefined],[.005,50],[.008,80],[.01,100]])
    assert.equal(monthlySpend([{day:'2026-12-01',cost}],options,'2026-12').alert,alert)
})
test('disagreeing offline budgets pause personal requests until reviewed and stale edits cannot override them',()=>{
  const before=readBudget([])
  const left=budgetChanges([],options,before),right=budgetChanges([],{...options,limit:15},before)
  const merged=combine(left,right),current=readBudget(merged)
  assert.equal(current.conflict,true)
  assert.throws(()=>checkBudget(request,current,{}),/conflicting/)
  assert.doesNotThrow(()=>checkBudget({...request,vip:true},current,{}))
  assert.throws(()=>budgetChanges(merged,options,before),/changed/)
  const fixed=readBudget(combine(merged,budgetChanges(merged,options,current)))
  assert.equal(fixed.conflict,false)
  assert.equal(fixed.action,'all')
  assert.equal(fixed.limit,.01)
})
