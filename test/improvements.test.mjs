import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,seal,unseal,combine} from '../src/core.mjs'
import {requestBody,estimate} from '../src/api.mjs'
import {journal} from '../src/journal.mjs'
import {bundle} from '../build.mjs'

test('six-character minimum and trusted device use the same encrypted format',async()=>{
  for(const short of ['12345',' 12345 ','🌽🌽🌽🌽🌽'])await assert.rejects(derive(short),/at least 6 characters/)
  assert.match(bundle()['index.html'],/minlength="6" placeholder="At least 6 characters"/)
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
  const api=journal({history:()=>events,model:()=>null,save:changes=>{events=combine(events,changes)},status:()=>({}),analyze:input=>{
    assert.deepEqual(input,{targets:true,model:'gpt-6.3-astra',effort:'high',goal:'More fiber'})
    return {note:'Draft',targets:[reply]}
  }}).api
  const {settings:old}=await api('photo-settings')
  await api('photo-settings',{previous:old,model:'gpt-6.3-astra',effort:'high'})
  assert.equal((await api('state')).reportSchedule.effort,'high')
  await api('goals',{changes:{protein:65},expected:{protein:null}})
  const before=events.length
  const {settings}=await api('photo-settings')
  const draft=await api('suggest-targets',{goal:'More fiber',settings})
  assert.equal(draft.targets[0].value,28)
  assert.equal(events.length,before)
  const edit={changes:{fiber:31},expected:{fiber:null}}
  assert.deepEqual((await api('goals',edit)).goals,{protein:65,fiber:31})
  await assert.rejects(api('goals',edit),/Journal changed/)
})
test('strict suggestion parser rejects malformed, repeated, unsafe or unrelated fields',()=>{
  const parse=targets=>estimate(200,{status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({note:'Review',targets})}]}]},false,true)
  const item={key:'fiber',value:31,reason:'Example'}
  assert.deepEqual(parse([item]).targets,[item])
  for(const list of [[item,item],[{...item,key:'constructor'}],[{...item,value:'4'}],[{...item,value:-1}],[{...item,key:'sodium',value:99999}]])assert.throws(()=>parse(list))
  assert(!JSON.stringify(bundle()).includes('Synthetic review only'))
})
