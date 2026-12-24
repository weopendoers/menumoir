import test from 'node:test'
import assert from 'node:assert/strict'
import {charts} from '../src/web/charts.mjs'
import {sampleJournal} from '../src/sample-journal.mjs'
import {nutrients} from '../src/web/nutrients.mjs'

const day='2026-12-24'
const row=(nutrients,date=day)=>({local:date+'T08:00:00',name:'Oats',nutrients})
const lines=html=>[...html.matchAll(/class="guide-line (\w+)" aria-hidden="true" style="bottom:([\d.]+)%"/g)]
  .map(([,tone,height])=>[tone,Number(height)])

test('Trends reads the current target even for past dates and restores the reference when cleared',async()=>{
  const {api}=sampleJournal(day)
  const chart=async()=>(await api('state?view=trends&day=2026-12-01&metric=fiber')).chart
  const before=await chart()
  assert.match(before,/Daily reference[\s\S]*At least 28 g/)
  await api('goals',{expected:{fiber:null},changes:{fiber:31}})
  const saved=await chart()
  assert.match(saved,/Current target[\s\S]*At least 31 g/)
  assert.doesNotMatch(saved,/At least 28 g/)
  await api('goals',{expected:{fiber:31},changes:{fiber:null}})
  assert.equal(await chart(),before)
})

test('each nutrient uses its own reference and unit, never a meal count or time target',()=>{
  for(const [key,{reference,unit,limit}] of Object.entries(nutrients)){
    const [intake,timing]=charts([],day,7,key).split('Meal timing')
    assert.match(intake,/No data for this metric/)
    assert.equal(lines(intake).length,reference==null?0:1,key)
    if(reference!=null){
      assert.ok(intake.includes(reference.toLocaleString('en-US')+' '+unit),key)
      assert.equal(lines(intake)[0][0]==='maximum',!!limit,key)
    }
    assert.doesNotMatch(timing,/guide-line|daily-guide/)
  }
  assert.doesNotMatch(charts([],day,0,'count',{count:4}),/guide-line|daily-guide/)
})

test('the scale includes high limits without changing daily highs, partial values or known zeros',()=>{
  const html=charts([row({sodium:0},'2026-12-23'),row({sodium:1200}),row({})],day,7,'sodium',{sodium:2400})
  assert.match(html,/At most 2,400 mg/)
  assert.deepEqual(lines(html),[['maximum',80]])
  assert.match(html,/Daily high<b>1,200 /)
  assert.match(html,/column partial" style="height:40%"/)
  assert.match(html,/2026-12-23 · 0 mg/)
  assert.match(html,/includes partial totals/)
  assert.match(html,/2026-12-22 · No data/)
})

test('range edges use the daily scale for every period, including multi-month history',()=>{
  const entries=[row({solubleFiber:8},'2010-03-10'),row({solubleFiber:6})]
  for(const range of [7,30,90,180,365,0]){
    const html=charts(entries,day,range,'solubleFiber',{solubleFiber:[5,10]})
    assert.match(html,/At least 5 g[\s\S]*At most 10 g/)
    assert.deepEqual(lines(html),[['minimum',50],['maximum',100]])
    assert.match(html,/height:60%/)
    if(range===0||range>90)assert.match(html,/Each bar shows the daily average/)
  }
})

test('neutral, flexible and aim-low labels preserve meaning and small amounts',()=>{
  const html=(key,value)=>charts([],day,7,key,{[key]:value})
  for(const key of ['kcal','carbs','fat','sugar','water'])assert.match(html(key,123),/neutral">Aim for 123 /)
  assert.match(html('monoFat',10),/neutral">Flexible 10 g/)
  assert.match(html('transFat',0),/Aim near 0 g/)
  assert.deepEqual(lines(html('transFat',0)),[['maximum',0]])
  assert.match(html('caffeine',0.001),/At most 0.001 mg/)
  assert.match(html('vitaminB12',2.4),/At least 2.4 mcg/)
})

test('a seven-day label clears a nearby line while its bar and accessible value stay exact',()=>{
  const html=charts([row({protein:46})],day,7,'protein')
  assert.match(html,/aria-label="2026-12-24 · 46 g"/)
  assert.match(html,/height:92%"><\/i><b style="bottom:100%">46<\/b>/)
  assert.deepEqual(lines(html),[['minimum',100]])
  const wide=charts([row({sodium:1357.69})],day,7,'sodium')
  assert.match(wide,/aria-label="2026-12-24 · 1,357.69 mg"/)
  assert.match(wide,/<span>1,357.69<\/span><span>1358<\/span>/)
})
