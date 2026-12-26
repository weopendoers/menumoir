import test from 'node:test'
import assert from 'node:assert/strict'
import {requestBody} from '../src/api.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini,geminiBody} from '../src/gemini.mjs'
import {membership} from '../src/membership.mjs'
import {readTargetPlan} from '../src/daily-targets.mjs'
import {nutrients} from '../src/web/nutrients.mjs'
import {targetReview} from '../src/web/target-review.mjs'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'

const keys=Object.keys(nutrients)
const goal='Fictional daily plan: 31 g fiber, soluble fiber 5–10 g, 0 g trans fat, 2,100 mg sodium, 250-500 mg EPA + DHA.'
const input={targets:true,goal}
const targets={...Object.fromEntries(keys.map(k=>[k,nutrients[k].reference??null])),
  fiber:31,solubleFiber:[5,10],transFat:0,sodium:2100,omega3EpaDha:[250,500]}
const plan={targets,note:'Example',reasons:[{key:'fiber',reason:'Test <text>'}]}
const envelope=reply=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(reply)}]}]})

test('one review requires every editable key, including ceilings, ranges and no-reference items, without journal context',()=>{
  const data={...input,goals:{fiber:98},description:'Private meal',images:['Private photo']}
  const request=requestBody(data),google=geminiBody({...data,model:'gemini-3.8-flash'})
  assert.equal(google.contents[0].parts[0].text,request.input)
  assert.deepEqual(google.generationConfig.responseJsonSchema,request.text.format.schema)
  const schema=request.text.format.schema.properties.targets
  assert.equal(keys.length,44)
  assert.deepEqual(schema.required,keys)
  assert.equal(schema.additionalProperties,false)
  assert.deepEqual(schema.properties.solubleFiber.type,['array','null'])
  assert.deepEqual(JSON.parse(request.input),{goal,references:keys.map(key=>{
    const {name,unit,kind,reference}=nutrients[key]
    return {key,name,unit,kind:kind||'amount',reference:reference??null}
  })})
})

test('OpenAI and Gemini each make a single request and produce the same draft',async()=>{
  let calls=0
  const ai=openAI(async()=>{calls++;return envelope(plan)})
  ai.configure('sk-'+'x'.repeat(26))
  const google=gemini(async()=>{
    calls++
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(plan)}]}}]})
  })
  google.configure('FictionalTestCredential')
  const result=await ai.run(input)
  assert.equal(calls,1)
  assert.deepEqual(result.targets,(await google.run({...input,model:'gemini-3.8-flash'})).targets)
  assert.equal(calls,2)
  assert.deepEqual(Object.fromEntries(result.targets.map(t=>[t.key,t.value])),targets)
})

test('complete reviews reject missing keys, unsafe limits, unsupported numbers and malformed ranges or reasons',()=>{
  const {zinc,...missing}=targets
  const parse=patch=>readTargetPlan({...plan,...patch},goal)
  for(const invalid of [null,[],missing,{...missing,extra:5},{...targets,sodium:2500},{...targets,zinc:null},
    {...targets,kcal:0},{...targets,vitaminB6:'31'},{...targets,caffeine:999999},{...targets,solubleFiber:[10,5]},
    {...targets,omega3EpaDha:[250]},{...targets,solubleFiber:5},{...targets,transFat:-1}]){
    assert.throws(()=>parse({targets:invalid}),/invalid daily targets/)
  }
  for(const reasons of [[...plan.reasons,...plan.reasons],[{key:'constructor',reason:'Invalid'}],[null]])
    assert.throws(()=>parse({reasons}),/invalid daily targets/)
  assert.deepEqual(parse({targets:null,reasons:[]}),{note:'Example',targets:[]})
})

test('all four groups are editable and only new changes are checked by default',()=>{
  const draft=readTargetPlan(plan,goal)
  const html=targetReview(draft.targets,{fiber:35,omega3EpaDha:[250,500]})
  assert.equal(html.match(/<details/g).length,4)
  assert.equal(html.match(/name="use\./g).length,keys.length)
  assert.equal(html.match(/name="n\./g).length,keys.length)
  assert.match(html,/44 reviewed · 4 changes/)
  assert.match(html,/name="use.fiber" >/)
  assert.match(html,/name="use.omega3EpaDha" disabled/)
  assert.match(html,/name="use.solubleFiber" checked/)
  assert.match(html,/name="use.transFat" checked/)
  assert.match(html,/name="n.transFat"[^>]*value="0"/)
  assert.match(html,/name="n.solubleFiber"[^>]*value="5–10"/)
  assert.match(html,/name="n.caffeine"[^>]*value=""/)
  assert.match(html,/Test &#60;text&#62;/)
  assert.match(html,/Your target: 35 g/)
})

test('managed clients opt into the full plan while cached VIP clients receive their original scalar format',async()=>{
  const owner='c'.repeat(64)
  const env={MEMBERSHIP_SECRET:'e'.repeat(64),OPENAI_API_KEY:'sk-'+'q'.repeat(28),DB:fixtureDB()}
  env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('d'.repeat(64),owner).run()
  let calls=0,protein
  const run=data=>{
    const body=JSON.stringify(data)
    return handle(new Request('https://private.example.org/api/estimate',{method:'POST',body,
      headers:{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),
        Authorization:'Bearer '+env.MEMBERSHIP_SECRET,'X-Member':owner}}),env,async(url,opts)=>{
      calls++
      const request=JSON.parse(opts.body)
      const schema=request.text.format.schema.properties.targets
      const full=schema.required?.length===keys.length
      protein=schema.properties?.protein
      return envelope(full?plan:{note:'Legacy',targets:[{key:'fiber',value:31,reason:'Example'}]})
    })
  }
  const vip=membership({grant:()=>({ticket:'test'}),available:()=>true},{},async(url,opts)=>run(JSON.parse(opts.body).input))
  vip.state.active=true
  assert.equal((await vip.managed.run({...input,targetRanges:true})).targets.length,44)
  assert.equal(calls,1)
  assert.equal(protein.anyOf.length,2)
  assert.equal((await (await run(input)).json()).note,'Legacy')
  assert.equal(calls,2)
  // Clients up to 1.17 ask for the full plan but cannot save a protein range.
  assert.equal((await (await run({...input,allTargets:true})).json()).targets.length,44)
  assert.deepEqual(protein,{type:'number'})
})
