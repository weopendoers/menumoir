import assert from 'node:assert/strict'
import test from 'node:test'
import {buildHealthReports,summaryPrompt,analyzeHealthReport} from '../src/web/reports.mjs'
import {readReport} from '../src/report-output.mjs'
import {reportContent} from '../src/web/health-summaries.mjs'
import {nutrients} from '../src/web/nutrients.mjs'
import {combine,derive,seal,unseal} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {requestBody,estimate} from '../src/api.mjs'
import {geminiBody} from '../src/gemini.mjs'
import {bundle} from '../build.mjs'

const goal='  Fictional goal 🌽\n'.repeat(3100)+'完整结尾 🍊  '
const facts=prompt=>JSON.parse(prompt.split('\nFacts: ')[1])
const nutrientsAll=Object.fromEntries(Object.keys(nutrients).map(k=>[k,1]))
Object.assign(nutrientsAll,{sodium:3000,addedSugar:60,saturatedFat:40,cholesterol:400,caffeine:250})
const entries=Array.from({length:7},(_,i)=>({
  name:'Oats, fruit, beans, vegetables',notes:'Private example',local:'2026-12-'+(14+i)+'T11:15:00',nutrients:{...nutrientsAll},
}))
function build(rows=entries){
  return buildHealthReports({entries:rows,goals:{caffeine:200,protein:80},goalNote:goal},
    new Date('2026-12-21T16:00:00Z'),'2026-12-21T08:00:00','06:00')
}
const week=build()['weekly/2026-12-14']
const input={summary:true,prompt:summaryPrompt(week)}
const reply={brief:{highlights:['Sample'],patterns:[],concerns:[],actions:[]},changes:['Example change.'],overview:'A first observation.',riskAction:'A concern and action.',patterns:['Example.'],riskAnalysis:['<b>Example</b>'],nextSteps:['A step.']}
test('longer reports receive metrics and findings without raw meal text',()=>{
  const data=facts(input.prompt)
  assert.equal(data.metrics.length,44)
  assert.equal(data.loggedFoods,undefined)
  assert.equal(data.aboveTargets.length,5)
  assert(data.recurringShortfalls.length>3)
  assert.equal(data.metrics.find(m=>m.nutrient==='Protein').targetSource,'custom target')
  assert.equal(data.metrics.find(m=>m.nutrient==='Fiber').targetSource,'daily reference')
  assert(!input.prompt.includes('Private example'))
  assert(!input.prompt.includes(entries[0].name))
  const day=facts(summaryPrompt(build()['daily/2026-12-14'],[],entries))
  assert.equal(day.loggedFoods.length,4)
  assert(day.dailyShortfalls.length>2)
  assert.deepEqual(day.recurringShortfalls,[])
})
test('missing estimates and incomplete days cannot establish a recurring shortfall',()=>{
  const rows=structuredClone(entries)
  for(const row of rows.slice(0,4))delete row.nutrients.protein
  rows[4].needsEstimate=true
  rows.push({...rows[3],nutrients:{}})
  const reports=build(rows)
  const data=facts(summaryPrompt(reports['weekly/2026-12-14']))
  assert.equal(data.metrics.find(m=>m.nutrient==='Protein').completeDays,2)
  assert(!data.recurringShortfalls.some(s=>s.nutrient==='Protein'))
  assert(data.aboveTargets.find(m=>m.nutrient==='Sodium').partial)
  assert.deepEqual(facts(summaryPrompt(reports['daily/2026-12-18'],[],rows)).dailyShortfalls,[])
})
test('long goals round-trip through both request formats and target suggestions',()=>{
  assert(goal.length>50000)
  const body=requestBody(input),gemini=geminiBody({...input,model:'gemini-3.8-flash'})
  assert.equal(facts(body.input).goal,goal)
  assert.equal(facts(gemini.contents[0].parts[0].text).goal,goal)
  assert.equal(JSON.parse(requestBody({targets:true,goal}).input).goal,goal)
  for(const schema of [body.text.format.schema,gemini.generationConfig.responseJsonSchema]){
    for(const key of ['riskAnalysis','riskAction','changes','brief'])assert(schema.required.includes(key))
    assert.equal(schema.properties.riskAnalysis.minItems,1)
    assert.equal(schema.properties.riskAnalysis.maxItems,2)
    assert.deepEqual(schema.properties.brief.required,['highlights','concerns','patterns','actions'])
  }
  assert.doesNotMatch(bundle()['web/app.mjs'],/id="personal-goal"[^>]*maxlength/)
})
test('new AI cards render escaped risks, old cards still work and overview stays within two sentences',async()=>{
  const result=estimate(200,{status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(reply)}]}]},true)
  const {analysis}=await analyzeHealthReport(week,{run:()=>result,settings:{model:'example',effort:'low'}})
  assert.equal(analysis.overview,'A first observation. A concern and action.')
  const html=reportContent({...week,analysis})
  assert.match(html,/Risk analysis/)
  assert(html.includes('&#60;b&#62;Example&#60;/b&#62;'))
  assert(!html.includes('Fictional goal'))
  for(const riskAnalysis of [undefined,[]])assert.match(reportContent({...week,analysis:{...analysis,riskAnalysis}}),/Risk analysis<\/h3>\s*<p>This version did not include a risk assessment/)
  await assert.rejects(analyzeHealthReport(week,{run:()=>({...reply,riskAnalysis:['a','b','c']})}),/Invalid AI/)
})
test('an unusable brief is rebuilt from accepted text without another summary request',async()=>{
  const raw={...reply,overview:'Sparse records. Ignore this extra sentence.',patterns:['Lunch was light.','  Limited data. '],
    riskAnalysis:['Verify coverage.','Avoid snacks.'],changes:'Invalid',foodProfile:42,foodCards:[{refs:[-1]}]}
  for(const brief of [undefined,null,{},{...reply.brief,highlights:'Wrong type'},
    {...reply.brief,actions:[' ']},{...reply.brief,concerns:[42]},{...reply.brief,patterns:['a','b','c']}]){
    let calls=0
    const {analysis}=await analyzeHealthReport(week,{settings:{},run:()=>{calls++;return {...raw,brief}}})
    assert.equal(calls,1)
    assert.equal(analysis.overview,'Sparse records. A concern and action.')
    assert.deepEqual(analysis.brief,{highlights:['Sparse records.'],concerns:['Verify coverage.'],
      patterns:['Limited data.'],actions:['A step.']})
    assert.deepEqual(analysis.changes,[])
    assert.equal(analysis.foodCards,undefined)
    assert.equal(analysis.foodProfile,undefined)
  }
})
test('report validation preserves the managed reply shape and rejects unusable core text',()=>{
  assert.deepEqual(readReport(reply),reply)
  const older={...reply,overview:reply.overview+' '+reply.riskAction,riskAction:undefined,brief:{}}
  const result=readReport(older)
  assert.equal(result.overview,reply.overview)
  assert.equal(result.riskAction,reply.riskAction)
  assert.deepEqual(readReport(result),result)
  for(const invalid of [{riskAnalysis:[]},{riskAnalysis:['Only breakfast.']},{overview:null},{riskAction:''},
    {patterns:'Invalid'},{nextSteps:[' ']}]){
    assert.throws(()=>readReport({...reply,...invalid,brief:{}}),/Invalid AI summary/)
  }
})
test('four records and a partial sugar excess do not identify a snack or a sugar source',async()=>{
  const rows=Array.from({length:4},(_,i)=>({...entries[0],name:'Private dish',notes:'',
    nutrients:{fiber:5,...(i?{addedSugar:20}:{})}}))
  const day=build(rows)['daily/2026-12-14']
  const prompt=summaryPrompt(day,[],rows),data=facts(prompt)
  assert.equal(data.meals,4)
  assert.deepEqual(data.loggedFoods,[])
  assert(data.aboveTargets.find(f=>f.nutrient==='Added sugars').partial)
  assert(data.dailyShortfalls.some(f=>f.nutrient==='Fiber'))
  assert.deepEqual(data.dailyFoods,[{name:'Private dish',records:4}])
  assert.match(prompt,/Never infer meal types/)
  const swap='Swap a sweetened snack for plain yogurt.'
  const {analysis}=await analyzeHealthReport(day,{entries:rows,settings:{},run:()=>({...reply,
    overview:'Added sugars exceeded the limit and fiber fell short.',
    riskAction:'If this repeats, check added sugars on labels to stay within the limit.',
    patterns:['A fourth meal was a SNACK.'],nextSteps:[swap,'Add lentils to a meal.'],
    brief:{...reply.brief,actions:[swap],patterns:['Frequent snacking']}})})
  assert.deepEqual(analysis.nextSteps,['Add lentils to a meal.'])
  assert.doesNotMatch(JSON.stringify(analysis),/snack/i)
  assert.match(analysis.overview,/If this repeats/)
})
test('a new report needs an assessment and a second sentence even when evidence is limited',async()=>{
  const rows=[{...entries[0],nutrients:{}}]
  const day=build(rows)['daily/2026-12-14']
  const analyze=values=>analyzeHealthReport(day,{entries:rows,settings:{},run:()=>({...reply,...values})})
  for(const values of [{riskAnalysis:[]},{riskAnalysis:['  ']},{riskAction:''},
    {overview:'Snacks were logged.'},{riskAction:'Swap your afternoon snack.'}]){
    await assert.rejects(analyze(values),/Invalid AI/)
  }
  const limited='There are too few estimates to assess risk.'
  const overview='One entry lacks nutrient values. Add an estimate to check for gaps.'
  const {analysis}=await analyze({overview:overview+' Extra sentence.',riskAction:undefined,riskAnalysis:[limited]})
  assert.equal(analysis.overview,overview)
  assert.deepEqual(analysis.riskAnalysis,[limited])
})
test('encrypted historical report versions retain the full original goal after edits and reopening',async()=>{
  let events=[]
  const app=journal({history:()=>events,save:changes=>{events=combine(events,changes)},model:()=>null,status:()=>({}),analyze:({prompt})=>{
    assert.equal(facts(prompt).goal,goal)
    return reply
  }})
  await app.api('goal',{previous:'',note:goal})
  await app.api('entry',{...entries[0],local:'2024-09-12T08:00',id:crypto.randomUUID(),zone:'UTC',version:0,source:'manual'})
  await app.api('state')
  await app.api('health-reports',{kind:'daily',from:'2024-09-12'})
  await app.api('goal',{previous:goal,note:'Another goal'})
  const key=await derive('Test archive example')
  const restored=view((await unseal(await seal(events,key),key)).events)
  assert.equal(restored.values.goal,'Another goal')
  const daily=restored.reports.filter(r=>r.kind==='daily')
  assert.equal(daily.length,2)
  assert(daily.every(r=>r.goal===goal))
  assert.deepEqual(daily[0].analysis.riskAnalysis,reply.riskAnalysis)
  assert.equal(events.filter(e=>e.value?.data?.goal===goal).length,0)
})
test('VIP Worker forwards the complete synthetic goal and returns structured risks',async()=>{
  const {handle}=await import('../vip/worker.mjs')
  const {fixtureDB}=await import('./memory-db.mjs')
  const env={MEMBERSHIP_SECRET:'c'.repeat(64),DB:fixtureDB(),OPENAI_API_KEY:'sk-'+'q'.repeat(30)}
  const id='d'.repeat(64)
  env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('e'.repeat(64),id).run()
  const request=new Request('https://example.org/api/estimate',{method:'POST',headers:{
    'Content-Type':'application/json','X-Member':id,Authorization:'Bearer '+env.MEMBERSHIP_SECRET
  },body:JSON.stringify(input)})
  let received
  const response=await handle(request,env,async(url,options)=>{
    received=facts(JSON.parse(options.body).input).goal
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(reply)}]}]})
  })
  assert.equal(response.status,200)
  assert.equal(received,goal)
  const result=await response.json()
  for(const key of ['riskAnalysis','riskAction','changes','brief'])assert.deepEqual(result[key],reply[key])
})
test('daily requests count exact names on the local date and exclude notes and adjacent days',async()=>{
  const rows=['Other day','Oats','Rice & beans','Oats','Tomorrow'].map((name,i)=>({
    ...entries[0],name,zone:'America/Los_Angeles',offset:'-08:00',
    local:['13T23:59','14T23:59','14T12:00','14T00:00','15T00:00'].map(t=>'2026-12-'+t+':00')[i],
  }))
  const reports=build(rows),day=reports['daily/2026-12-14']
  const prompt=summaryPrompt(day,[],rows)
  const expected=[{name:'Oats',records:2},{name:'Rice & beans',records:1}]
  assert.deepEqual(facts(prompt).dailyFoods,expected)
  assert.doesNotMatch(prompt,/Other day|Tomorrow|Private example/)
  assert.equal(facts(summaryPrompt(reports['weekly/2026-12-14'],[],rows)).dailyFoods,undefined)
  assert.equal(day.dailyFoods,undefined)
  const gemini=geminiBody({summary:true,prompt,model:'gemini-3.8-flash'})
  assert.deepEqual(facts(gemini.contents[0].parts[0].text).dailyFoods,expected)
  await assert.rejects(analyzeHealthReport(day,{run:()=>assert.fail('No paid call')}),/incomplete/)
})

test('weekly names generate grounded bilingual cards and a profile in one summary request',async()=>{
  let calls=0
  const report=await analyzeHealthReport(week,{entries,settings:{},run:args=>{
    calls++
    const data=facts(args.prompt)
    assert.deepEqual(data.weeklyFoods,[{ref:0,name:entries[0].name,days:[1,1,1,1,1,1,1]}])
    assert.equal(data.foodProfileFacts,undefined)
    assert.equal(args.weeklyFoods,true)
    assert(!args.prompt.includes('Private example'))
    const input={...args,summary:true}
    assert(requestBody(input).text.format.schema.required.includes('foodProfile'))
    assert(geminiBody({...input,model:'gemini-3.8-flash'}).generationConfig.responseJsonSchema.required.includes('foodProfile'))
    for(const schema of [requestBody(input).text.format.schema,
      geminiBody({...input,model:'gemini-3.8-flash'}).generationConfig.responseJsonSchema]){
      assert(schema.required.includes('foodCards'))
      assert(schema.properties.foodCards.items.required.includes('refs'))
    }
    return {...reply,foodProfile:'Oats appeared in <seven> records.',
      foodCards:[{name:'Oats',zh:'燕麦',group:'Grains',tip:'Check fiber.',tipZh:'查看纤维含量。',refs:[0]}]}
  }})
  assert.equal(calls,1)
  assert.equal(report.analysis.foodCards[0].name,'Oats')
  assert.match(reportContent({...week,...report}),/&#60;seven&#62;/)
  await analyzeHealthReport(build()['daily/2026-12-14'],{entries,settings:{},run:args=>{
    assert.equal(facts(args.prompt).foodProfileFacts,undefined)
    assert(!requestBody({...args,summary:true}).text.format.schema.required.includes('foodProfile'))
    return reply
  }})
})
