import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const source=app.slice(app.indexOf('let checked={}'),app.indexOf("$('editKey').onclick="))

// Runs the real Test API handler and key panel with plain fields and one fictional key.
function panel(run=async()=>({amounts:{kcal:105}})){
  const fields=new Map(),state={version:1,managed:false,swaps:0}
  const $=id=>{
    if(!fields.has(id))fields.set(id,{textContent:'',value:'',hidden:false})
    return fields.get(id)
  }
  $('aiModel').value='gpt-6.2-sol'
  $('aiStatus').textContent='Key added, not checked yet.'
  const api={get managed(){return state.managed},ready:()=>true,usage:()=>'GPT 6.2 Sol',credentialVersion:()=>state.version}
  const scope={
    $,task:async(_,fn)=>{try{await fn()}catch(e){state.error=e.message}},
    apiFor:()=>api,editingAI:()=>'openai',metered:run,reviewSummary(){},modelOptions(){},activePlan:()=>false,
    deviceCredentials:()=>({record:()=>null}),personalSources:new Map([['openai',{kind:'tab'}]]),driveKeys:new Set(),
    mode:'drive',maximum:()=>({}),protectedHere:()=>false,membership:()=>null,unavailableVIP:{},unreadableKeys:new Set(),
    syncedRevision:1,refresh:{contentChanged(){state.swaps++}}
  }
  const keyInfo=Function(...Object.keys(scope),source+'\nreturn keyInfo')(...Object.values(scope))
  return {$,state,keyInfo,check:()=>$('testKey').onclick()}
}

test('a successful key test says so and the result survives a background sync',async()=>{
  const {$,keyInfo,check}=panel()
  await check()
  assert.equal($('checkResult').textContent,'Your key works. The test estimate was 105 kcal.')
  assert.equal($('aiStatus').textContent,'')
  keyInfo()
  assert.match($('checkResult').textContent,/^Your key works\./)
})

test('a key test result disappears with the key or model it belongs to',async()=>{
  for(const change of [p=>{p.state.version++},p=>{p.$('aiModel').value='gpt-6-luna'}]){
    const p=panel()
    await p.check()
    change(p)
    p.keyInfo()
    assert.equal(p.$('checkResult').textContent,'')
  }
})

test('a failed key test never reports a working key, and VIP is not called your key',async()=>{
  const failed=panel(async()=>{throw Error('OpenAI returned HTTP 401.')})
  await failed.check()
  assert.equal(failed.$('checkResult').textContent,'')
  assert.equal(failed.state.error,'OpenAI returned HTTP 401.')
  assert.match(failed.$('aiStatus').textContent,/not checked yet/)
  const vip=panel()
  vip.state.managed=true
  await vip.check()
  assert.match(vip.$('checkResult').textContent,/^VIP access works\./)
})

test('every change of the key buttons drops the second click of a double-click',()=>{
  const {state,keyInfo}=panel()
  keyInfo()
  assert.equal(state.swaps,1)
  const web=readFileSync(new URL('../src/web/app.mjs',import.meta.url),'utf8')
  assert.match(web,/const contentChanged=clickGuard\(document\)/)
  assert.match(web,/resume\.contentChanged=contentChanged/)
})

test('a mistyped key is explained in plain words with the next step',()=>{
  assert.throws(()=>openAI().configure('hello'),/look like an OpenAI API key\. Keys start with sk-\. Copy the whole key/)
  assert.throws(()=>gemini().configure('sk-fictional-openai-key-000000'),/look like a Google Gemini API key\. Copy the whole key/)
})
