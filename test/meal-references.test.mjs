import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultModel,endpoint,readResult,requestBody} from '../src/api.mjs'
import {mealReferences} from '../src/meal-references.mjs'
import {runStructured} from '../src/structured-run.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {membership} from '../src/membership.mjs'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'

const oats={name:'Reference oats',notes:'Half bowl',nutrients:{kcal:100,fat:0},source:'manual',
  id:'private-id',local:'private-date',photos:['private-photo'],draft:'private-text'}
const rice={...oats,id:'private-rice',name:'Reference rice',source:'photo',
  followUp:{fixed:['fat'],original:'private-description',turns:[{text:'private-turn',photos:1,change:'private-change'}]}}
const current={name:'Today',notes:'One bowl',nutrients:{kcal:220}}
const result={food:true,mode:'estimate',name:'Today',notes:'One bowl',amounts:{kcal:200,fat:0,protein:null},
  referenceUse:'Scaled #1 for the larger bowl.'}
const referenceUpdate={description:'',meal:current,references:mealReferences([rice])}
const revision={...result,mode:'revise',change:'Updated portion.'}

test('reference snapshots preserve selection order, user edits and zero values while dropping local metadata',()=>{
  const references=mealReferences([rice,oats,current])
  assert.deepEqual(references,[
    {name:rice.name,notes:rice.notes,nutrients:rice.nutrients,fixed:['fat']},
    {name:oats.name,notes:oats.notes,nutrients:oats.nutrients,fixed:['kcal','fat']},
    {...current,fixed:[]}
  ])
  assert.deepEqual(mealReferences(references),references)
  assert.notEqual(references[0].nutrients,rice.nutrients)
  for(const list of [null,{},[null],[rice,rice],[oats,rice,current,current],[{...rice,needsEstimate:true}],
    [{...rice,notes:'x'.repeat(4001)}],[{...rice,fixed:['unknown']}],[{...oats,nutrients:{kcal:-5}}]]){
    assert.throws(()=>requestBody({description:'Lunch',references:list}))
  }
})

test('references alone may revise an existing meal or clarify, never add food or create a meal',()=>{
  assert.throws(()=>requestBody({...referenceUpdate,meal:undefined}))
  assert.throws(()=>requestBody({...referenceUpdate,references:[]}))
  for(const input of [referenceUpdate,{...referenceUpdate,images:['data:image/jpeg;base64,/9j/AA=='],
    meal:{...current,previousPhotos:1}}]){
    const schema=requestBody(input).text.format.schema
    assert.deepEqual(schema.properties.mode.enum,['revise','clarify'])
    assert.ok(schema.required.includes('referenceUse'))
    assert.throws(()=>readResult({...revision,mode:'add'},input),/cannot add/)
    assert.deepEqual(readResult({mode:'clarify',change:'Same size?'},input),{mode:'clarify',change:'Same size?'})
    assert.deepEqual(readResult(revision,input).amounts,{kcal:200,fat:0})
  }
  const addition={...referenceUpdate,description:'I also had an apple'}
  assert.ok(requestBody(addition).text.format.schema.properties.mode.enum.includes('add'))
  assert.equal(readResult({...revision,mode:'add'},addition).mode,'add')
  for(const referenceUse of [undefined,'','<img>','a'.repeat(501),{},'two\nlines'])
    assert.equal(readResult({...result,referenceUse},{references:[oats]}).referenceUse,undefined)
  assert.equal(readResult(result,{}).referenceUse,undefined)
})

const key='sk-'+'x'.repeat(28)
const reply=text=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]})
function managed(send,relay){
  const env={DB:fixtureDB(),MEMBERSHIP_SECRET:'d'.repeat(64),OPENAI_API_KEY:key}
  const id='a'.repeat(64)
  env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('c'.repeat(64),id).run()
  const member=membership({grant:()=>({ticket:'synthetic'}),available:()=>true},{},(url,opts)=>{
    assert.equal(url,'/oauth/member')
    const {input}=JSON.parse(opts.body)
    relay.push(input)
    return handle(new Request('https://example.org/api/estimate',{method:'POST',headers:{
      Authorization:'Bearer '+env.MEMBERSHIP_SECRET,'X-Member':id,'Content-Type':'application/json'
    },body:JSON.stringify(input)}),env,send)
  })
  member.state.active=true
  return member.managed
}
const state=()=>({records:[]})
const meter={state,track:(_,run)=>run()}
for(const route of ['openai','gemini','vip'])test(route+' preview and transport share only current numbered references',async()=>{
  const google=route==='gemini',model=google?'gemini-3.8-flash':defaultModel
  const relay=[],requests=[],views=[],events=[]
  const send=async(url,{body})=>{
    assert.equal(url,google?'https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent':endpoint)
    requests.push(JSON.parse(body))
    const text=JSON.stringify(result)
    return google?Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]}):reply(text)
  }
  const api=google?gemini(send):route==='vip'?managed(send,relay):openAI(send)
  api.configure?.(google?'z'.repeat(28):key)
  for(const references of [[rice,oats],[oats],[]]){
    const answer=await runStructured({model,description:'Bowl',references},{api,feature:'food',meter,
      validate(){},review:view=>views.push(view),dispatch:event=>events.push(event)})
    const body=requests.at(-1),view=views.at(-1)
    const text=google?body.contents[0].parts[0].text:body.input[0].content[0].text
    const selected=references.length?mealReferences(references):undefined
    assert.equal(view.prompt,'user\n'+text)
    assert.deepEqual(JSON.parse(text).references,selected)
    if(route==='vip')assert.deepEqual(relay.at(-1).references,selected)
    assert.doesNotMatch(JSON.stringify([body,relay.at(-1),view]),/private-/)
    assert.equal(view.schema.required.includes('referenceUse'),!!selected)
    assert.equal(answer.referenceUse,selected?result.referenceUse:undefined)
    assert.equal(events.at(-1).context,!!selected)
    if(selected)assert.ok(view.context.includes(selected.length+' reference meal'))
    else assert.doesNotMatch(JSON.stringify(body),/Reference oats|Reference rice|referenceUse/)
  }
  assert.equal(requests.length,3)
})

test('formatter preserves reference-only update schema without receiving the original references',async()=>{
  const calls=[]
  const api=openAI(async(url,{body})=>{
    calls.push(JSON.parse(body))
    return reply(calls.length===1?JSON.stringify(revision).replace(/}$/,',}'):
      JSON.stringify({verdict:'formatted',result:revision}))
  })
  api.configure(key)
  const updated=await runStructured({...referenceUpdate,model:defaultModel},{api,meter,feature:'followUp',enabled:true,
    validate(){},review(){},dispatch(){}})
  assert.equal(updated.referenceUse,result.referenceUse)
  assert.equal(calls.length,2)
  assert.doesNotMatch(JSON.stringify(calls[1]),/Reference rice|Half bowl/)
  const repaired=calls[1].text.format.schema.properties.result
  assert.ok(repaired.required.includes('referenceUse'))
  assert.deepEqual(repaired.properties.mode.enum,['revise','clarify'])
})

test('removing a reference during retry review or a queued usage write blocks dispatch',async()=>{
  for(const removeAt of ['retry','queue']){
    let removed=false,calls=0
    const api=openAI(async()=>{
      calls++
      return reply(calls===1?'bad reply':JSON.stringify({verdict:'unusable',result:null}))
    })
    api.configure(key)
    await assert.rejects(runStructured({...referenceUpdate,model:defaultModel},{api,feature:'followUp',enabled:true,
      meter:{state,track(_,run){if(removeAt==='queue')removed=true;return run()}},
      review(view){if(removeAt==='retry'&&view.title==='Retry original request')removed=true},
      validate(){},dispatch(){},beforeSend(){if(removed)throw Error('Reference unavailable')}
    }),/Reference unavailable/)
    assert.equal(calls,removeAt==='retry'?2:0)
  }
})
