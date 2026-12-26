import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {combine,derive,openJournalFile,seal} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'

function fixture(events=[],options={}){
  const history=()=>events
  return {...journal({history,save:changes=>{events=combine(events,changes)},model:()=>null,...options}),history}
}

test('meal guidance defaults to Balanced and saves offline without a provider or a new journal kind',async()=>{
  const app=fixture([],{connectedModels:()=>({})})
  assert.deepEqual(await app.api('meal-mode'),{mode:'balanced'})
  const before=app.scheduleNow(),defaults=app.modelSettings()
  await app.api('meal-mode',{mode:'detailed',previous:'balanced'})
  assert.equal(app.history()[0].value.kind,'photo')
  assert.deepEqual(app.scheduleNow(),before)
  assert.deepEqual(app.modelSettings(),defaults)
  const keys=await derive('Fictional mode test')
  const restored=fixture((await openJournalFile(await seal(app.history(),keys),keys)).events)
  assert.equal(restored.mealMode(),'detailed')
  const previous=restored.modelSettings()
  await restored.setModel({...previous,effort:'high',previous})
  assert.equal(restored.mealMode(),'detailed')
  await restored.api('meal-mode',{mode:'quick',previous:'detailed'})
  assert.deepEqual(restored.modelSettings(),{...previous,effort:'high'})
})

test('stale, invalid and failed guidance edits leave the saved choice intact',async()=>{
  const app=fixture()
  await app.api('meal-mode',{mode:'quick',previous:'balanced'})
  await assert.rejects(app.api('meal-mode',{mode:'detailed',previous:'balanced'}),{status:409})
  for(const mode of [undefined,null,['quick'],'constructor','sometimes']){
    await assert.rejects(app.api('meal-mode',{mode,previous:'quick'}),/guidance/)
  }
  await app.api('meal-mode',{mode:'quick',previous:'quick'})
  assert.equal(app.history().length,1)
  const failed=fixture(app.history(),{save:()=>{throw Error('Disk full')}})
  await assert.rejects(failed.api('meal-mode',{mode:'balanced',previous:'quick'}),/Disk full/)
  assert.equal(failed.mealMode(),'quick')
})

test('meal guidance and before/after counts reach the estimator, never target suggestions',async t=>{
  const questions=[{question:'What kind of milk?',choices:['Oat','Soy'],photo:''}]
  const assumptions=['One bowl']
  const calls=[]
  const app=fixture([],{analyze:input=>{
    calls.push(input)
    return input.images?.length?{amounts:{kcal:250},name:'Oats',notes:'Test',assumptions,questions}:
      {mode:'clarify',change:'What food is this?'}
  }})
  const form=new FormData()
  form.set('description','Test bowl')
  const result=await app.api('photo',form)
  assert.equal(result.mode,'clarify')
  assert.equal(result.change,'What food is this?')
  assert.equal(calls[0].guidanceMode,'balanced')
  assert.equal(calls[0].afterPhotos,0)
  assert.equal(app.history().length,0)
  await app.api('meal-mode',{mode:'detailed',previous:'balanced'})
  globalThis.FileReader=class{
    readAsDataURL(file){this.result=file.name;this.onload()}
  }
  t.after(()=>{delete globalThis.FileReader})
  for(const name of ['before.jpg','after.jpg'])form.append('photos',new Blob(),name)
  form.set('afterPhotos','1')
  const estimate=await app.api('photo',form)
  assert.deepEqual(estimate.assumptions,assumptions)
  assert.deepEqual(estimate.questions,questions)
  assert.equal(estimate.nutrients.kcal,250)
  assert.equal(calls[1].guidanceMode,'detailed')
  assert.equal(calls[1].afterPhotos,1)
  assert.deepEqual(calls[1].images,['before.jpg','after.jpg'])
  await app.api('suggest-targets',{settings:app.modelSettings(),goal:'Fictional goal'})
  assert.deepEqual(calls[2],{targets:true,targetRanges:true,goal:'Fictional goal',...app.modelSettings()})
  assert.equal(app.history().length,1)
})

test('both entry routes expose all three options with a label and help text in AI settings',()=>{
  const files=bundle()
  for(const route of ['index.html','vip/index.html']){
    const panel=files[route].match(/<section id="guidanceSettings".*?<\/section>/s)[0]
    assert.match(panel,/<label for="mealMode">Meal guidance<\/label>/)
    const select=panel.match(/<select id="mealMode" aria-describedby="mealModeHint">(.*?)<\/select>/s)[1]
    assert.deepEqual([...select.matchAll(/value="(\w+)"/g)].map(m=>m[1]),['quick','balanced','detailed'])
    assert.match(select,/value="balanced" selected/)
    assert.match(panel,/id="mealModeHint"/)
  }
})
