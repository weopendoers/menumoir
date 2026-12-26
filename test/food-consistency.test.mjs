import test from 'node:test'
import assert from 'node:assert/strict'
import {journal} from '../src/journal.mjs'
import {combine} from '../src/core.mjs'
import {today,addDays,row} from '../src/web/ui.mjs'
import {reviewDay} from '../src/web/daily-review.mjs'
import {trendData} from '../src/web/charts.mjs'
import {yummaryView} from '../src/web/health-summaries.mjs'
import {sharedJournal} from '../src/chat-context.mjs'

const day=addDays(today(),-4)
const time={local:day+'T10:00:00',zone:'UTC'}
const meal={...time,id:crypto.randomUUID(),version:0,source:'manual',name:'Oats',notes:'',needsEstimate:true,nutrients:{fiber:0,sodium:3000}}
function device(seed=[]){
  let events=seed
  const store=journal({model:()=>null,status:()=>({}),history:()=>events,save:async rows=>{events=combine(events,rows)}})
  return {...store,events:()=>events,merge:other=>{events=combine(events,other.events())}}
}
test('a stale editor cannot replace, clear or consume a newer draft',async()=>{
  const a=device()
  const draft=await a.writeDraft('oats',time)
  const b=device(a.events())
  await b.writeDraft('oats and milk',time,draft)
  a.merge(b)
  await assert.rejects(a.clearDraft(draft),{status:409})
  await assert.rejects(a.writeDraft('old edit',time,draft),{status:409})
  await assert.rejects(a.api('entry',{...meal,draft}),{status:409})
  assert.equal(a.readDraft().text,'oats and milk')
  assert.equal((await a.api('log')).entries.length,0)
})
test('a second text can be saved as a pending meal while the first draft stays',async()=>{
  const a=device()
  await a.writeDraft('pizza',time)
  await assert.rejects(a.writeDraft('soup',time,null),{status:409})
  await a.api('entry',{...meal,name:'soup',draft:null})
  assert.equal(a.readDraft().text,'pizza')
  const [soup]=(await a.api('log')).entries
  assert.match(row(soup),/Needs estimate/)
  assert.doesNotMatch(row(soup),/Manual entry/)
  assert.match(row({...soup,needsEstimate:false}),/Manual entry/)
})
test('a resumed estimate edits its original meal and clears only the matching draft in one save',async()=>{
  const a=device()
  await a.api('entry',meal)
  const original=(await a.api('log')).entries[0]
  const draft=await a.writeDraft('new estimate',original,null,original)
  const b=device(a.events())
  const saved=await b.api('draft-entry',b.readDraft())
  assert.equal(saved.id,original.id)
  assert.equal(saved.version,original.version)
  await b.api('entry',{...saved,draft,needsEstimate:false})
  assert.equal(b.readDraft(),undefined)
  assert.equal((await b.api('log')).entries.length,1)
  await a.api('entry',{...original,notes:'changed'})
  await assert.rejects(a.api('draft-entry',draft),{status:409})
})
test('pending values remain known lower bounds across reviews, charts, summaries and chat',async t=>{
  const review=reviewDay([meal],{})
  assert.equal(review.values.fiber,0)
  assert(!review.complete.includes('fiber'))
  assert.deepEqual(review.flags.map(f=>[f.key,f.partial]),[['sodium',true]])
  assert.equal(trendData([meal],day,7,'fiber').known[0].complete,false)
  const {context}=sharedJournal({entries:[meal],values:{}},{period:'yesterday',detail:false},addDays(day,1))
  assert.equal(JSON.parse(context).foodLog.averageDailyRecorded.fiber.partialDays,1)
  const a=device()
  await a.api('entry',meal)
  const {selected}=await a.api('state?view=summaries&kind=daily')
  assert.equal(selected.report.from,day)
  const html=yummaryView(selected)
  assert.doesNotMatch(html,/Yesterday|below the reference/)
  assert.match(html,/Daily summary/)
  assert.match(html,/1 meal still needs an estimate/)
  assert.match(html,/Fiber · 0 g · Partial total/)
  t.mock.timers.enable({apis:['Date'],now:Date.parse(addDays(day,1)+'T12:00:00')})
  assert.match(yummaryView(selected),/Yesterday/)
  assert.deepEqual(reviewDay([{...meal,needsEstimate:false}],{}).complete.sort(),['fiber','sodium'])
})
