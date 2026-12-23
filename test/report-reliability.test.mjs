import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine,derive,seal,unseal} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {addDays,today} from '../src/web/ui.mjs'

const day=addDays(today(),-15)
const oats=(name='Oats')=>change([],crypto.randomUUID(),{name,source:'manual',notes:'',amounts:{fiber:5},local:day+'T08:00',zone:'UTC'})
function device(seed,fail=()=>false){
  let events=seed
  const app=journal({history:()=>events,status:()=>({}),model:()=>null,save:async rows=>{
    if(fail(rows))throw Error('Storage full')
    events=combine(events,rows)
  }})
  return {...app,events:()=>events}
}

test('offline devices produce identical local revisions regardless of clock or arrival order',async()=>{
  const left=oats(),right=oats('Rice')
  const a=device([left,right]),b=device([right,left])
  await a.api('state')
  await new Promise(resolve=>setTimeout(resolve,5))
  await b.api('state')
  assert(a.events().length>2)
  assert.deepEqual(combine(a.events(),b.events()),a.events())
  const c=device([left,right])
  await c.api('goals',{changes:{fiber:31},expected:{fiber:null}})
  await c.api('state')
  assert.equal(view(combine(a.events(),c.events())).reports.length,2*view(a.events()).reports.length)
})
test('failure to archive a local report does not block reading or editing meals or retry in a loop',async()=>{
  let attempts=0
  const a=device([oats()],rows=>rows[0].value?.kind==='report'&&++attempts===1)
  const state=await a.api('state')
  assert.match(state.archiveWarning,/summary|summaries/i)
  assert.equal(state.entries.length,1)
  await a.api('state')
  assert.equal(attempts,1)
  await a.api('entry',{...state.entries[0],name:'Updated'})
  assert.equal((await a.api('state')).entries[0].name,'Updated')
  assert.equal(attempts,2)
})
test('malformed settings fail before replacing a journal, older partial schedules still load',async()=>{
  const keys=await derive('Example only')
  const base=change([],crypto.randomUUID(),{type:'setting',kind:'schedule',data:{time:'06:00',zone:'UTC'}})
  assert.deepEqual((await unseal(await seal([base],keys),keys)).events,[base])
  for(const [kind,data] of [['schedule',{zone:'Mars/Unknown'}],['schedule',{time:'34:00'}],['goal',{}],
    ['goals',{fiber:-2}],['goals',{solubleFiber:[5,2]}],['photo',{model:1}],['draft',{text:42}],
    ['report',{kind:'daily',from:'2023-02-29',to:'2023-02-29'}]]){
    const bad={...base,value:{type:'setting',kind,data}}
    await assert.rejects(unseal(await seal([bad],keys),keys))
    assert.throws(()=>change([],base.id,bad.value))
  }
})
