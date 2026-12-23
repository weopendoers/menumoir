import test from 'node:test'
import assert from 'node:assert/strict'
import {weeklyFoods,weeklyResult,validCards,foodIndex} from '../src/food-cards.mjs'
import {journal} from '../src/journal.mjs'
import {combine,change,seal,unseal,derive} from '../src/core.mjs'
import {estimate,requestBody} from '../src/api.mjs'
import {geminiBody} from '../src/gemini.mjs'
import {yummaryView} from '../src/web/health-summaries.mjs'

const week={kind:'weekly',from:'2024-01-29',to:'2024-02-04'}
const protein={name:'Chocolate protein',zh:'巧克力味蛋白',group:'Supplements',
  tip:'Compare protein per serving on the label.',tipZh:'按每份比较蛋白质含量。',refs:[0]}
const oats={name:'Oats',zh:'燕麦',group:'Grains',tip:'Check fiber.',tipZh:'查看膳食纤维。',refs:[1]}
const row=(name,day='2024-02-01')=>({local:day+'T10:00',name,notes:'Do not send',zone:'UTC',source:'manual',amounts:{protein:7}})
const reply={overview:'Sparse records.',riskAction:'Check coverage.',patterns:[],nextSteps:[],riskAnalysis:['Limited data.'],
  foodProfile:'One product was repeated.',foodCards:[protein,oats]}
const rows=[row('Chocolate Protein','2024-01-31'),row('Chocolate Protein'),row('Chocolate Protein'),row('Oats'),
  row('Previous','2024-01-28'),row('Next','2024-02-05')]

test('weekly evidence is stable, bounded, grouped by local days and excludes notes and pending entries',()=>{
  const expected=[{name:'Chocolate Protein',ref:0,days:[0,0,1,2,0,0,0]},{name:'Oats',ref:1,days:[0,0,0,1,0,0,0]}]
  assert.deepEqual(weeklyFoods([...rows,{...row('Pending'),needsEstimate:true}],week),expected)
  assert.deepEqual(weeklyFoods(rows.toReversed(),week),expected)
  const large=weeklyFoods([...rows,...Array.from({length:75},(_,i)=>row('Meal '+i))],week)
  assert.equal(large.length,64)
  assert.deepEqual(large[0],expected[0])
  assert.equal(validCards(Array(17).fill(protein)),false)
  for(const refs of [[],[0,0],[-1],[0.5],[2],['0']])assert.equal(weeklyResult([{...protein,refs}],rows,week),undefined)
  assert.equal(validCards([{...protein,tip:'<script>'}]),false)
  assert.equal(validCards([{...protein,group:'Invented'}]),false)
  assert.equal(validCards([protein,protein]),false)
})

test('a flavor cannot turn into a separate food, valid rows survive and a separately logged chocolate remains',()=>{
  const chocolate={...protein,name:'Chocolate',zh:'巧克力',group:'Other'}
  const bad=weeklyResult([chocolate,oats],rows,week)
  assert.deepEqual(bad,{cards:[oats],rejected:true})
  for(const name of ['Chocolate Protein + Milk','巧克力味蛋白粉','Chocolate Protein Powder']){
    assert.deepEqual(weeklyResult([chocolate],[row(name)],week).cards,[])
    assert.deepEqual(weeklyResult([protein],[row(name)],week).cards,[protein])
  }
  const separate=weeklyResult([{...chocolate,refs:[0,1]}],[row('Chocolate Protein'),row('Chocolate')],week)
  assert.deepEqual(separate.cards,[chocolate])
})

test('weekly provider response includes cards on both personal routes with a bounded budget',()=>{
  const input={summary:true,includeProfile:true,weeklyFoods:true,prompt:'Synthetic'}
  const body=requestBody(input)
  assert.equal(body.max_output_tokens,6000)
  assert.equal(geminiBody({...input,model:'gemini-3.8-flash'}).generationConfig.maxOutputTokens,6000)
  assert.equal(requestBody({...input,weeklyFoods:false}).max_output_tokens,4000)
  const output=[{type:'message',content:[{type:'output_text',text:JSON.stringify(reply)}]}]
  assert.deepEqual(estimate(200,{status:'completed',output},true).foodCards,reply.foodCards)
})

function fixture(analyze,seed=rows.map(r=>change([],crypto.randomUUID(),r))){
  let events=seed
  const store=journal({history:()=>events,save:e=>{events=combine(events,e)},analyze,status:()=>({}),model:()=>null})
  return {events:()=>events,api:store.api}
}
test('one weekly request supplies both views across encrypted reloads, with clipped rollups and no raw names above weekly',async()=>{
  const calls=[]
  const {api,events}=fixture(input=>{
    const facts=JSON.parse(input.prompt.split('\nFacts: ')[1])
    calls.push(facts.kind)
    assert(!input.prompt.includes('Do not send'))
    if(facts.kind==='weekly'){
      assert(input.weeklyFoods)
      assert.deepEqual(facts.weeklyFoods,weeklyFoods(rows,week))
      assert.match(input.prompt,/Flavors/)
    }else{
      assert.equal(facts.weeklyFoods,undefined)
      assert(!input.prompt.includes('Chocolate Protein'))
      const item=facts.foodProfileFacts.frequent.find(f=>f.name===protein.name)
      assert.equal(item.days,facts.kind==='monthly'?1:2)
      assert.equal(item.records,facts.kind==='monthly'?2:3)
    }
    return reply
  })
  await api('state')
  assert.deepEqual((await api('guide-entries')).foods,[])
  await api('health-reports',week)
  const selected=(await api('state?view=summaries&kind=weekly&from='+week.from)).selected
  assert.equal(selected.profile.foods[0].days,2)
  assert.equal(selected.profile.sources.protein.attributed,1)
  assert.match(yummaryView(selected,true),/Chocolate protein/)
  assert.equal(calls.length,1)
  const keys=await derive('Synthetic test only')
  const copy=fixture(()=>assert.fail('No charge to reopen'),(await unseal(await seal(events(),keys),keys)).events)
  const data=await copy.api('guide-entries')
  assert.equal(data.foods.length,2)
  assert.equal(data.foods[0].name,protein.name)
  assert.equal(data.foods[0].logs.length,3)
  assert(!JSON.stringify(data).includes('Do not send'))
  for(const kind of ['monthly','quarterly','annual']){
    const from=kind==='monthly'?'2024-02-01':'2024-01-01'
    await api('health-reports',{kind,from})
    const {report}=await api('health-reports?kind='+kind+'&from='+from)
    assert.equal(report.analysis.foodCards,undefined)
    assert(report.analysis.foodRevision)
  }
  assert.deepEqual(calls,['weekly','monthly','quarterly','annual'])
})

test('malformed references and old keyword profiles never populate My foods or trigger an extra call',async()=>{
  let calls=0
  const {api}=fixture(()=>{calls++;return {...reply,foodCards:[{...protein,refs:[99]}]}})
  await api('state')
  await api('health-reports',week)
  const {report,canRefresh}=await api('health-reports?kind=weekly&from='+week.from)
  assert.equal(report.analysis.overview,'Sparse records. Check coverage.')
  assert.equal(report.analysis.foodProfile,undefined)
  assert(canRefresh)
  assert.deepEqual((await api('guide-entries')).foods,[])
  assert.equal(calls,1)
  const legacy=await foodIndex(rows,[{...week,analysis:{foodProfile:'Chocolate'}}],()=>false)
  assert.equal(legacy.byId.size,0)
})

test('a late weekly result cannot attach to a different entry after a concurrent deletion',async()=>{
  const started=Promise.withResolvers(),provider=Promise.withResolvers()
  const {api}=fixture(()=>{started.resolve();return provider.promise})
  await api('state')
  const run=api('health-reports',week)
  await started.promise
  const log=await api('log?from=2024-02-01&to=2024-02-01')
  await api('remove',log.entries.find(row=>row.name==='Oats'))
  provider.resolve(reply)
  await run
  const archived=await api('health-reports?kind=weekly&from='+week.from)
  assert.equal(archived.stale,true)
  assert.equal(archived.canRefresh,true)
  assert.deepEqual((await api('guide-entries')).foods,[])
})

test('a newly analyzed week invalidates an older monthly interpretation without charging again',async()=>{
  let calls=0
  const {api}=fixture(()=>{calls++;return reply})
  await api('state')
  await api('health-reports',{kind:'monthly',from:'2024-02-01'})
  await api('health-reports',week)
  const archived=await api('health-reports?kind=monthly&from=2024-02-01')
  assert(archived.outdatedFoods&&archived.canRefresh)
  const {selected}=await api('state?view=summaries&kind=monthly&from=2024-02-01')
  assert.match(yummaryView(selected,true),/Weekly food cards changed/)
  assert.equal(selected.profile.foods.length,2)
  assert.equal(calls,2)
})
