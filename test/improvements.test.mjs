import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,seal,unseal,combine} from '../src/core.mjs'
import {requestBody,estimate,availableModels,geminiNames,modelNames} from '../src/api.mjs'
import {journal} from '../src/journal.mjs'
import {bundle} from '../build.mjs'

test('six-character minimum and trusted device use the same encrypted format',async()=>{
  for(const short of ['12345',' 12345 ','🌽🌽🌽🌽🌽'])await assert.rejects(derive(short),/at least 6 characters/)
  assert.match(bundle()['index.html'],/id="password"[^>]*minlength="6"/)
  for(const pass of ['test-1','test-123','Existing synthetic phrase']){
    const keys=await derive(pass)
    assert.equal(keys.key.extractable,false)
    const blob=await seal([],keys)
    assert.deepEqual((await unseal(blob,structuredClone(keys))).events,[])
    assert.deepEqual((await unseal(blob,pass)).events,[])
    await assert.rejects(unseal(blob,'not my passphrase'))
  }
})
test('default model and effort apply to all request types and goals exclude private history',()=>{
  for(const data of [{targets:true,goal:'More fiber'},{description:'Banana'},{summary:true,prompt:'Summary'}]){
    const body=requestBody({...data,secret:'private history'})
    assert(!JSON.stringify(body).includes('private history'))
    assert.equal(body.model,'gpt-6.2-sol')
    assert.equal(body.reasoning.effort,'medium')
    assert.equal(body.store,false)
  }
  assert.throws(()=>requestBody({targets:true,goal:' '}))
  assert.throws(()=>requestBody({goal:'x',targets:true,model:'unlisted'}))
})
test('suggestions are drafts, allow selection, preserve unrelated targets and refuse stale edits',async()=>{
  let events=[]
  const reply={key:'fiber',value:28,reason:'Example.'}
  const {api,modelSettings,setModel,featureModel}=journal({history:()=>events,model:()=>null,save:changes=>{events=combine(events,changes)},status:()=>({}),analyze:input=>{
    assert.deepEqual(input,{targets:true,targetRanges:true,model:'gpt-6.3-astra',effort:'high',goal:'More fiber'})
    return {note:'Draft',targets:[reply]}
  }})
  await setModel({previous:modelSettings(),model:'gpt-6.3-astra',effort:'high'})
  assert.equal((await api('state')).reportSchedule.effort,'high')
  await api('goals',{changes:{protein:65},expected:{protein:null}})
  const before=events.length
  const settings=featureModel('targets')
  const draft=await api('suggest-targets',{goal:'More fiber',settings})
  assert.equal(draft.targets[0].value,28)
  assert.equal(events.length,before)
  const edit={changes:{fiber:31},expected:{fiber:null}}
  assert.deepEqual((await api('goals',edit)).goals,{protein:65,fiber:31})
  await assert.rejects(api('goals',edit),/Journal changed/)
})
test('cached VIP suggestion parser rejects malformed, repeated, unsafe or unrelated fields',()=>{
  const parse=targets=>estimate(200,{status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({note:'Review',targets})}]}]},false,true,false,{legacyTargets:true})
  const item={key:'fiber',value:31,reason:'Example'}
  assert.deepEqual(parse([item]).targets,[item])
  for(const list of [[item,item],[{...item,key:'constructor'}],[{...item,value:'4'}],[{...item,value:-1}],[{...item,key:'sodium',value:99999}]])assert.throws(()=>parse(list))
  assert(!JSON.stringify(bundle()).includes('Synthetic review only'))
})

test('meal and schedule pickers follow connected providers and never reroute a saved schedule',async()=>{
  let events=[],connected={}
  const {api}=journal({history:()=>events,model:()=>null,connectedModels:()=>connected,
    save:changes=>{events=combine(events,changes)},status:()=>({})})
  for(const [openai,google,expected] of [[false,false,{}],[true,false,modelNames],[true,true,{...modelNames,...geminiNames}],[false,true,geminiNames]]){
    connected=availableModels(openai,google)
    assert.deepEqual((await api('ai-features')).models,Object.keys(expected))
    assert.deepEqual((await api('state')).reportModels,Object.keys(expected))
    assert.deepEqual((await api('status')).reportModels,Object.keys(expected))
  }
  const previous=(await api('state')).reportSchedule
  await api('report-schedule',{...previous,model:'gemini-3.8-flash',previous})
  const saved=(await api('state')).reportSchedule
  connected=availableModels(true,false)
  const config=await api('ai-features')
  await assert.rejects(api('ai-features',{previous:config,overrides:{food:{model:saved.model,effort:'low'}}}),/connected/)
  assert.deepEqual(await api('ai-features'),config)
  await assert.rejects(api('report-schedule',{...saved,model:'gemini-3.5-flash-lite',previous:saved}),/connected/)
  await api('report-schedule',{...saved,time:'07:00',previous:saved})
  const updated=(await api('state')).reportSchedule
  assert.equal(updated.model,'gemini-3.8-flash')
  assert.equal(updated.time,'07:00')
})
