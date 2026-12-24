import test from 'node:test'
import assert from 'node:assert/strict'
import {buildHealthReports} from '../src/web/reports.mjs'
import {reportContent,yummaryView} from '../src/web/health-summaries.mjs'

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
  assert.doesNotMatch(reportContent({...reports['weekly/2026-12-14'],analysis}),/Local nutrient review|Top logged source/)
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
