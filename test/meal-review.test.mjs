import test from 'node:test'
import assert from 'node:assert/strict'
import {guidanceView,scalePortion} from '../src/web/meal-guidance.mjs'
import {photoGroups,withAnswer} from '../src/web/meal-estimate.mjs'
import {journal,view} from '../src/journal.mjs'
import {combine} from '../src/core.mjs'

const meal={name:'Oats',notes:'Fictional serving',nutrients:{kcal:400,protein:10.2,sodium:0,calcium:180},followUp:{fixed:['calcium']}}
const questions=[{question:'Which milk?',choices:['Soy','Oat'],photo:'Show the label.'},
  {question:'Added sugar?',choices:['Yes','No'],photo:''}]
const pick=(answer,choice)=>({dataset:{answer,choice}})

test('portion changes stay local, preserve protected values and keep the original time and one meal',async()=>{
  let events=[]
  const store=journal({model:()=>null,history:()=>events,save:changes=>{events=combine(events,changes)},analyze:assert.fail})
  const draft={...structuredClone(meal),id:crypto.randomUUID(),version:0,source:'photo',zone:'UTC',local:'2026-11-01T01:15'}
  await store.api('entry',draft)
  const [saved]=view(events).entries
  for(const percent of [25,50,75,150,200]){
    const scaled=scalePortion(saved,percent)
    assert.deepEqual(scaled.nutrients,{kcal:4*percent,protein:Number((10.2*percent/100).toFixed(2)),sodium:0,calcium:180})
    assert.equal(scaled.followUp.turns.length,1)
    assert.equal(scaled.followUp.turns[0].photos,0)
    assert.equal(scaled.followUp.turns[0].change.includes('No AI request'),true)
    assert.deepEqual(saved.nutrients,meal.nutrients)
    assert.equal(events.length,1)
  }
  const next=scalePortion(saved,50)
  await store.api('entry',{...saved,...next})
  const {entries}=view(events)
  assert.equal(entries.length,1)
  assert.equal(entries[0].local,saved.local)
  assert.equal(entries[0].nutrients.kcal,200)
  assert.equal(Object.hasOwn(entries[0].nutrients,'fat'),false)
  assert.equal(entries[0].followUp.turns.length,1)
})

test('local portion changes reject invalid, overflow and entirely manual values',()=>{
  for(const n of [-1,0,100,NaN,Infinity,'50'])assert.throws(()=>scalePortion(meal,n))
  assert.throws(()=>scalePortion({...meal,nutrients:{kcal:6000000}},200))
  assert.throws(()=>scalePortion({...meal,nutrients:{calcium:200}},50))
  assert.throws(()=>scalePortion({...meal,nutrients:{kcal:0}},50))
  const long={...meal,notes:'x'.repeat(4000)}
  assert.equal(scalePortion(long,75).notes,long.notes)
})

test('quick replies combine two answers, replace a preset and preserve typed details',()=>{
  const first=withAnswer('One bowl',questions,pick(0,1))
  const both=withAnswer(first,questions,pick(1,1))
  assert.equal(withAnswer(both,questions,pick(0,0)),'One bowl\nWhich milk? Soy\nAdded sugar? No')
  assert.equal(withAnswer('Which milk? Soy with vanilla',questions,pick(0,1)),'Which milk? Soy with vanilla\nWhich milk? Oat')
})

test('suggestions are escaped, optional and never submit the form',()=>{
  const review=guidanceView({...meal,assumptions:['<svg>'],questions:[{question:'<b>',choices:['<img>'],photo:'<script>'}]})
  assert.doesNotMatch(review,/<svg>|<img>|<script>|<b>\s*<\/b>/)
  assert.match(review,/&#60;b&#62;/)
  assert.match(review,/data-correct="0"/)
  assert.doesNotMatch(review,/<button (?!type="button"|class="link" type="button")/)
  assert.doesNotMatch(guidanceView(meal),/Improve estimate|Skip/)
})

test('after photos stay separate from reusable photos regardless of selection order',()=>{
  const a={},b={},c={},d={}
  const after=new WeakSet([a,c])
  const groups=photoGroups([a,b,c,d],after)
  assert.deepEqual([...groups.before,...groups.after],[b,d,a,c])
  assert.equal(groups.before[0],b)
  assert.equal(groups.after[0],a)
  assert.equal(groups.after[1],c)
  assert.equal(photoGroups([a,c],after).before.length,0)
})
