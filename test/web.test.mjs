import test from 'node:test'
import assert from 'node:assert/strict'
import {journal} from '../src/journal.mjs'
import {derive,seal,unseal,combine} from '../src/core.mjs'
import {requestBody,estimate} from '../src/api.mjs'
import {page,bundle} from '../build.mjs'
import {today,addDays} from '../src/web/ui.mjs'
import {guideContent} from '../src/web/nutrient-guide.mjs'

const entry=()=>({id:crypto.randomUUID(),version:0,local:today()+'T09:02:03',zone:'UTC',source:'manual',
  name:'QA oats',notes:'Example',nutrients:{kcal:185,protein:0},needsEstimate:true})
function fixture(seed=[],analyze=()=>{throw Error('Unexpected AI request')}){
  let events=seed
  const history=()=>events
  const store=journal({history,save:async changes=>{events=combine(events,changes)},sync:async()=>{},status:()=>({state:'local'}),analyze,model:()=>null})
  return {...store,history}
}
test('the single page includes the five views, bilingual guide and inline assets',()=>{
  const html=page()+bundle()['web/app.mjs']
  for(const label of ['Overview','Food log','Trends','Yummary','Goal','Settings','Storage &amp; sync','Backups &amp; export','Daily targets','Save as pending','id="testKey">Test API</button>'])assert(html.includes(label))
  assert(!/\/api\/backup|\/offline-worker|\/icons.svg#|src="\/harvest.svg|src="\/opendoers.svg|localhost|127\.0\.0\.1/.test(html))
  assert.notEqual(guideContent('en'),guideContent('zh'))
})
test('AI actions on both entry routes omit repeated billing labels',()=>{
  const files=bundle()
  for(const path of Object.keys(files).filter(name=>/\.(html|mjs)$/.test(name))){
    assert.doesNotMatch(files[path],/·\s*paid\b|Use paid API credits/i,path)
  }
})
test('meal actions share one button style and divide the available width evenly',()=>{
  const files=bundle()
  const actions=files['web/app.mjs'].split('<div class="meal-actions">')[1].split('</div>')[0]
  for(const id of ['follow-up','estimate-entry']){
    const line=actions.split('\n').find(line=>line.includes("btn('"+id+"'"))
    assert.match(line, /,'photoOption'\)/)
  }
  assert.match(files['style.css'],/\.meal-actions\{[^}]*grid-auto-columns:minmax\(0,1fr\)/)
})
test('dialogs and sticky actions share a background, with a separate tint for Chat history',()=>{
  const css=bundle()['style.css']
  assert.match(css,/dialog\{[^}]*--dialog-bg:var\(--sheet\)/)
  assert.match(css,/\.chat-drawer\{[^}]*--dialog-bg:var\(--drawer\)/)
  for(const selector of ['dialog','.footer','.target-feedback','dialog:has(>.nutrient-list)>.caption']){
    const rule=css.split('\n').find(line=>line.startsWith(selector+'{'))
    assert.ok(rule?.includes('background:var(--dialog-bg)'),selector)
  }
})
test('editing the same revision twice fails, searches and charts use the updated meal',async()=>{
  const {api}=fixture()
  await api('entry',entry())
  const [saved]=(await api('state?view=daily')).entries
  assert.equal(saved.offset,'+00:00')
  assert(saved.needsEstimate)
  await api('entry',{...saved,needsEstimate:false,nutrients:{kcal:210}})
  await assert.rejects(api('remove',saved),/Journal changed/)
  const [result]=(await api('log?q=oat')).entries
  assert.equal(result.nutrients.kcal,210)
  assert(!result.needsEstimate)
  assert.match((await api('state?view=trends&range=7&metric=kcal')).chart,/210/)
  assert((await api('period?from='+today()+'&to='+today())).detail)
  await api('remove',result)
  assert.equal((await api('state')).entries.length,0)
})
test('encrypted history preserves goals, settings, drafts and time zones on a new client',async()=>{
  const a=fixture()
  await a.api('goal',{note:'More beans',previous:''})
  await a.api('goals',{changes:{fiber:30},expected:{fiber:null}})
  const schedule=(await a.api('state')).reportSchedule
  await a.api('report-schedule',{...schedule,time:'10:00',zone:'UTC',previous:schedule})
  const photo=a.modelSettings()
  await a.setModel({...photo,effort:'high',previous:photo})
  const draft=await a.writeDraft('A synthetic text draft',{local:today()+'T09:10',zone:'UTC'})
  const encrypted=await seal(a.history(),await derive('Temporary passphrase for QA'))
  assert(!encrypted.includes('More beans'))
  const b=fixture((await unseal(encrypted,'Temporary passphrase for QA')).events)
  const state=await b.api('state')
  assert.equal(state.goalNote,'More beans')
  assert.equal(state.goals.fiber,30)
  assert.equal(state.reportSchedule.time,'10:00')
  assert.deepEqual(b.modelSettings(),{...photo,effort:'high'})
  assert.deepEqual(b.featureModel('food'),b.modelSettings())
  assert.deepEqual(b.readDraft(),draft)
  await b.clearDraft(draft)
  assert(!b.readDraft())
  await assert.rejects(b.api('goal',{note:'Unrelated',previous:''}),/Journal changed/)
})
test('Yummary catches up without billing, archives explicit AI results and flags later edits',async()=>{
  let count=0
  const a=fixture([],input=>{
    assert(input.summary)
    assert.deepEqual(JSON.parse(input.prompt.split('\nFacts: ')[1]).dailyFoods,[{name:'QA oats',records:1}])
    assert.equal(input.effort,'medium')
    count++
    return {overview:'One logged meal.',riskAction:'Check for missing entries.',patterns:[],riskAnalysis:['Limited coverage.'],nextSteps:[]}
  })
  const from=addDays(today(),-3)
  await a.api('entry',{...entry(),local:from+'T13:00'})
  const state=await a.api('state?view=summaries&kind=daily')
  assert(state.hasSummaryArchive&&state.selected.report.kind==='daily'&&state.selected.report.from===from)
  assert.equal(count,0)
  await a.api('health-reports',{kind:'daily',from})
  const archive=await a.api('health-reports?kind=daily')
  assert.equal(archive.versions.length,2)
  assert.equal(archive.report.analysis.overview,'One logged meal. Check for missing entries.')
  assert(!archive.stale)
  await a.api('remove',(await a.api('state')).entries[0])
  assert((await a.api('health-reports?kind=daily')).stale)
  assert.equal(count,1)
})
test('multiple JPEGs, model and effort are sent without extraneous fields',()=>{
  const img='data:image/jpeg;base64,/9j/AA=='
  const data={description:'',images:Array(8).fill(img),effort:'medium',model:'gpt-6.3-astra',personal:'hidden'}
  const payload=requestBody(data)
  assert.equal(payload.input[0].content.length,9)
  assert.equal(payload.model,data.model)
  assert.equal(payload.reasoning.effort,'medium')
  assert(!JSON.stringify(payload).includes('hidden'))
  assert.throws(()=>requestBody({...data,images:Array(9).fill(img)}))
  assert.throws(()=>requestBody({...data,images:['https://example.org/']}))
  assert.throws(()=>estimate(401,null),/key/)
  assert.equal(requestBody({summary:true,prompt:'Aggregate facts'}).text.format.name,'summary')
})
test('AI estimates are drafts until the user explicitly saves',async()=>{
  const a=fixture([],({description})=>({name:description,notes:'Synthetic',amounts:{kcal:105}}))
  const form=new FormData()
  form.append('description','One fictional banana')
  const result=await a.api('photo',form)
  assert.equal(result.nutrients.kcal,105)
  assert.equal(a.history().length,0)
})

test('imported Yummary keeps original analysis ahead of catch-up versions and flags actual meal edits',async()=>{
  const {reportEvents}=await import('../scripts/archive-events.mjs')
  const date=addDays(today(),-4)
  const row={...entry(),local:date+'T08:40:00',offset:'+00:00',zone:'UTC'}
  const a=fixture()
  await a.api('entry',row)
  await a.api('state')
  const path='health-reports?kind=daily&from='+date
  const {stamp,...base}=(await a.api(path)).report
  const report={...base,generatedAt:date+'T22:15:00.000Z',analysis:{overview:'Fictional.',patterns:[],nextSteps:[],riskAnalysis:[],brief:{highlights:[],patterns:[],concerns:[],actions:[]}},model:'gpt-6.2-sol',effort:'low',provider:'Fixture'}
  const packets=[{report,stale:false}]
  const events=await reportEvents([row],packets)
  const merged=combine(a.history(),events)
  assert.deepEqual(combine(merged,await reportEvents([row],packets)),merged)
  const client=fixture(merged)
  const latest=await client.api(path)
  assert.equal(latest.stale,false)
  assert.equal(latest.canRefresh,true)
  assert(!client.automatic().reports.some(r=>r.kind==='daily'&&r.from===date))
  assert.equal(latest.report.generatedAt,report.generatedAt)
  assert.deepEqual(latest.versionKinds,['AI','Local'])
  assert.equal((await client.api(path+'&version=1')).report.stamp,stamp)
  assert.equal((await client.api('state?view=summaries&kind=daily')).selected.report.analysis.overview,'Fictional.')
  const active=(await client.api('state')).entries[0]
  await client.api('entry',{...active,notes:'Edited later'})
  assert((await client.api(path)).stale)
  const stale=await reportEvents([row],[{report,stale:true}])
  assert((await fixture(combine(a.history(),stale)).api(path)).stale)
  await assert.rejects(reportEvents([],packets))
  assert.equal(events.length,1)
  assert.equal(events[0].value.kind,'report')
})
