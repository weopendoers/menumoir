import test from 'node:test'
import assert from 'node:assert/strict'
import {importMaterial} from '../src/core.mjs'
import {saveLocal} from '../src/local-journal.mjs'
import {planLocalDeletion,purgeLocalData} from '../src/local-deletion.mjs'

const root='menumoir-pwa-v1:/'
const account=root+':account:'+'a'.repeat(64)
const other=root+':account:'+'b'.repeat(64)
const oauth='menumoir-oauth-v2'
const names={blocks:'menumoir-journal-v1',device:'menumoir-device-v1',chat:'menumoir-chat-v1',photo:'menumoir-photos-v1'}

function storage(){
  const rows=new Map()
  return {
    get length(){return rows.size},
    key:index=>[...rows.keys()][index]??null,
    getItem:key=>rows.get(key)??null,
    setItem:(key,value)=>rows.set(key,value),
    removeItem:key=>rows.delete(key)
  }
}

function fixture(slot){
  const storageLocal=storage(),session=storage(),openFailures=new Set(),aborts=new Set(),completions=[]
  const tables=new Map(Object.values(names).map(name=>[name,new Map()]))
  const writes=[]
  const blockTable=tables.get(names.blocks)
  const io={
    async write(rows){for(const [key,value] of rows){writes.push(key);blockTable.set(JSON.stringify(key),value)}},
    async read(keys){return keys.map(key=>blockTable.get(JSON.stringify(key)))}
  }
  const range={bound:(lower,upper,lowerOpen,upperOpen)=>({lower,upper,lowerOpen,upperOpen})}
  const indexedDB={open(name){
    const request={result:{
      close(){},
      transaction(store,mode){
        assert.equal(mode,'readwrite')
        const rows=tables.get(name),removed=[]
        const tx={objectStore:()=>({delete:key=>removed.push(key)})}
        setImmediate(()=>{
          if(aborts.has(name))return tx.onabort()
          for(const key of removed){
            if(!key.lower){rows.delete(JSON.stringify(key));continue}
            assert.deepEqual(key,range.bound([slot],[slot,[]],true,true))
            for(const row of rows.keys()){
              const id=JSON.parse(row)
              if(Array.isArray(id)&&id[0]===slot)rows.delete(row)
            }
          }
          completions.push(name)
          tx.oncomplete()
        })
        return tx
      }
    }}
    queueMicrotask(()=>{
      if(openFailures.has(name))request.onblocked()
      // A previously blocked open can still succeed. The purge must ignore it.
      request.onsuccess()
    })
    return request
  }}
  const set=(table,key,value='synthetic')=>tables.get(names[table]).set(JSON.stringify(key),value)
  const get=(table,key)=>tables.get(names[table]).get(JSON.stringify(key))
  const args={root,slot,storage:storageLocal,session,indexedDB,range,locks:null}
  return {args,storage:storageLocal,session,io,writes,set,get,openFailures,aborts,completions}
}

const keysPromise=importMaterial({salt:btoa('1'.repeat(16)),raw:btoa('2'.repeat(32))})
async function seedSlot(f,slot){
  const keys=await keysPromise
  const events=[{rev:crypto.randomUUID(),sensitive:'fictional draft'}]
  const snapshot=await saveLocal({slot,snapshot:'',storage:f.storage,io:f.io,events,keys,
    metadata:{mode:'local'},threshold:0})
  const block=f.writes.at(-1)
  for(const name of ['activity-v1','ai-privacy','ai-schedule','delay','device-change','drive-backup','grant',
    'lock','logout','preview','verification','yummary:synthetic','device-credential:openai',
    'device-credential:gemini','password-recovery:drive','password-rotation:synthetic','maximum-privacy'])f.storage.setItem(slot+':'+name,'synthetic')
  f.session.setItem(slot+':grant','synthetic')
  f.set('device',slot,{verifier:'synthetic'})
  f.set('chat',slot)
  f.set('photo',slot)
  f.set('photo',[slot,'named-photo','full'])
  f.set('photo',[slot,'orphaned-thumbnail','thumb'])
  return {block,snapshot}
}

test('purging the legacy journal clears its owned data and preserves other account slots and deletion markers',async()=>{
  const f=fixture(root)
  const selected=await seedSlot(f,root),control=await seedSlot(f,other)
  f.storage.setItem(root+':active',root)
  f.storage.setItem(root+':deletion:fence','synthetic')
  f.storage.setItem('menumoir:pending-deletion:v1','synthetic')
  f.session.setItem(oauth,JSON.stringify({context:{source:root},state:'local'}))
  f.session.setItem(oauth+':return',JSON.stringify({state:'local'}))
  const plan=await planLocalDeletion({...f.args,keys:await keysPromise})
  assert.deepEqual(plan.blocks,[selected.block])

  await purgeLocalData({...f.args,plan})

  assert.deepEqual(new Set(f.completions),new Set(Object.values(names)))
  assert.equal(f.get('blocks',selected.block),undefined)
  assert.ok(f.get('blocks',control.block))
  for(const table of ['device','chat','photo']){
    assert.equal(f.get(table,root),undefined)
    assert.ok(f.get(table,other))
  }
  assert.equal(f.get('photo',[root,'orphaned-thumbnail','thumb']),undefined)
  assert.ok(f.get('photo',[other,'orphaned-thumbnail','thumb']))
  assert.equal(f.storage.getItem(root),null)
  assert.equal(f.storage.getItem(root+':active'),null)
  assert.equal(f.storage.getItem(root+':ai-schedule'),null)
  assert.equal(f.storage.getItem(root+':yummary:synthetic'),null)
  assert.equal(f.storage.getItem(root+':device-credential:openai'),null)
  assert.equal(f.storage.getItem(root+':device-credential:gemini'),null)
  assert.equal(f.storage.getItem(root+':password-recovery:drive'),null)
  assert.equal(f.storage.getItem(root+':password-rotation:synthetic'),null)
  assert.equal(f.storage.getItem(other+':device-credential:openai'),'synthetic')
  assert.equal(f.storage.getItem(other),control.snapshot)
  assert.equal(f.storage.getItem(other+':verification'),'synthetic')
  assert.equal(f.storage.getItem(root+':deletion:fence'),'synthetic')
  assert.equal(f.storage.getItem('menumoir:pending-deletion:v1'),'synthetic')
  assert.equal(f.session.getItem(root+':grant'),null)
  assert.equal(f.session.getItem(oauth),null)
  assert.equal(f.session.getItem(oauth+':return'),null)
  assert.equal(f.session.getItem(other+':grant'),'synthetic')
})

test('an aborted or blocked transaction is reported before clearing the retry state',async()=>{
  const f=fixture(account)
  const selected=await seedSlot(f,account)
  f.storage.setItem(root+':active',other)
  f.session.setItem(oauth,JSON.stringify({context:{source:other},state:'control'}))
  const saved=await planLocalDeletion({...f.args,keys:await keysPromise})
  const plan=JSON.parse(JSON.stringify(saved))
  f.aborts.add(names.blocks)
  f.openFailures.add(names.photo)
  await assert.rejects(purgeLocalData({...f.args,plan}),/Check browser storage and retry/)
  assert.equal(f.storage.getItem(account),selected.snapshot)
  assert.equal(f.session.getItem(account+':grant'),'synthetic')
  assert.ok(f.get('blocks',selected.block))
  assert.ok(f.get('photo',account))
  assert.ok(f.completions.includes(names.chat))
  assert.equal(f.get('chat',account),undefined)

  f.aborts.clear()
  f.openFailures.clear()
  await purgeLocalData({...f.args,plan})
  await purgeLocalData({...f.args,plan})
  assert.equal(f.get('blocks',selected.block),undefined)
  assert.equal(f.get('photo',account),undefined)
  assert.equal(f.storage.getItem(account),null)
  assert.equal(f.storage.getItem(root+':active'),other)
  assert.ok(f.session.getItem(oauth))
})

test('stale and cross-profile plans cannot clear a replacement journal',async()=>{
  const f=fixture(account)
  const selected=await seedSlot(f,account)
  await assert.rejects(planLocalDeletion(f.args),/Cannot unlock/)
  const plan=await planLocalDeletion({...f.args,keys:await keysPromise})
  const replacement=await seedSlot(f,other)
  await assert.rejects(purgeLocalData({...f.args,slot:other,plan}),/retry deletion/)
  f.storage.setItem(account,replacement.snapshot)
  await assert.rejects(purgeLocalData({...f.args,plan}),/saved journal changed/)
  assert.deepEqual(f.completions,[])
  assert.ok(f.get('blocks',selected.block))
  assert.ok(f.get('blocks',replacement.block))
})

test('a failed browser storage removal can retry after journal block deletion',async()=>{
  const f=fixture(account)
  const selected=await seedSlot(f,account)
  const plan=await planLocalDeletion({...f.args,keys:await keysPromise})
  const remove=f.storage.removeItem
  f.storage.removeItem=key=>{
    if(key===account)throw Error('Synthetic storage access failure')
    remove(key)
  }
  await assert.rejects(purgeLocalData({...f.args,plan}),/Check browser storage and retry/)
  assert.equal(f.storage.getItem(account),selected.snapshot)
  assert.equal(f.get('blocks',selected.block),undefined)
  f.storage.removeItem=remove
  await purgeLocalData({...f.args,plan})
  assert.equal(f.storage.getItem(account),null)
})

test('a replacement takes the slot in one write and a full browser keeps the old journal and settings',async()=>{
  const f=fixture(root),selected=await seedSlot(f,root)
  f.storage.setItem(root+':active',root)
  const plan=await planLocalDeletion({...f.args,keys:await keysPromise}),args={...f.args,plan,replacement:'new journal',keep:['maximum-privacy']}
  const {setItem,removeItem}=f.storage,seen=[]
  f.storage.setItem=()=>{throw Error('Quota')}
  await assert.rejects(purgeLocalData(args),/storage is full.*still here/)
  assert.equal(f.storage.getItem(root),selected.snapshot)
  assert.equal(f.storage.getItem(root+':device-credential:openai'),'synthetic')
  f.storage.setItem=setItem
  f.storage.removeItem=key=>{seen.push([key,f.storage.getItem(root)]);removeItem(key)}
  await purgeLocalData(args)
  // The journal is never absent, whichever step is interrupted.
  assert(seen.length&&seen.every(([key,saved])=>key!==root&&saved==='new journal'))
  assert.equal(f.storage.getItem(root),'new journal')
  assert.equal(f.storage.getItem(root+':active'),root)
  assert.equal(f.storage.getItem(root+':maximum-privacy'),'synthetic')
  assert.equal(f.storage.getItem(root+':device-credential:openai'),null)
})

test('removing a journal removes its shortened address, and the last one left loses its own',async()=>{
  const f=fixture(account),disk=f.storage,third=root+':account:'+'c'.repeat(64)
  for(const slot of [root,account,third]){
    disk.setItem(slot,JSON.stringify({mode:'drive',blob:'fictional'}))
    disk.setItem(slot+':address','se…@example.org')
  }
  const kept=()=>[root,account,third].map(slot=>disk.getItem(slot+':address')!==null)
  const remove=async slot=>purgeLocalData({...fixture(slot).args,storage:disk,plan:await planLocalDeletion({root,slot,locked:true,storage:disk})})
  await remove(account)
  assert.deepEqual(kept(),[true,false,true])
  await remove(third)
  assert.deepEqual(kept(),[false,false,false])
  assert(disk.getItem(root))
})
