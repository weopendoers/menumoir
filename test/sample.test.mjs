import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {sampleJournal} from '../src/sample-journal.mjs'
import {total} from '../src/web/ui.mjs'
import {installation} from './update-worker.mjs'

const day='2026-03-09'
const daily='state?view=daily&day='+day
const totals=rows=>['kcal','protein','fiber'].map(key=>total(rows,key))

test('a new guest gets the same 90 days and edits stay inside one journal',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T16:00:00Z')})
  const first=sampleJournal(day),second=sampleJournal(day)
  const initial=await first.api(daily)
  assert.deepEqual(totals(initial.entries),[1470,66,34])
  assert.equal(initial.owner,false)
  assert.deepEqual(initial.reportModels,[])
  assert.equal(initial.sync.sample,true)
  assert.equal(initial.archiveWarning,'')
  const history=(await first.api('state')).entries
  assert.equal(new Set(history.map(row=>row.local.slice(0,10))).size,90)
  assert.equal(history.find(e=>e.name==='Eggs and toast').nutrients.vitaminC,0)
  assert.equal(history[0].nutrients.caffeine,undefined)
  assert.ok((await first.api('state?view=summaries&kind=daily')).selected.report)
  assert.ok((await first.api('state?view=trends&day='+day)).chart)
  for(const guest of [first,sampleJournal(day)]){
    assert.deepEqual((await guest.api(daily)).entries,initial.entries)
    const [snack]=(await guest.api('meal-search?q=Apple+and+peanut+butter')).entries
    const id=crypto.randomUUID()
    await guest.api('entry',{...snack,local:day+'T15:20:00',id,version:0})
    const updated=await guest.api(daily)
    assert.deepEqual(totals(updated.entries),[1660,70,39])
    assert.deepEqual((await second.api(daily)).entries,initial.entries)
    const added=updated.entries.find(row=>row.id===id)
    await guest.api('entry',{...added,nutrients:{kcal:100}})
    assert.equal(total((await guest.api(daily)).entries,'kcal'),1570)
    await assert.rejects(guest.api('remove',added),/changed/)
    await guest.api('remove',(await guest.api(daily)).entries.find(row=>row.id===id))
    assert.deepEqual((await guest.api(daily)).entries,initial.entries)
    await guest.api('goal',{previous:initial.goalNote,note:'Example'})
    assert.equal((await second.api(daily)).goalNote,initial.goalNote)
    await assert.rejects(guest.api('suggest-targets',{settings:guest.featureModel('targets')}),/connected model/)
  }
})

test('sample loads the same UI and journal without account, storage or network clients',async()=>{
  const files=bundle('123-example.apps.googleusercontent.com')
  const html=files['demo.html']
  assert.match(html,/connect-src 'none'/)
  assert.match(html,/src="\.\/sample\.mjs"/)
  assert.doesNotMatch(html,/id="login"|src="\.\/app\.mjs"|BUILD_ID/)
  assert.doesNotMatch(html,/sample-bar|Edits reset on reload|Exit sample/)
  assert.match(files['sample.mjs'],/import \{mountSample\} from '\.\/web\/app\.mjs'/)
  assert.match(files['web/app.mjs'],/export function mountSample\(store\)/)
  const dependencies=new Set()
  function visit(path){
    if(dependencies.has(path))return
    dependencies.add(path)
    const code=files[path]
    assert.doesNotMatch(code,/\b(?:localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|serviceWorker)\b/,path)
    for(const [,dep] of code.matchAll(/(?:from |import\()['"]([^'"]+)['"]/g)){
      visit(new URL(dep,'https://example.org/'+path).pathname.slice(1))
    }
  }
  visit('sample.mjs')
  for(const key of ['web/app.mjs','journal.mjs'])assert(dependencies.has(key))
  for(const key of ['app.mjs','drive.mjs','chat.mjs','client.mjs','openai.mjs','gemini.mjs'])assert(!dependencies.has(key))
  const installed=installation(files)
  await installed.cycle()
  assert.equal(await installed.serve('demo'),undefined)
  for(const key of dependencies)assert.equal(await (await installed.serve(key)).text(),files[key])
})
