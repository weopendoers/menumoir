import test from 'node:test'
import assert from 'node:assert/strict'
import {readAIPrivacy,saveAIPrivacy} from '../src/ai-privacy.mjs'
import {openAI} from '../src/openai.mjs'
import {defaultModel} from '../src/api.mjs'

function fixture(){
  const data=new Map()
  return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),data}
}
const defaults={background:true,personal:false,manual:false,repair:false}
const privateSettings={background:false,personal:true,manual:true,repair:false}

test('old journals default to local repair and another tab cannot restore revoked consent',()=>{
  const storage=fixture()
  storage.setItem('one:ai-privacy',JSON.stringify({background:true,personal:false,manual:false}))
  assert.deepEqual(readAIPrivacy(storage,'one'),defaults)
  const enabled=saveAIPrivacy(storage,'one',defaults,{...defaults,repair:true})
  assert.equal(readAIPrivacy(storage,'one').repair,true)
  assert.equal(readAIPrivacy(storage,'two').repair,false)
  const updated=saveAIPrivacy(storage,'one',enabled,{...enabled,background:false})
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
  assert.deepEqual([...storage.data.values()].map(JSON.parse),[privateSettings])
  assert.throws(()=>saveAIPrivacy(storage,'one',defaults,defaults),/another tab/)
  assert.deepEqual(readAIPrivacy(storage,'one'),privateSettings)
})

test('unreadable preferences suspend AI and failed saves are explicit',()=>{
  const storage=fixture()
  for(const value of ['{','{}','null','{"manual":"false"}',JSON.stringify({...defaults,repair:'true'})]){
    storage.setItem('one:ai-privacy',value)
    assert.deepEqual(readAIPrivacy(storage,'one'),{...privateSettings,background:true})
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
  saveAIPrivacy(storage,'one',defaults,{...defaults,background:false})
  api.clear()
  api.configure(key)
  await run(api)
  const reopened=make()
  reopened.configure(key)
  await assert.rejects(reopened.chat({model:defaultModel,effort:'medium',text:'Test',images:[],history:[],context:''},
    {signal:new AbortController().signal,append:()=>{}}),/quota/)
  assert.deepEqual(calls,[[true,true],[undefined,false],[undefined,false]])
})
