import assert from 'node:assert/strict'
import test from 'node:test'
import {normalizeUsage,openAIUsage,geminiUsage} from '../src/token-usage.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {defaultModel} from '../src/api.mjs'
import {membership} from '../src/membership.mjs'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'

const key='sk-'+'z'.repeat(25)
const usage={input_tokens:1000,output_tokens:240,total_tokens:1240,
  input_tokens_details:{cached_tokens:120,cache_write_tokens:340,extra:key},
  output_tokens_details:{reasoning_tokens:50},debug:key}
const expected={input:1000,output:240,total:1240,cached:120,write:340,reasoning:50}
const usageMetadata={promptTokenCount:1000,candidatesTokenCount:190,thoughtsTokenCount:50,
  totalTokenCount:1240,cachedContentTokenCount:120,debug:key}
const googleCounts={input:1000,output:240,total:1240,cached:120,reasoning:50}
const text=JSON.stringify({food:true,name:'Oats',notes:'',amounts:{kcal:218}})
const reply={status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text}]}]}
const meal={model:defaultModel,effort:'medium',description:'Oats'}
const chat={model:defaultModel,effort:'medium',text:'Oats?',images:[],history:[],context:''}
const google='gemini-3.8-flash'
const frame=data=>'data: '+JSON.stringify(data)+'\n\n'
const delta=frame({type:'response.output_text.delta',delta:'Oats'})
const created=frame({type:'response.created',response:{id:'resp_mock'}})
function capture(){
  const counts=[],parts=[]
  const options={signal:new AbortController().signal,onUsage:tokens=>counts.push(tokens),append:part=>parts.push(part)}
  return {counts,parts,options}
}

test('only consistent token counts survive normalization, including explicit zeros',()=>{
  assert.deepEqual(openAIUsage(usage),expected)
  assert.deepEqual(geminiUsage(usageMetadata),googleCounts)
  assert.deepEqual(normalizeUsage({input:50,output:0,reasoning:0,cached:0,extra:key}),
    {input:50,output:0,reasoning:0,cached:0,total:50})
  assert.deepEqual(openAIUsage({input_tokens:42,output_tokens:7}),{input:42,output:7,total:49})
  assert.deepEqual(geminiUsage({promptTokenCount:42,candidatesTokenCount:7,totalTokenCount:49}),
    {input:42,output:7,total:49})
  assert.deepEqual(geminiUsage({promptTokenCount:42,candidatesTokenCount:7,thoughtsTokenCount:2}),
    {input:42,output:9,reasoning:2,total:51})
  assert.equal(geminiUsage({...usageMetadata,totalTokenCount:1190}),undefined)
  assert.equal(geminiUsage({...usageMetadata,candidatesTokenCount:'190'}),undefined)
  for(const invalid of [null,{},[],{input:-1},{output:1.2},{input:'2'},{write:Infinity},
    {cached:true},{input:2**53},{input:3,output:9,total:10},{output:5,reasoning:6},
    {input:100,cached:80,write:30},{input:2,write:3},{input:25,reasoning:7,total:30},
    {cached:6,output:3,total:7}])assert.equal(normalizeUsage(invalid),undefined)
})

test('direct responses meter before application validation and leave missing usage unknown',async()=>{
  const answers=[reply,{...reply,output:[]},{...reply,status:'incomplete'},{...reply,usage:undefined}]
  const ai=openAI(async(url,opts)=>{
    assert.doesNotMatch(opts.body,/onUsage|tokenUsage/)
    return Response.json(answers.shift())
  })
  ai.configure(key)
  const {counts,options}=capture()
  const result=await ai.run(meal,options)
  assert.match(result.usage,/240 output tokens \(including 50 reasoning\)/)
  await assert.rejects(ai.run(meal,options))
  await assert.rejects(ai.run(meal,options))
  assert.equal((await ai.run(meal,options)).usage,'')
  assert.deepEqual(counts,[expected,expected,expected])
})

test('background polling and chat recovery only account for the final response once',async()=>{
  for(const failed of [false,true])for(const isChat of [false,true]){
    const calls=[],id='resp_mock'
    const ai=openAI(async(url,options)=>{
      calls.push(options.method)
      if(options.method==='POST')return isChat?new Response(created+delta):
        Response.json({id,status:'queued',usage:{input_tokens:1}})
      if(options.method==='DELETE')return Response.json({})
      const output=isChat?[{content:[{type:'output_text',text:'Oats and fruit'}]}]:reply.output
      return Response.json({id,status:failed?'incomplete':'completed',usage,output})
    },{backgroundByDefault:true})
    ai.configure(key)
    const {counts,parts,options}=capture()
    const action=isChat?ai.chat(chat,options):ai.run(meal,options)
    if(failed)await assert.rejects(action,/recover/)
    else await action
    assert.deepEqual(calls,['POST','GET','DELETE'])
    assert.deepEqual(counts,[expected])
    if(isChat&&!failed)assert.equal(parts.join(''),'Oats and fruit')
  }
})

test('Gemini uses the terminal usage snapshot even after a separate STOP frame',async()=>{
  const partial=frame({candidates:[{content:{parts:[{text:'Oats'}]}}],usageMetadata:{promptTokenCount:6,totalTokenCount:7}})
  const stop={candidates:[{finishReason:'STOP'}]}
  const responses=[
    Response.json({usageMetadata,candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]}),
    Response.json({usageMetadata,candidates:[{finishReason:'MAX_TOKENS'}]}),
    new Response(partial+frame({...stop,usageMetadata})),
    new Response(partial+frame(stop)+frame({usageMetadata})),
    new Response(partial+frame({candidates:[{finishReason:'MAX_TOKENS'}],usageMetadata})),
    new Response(frame({promptFeedback:{blockReason:'SAFETY'},usageMetadata})),
    new Response(partial)
  ]
  const api=gemini(async()=>responses.shift())
  api.configure('FictionalGeminiKeyExample')
  const {counts,parts,options}=capture()
  const mealInput={...meal,model:google}
  const result=await api.run(mealInput,options)
  assert.match(result.usage,/240 output tokens \(including 50 reasoning\)/)
  await assert.rejects(api.run(mealInput,options))
  const send=()=>api.chat({...chat,model:google},options)
  await send()
  await send()
  await assert.rejects(send())
  await assert.rejects(send())
  await assert.rejects(send())
  assert.deepEqual(counts,Array(6).fill(googleCounts))
  assert.deepEqual(parts,Array(4).fill('Oats'))
})

test('VIP estimates and direct or VIP chat expose only sanitized counts, including on provider failures',async()=>{
  const id='c'.repeat(64)
  const env={MEMBERSHIP_SECRET:'e'.repeat(64),OPENAI_API_KEY:key,DB:fixtureDB()}
  env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('d'.repeat(64),id).run()
  const terminal=type=>new Response(delta+frame({type,response:{usage,metadata:key},tokenUsage:{input:99}}))
  for(const direct of [false,true]){
    const answers=[Response.json(reply),Response.json({...reply,output:[]}),
      Response.json({error:{message:key},usage},{status:400}),terminal('response.completed'),
      terminal('response.incomplete'),new Response(delta)]
    const provider=async(url,opts)=>{
      assert.doesNotMatch(opts.body,/onUsage|tokenUsage/)
      return answers.shift()
    }
    const member=membership({grant:()=>({ticket:'fictional'}),available:()=>true},{},async(url,opts)=>{
      const {action,input}=JSON.parse(opts.body)
      const headers={'Content-Type':'application/json','X-Member':id,Authorization:'Bearer '+env.MEMBERSHIP_SECRET}
      const request=new Request('https://example.org/api/'+action,{method:'POST',body:JSON.stringify(input),headers})
      const result=await handle(request,env,provider)
      const wire=await result.clone().text()
      assert.ok(!wire.includes(key))
      assert.doesNotMatch(wire,/input_tokens_details|metadata|debug|onUsage/)
      return result
    })
    member.state.active=true
    const api=direct?openAI(provider):member.managed
    if(direct)api.configure(key)
    const {counts,options}=capture()
    assert.equal((await api.run(meal,options)).tokenUsage,undefined)
    await assert.rejects(api.run(meal,options))
    await assert.rejects(api.run(meal,options))
    await api.chat(chat,options)
    await assert.rejects(api.chat(chat,options))
    await assert.rejects(api.chat(chat,options))
    assert.deepEqual(counts,Array(5).fill(expected))
  }
})
