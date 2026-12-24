import test from 'node:test'
import assert from 'node:assert/strict'
import {charts,periodDetail} from '../src/web/charts.mjs'
import {reportContent,yummaryView} from '../src/web/health-summaries.mjs'
import {buildHealthReports} from '../src/web/reports.mjs'

const meal=(day,nutrients,needsEstimate=false)=>({local:'2026-12-'+day+'T10:00',name:'Example oats',notes:'',nutrients,needsEstimate})
const entries=[meal(12,{fiber:14}),meal(14,{fiber:0,kcal:301.6}),meal(15,{fiber:12,kcal:22.8}),
  meal(16,{fiber:12,kcal:251.25}),meal(16,{}),meal(17,{fiber:9,kcal:725.8},true),meal(18,{fiber:6,kcal:0}),meal(19,{})]
const end='2026-12-20'
const reports=buildHealthReports({entries,goals:{fiber:25},goalNote:''},
  new Date('2026-12-21T08:00Z'),'2026-12-21T08:00','06:00')
const week=reports['weekly/2026-12-14']

test('Trends states the basis of mixed headlines and compares only the latest complete dates in the window',()=>{
  const chart=charts(entries,end,7,'kcal')
  assert.match(chart,/Daily average<b>260 <small>kcal<\/small><\/b><small>Includes partial totals/)
  assert.match(chart,/Daily high<b>726 <small>kcal<\/small><\/b><small>Partial total/)
  assert.match(chart,/Latest complete days · 23 kcal on 12\/15 → 0 kcal on 12\/18/)
  assert.match(chart,/5 days with values\. Logged days · 3 complete · 2 partial · 1 unknown/)
  assert.match(chart,/data-day="2026-12-19" aria-label="Review incomplete entries on December 19, 2026 for Calories"/)
  assert.match(chart,/aria-label="2026-12-17 · 726 kcal · includes partial totals"/)
  assert.match(chart,/aria-label="2026-12-19 · Unknown · no recorded calories"/)
  assert.match(chart,/aria-label="2026-12-20 · No data · no meals logged"/)
  assert.doesNotMatch(chart,/725\.8|301\.6|251\.25|22\.8/)
  const detail=periodDetail(entries,'2026-12-16',end,'kcal')
  assert.match(detail,/251 <small>kcal · Partial/)
  assert.match(detail,/0 <small>kcal/)
  assert.match(detail,/Unknown<\/span>/)
})

test('a missing nutrient and a known zero give different readings, including on a pending meal',()=>{
  const chart=rows=>charts(rows,end,7,'fiber')
  const unknown=chart([meal(18,{})])
  assert.match(unknown,/Daily average<b>Unknown /)
  assert.match(unknown,/0 days with values\. Logged days · 0 complete · 0 partial · 1 unknown/)
  const zero=chart([meal(18,{fiber:0},true)])
  assert.match(zero,/Daily average<b>0 <small>g<\/small><\/b><small>Includes partial totals/)
  assert.match(zero,/1 day with values\. Logged days · 0 complete · 1 partial · 0 unknown/)
  assert.doesNotMatch(zero,/Latest complete days/)
  assert.match(chart([meal(18,{fiber:0.001})]),/aria-label="2026-12-18 · &#60;0.01 g"/)
  assert.match(charts([meal(18,{kcal:0.1})],end,7,'kcal'),/aria-label="2026-12-18 · &#60;1 kcal"/)
})

test('a saved weekly shortfall, its next step and comparable daily averages precede timing and generation details',()=>{
  const before=structuredClone(week)
  const html=reportContent(week)
  assert.match(html,/1 meal still needs an estimate/)
  assert.match(html,/Fiber<\/strong> below the custom target of 25 g on 3 of 3 days with complete values/)
  assert.match(html,/Use labels to verify the recorded fiber amounts/)
  assert.match(html,/Change in daily averages[\s\S]*Fiber<\/strong> · 14 → 6 g/)
  assert.match(html,/Previous week · 1 day complete. This week · 3 days complete/)
  assert.match(html,/Fiber · 7.8 g · Includes partial totals\s*<small>3 complete · 2 partial · 1 unknown/)
  for(const text of ['Suggestions','Change in daily averages','1 meal still needs an estimate']){
    assert(html.indexOf(text)<html.indexOf('Eating pattern'))
    assert(html.indexOf(text)<html.indexOf('Daily targets at generation'))
  }
  assert.deepEqual(week,before)
  const daily=reportContent(reports['daily/2026-12-17'])
  assert.match(daily,/Calories · 726 kcal · Partial total/)
  assert.doesNotMatch(daily,/725\.8|Change in daily averages|below the reference/)
})

test('browsing saved nutrition summaries separates food-profile metadata and retains archived AI text',()=>{
  const analysis={overview:'Saved observation.',nextSteps:['Compare labels.'],patterns:[],riskAnalysis:['Check coverage.']}
  const selection={kind:'weekly',report:{...week,analysis},profile:{foods:[],meals:7,loggedDays:6}}
  const html=yummaryView(selection)
  assert.match(html,/Nutrition Summary[\s\S]*Food Profile[\s\S]*Saved observation/)
  assert.match(html,/Compare labels\.[\s\S]*Daily targets at generation[\s\S]*Generated/)
  assert.match(html,/Compare with previous week/)
  assert.doesNotMatch(html,/<dt>AI foods<\/dt>/)
})

test('a targeted nutrient can be unknown in a saved report alongside an explicit zero',()=>{
  const zero=reports['daily/2026-12-14']
  const html=reportContent({...zero,targetSnapshot:{...zero.targetSnapshot,protein:50}})
  assert.match(html,/Fiber · 0 g\s*<small>1 complete · 0 partial · 0 unknown/)
  assert.match(html,/Protein · Unknown\s*<small>0 complete · 0 partial · 1 unknown/)
  const missing=reportContent(reports['daily/2026-12-19'])
  assert.match(missing,/Nutrient amounts are unknown for the logged meals/)
  assert.doesNotMatch(missing,/Nutrients to review/)
})

test('archived AI changes stay readable if the breakdown has no comparable averages',()=>{
  const analysis={overview:'Saved observation.',nextSteps:[],patterns:[],changes:['Saved wording <example>.']}
  const html=reportContent({...week,coverage:[],analysis})
  assert.match(html,/Compare with previous week[\s\S]*Saved wording &#60;example&#62;\.[\s\S]*No comparable averages from complete days/)
  assert.doesNotMatch(html,/Change in daily averages/)
})
