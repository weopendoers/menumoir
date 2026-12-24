import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,change,seal} from '../src/core.mjs'
import {generateRecoveryKey} from '../src/recovery-key.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {exportBackup,planRestore} from '../src/journal-backup.mjs'
import {view} from '../src/journal.mjs'

const a=await derive('Synthetic source'),b=await derive('Synthetic destination')
const item=change([],crypto.randomUUID(),{name:'Sample',local:'2020-10-10T12:00',zone:'UTC',
  offset:'+00:00',source:'manual',notes:'',amounts:{fiber:0}})
const edit=name=>change([item],item.id,{...item.value,name})
const here=edit('Here'),there=edit('There')
const other=change([],crypto.randomUUID(),item.value)
const original=[item,here,other]
const remote=[item,there,other,change([other],other.id,null)]

test('preview detects conflicts and deletions before an isolated restore with different keys',async()=>{
  const file=await exportBackup(JSON.stringify({segmented:true,blob:'index'}),remote,a)
  const {added,message,next}=await planRestore(original,file,'Synthetic source')
  assert.equal(added,2)
  assert.match(message,/Conflicting records after import: 1/)
  assert.equal(view(original).entries.length,2)
  assert.equal(view(next).entries.length,0)
  assert.equal(view(next).conflicts.size,1)
  let saved=''
  const storage={getItem:()=>saved,setItem:(_,v)=>{saved=v}}
  await saveLocal({storage,slot:'test',snapshot:'',events:next,keys:b,metadata:{mode:'local'}})
  await assert.rejects(openLocal(saved,a))
  const opened=await openLocal(saved,b)
  assert.deepEqual(opened.events,next)
  assert.equal(await exportBackup(saved,opened.events,b),JSON.parse(saved).blob)
  const repeat=await planRestore(opened.events,file,a)
  assert.equal(repeat.added,0)
  assert.equal(repeat.next,opened.events)
})

test('a fresh browser journal can preview and verify a backup with its original passphrase',async()=>{
  const newPass=generateRecoveryKey()
  const keys=await derive(newPass)
  let saved=''
  const storage={getItem:()=>saved,setItem:(_,value)=>{saved=value}}
  const write=events=>saveLocal({slot:'fresh',storage,snapshot:saved,events,keys,metadata:{mode:'local'}})
  await write([])
  const empty=saved
  const file=await seal([item],a)
  await assert.rejects(planRestore([],file,newPass),/Cannot unlock/)
  const preview=await planRestore([],file,'Synthetic source')
  assert.match(preview.message,/Merge 1 new revisions/)
  assert.equal(saved,empty)

  await preview.commit({check(){},save:write,read:async()=>(await openLocal(saved,newPass)).events})
  await assert.rejects(openLocal(saved,'Synthetic source'),/Cannot unlock/)
  const restored=await openLocal(saved,newPass)
  assert.deepEqual(restored.events,[item])
  assert.equal(view(restored.events).entries[0].nutrients.fiber,0)
})

test('restore rejects incomplete or inconsistent backups and flags incompatible history before writing',async()=>{
  const file=await seal(remote,a)
  await assert.rejects(planRestore(original,file,b))
  await assert.rejects(planRestore(original,file.slice(0,-1),a))
  await assert.rejects(planRestore(original,await seal([{...item,value:null}],a),a))
  const old={...other,id:crypto.randomUUID(),rev:crypto.randomUUID(),value:{type:'setting',kind:'goals',data:{fiber:-1}}}
  const preview=await planRestore(original,await seal([old],a),a)
  assert.match(preview.message,/Incompatible items \(goals\)/)
  assert.deepEqual(preview.next.at(-1),old)
  assert.deepEqual(original,[item,here,other])
})

test('both entry routes expose a separate password form and a review step before merging',async()=>{
  const {bundle}=await import('../build.mjs')
  const site=bundle('')
  for(const file of ['index.html','vip/index.html']){
    const html=site[file]
    const welcome=html.match(/<details id="welcomeRestore">[^]*?<\/details>/)[0]
    assert.match(welcome,/Restore a local backup/)
    assert.match(welcome,/id="startRestore"[^>]*hidden>Create journal for restore/)
    assert.match(welcome,/\.chats\.enc[^<]*Import chats/)
    assert.match(html,/id="restoreIntro" hidden>[^<]*original recovery key or passphrase to preview/)
    assert.match(html,/<input type="file" id="backup"/)
    const dialog=html.match(/<dialog id="restore"[^]*?<\/dialog>/)?.[0]
    assert.match(dialog,/<input id="restorePass" type="password"[^>]*required/)
    assert.match(dialog,/id="restorePreview" role="status"/)
    assert.match(dialog,/data-close>Cancel/)
    assert.match(dialog,/type="submit">Review backup/)
  }
})
