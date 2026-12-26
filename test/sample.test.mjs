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
  assert.deepEqual(initial.reportModels,[])
  assert.equal(initial.sync.sample,true)
  assert.deepEqual((await first.api('status')).sync,initial.sync)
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
    assert.equal(guest.read().values.goal,'Example')
  }
})

test('sample offers local drafts and schedules while rejecting every AI action',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T16:00:00Z')})
  const guest=sampleJournal()
  const time={local:day+'T12:00:00',zone:'UTC',offset:'+00:00'}
  await guest.writeDraft('Fictional sandwich',time)
  assert.equal(guest.readDraft().text,'Fictional sandwich')
  assert.equal(sampleJournal().readDraft(),undefined)
  const previous=guest.scheduleNow()
  const schedule={...previous,previous,time:'09:00'}
  await guest.api('report-schedule',{...schedule,autoAI:false})
  assert.equal(guest.scheduleNow().time,'09:00')
  await guest.api('state')
  const {report}=await guest.api('health-reports?kind=daily')
  assert.ok(report)
  const cases=[
    ['photo',new FormData()],
    ['suggest-targets',{settings:guest.featureModel('targets')}],
    ['health-reports',{kind:'daily',from:report.from}],
    ['report-schedule',{...schedule,previous:guest.scheduleNow(),autoAI:true}]
  ]
  for(const [path,data] of cases)await assert.rejects(guest.api(path,data),/AI is off in the sample/)
  assert.equal(guest.scheduleNow().autoAI,false)
  assert.equal(guest.readDraft().text,'Fictional sandwich')
})

test('sample loads the same UI and journal without account, storage or network clients',async()=>{
  const files=bundle('123-example.apps.googleusercontent.com')
  const html=files['demo.html']
  assert.match(html,/src="\.\/sample-assets\/sample\.js\?build=[a-f0-9]{20}"/)
  assert.match(html,/href="\.\/sample-assets\/style\.css\?build=[a-f0-9]{20}"/)
  assert.match(html,/href="data:image\/svg\+xml;base64,/)
  assert.match(html,/href="\.\/demo">Reload sample/)
  assert.doesNotMatch(html,/id="login"|src="\.\/app\.mjs"|BUILD_ID/)
  assert.doesNotMatch(html,/check for updates|Menumoir 1\.1/)
  assert.doesNotMatch(html,/sample-bar|Edits reset on reload|Exit sample/)
  assert.match(html,/img-src 'self' blob: data:; connect-src 'none'/)
  assert.match(html,/form-action 'none'/)
  const categories=page=>page.match(/<section [^>]+data-category=[^>]+>/g)
  assert.deepEqual(categories(html),categories(files['index.html']))
  assert.match(html,/id="installContent"/)
  assert.match(html,/type="password" disabled id="apiKey"/)
  for(const [field] of html.matchAll(/<input [^>]*type="(?:password|file)"[^>]*>/g))assert.match(field,/ disabled/)
  const dependencies=new Set()
  function visit(path){
    if(dependencies.has(path))return
    dependencies.add(path)
    const code=files[path]
    assert.doesNotMatch(code,/\b(?:localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|serviceWorker)\b/,path)
    assert.doesNotMatch(code,/\bsrc="[^"#]+\.(?:mjs|svg|png)"/,path)
    for(const [,dep] of code.matchAll(/(?:from |import\()['"]([^'"]+)['"]/g)){
      const url=new URL(dep,'https://example.org/'+path)
      assert.equal(url.origin,'https://example.org')
      assert.match(url.pathname,/^\/sample-assets\/.*\.js$/)
      visit(url.pathname.slice(1))
    }
  }
  visit('sample-assets/sample.js')
  for(const key of ['web/app','journal','chat-view','settings','web/meal-estimate'])assert(dependencies.has('sample-assets/'+key+'.js'))
  for(const key of ['app','drive','chat','chat-history','chat-stream','photo-cache','client','openai','gemini'])assert(!dependencies.has('sample-assets/'+key+'.js'))
  assert.match(files['sample-assets/web/app.js'],/src="data:image\/svg\+xml;base64,/)
  assert.match(files['sample-assets/web/overview.js'],/src="data:image\/svg\+xml;base64,/)
  assert.equal(files['sample-assets/style.css'],files['style.css'])

  // A pre-demo installation still controls /demo and its same-origin requests.
  const older=bundle('',files=>{
    for(const name of Object.keys(files))if(name==='demo.html'||name.startsWith('sample'))delete files[name]
    files['style.css']+='\n/* Pinned stylesheet from a previous release. */'
  })
  const installed=installation(older)
  await installed.cycle()
  installed.release(files)
  assert.equal((await installed.serve('sample.mjs',{mode:'cors'})).status,503)
  assert.equal(await (await installed.serve('style.css?build=latest',{mode:'cors'})).text(),older['style.css'])
  assert.equal(await installed.serve('demo'),undefined)
  const offlineResources=JSON.parse(files['release.txt']).resources
  for(const key of ['sample-assets/style.css',...dependencies]){
    assert.equal(await installed.serve(key,{mode:'cors'}),undefined)
    assert(!Object.hasOwn(offlineResources,key))
  }
})

test('sample meals use the visitor’s own clock through clock changes',()=>{
  const meals=(date,zone)=>sampleJournal(date,zone).read().entries
  const spring=meals('2026-03-10','America/Los_Angeles')
  assert(spring.every(meal=>meal.zone==='America/Los_Angeles'))
  const offset=date=>[...new Set(spring.filter(meal=>meal.local.startsWith(date)).map(meal=>meal.offset))]
  assert.deepEqual(offset('2026-03-07'),['-08:00'])
  assert.deepEqual(offset('2026-03-08'),['-07:00'])
  const autumn=meals('2026-11-02','Europe/Paris')
  assert.deepEqual([...new Set(autumn.map(meal=>meal.offset))].sort(),['+01:00','+02:00'])
  assert(meals('2026-06-01','Asia/Kolkata').every(meal=>meal.offset==='+05:30'))
  // The menu and its local times do not depend on the place.
  const plan=list=>list.map(({name,local,nutrients})=>[name,local,nutrients])
  assert.deepEqual(plan(spring),plan(meals('2026-03-10','Asia/Tokyo')))
  // Samoa skipped December 30, 2011. The sample still opens.
  assert(meals('2012-01-02','Pacific/Apia').some(meal=>meal.zone==='UTC'))
})
