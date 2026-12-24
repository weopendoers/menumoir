import test from 'node:test'
import assert from 'node:assert/strict'
import {estimate,requestBody} from '../src/api.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini,geminiBody} from '../src/gemini.mjs'
import {membership} from '../src/membership.mjs'
import {journal,view} from '../src/journal.mjs'
import {combine} from '../src/core.mjs'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'

const images=['data:image/jpeg;base64,/9j/AA==','data:image/jpeg;base64,/9j/BA==']
const input={description:'Fictional yogurt'}
const question={question:'Which variety?',choices:['Plain','Sweetened'],photo:'Show the nutrition label to check sugar.'}
const reply={food:true,name:'Yogurt',notes:'One serving',amounts:{kcal:130,fat:0,sugar:null},
  mode:'estimate',change:'',assumptions:['Assumed one cup.'],questions:[question,{question:'Any toppings?',choices:['None','Fruit'],photo:''}]}
const envelope=text=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]})
const parse=(out,options={})=>estimate(200,envelope(JSON.stringify(out)),false,false,!!options.meal,options)

test('guidance modes bound initial questions on both providers and never turn follow-ups into another questionnaire',()=>{
  for(const [guidanceMode,count] of [['quick',0],[undefined,1],['balanced',1],['detailed',2]]){
    const data={...input,guidanceMode}
    const {instructions,text}=requestBody(data)
    const schema=text.format.schema
    assert.deepEqual(schema.required,Object.keys(schema.properties))
    assert.equal(schema.properties.questions?.maxItems??0,count)
    assert.equal(schema.properties.assumptions.maxItems,5)
    assert.deepEqual(geminiBody({...data,model:'gemini-3.8-flash'}).generationConfig.responseJsonSchema,schema)
    assert.deepEqual(parse(reply,data).questions,reply.questions.slice(0,count))
    if(count)assert.match(instructions,/what to photograph and why/)
    else assert.match(instructions,/Do not ask optional questions/)
    const update=requestBody({...data,meal:{name:'Yogurt',notes:'',nutrients:{kcal:130}}})
    assert.equal(update.text.format.schema.properties.questions,undefined)
    assert.match(update.instructions,/answers to meal questions/)
  }
  for(const mode of ['invalid','__proto__',null,{}])assert.throws(()=>requestBody({...input,guidanceMode:mode}))
})

test('invalid optional suggestions are discarded while valid amounts, zeros and legacy estimates still work',()=>{
  const result=parse({...reply,assumptions:['A',' ',false,'A','B','C'],questions:[
    {...question,choices:['Plain',1,'Plain','x'.repeat(41),'Ignored'],photo:'<script>',redirect:'private'},
    {...question,question:'x'.repeat(161)}]},{guidanceMode:'detailed'})
  assert.deepEqual(result.assumptions,['A','B'])
  assert.deepEqual(result.questions,[{question:question.question,choices:['Plain'],photo:''}])
  assert.deepEqual(result.amounts,{kcal:130,fat:0})
  const {food,name,notes,amounts}=reply
  assert.deepEqual(parse({food,name,notes,amounts}),{name,notes,amounts:result.amounts,assumptions:[],questions:[]})
  const clarify={mode:'clarify',change:'What is in the bowl?',amounts:{kcal:null}}
  assert.deepEqual(parse(clarify,{guidanceMode:'quick'}),{mode:'clarify',change:clarify.change})
  for(const change of [' ',1,'a'.repeat(161),'<img>'])assert.throws(()=>parse({...clarify,change}))
  assert.throws(()=>parse({...clarify,amounts:{kcal:0}}))
  assert.throws(()=>parse({...reply,mode:'revise'}))
})

test('leftovers require both sides of a comparison and cannot add another serving',async()=>{
  const data={description:'',images,afterPhotos:1}
  const initial=requestBody(data)
  assert.match(initial.instructions,/last 1 image.*leftovers/)
  assert.deepEqual(initial.input[0].content.slice(1).map(image=>image.image_url),images)
  const meal={name:'Yogurt',notes:'',nutrients:{kcal:130},previousPhotos:1}
  const update=requestBody({...data,meal})
  assert.match(update.instructions,/Preserve separate additions/)
  assert.deepEqual(update.text.format.schema.properties.mode.enum,['revise','clarify'])
  for(const afterPhotos of [2,3,0.5,-1,null,'1'])assert.throws(()=>requestBody({...data,afterPhotos}))
  assert.throws(()=>requestBody({...data,images:[...images,images[0]],afterPhotos:2,description:'Compare',meal:{...meal,previousPhotos:2}}))
  assert.throws(()=>parse({...reply,mode:'add',change:'Extra yogurt.'},{...data,meal}))
  assert.equal(parse({...reply,mode:'revise',change:'Half.'},{...data,meal}).mode,'revise')
  const vip=membership({grant:()=>({ticket:'test'}),available:()=>true},{},async(url,opts)=>{
    assert.deepEqual(JSON.parse(opts.body).input,{...data,guidanceMode:'detailed'})
    return Response.json({name:'Yogurt'})
  })
  vip.state.active=true
  await vip.managed.run({...data,guidanceMode:'detailed',unselected:'private'})
  const google=gemini(async(url,opts)=>{
    const body=JSON.parse(opts.body)
    assert.match(body.systemInstruction.parts[0].text,/last 1 image.*leftovers/)
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(reply)}]}}]})
  })
  google.configure('FictionalTestCredential')
  assert.equal((await google.run({...data,model:'gemini-3.8-flash',guidanceMode:'detailed'})).questions.length,2)
})

test('malformed results and clarification cannot change the journal, a later valid response still needs an explicit save',async()=>{
  let text=JSON.stringify(reply),calls=0,events=[]
  const ai=openAI(async()=>{calls++;return Response.json(envelope(text))})
  ai.configure('sk-'+'x'.repeat(25))
  const store=journal({history:()=>events,save:async changes=>{events=combine(events,changes)},model:()=>null,
    analyze:data=>ai.run(data),status:()=>({state:'local'})})
  const entry={id:crypto.randomUUID(),version:0,local:'2026-10-01T09:00',zone:'UTC',source:'text',
    name:'Test yogurt',notes:'',nutrients:{kcal:150}}
  await store.api('entry',entry)
  const saved=view(events).entries[0]
  const form=new FormData()
  form.set('description',input.description)
  const run=()=>store.api('photo',form)
  const first=await run()
  assert.equal(first.nutrients.kcal,130)
  assert.equal(calls,1)
  text=JSON.stringify({...reply,amounts:{kcal:'1',fat:'0',protein:null}})
  assert.deepEqual((await run()).nutrients,{kcal:1,fat:0})
  assert.deepEqual(view(events).entries,[saved])
  for(const result of ['{',{}, {...reply,name:undefined},{...reply,amounts:{kcal:'1 kcal'}},{...reply,amounts:{kilojoules:120}},
    {...reply,amounts:{kcal:-1}},{...reply,mode:'clarify',change:'What food?'}]){
    text=typeof result==='string'?result:JSON.stringify(result)
    await assert.rejects(run())
    assert.deepEqual(view(events).entries,[saved])
  }
  text=JSON.stringify({mode:'clarify',change:'Which yogurt?',amounts:{kcal:null}})
  const ask=await run()
  assert.equal(ask.mode,'clarify')
  assert.equal(ask.nutrients,undefined)
  text=JSON.stringify(reply)
  const reviewed=await run()
  assert.equal(events.length,1)
  await store.api('entry',{...saved,nutrients:reviewed.nutrients})
  assert.deepEqual(view(events).entries[0].nutrients,{kcal:130,fat:0})
})

test('the VIP Worker reserves initial clarification replies for clients that can display them',async()=>{
  const env={MEMBERSHIP_SECRET:'e'.repeat(64),OPENAI_API_KEY:'sk-'+'x'.repeat(25),DB:fixtureDB()}
  const id='c'.repeat(64)
  env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('d'.repeat(64),id).run()
  const question={mode:'clarify',change:'Which yogurt?',amounts:{kcal:null}}
  function managed(guidanceMode){
    const body=JSON.stringify({...input,guidanceMode})
    const headers={'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),
      Authorization:'Bearer '+env.MEMBERSHIP_SECRET,'X-Member':id}
    const request=new Request('https://example.org/api/estimate',{method:'POST',headers,body})
    return handle(request,env,async()=>Response.json(envelope(JSON.stringify(question))))
  }
  const old=await managed()
  assert.equal(old.status,422)
  assert.match((await old.json()).error,/No food identified/)
  const recent=await managed('quick')
  assert.equal(recent.status,200)
  assert.equal((await recent.json()).change,question.change)
})
