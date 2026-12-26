// Run with a trusted older checkout. All journals and saves are synthetic and in memory.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {change,derive,mergeHistory,openJournalFile,seal} from '../src/core.mjs'
import {idOf,journal,view} from '../src/journal.mjs'

const pass='Synthetic target round trip',day='2021-01-16'
const ranges={protein:[90,120],fiber:[25,35]}

async function rehearse(root){
  const load=name=>import(pathToFileURL(resolve(root,'src',name+'.mjs')))
  const old=await load('core'),legacy=await load('journal'),keys=await derive(pass)
  let events=[]
  const options={history:()=>events,status:()=>({}),model:()=>null}
  const current=()=>journal({...options,save:async edits=>{events=mergeHistory(events,edits)}})
  const older=()=>legacy.journal({...options,save:async edits=>{events=old.mergeHistory(events,edits)}})
  const cross=async open=>{
    // Optional report fields that are absent in JSON can be undefined in memory.
    const before=JSON.parse(JSON.stringify(events))
    events=(await open(await seal(events,keys),pass)).events
    assert.deepEqual(events,before)
  }
  await current().api('entry',{local:day+'T10:00:00',zone:'UTC',source:'manual',name:'Sample oats',notes:'',
    nutrients:{kcal:180,protein:9},id:crypto.randomUUID(),version:0})
  const meals=events

  // Why goals never hold the range itself.
  events=mergeHistory(meals,[{...change([],idOf('goals'),{type:'setting',kind:'goals',data:{fat:70,fiber:28}}),
    value:{type:'setting',kind:'goals',data:{protein:[90,120],fat:70,fiber:28}}}])
  await cross(old.openJournalFile)
  const broken=await older().api('state?view=goal')
  assert.deepEqual(broken.goals,{})
  assert.match(broken.archiveWarning,/goals/)
  await older().api('goals',{expected:{fat:null},changes:{fat:60}})
  assert.deepEqual(view(events).values.goals,{fat:60})

  events=meals
  await current().api('goals',{expected:{},changes:{...ranges,fat:70,solubleFiber:[5,10]}})
  await current().api('state')
  assert.deepEqual(view(events).reports[0].targetSnapshot.protein,[90,120])
  await cross(old.openJournalFile)
  const seen=await older().api('state?view=goal')
  assert.equal(seen.archiveWarning,'')
  assert.deepEqual(seen.goals,{protein:90,fiber:25,fat:70,solubleFiber:[5,10]})
  assert.equal(legacy.view(events).conflicts.size,0)
  assert(legacy.view(events).reports.length>0)
  await older().api('goals',{expected:{fat:70},changes:{fat:60}})
  await cross(openJournalFile)
  assert.deepEqual(view(events).values.goals,{...ranges,fat:60,solubleFiber:[5,10]})
  await older().api('goals',{expected:{protein:90},changes:{protein:100}})
  await cross(openJournalFile)
  assert.deepEqual(view(events).values.goals,{protein:100,fiber:[25,35],fat:60,solubleFiber:[5,10]})
  console.log('PASS target ranges open, stay and survive edits in the older client. A range stored in goals would have lost every target.')
}

if(import.meta.main){
  assert(process.argv[2],'Pass a trusted previous checkout path')
  await rehearse(process.argv[2])
}
