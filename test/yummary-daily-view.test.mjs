import test from 'node:test'
import assert from 'node:assert/strict'
import {buildHealthReports} from '../src/web/reports.mjs'
import {openReports,reportContent,yummaryView} from '../src/web/health-summaries.mjs'

const entries=[
  {local:'2026-12-14T09:00',name:'<Example soup>',notes:'Private test note',nutrients:{sodium:2000,fiber:2}},
  {local:'2026-12-14T12:00',name:'Bread',notes:'',nutrients:{sodium:500,fiber:3}},
]
const reports=buildHealthReports({entries,goals:{},goalNote:'Private test goal'},
  new Date('2026-12-21T08:00Z'),'2026-12-21T08:00','06:00')
const daily=reports['daily/2026-12-14']
const analysis={overview:'Example.',patterns:[],nextSteps:[]}

test('daily Yummary keeps local flags, source amounts and tips available with or without AI',()=>{
  for(const report of [daily,{...daily,analysis}]){
    const html=yummaryView({kind:'daily',report})
    assert.equal(html.includes('<details><summary>Local nutrient review<svg'),!!report.analysis)
    assert.match(html,/2,500 mg, above the limit/)
    assert.match(html,/Top logged source · &#60;Example soup&#62; \(2,000 mg\)/)
    assert.match(html,/5 g, below the reference/)
    assert.match(html,/Check the sodium in the broth/)
    assert.doesNotMatch(html,/<Example soup>|Private test/)
  }
  const weekly={...reports['weekly/2026-12-14'],analysis:{...analysis,foodProfile:'Sample foods.'}}
  for(const html of [reportContent(weekly),yummaryView({kind:'weekly',report:weekly})]){
    assert.doesNotMatch(html,/Local nutrient review|Top logged source/)
    assert.match(html,/<h3>Overview<\/h3><p>Example\.<\/p>/)
    assert.match(html,/<h3>Food profile<\/h3>.*Sample foods\./)
  }
})

test('report disclosures use native summaries with a single decorative chevron in both views',()=>{
  const report={...daily,targetSnapshot:{fiber:25},previous:{...daily.previous,loggedDays:1,metrics:{fiber:[3,1,1]}},
    analysis:{...analysis,brief:{highlights:['Example <highlight>']}}}
  for(const html of [yummaryView({kind:'daily',report}),reportContent(report)]){
    const rows=[...html.matchAll(/<details[^>]*>\s*<summary>([^<]+)(.*?)<\/summary>/g)]
    assert.deepEqual(rows.map(row=>row[1]),['Compare with previous day','Local nutrient review',
      'Logged nutrient totals','Short version','Daily targets at generation'])
    for(const [,,marker] of rows){
      assert.match(marker,/^<svg [^>]*aria-hidden="true"><use href="\/icons.svg#ChevronDown"\/><\/svg>$/)
    }
    assert.match(html,/Example &#60;highlight&#62;/)
    assert.match(html,/<th scope="row">Fiber<small>g<\/small><\/th>/)
  }
})

test('archived flags without meal amounts work and pending days suppress shortfalls',()=>{
  const findings=daily.findings.map(flag=>({...flag,mealValue:undefined,partial:true}))
  const html=reportContent({...daily,findings,analysis,pendingMeals:1})
  assert.match(html,/2,500 mg, above the limit \(2,300 mg\)\. Partial total\./)
  assert.match(html,/Top logged source · &#60;Example soup&#62;\./)
  assert.doesNotMatch(html,/below the reference|undefined|NaN/)
})

test('Archive keeps manual generation recoverable and ignores late results after switching periods',async t=>{
  const select=()=>({label:{},closest(){return this.label},replaceChildren(...items){this.items=items}})
  const kind=select(),version=select(),action={},error={}
  const body={
    setAttribute(key,value){this[key]=value},
    querySelector(selector){
      if(selector==='.report-error')return error
      if(selector==='#revise-report'&&this.innerHTML.includes('id="revise-report"'))return action
    },
  }
  const controls={'[name=kind]':kind,'[name=month]':select(),'[name=from]':select(),'[name=version]':version,'.report-body':body}
  globalThis.document={querySelector:()=>({isConnected:true,querySelector:key=>controls[key]})}
  globalThis.Option=class {constructor(label){this.label=label}}
  t.after(()=>{delete globalThis.document;delete globalThis.Option})
  const calls=[],late=Promise.withResolvers()
  const path='health-reports?kind=daily&from='+daily.from
  let attempts=0
  const api=async(route,data)=>{
    calls.push(data??route)
    if(data){
      if(++attempts===1)throw Error('Review canceled')
      return
    }
    if(route.includes('version=1'))return late.promise
    const report=kind.value==='half-year'?{...daily,kind:'half-year',from:'2026-07-01',to:'2026-12-31'}:
      attempts===2?{...daily,analysis}:daily
    return {dates:[report.from],months:[report.from.slice(0,7)],report,canRefresh:true,
      versions:report.analysis?[report.generatedAt,daily.generatedAt]:[report.generatedAt],
      versionKinds:report.analysis?['AI','Local']:['Local'],hasAI:!!report.analysis}
  }
  openReports({api,modal(){},selected:{kind:'daily',report:daily}})
  await new Promise(setImmediate)
  assert.match(body.innerHTML,/Generate with AI/)
  assert(version.label.hidden)
  await action.onclick()
  assert.equal(error.textContent,'Review canceled')
  assert.equal(action.disabled,false)
  await action.onclick()
  const request={kind:'daily',from:daily.from}
  assert.deepEqual(calls,[path,request,request,path])
  assert.match(body.innerHTML,/Update with AI/)
  assert.equal(version.label.hidden,false)
  assert.match(version.items[1].label,/^Local · /)
  controls['[name=from]'].value=daily.from
  version.value='1'
  version.onchange()
  kind.value='half-year'
  kind.onchange()
  await new Promise(setImmediate)
  assert.deepEqual(calls.slice(-2),[path+'&version=1','health-reports?kind=half-year'])
  assert.doesNotMatch(body.innerHTML,/revise-report/)
  assert.match(body.innerHTML,/July 1 – December 31/)
  const current=body.innerHTML
  late.reject(Error('Old request failed'))
  await new Promise(setImmediate)
  assert.equal(body.innerHTML,current)
  assert.equal(body['aria-busy'],'false')
  assert.equal(body.textContent,undefined)
})
