import test from 'node:test'
import assert from 'node:assert/strict'
import {readAIPrivacy,saveAIPrivacy} from '../src/ai-privacy.mjs'
import {openAI} from '../src/openai.mjs'
import {defaultModel} from '../src/api.mjs'

function fixture(){
  const data=new Map()
  return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key),data}
}
const defaults={background:false,personal:true,manual:false,repair:false}
const privateSettings={background:false,personal:true,manual:true,repair:false}

test('old journals default to local repair and another tab cannot restore revoked consent',()=>{
  const storage=fixture()
  storage.setItem('one:ai-privacy',JSON.stringify({background:true,personal:false,manual:false}))
  assert.deepEqual(readAIPrivacy(storage,'one'),defaults)
  const enabled=saveAIPrivacy(storage,'one',defaults,{...defaults,repair:true})
  assert.equal(readAIPrivacy(storage,'one').repair,true)
  assert.equal(readAIPrivacy(storage,'two').repair,false)
  const updated=saveAIPrivacy(storage,'one',enabled,{...enabled,background:true})
  assert.equal(readAIPrivacy(storage,'one').repair,true)
  saveAIPrivacy(storage,'one',updated,{...updated,repair:false})
  assert.throws(()=>saveAIPrivacy(storage,'one',updated,{...updated,personal:true}),/another tab/)
  assert.equal(readAIPrivacy(storage,'one').repair,false)
})

test('AI preferences are journal-specific and contain only choices, never credentials',()=>{
  const storage=fixture()
  assert.deepEqual(readAIPrivacy(storage,'one'),defaults)
  saveAIPrivacy(storage,'one',defaults,{...privateSettings,key:'secret',text:'private'})
  assert.deepEqual(readAIPrivacy(storage,'one'),privateSettings)
  assert.deepEqual(readAIPrivacy(storage,'two'),defaults)
  assert.deepEqual([...storage.data.values()].map(JSON.parse),[{...privateSettings,explicit:true}])
  assert.throws(()=>saveAIPrivacy(storage,'one',defaults,defaults),/another tab/)
  assert.deepEqual(readAIPrivacy(storage,'one'),privateSettings)
})

test('unreadable preferences suspend AI and failed saves are explicit',()=>{
  const storage=fixture()
  for(const value of ['{','{}','null','{"manual":"false"}',JSON.stringify({...defaults,repair:'true'})]){
    storage.setItem('one:ai-privacy',value)
    assert.deepEqual(readAIPrivacy(storage,'one'),privateSettings)
  }
  storage.setItem=()=>{throw Error('private detail')}
  const suspended=readAIPrivacy(storage,'one')
  assert.throws(()=>saveAIPrivacy(storage,'one',suspended,defaults),/Could not save AI preferences/)
  assert.deepEqual(readAIPrivacy(storage,'one'),suspended)
})

test('personal estimates and chat honor a saved opt-out after key removal and reload',async()=>{
  const storage=fixture(),calls=[]
  const send=async(url,options)=>{
    const body=JSON.parse(options.body)
    calls.push([body.background,body.store])
    return new Response('',{status:429})
  }
  const make=()=>openAI(send,{backgroundSetting:()=>readAIPrivacy(storage,'one').background})
  const key='sk-'+'x'.repeat(30)
  const run=api=>assert.rejects(api.run({description:'Test oats'}),/quota/)
  const api=make()
  api.configure(key)
  await run(api)
  const consent=saveAIPrivacy(storage,'one',defaults,{...defaults,background:true,personal:false})
  assert.deepEqual(readAIPrivacy(storage,'one'),consent)
  await run(api)
  saveAIPrivacy(storage,'one',consent,{...consent,background:false})
  api.clear()
  api.configure(key)
  await run(api)
  const reopened=make()
  reopened.configure(key)
  await assert.rejects(reopened.chat({model:defaultModel,effort:'medium',text:'Test',images:[],history:[],context:''},
    {signal:new AbortController().signal,append:()=>{}}),/quota/)
  assert.deepEqual(calls,[[undefined,false],[true,true],[undefined,false],[undefined,false]])
})

test('automatic consent is scoped to the journal, schedule revision, storage, route, retention and repair',async()=>{
  const {scheduleConsent}=await import('../src/ai-privacy.mjs')
  const storage=fixture()
  const route={provider:'openai',background:false,repair:false,drive:true,notice:'Excluded marker'}
  const consent=scheduleConsent(storage,'one')
  assert(!consent.allows('r1',route))
  consent.save('r1',route)
  assert(scheduleConsent(storage,'one').allows('r1',route))
  assert(!scheduleConsent(storage,'two').allows('r1',route))
  assert(!consent.allows('r2',route))
  assert.doesNotMatch([...storage.data.values()].join(''),/Excluded marker/)
  for(const change of [{provider:'vip'},{provider:'gemini'},{background:true},{drive:false},{repair:true},{connection:'different tab'}])
    assert(!consent.allows('r1',{...route,...change}))
  consent.save('r1',null)
  assert(!consent.allows('r1',route))
})

test('switching an AI preference back never resurrects a schedule approval',async()=>{
  const {scheduleConsent}=await import('../src/ai-privacy.mjs')
  const storage=fixture(),consent=scheduleConsent(storage,'one')
  const route={provider:'openai',background:false,repair:false,drive:true}
  for(const update of [{personal:false},{manual:true},{repair:true},{background:true}]){
    consent.save('r1',route)
    const changed=saveAIPrivacy(storage,'one',defaults,{...defaults,...update})
    saveAIPrivacy(storage,'one',changed,defaults)
    assert(!consent.allows('r1',route))
  }
  consent.save('r1',route)
  saveAIPrivacy(storage,'one',defaults,defaults)
  assert(consent.allows('r1',route))
})

test('only an explicit opt-in follows an unchanged encrypted browser key across reloads',async()=>{
  const {scheduleConsent}=await import('../src/ai-privacy.mjs')
  const {localCredentials}=await import('../src/local-credentials.mjs')
  const {derive}=await import('../src/core.mjs')
  const {fingerprint}=await import('../src/yummary-transfer.mjs')
  const storage=fixture(),keys=await derive('Fictional journal only')
  const local=localCredentials(storage,'one'),value='fictional provider credential'
  const record=await local.write('openai',keys,value,null,()=>{})
  const route={provider:'openai',drive:false,background:false,repair:false,
    connection:'first tab',deviceRevision:await fingerprint(record)}
  const consent=scheduleConsent(storage,'one')
  const reopened={...route,connection:'next tab',deviceRevision:await fingerprint(local.record('openai'))}
  consent.save('r1',route)
  assert(consent.allows('r1',route))
  assert(!consent.allows('r1',reopened))
  assert(!consent.remembered('r1',route))
  consent.save('r1',route,true)
  assert(scheduleConsent(storage,'one').allows('r1',reopened))
  assert(consent.remembered('r1',reopened))
  const saved=storage.getItem('one:ai-schedule')
  for(const excluded of [value,record,route.connection])assert(!saved.includes(excluded))
  assert(!scheduleConsent(storage,'two').allows('r1',reopened))
  assert(!consent.allows('r2',reopened))
  const replaced=await local.write('openai',keys,value,record,()=>{})
  for(const change of [{deviceRevision:await fingerprint(replaced)},{deviceRevision:undefined},{provider:'gemini'},
    {provider:'vip'},{drive:true},{repair:true},{background:true}])
    assert(!consent.allows('r1',{...reopened,...change}))
  consent.save('r1',reopened,false)
  assert(!consent.allows('r1',route))
  assert(consent.allows('r1',reopened))
  assert(!consent.remembered('r1',reopened))
  consent.revoke()
  assert(!consent.allows('r1',reopened))
  storage.setItem=()=>{throw Error('quota')}
  assert.throws(()=>consent.save('r1',route,true),/Could not save approval/)
  assert(!consent.allows('r1',route))
})
