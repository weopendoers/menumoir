import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine,heads,summary} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {readableJournal} from '../src/exports.mjs'
import {activeMeals,replacement} from '../src/transfer.mjs'

const day='2026-12-20'
const oats={name:'Test oats',notes:'',local:day+'T08:00',zone:'UTC',source:'manual',amounts:{kcal:185}}
const add=()=>change([],crypto.randomUUID(),oats)
const remove=(log,row)=>change(log,row.id,null)

test('two independent double deletions do not block the journal, transfers or exports',()=>{
  const a=add(),b=add(),remaining=add()
  const log=[a,b,remaining]
  const device=()=>[...log,remove(log,a),remove(log,b)]
  const left=device(),right=device()
  for(const events of [combine(left,right),combine(right,left)]){
    const before=structuredClone(events)
    const result=summary(events,day)
    assert.deepEqual(result.conflicts,[])
    assert.equal(result.total.kcal.value,185)
    assert.equal(view(events).conflicts.size,0)
    assert.deepEqual(activeMeals(events).map(e=>e.id),[remaining.id])
    assert.deepEqual(JSON.parse(readableJournal(events,'json')).entries.map(e=>e.id),[remaining.id])
    assert.equal(readableJournal(events,'csv').match(/Test oats/g).length,1)
    assert.equal(heads(events).length,5)
    assert.deepEqual(events,before)
  }
})

test('two deletions and an edit present exactly one deletion choice and keep all parents',()=>{
  const row=add(),log=[row]
  const edit=change(log,row.id,{...oats,name:'Overnight oats'})
  const events=combine([...log,remove(log,row),edit],[...log,remove(log,row)])
  const result=summary(events,day)
  assert.equal(result.meals.length,0)
  assert.deepEqual(result.conflicts.map(list=>list.map(e=>e.value?.name??'delete')),[['delete','Overnight oats']])
  assert(view(events).conflicts.has(row.id))
  assert.throws(()=>readableJournal(events,'json'),/Resolve/)
  for(const choice of result.conflicts[0]){
    const resolved=change(events,row.id,choice.value)
    assert.equal(resolved.parents.length,3)
    const merged=combine(events,[resolved])
    assert.deepEqual(heads(merged),[resolved])
    assert.equal(view(merged).conflicts.size,0)
  }
})

test('restoring a meal after concurrent deletions links every deleted revision',()=>{
  const row=add(),log=[row]
  const events=[row,remove(log,row),remove(log,row),remove(log,row)]
  const next=replacement(events,[{id:row.id,value:oats}])
  assert.deepEqual(next.at(-1).parents,events.slice(1).map(e=>e.rev))
  assert.deepEqual(activeMeals(combine(next,events)).map(e=>e.value),[oats])
})

test('clearing a draft twice does not prevent writing a new draft',async()=>{
  let history=[]
  const store=journal({history:()=>history,model:()=>null,save:async rows=>{history=combine(history,rows)}})
  await store.writeDraft('Test draft',day)
  const draft=history[0]
  history=[draft,remove(history,draft),remove(history,draft)]
  assert.equal(store.readDraft(),undefined)
  await store.writeDraft('New draft',day)
  assert.equal(store.readDraft().text,'New draft')
  assert.equal(history.at(-1).parents.length,2)
})
