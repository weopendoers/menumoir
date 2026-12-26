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

test('Nutrients to review leads with calories, then own targets, and says how many more there are',()=>{
  const goals={kcal:2650,solubleFiber:[6,10],protein:90}
  const amounts={kcal:200,protein:10,fiber:2,solubleFiber:1,potassium:100,calcium:50,iron:1,magnesium:20,sodium:900}
  const rows=Array.from({length:7},(_,i)=>({local:'2026-12-'+(14+i)+'T12:00',name:'Rice',notes:'',nutrients:amounts}))
  const made=buildHealthReports({entries:rows,goals},new Date('2026-12-21T08:00Z'),'2026-12-21T08:00','06:00')
  for(const id of ['daily/2026-12-15','weekly/2026-12-14']){
    const html=reportContent(made[id])
    const review=html.slice(html.indexOf('Nutrients to review'),html.indexOf('Suggestions'))
    const [shown,more]=review.split('<details class="more-flags">')
    const names=part=>[...part.matchAll(/<strong>([^<]+)/g)].map(match=>match[1])
    assert.equal(names(shown)[0],'Calories')
    assert.deepEqual(names(shown).slice(1,3).sort(),['Protein','Soluble fiber'])
    assert.equal(names(shown).length,5)
    assert.match(more,new RegExp('Show '+names(more).length+' more<'))
    assert.equal(new Set(names(review)).size,8)
  }
  const high=buildHealthReports({entries:[{...rows[0],nutrients:{kcal:200,protein:10,sodium:4000}}],goals},
    new Date('2026-12-21T08:00Z'),'2026-12-21T08:00','06:00')['daily/2026-12-14']
  assert.match(reportContent(high),/<strong>Calories.*?<strong>Sodium.*?<strong>Protein/s)
  assert.doesNotMatch(reportContent(high),/more-flags/)
})

test('Yummary rounds averages and names food groups people recognise',()=>{
  const day=(date,protein)=>({local:date+'T12:00',name:'Rice bowl with tofu',notes:'',nutrients:{protein,iron:0.25,sodium:1234.56}})
  const rows=[day('2026-12-14',72.4),day('2026-12-14',72.4),day('2026-12-15',73.32)]
  const html=reportContent(buildHealthReports({entries:rows,goals:{}},new Date('2026-12-21T08:00Z'),'2026-12-21T08:00','06:00')['weekly/2026-12-14'])
  assert.match(html,/Protein · 109\.1 g/)
  assert.match(html,/Sodium · 1,852 mg/)
  assert.match(html,/Iron · 0\.38 mg/)
  assert.match(html,/1\.5 meals per logged day/)
  assert.match(html,/Food groups in your log: beans, lentils or tofu on 2 days\./)
})

test('Yummary keeps unknown, zero and trace amounts apart, also in comparisons',()=>{
  const day=(date,solubleFiber)=>({local:date+'T12:00',name:'Oats',notes:'',nutrients:{solubleFiber,iron:0,omega3EpaDha:0.004}})
  const made=buildHealthReports({entries:[day('2026-12-13',0.0002),day('2026-12-14',0.0004)],goals:{calcium:5,copper:0.004}},
    new Date('2026-12-21T08:00Z'),'2026-12-21T08:00','06:00')
  const html=reportContent(made['daily/2026-12-14'])
  assert.match(html,/Soluble fiber · &#60;0\.01 g/)
  assert.match(html,/Omega-3 \(EPA \+ DHA\) · &#60;0\.01 mg/)
  assert.match(html,/Iron · 0 mg/)
  assert.match(html,/Calcium · Unknown/)
  assert.match(html,/Copper · 0\.004 mg/)
  assert.equal(made['daily/2026-12-14'].coverage.find(row=>row.key==='solubleFiber').average,0.0004)
  assert.match(html,/Soluble fiber<small>g<\/small><\/th>\s*<td>&#60;0\.01/)
})
