import test from 'node:test'
import assert from 'node:assert/strict'
import {journal} from '../src/journal.mjs'
import {combine} from '../src/core.mjs'
import {addDays,today} from '../src/web/ui.mjs'
import {mealReferences} from '../src/meal-references.mjs'
import {readableJournal} from '../src/exports.mjs'
import {recordedNutrient} from '../src/web/nutrient-progress.mjs'
import {trendData} from '../src/web/charts.mjs'
import {reviewDay} from '../src/web/daily-review.mjs'

test('repeat a favorite, then complete a pending meal across Overview, Trends and daily review',async()=>{
  const day=today(),previous=addDays(day,-1)
  let events=[]
  const {api}=journal({model:()=>null,status:()=>({}),history:()=>events,
    save:async edits=>{events=combine(events,edits)},deferReports:()=>true})
  const add=(date,food)=>api('entry',{...food,version:0,id:crypto.randomUUID(),zone:'UTC',local:date+'T12:00:00'})
  const daily=async()=> (await api('state?view=daily&day='+day)).entries
  const list=async mode=>(await api('meal-search?mode='+mode)).entries
  await add(previous,{source:'text',name:'Oats',notes:'One bowl',nutrients:{kcal:210,fiber:4,fat:0}})
  const [source]=await list('recent')
  const before=readableJournal(events,'json')
  await api('meal-favorite',{id:source.id,version:source.version,favorite:true})
  const [star]=await list('favorites')
  assert.equal(readableJournal(events,'json'),before)
  assert.deepEqual(mealReferences([star]),mealReferences([source]))
  const copy=await api('meal-repeat',{id:star.id,version:star.version})
  assert.deepEqual(await daily(),[])
  await add(day,copy)
  await add(day,copy)
  assert.equal((await list('frequent'))[0].days,2)
  await add(day,{source:'manual',name:'Milk',notes:'',needsEstimate:true,nutrients:{}})
  const rows=await daily()
  assert.equal(rows.length,3)
  assert.equal(recordedNutrient(rows,'kcal').value,420)
  assert.equal(recordedNutrient(rows,'kcal').partial,true)
  assert.equal(recordedNutrient(rows,'fat').value,0)
  assert.equal(recordedNutrient(rows,'sodium').value,null)
  assert.equal(trendData(rows,day,7,'fiber').known[0].complete,false)
  assert.equal(reviewDay(rows,{}).complete.includes('fiber'),false)
  await api('entry',{...rows.find(e=>e.needsEstimate),needsEstimate:false,nutrients:{kcal:90,fiber:0}})
  const edited=await daily()
  assert.equal(recordedNutrient(edited,'kcal').value,510)
  assert.equal(recordedNutrient(edited,'kcal').partial,false)
  assert.equal(trendData(edited,day,7,'fiber').known[0].complete,true)
  assert.equal(reviewDay(edited,{}).values.fiber,8)
  assert.ok(reviewDay(edited,{}).complete.includes('fiber'))
  assert.equal((await list('favorites'))[0].nutrients.kcal,210)
})
