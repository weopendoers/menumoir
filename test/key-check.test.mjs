import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openAI} from '../src/openai.mjs'
import {gemini,validateGeminiKey} from '../src/gemini.mjs'
import {validateKey} from '../src/api.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const source=app.slice(app.indexOf('let checked={}'),app.indexOf("$('editKey').onclick="))

// Runs the real Test API handler and key panel with plain fields and one fictional key.
function panel(run=async()=>({amounts:{kcal:105}})){
  const fields=new Map(),state={version:1,managed:false,swaps:0}
  const $=id=>{
    if(!fields.has(id))fields.set(id,{textContent:'',value:'',hidden:false,scrollIntoView(){}})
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

test('Return submits the key, and a wrong key is explained beside its field',()=>{
  const code=app.slice(app.indexOf('function keyError'),app.indexOf('function resetKeyForm'))+
    app.slice(app.indexOf('function changeKey'),app.indexOf("$('forget').onclick="))
  const nodes={},sent=[]
  const $=id=>nodes[id]??={value:'',textContent:'',setAttribute(name,value){this[name]=value},focus(){this.focused=true}}
  const scope={$,validateKey,validateGeminiKey,editingAI:()=>'openai',clients:{openai:{}},deviceCredentials:()=>({record:()=>null}),
    apiFor:()=>({}),busy:false,keys:{},task:form=>{sent.push(form);return {then(){}}}}
  Function(...Object.keys(scope),code)(...Object.values(scope))
  const press=key=>{
    let stopped=false
    $('apiKey').onkeydown({key,preventDefault(){stopped=true}})
    return stopped
  }
  $('apiKey').value='sk-short'
  assert.equal(press('a'),false)
  assert.equal(press('Enter'),true)
  assert.match($('apiKeyError').textContent,/^This key is too short/)
  assert.equal($('apiKey')['aria-invalid'],'true')
  assert.equal($('apiKey').focused,true)
  assert.equal(sent.length,0)
  $('apiKey').oninput()
  const page=readFileSync(new URL('../src/index.html',import.meta.url),'utf8')
  for(const id of ['forget','forgetDeviceKey','forgetDriveKey'])
    assert(page.indexOf('id="testKey"')>page.indexOf('id="'+id+'"'),'Test API, not '+id+', follows Use key')
  assert.equal($('apiKeyError').textContent,'')
  $('apiKey').value='sk-fictional-'+'a'.repeat(20)
  press('Enter')
  assert.equal(sent.length,1)
  assert.equal($('apiKey')['aria-invalid'],'false')
})

// Forget and Replace with the real source handling, one saved key and a mistyped tab key.
function savedKey(kind){
  const slice=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to))
  const code=slice('function clearPersonal','function credentialCurrent')+slice('async function restoreDeviceKeys','function deviceKeysChanged')+
    slice("$('editKey').onclick=",'async function saveModel')+slice('function changeKey',"$('connectKey').onclick=")
  const nodes={},sources=new Map([['openai',{kind:'tab'}],['gemini',{kind:'tab'}]]),values={openai:'sk-mistyped',gemini:'other-tab-key'}
  const $=id=>nodes[id]??={value:'',textContent:'',hidden:false,checked:false,focus(){nodes.focused=id}}
  $('options').open=true
  const client=id=>({configure(value){values[id]=value},clear(){values[id]=''},ready:()=>!!values[id]})
  const clients={openai:client('openai'),gemini:client('gemini')}
  const saved=new Map(kind==='device'?[['openai','record']]:[]),driveKeys=new Set(kind==='drive'?['openai']:[]),forgotten=new Set()
  const reads=[],keys={},done={}
  const scope={$,clients,keys,busy:false,editingAI:()=>'openai',apiFor:()=>({}),personalSources:sources,driveKeys,forgottenKeys:forgotten,
    unreadableKeys:new Set(),personalProviders:['openai','gemini'],protectedHere:()=>false,checkTab(){},fingerprint:async()=>'hash',
    deviceCredentials:()=>({record:id=>saved.get(id)??null,current:()=>true,read:async id=>{reads.push(id);return 'sk-saved'}}),
    readKeys:async()=>{if(!forgotten.has('openai')){sources.set('openai',{kind:'drive'});values.openai='sk-drive'}},
    checkAIPrivacy(){},localStorage:{},slot:'s',editingPrivacy:{},revokeSchedule(){},resetKeyForm(){},refreshKeyStatus(){},keyInfo(){
      $('keyBox').hidden=clients.openai.ready()
    },welcomeSetup:false,privacy:{refreshSummary(){}},
    task:(_,fn)=>done.task=fn()}
  const api=Function(...Object.keys(scope),'let editKey=false\n'+code+'\nreturn {changeKey}')(...Object.values(scope))
  return {$,values,sources,reads,nodes,forget:async()=>{api.changeKey('tab');await done.task}}
}

test('forgetting a mistaken tab key uses the key saved earlier at once',async()=>{
  for(const [kind,value] of [['device','sk-saved'],['drive','sk-drive']]){
    const p=savedKey(kind)
    await p.forget()
    assert.equal(p.values.openai,value)
    assert.equal(p.sources.get('openai').kind,kind)
    assert.equal(p.$('aiStatus').textContent,'Key removed. Your saved key is in use again.')
    assert.equal(p.values.gemini,'other-tab-key','Another provider keeps its own key')
  }
  const none=savedKey()
  await none.forget()
  assert.equal(none.sources.has('openai'),false)
  assert.equal(none.$('aiStatus').textContent,'Key removed.')
})

test('Replace key starts with the place where the current key is saved',()=>{
  for(const [kind,choice] of [['device','deviceKey'],['drive','syncKey'],['tab','']]){
    const p=savedKey()
    p.sources.set('openai',{kind})
    p.$('editKey').onclick()
    assert.deepEqual(['deviceKey','syncKey'].filter(id=>p.$(id).checked),choice?[choice]:[])
    assert.equal(p.nodes.focused,'apiKey')
  }
  // A place that is not offered now is never chosen silently.
  const p=savedKey()
  p.sources.set('openai',{kind:'drive'})
  p.$('syncKeyBox').hidden=true
  p.$('editKey').onclick()
  assert.equal(p.$('syncKey').checked,false)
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
  assert.equal(failed.$('checkResult').textContent,'OpenAI returned HTTP 401.')
  assert.equal(failed.$('checkResult').className,'error')
  assert.equal(failed.state.error,undefined,'The reason stands beside the button only')
  assert.equal(failed.$('aiStatus').textContent,'','A refused key is no longer announced as added')
  const canceled=panel(async()=>{throw Object.assign(Error('Request canceled before sending.'),{name:'ReviewCanceled'})})
  await canceled.check()
  assert.match(canceled.$('aiStatus').textContent,/not checked yet/)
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
  assert.throws(()=>openAI().configure('sk-fictional'),/^Error: This key is too short\. Copy the whole key from your OpenAI account/)
  assert.throws(()=>gemini().configure('AIzaFictional'),/^Error: This key is too short\. Copy the whole key from Google AI Studio/)
  assert.throws(()=>openAI().configure('hello'),/look like an OpenAI API key\. Keys start with sk-\. Copy the whole key/)
  assert.throws(()=>gemini().configure('sk-fictional-openai-key-000000'),/look like a Google Gemini API key\. Copy the whole key/)
})
