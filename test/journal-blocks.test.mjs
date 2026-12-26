import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {change,derive,seal} from '../src/core.mjs'
import {checkEnvelope} from '../src/api.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {backupLimit,exportBackup,planRestore} from '../src/journal-backup.mjs'
import {inspectBackup} from '../scripts/read-backup.mjs'
import {blockStore} from './block-store.mjs'

const pass='Fictional large journal',keys=await derive(pass)
const row=(i,notes='')=>change([],crypto.randomUUID(),{name:'Fictional soup '+i,notes,local:'2026-02-03T10:00',zone:'UTC',offset:'+00:00',source:'manual',amounts:{kcal:180}})
const rows=(n,notes)=>Array.from({length:n},(_,i)=>row(i,notes))
async function saved(events,secret=keys,threshold){
  const io=blockStore()
  const snapshot=await saveLocal({slot:'test',snapshot:'',storage:{getItem:()=>null,setItem(){}},io,events,keys:secret,metadata:{mode:'local'},threshold})
  return {io,snapshot,copy:()=>exportBackup(snapshot,undefined,undefined,io)}
}
const damaged=/^Error: This backup file is damaged or incomplete\. Try another copy\.$/

test('the format changes only above the size kept in one piece',async()=>{
  const events=rows(20),size=(await seal(events,keys)).length
  const small=await saved(events,keys,size)
  assert.equal(await small.copy(),JSON.parse(small.snapshot).blob)
  checkEnvelope(await small.copy())
  const large=await saved(events,keys,size-1),file=await large.copy()
  assert.equal(JSON.parse(file).type,'menumoir-journal-blocks-v1')
  for(const text of [await small.copy(),file])assert.deepEqual((await planRestore([],text,pass)).next,events)
  // An unlocked large journal keeps the existing format.
  checkEnvelope(await exportBackup(large.snapshot,events,keys,large.io))
  // Versions that only know the v1 envelope refuse the file.
  assert.throws(()=>checkEnvelope(file),/Invalid encrypted file/)
})

test('ten megabytes of records survive a locked copy, the app and the offline reader',async()=>{
  const events=rows(4000,'Fictional note. '.repeat(120)),f=await saved(events)
  const file=await f.copy()
  assert(file.length>10_000_000&&file.length<backupLimit)
  assert.doesNotMatch(file,/Fictional/)
  assert.deepEqual(Object.keys(JSON.parse(file)),['type','count','size','hash','index','blocks'])
  const plan=await planRestore([],file,pass)
  assert.deepEqual(plan.next,events)
  assert.match(plan.message,/^Add 4000 meals/)
  const read=await inspectBackup('journal',file,pass)
  assert.equal(read.counts.meals,4000)
  assert.equal(JSON.parse(read.json()).entries.length,4000)
  await assert.rejects(planRestore([],file,'Fictional wrong Password'),/That Password does not open this backup/)
  await assert.rejects(inspectBackup('chats',file,pass))
})

test('damaged, cut-off, reordered and mixed copies are refused before use',async()=>{
  const f=await saved(rows(300),keys,1),file=await f.copy(),copy=JSON.parse(file)
  const other=JSON.parse(await (await saved(rows(300),await derive('Fictional other journal'),1)).copy())
  const sha=text=>createHash('sha256').update(text).digest('hex')
  // Someone could also repair the checksums, so the contents must hold alone.
  const build=(blocks,repair=true,index=copy.index)=>{
    const size=blocks.reduce((sum,b)=>sum+b.data.length,index.length)
    const list=blocks.map(b=>repair?{...b,hash:sha(b.data)}:b)
    return JSON.stringify({...copy,index,blocks:list,count:list.length,size,
      hash:sha(JSON.stringify([copy.type,index,size,list.map(b=>[b.id,b.hash])]))})
  }
  const [a,b,c]=copy.blocks
  assert.equal(build(copy.blocks),file)
  assert.equal(copy.blocks.length,3)
  const flipped={...a,data:a.data.replace(/"data":"(.)/,(_,x)=>'"data":"'+(x==='A'?'B':'A'))}
  const cases=[...[1,20,60,5000,file.length-1].map(n=>file.slice(0,n)),file+'x',
    file.replace('"count":3','"count":2'),file.replace('"size":'+copy.size,'"size":'+(copy.size-1)),
    JSON.stringify({...copy,extra:1}),JSON.stringify({...copy,blocks:[a,c,b]}),JSON.stringify({...copy,blocks:[a,b],count:2}),
    build([flipped,b,c],false),build([flipped,b,c]),build([a,c,b]),build([a,b]),build([a,a,b,c]),
    build([{...a,data:b.data},{...b,data:a.data},c]),build([a,b,other.blocks[0]].sort((x,y)=>x.id<y.id?-1:1)),
    build([...copy.blocks,other.blocks[0]].sort((x,y)=>x.id<y.id?-1:1)),build(other.blocks),
    build(copy.blocks,true,other.index),build([{...a,data:'{}'},b,c]),build([{...a,id:'../x'},b,c])]
  for(const [i,text] of cases.entries())await assert.rejects(planRestore([],text,pass),damaged,'case '+i)
})

test('a copy never leaves out missing blocks, ignores leftovers and keeps newer records out of the Password message',async()=>{
  const f=await saved(rows(300),keys,1)
  await f.io.write([[crypto.randomUUID(),await seal([],keys)],[crypto.randomUUID(),await seal([],await derive('Fictional other journal'))]])
  const file=await f.copy()
  assert.equal(JSON.parse(file).blocks.length,4)
  assert.equal((await planRestore([],file,pass)).next.length,300)
  await f.io.remove([...f.io.blocks.keys()].slice(0,1))
  await assert.rejects(f.copy(),/Part of this journal is missing/)
  const future=await saved([{rev:'future'}],keys,1)
  await assert.rejects(planRestore([],await future.copy(),pass),/Update Menumoir/)
})
