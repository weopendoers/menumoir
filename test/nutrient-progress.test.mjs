import assert from 'node:assert/strict'
import test from 'node:test'
import {foodLogDay} from '../src/web/food-log-day.mjs'
import {highlights,nutrientList} from '../src/web/overview.mjs'
import {nutrientProgress} from '../src/web/nutrient-progress.mjs'
import {mealRows} from '../src/web/ui.mjs'
import {mealDetails} from '../src/web/meal-picker.mjs'
import {changeView} from '../src/web/meal-review.mjs'

const meal=(nutrients,overrides={})=>({
  id:'fixture',local:'2026-10-05T08:15:00',zone:'UTC',offset:'+00:00',
  name:'Oats',notes:'',source:'manual',nutrients,...overrides,
})
const progress=(key,amount,target)=>nutrientProgress([meal({[key]:amount})],key,{[key]:target})

test('amounts, references, customized limits, ranges and flexible values keep their meaning',()=>{
  for(const [key,value,target,caption,difference] of [
    ['protein',30,60,'Your target 60 g','30 g to target'],
    ['protein',30,undefined,'Reference 50 g','20 g below reference'],
    ['sodium',2000,undefined,'Reference limit ≤ 2,300 mg','300 mg below limit'],
    ['cholesterol',450,400,'Your limit ≤ 400 mg','50 mg over limit'],
    ['sodium',2300,2300,'Your limit ≤ 2,300 mg','At limit'],
    ['solubleFiber',2,[5,10],'Your range 5–10 g','3 g below range'],
    ['solubleFiber',5,[5,10],'Your range 5–10 g','Within range'],
    ['solubleFiber',10,[5,10],'Your range 5–10 g','Within range'],
    ['solubleFiber',12,[5,10],'Your range 5–10 g','2 g above range'],
    ['transFat',1,0,'Your target · aim near 0 g','1 g above target'],
    ['monoFat',2,4,'Your target 4 g','2 g below target'],
    ['water',75,undefined,'',''],
  ]){
    const result=progress(key,value,target)
    assert.equal(result.caption,caption)
    assert.equal(result.difference,difference)
  }
  assert.equal(nutrientProgress([meal({iron:0.1}),meal({iron:0.2})],'iron',{iron:0.3}).difference,'At target')
  assert.equal(progress('copper',0.001,0.002).amount,'0.001')
})

test('per-nutrient coverage and pending estimates qualify comparisons in either expandable list',()=>{
  const rows=[meal({kcal:60,sodium:2400}),meal({kcal:0,iron:0},{needsEstimate:true})]
  for(const scope of ['overview','all']){
    const html=nutrientList(rows,['kcal','sodium','iron','sugar'],scope,{kcal:100})
    assert.match(html,/Your target 100 kcal/)
    assert.match(html,/coverage">Partial</)
    assert.match(html,/Partial · Recorded in 1 of 2 meals</)
    assert.doesNotMatch(html,/pending/)
    assert.match(html,/100 mg over limit in recorded meals/)
    assert.match(html,/Recorded in 0 of 2 meals/)
    assert.match(html,/progress-value">— <small>g/)
    assert.match(html,/progress-value">0 <small>mg/)
    assert.match(html,/<span class="bar" data-partial aria-hidden="true">/)
    assert.doesNotMatch(html,/40 kcal to target|18 mg below reference|below limit|NaN|Infinity/)
    assert(html.includes('aria-controls="'+scope+'-explanation-iron"'))
    assert(html.includes('id="'+scope+'-explanation-iron"'))
  }
})

test('Food log labels daily or matching totals and counts known zero, unknown and pending meals',()=>{
  const rows=[meal({kcal:120}),meal({kcal:0}),meal({},{needsEstimate:true})]
  const day='2026-10-05'
  const all=foodLogDay(day,rows,false)
  assert.match(all,/Day total · 120 kcal/)
  assert.match(all,/Partial · Recorded in 2 of 3 meals · 1 estimate pending/)
  const matches=foodLogDay(day,rows.slice(1),true)
  assert.match(matches,/2 matching meals/)
  assert.match(matches,/Matching subtotal · 0 kcal/)
  assert.match(matches,/Partial · Recorded in 1 of 2 meals/)
  assert.doesNotMatch(matches,/Day total/)
  const unknown=foodLogDay(day,rows.slice(2),false)
  assert.match(unknown,/Day total · — kcal/)
  assert.match(unknown,/Recorded in 0 of 1 meal · 1 estimate pending/)
  const pending=foodLogDay(day,[meal({kcal:10},{needsEstimate:true})],false)
  assert.match(pending,/Day total · 10 kcal/)
  assert.match(pending,/Partial · 1 estimate pending/)
  const complete=foodLogDay(day,rows.slice(0,2),false)
  assert.doesNotMatch(complete,/Partial|pending|0 of/)
})

test('meal rows condense repeated notes and shared zones while keeping travel and offset changes visible',()=>{
  const local=meal({},{notes:'Meal description: Oats.\n\nWith <berries>.\n\nWith <berries>.'})
  const travel=meal({},{zone:'Europe/Paris',offset:'+02:00'})
  const html=mealRows([local,travel],'UTC')
  assert.equal(html.match(/>Oats</g).length,2)
  assert.equal(html.match(/With &#60;berries&#62;/g).length,1)
  assert.doesNotMatch(html,/Meal description: Oats|<small>UTC\+00:00/)
  assert.match(html,/<small>UTC\+02:00/)
  assert.match(html,/<small>Europe\/Paris/)
  const change=mealRows([travel,{...travel,offset:'+01:00'}],'Europe/Paris')
  assert.match(change,/<small>UTC\+02:00/)
  assert.match(change,/<small>UTC\+01:00/)
  assert.doesNotMatch(change,/<small>Europe\/Paris/)
  const legacy=mealRows([local,{...local,offset:undefined}],'UTC')
  assert.doesNotMatch(legacy,/<small>UTC/)
  assert.match(legacy,/title="UTC · UTC\+00:00"/)
  assert.match(mealRows([{...local,zone:''}],''),/<small>UTC\+00:00/)
})

test('meal lists and changes show a trace amount as the nutrient card does, never as zero',()=>{
  const row=meal({kcal:0.5,protein:0.004,fat:0},{name:'Trace'})
  const html=mealRows([row],'UTC')
  assert.match(html,/Protein 0\.004 g/)
  assert.match(html,/Fat 0 g/)
  assert.match(html,/0\.5 <small>kcal/)
  assert.match(mealDetails(row),/0\.004 g/)
  assert.match(changeView({protein:0.008},{protein:0.004}),/0\.008 → 0\.004 g[\s\S]*-0\.004/)
})

test('exact half percentages all round up',()=>{
  for(const [value,shown] of [[570,29],[1470,74],[530,27],[1670,84],[565,28],[0,0],[2000,100]])
    assert.match(highlights([meal({kcal:value})],{kcal:2000},{primary:'kcal',secondary:[]}),new RegExp('<b>'+shown+'%</b>'),String(value))
})

test('a limit has a bar, and only passing it is marked with a sign as well as a color',()=>{
  const layout={primary:'sodium',secondary:['protein'],additional:[]}
  for(const view of [rows=>highlights(rows,{sodium:1500,protein:[90,120]},layout),
    rows=>nutrientList(rows,['sodium','protein'],'overview',{sodium:1500,protein:[90,120]})]){
    const fine=view([meal({sodium:1200,protein:100})])
    assert.match(fine,/width:80%/)
    assert.doesNotMatch(fine,/over-limit|--high|CircleAlert|--metric-2\)"><\/i>/)
    const over=view([meal({sodium:2630,protein:100})])
    assert.match(over,/over-limit"><svg[^>]*><use href="\/icons\.svg#CircleAlert"\/><\/svg>1,130 mg over limit</)
    assert.equal(over.match(/background-color:var\(--high\)/g).length,1)
    assert.match(view([meal({sodium:1600}),meal({})]),/over-limit/)
    assert.doesNotMatch(view([meal({sodium:1500,protein:150})]),/over-limit|--high/)
  }
  assert(nutrientProgress([meal({caffeine:5})],'caffeine',{caffeine:0}).over)
})
