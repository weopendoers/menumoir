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
