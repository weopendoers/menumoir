import {mergeHistory,openJournalFile,derive,seal,unseal,readRecords,withPassword} from './core.mjs'
import {openReplica} from './protection.mjs'
import {journalLimit} from './api.mjs'

const directory='Menumoir:journal-index:v1'
const purpose=id=>'Menumoir:journal-part:v1:'+id
const batch=128
const unavailable=()=>Error('Journal storage unavailable. Keep site data intact and check browser storage.')
const changed=()=>Error('Journal changed in another tab. Lock and reopen to continue.')

function transaction(mode,run){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('menumoir-journal-v1',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('blocks')
    open.onerror=()=>reject(unavailable())
    open.onsuccess=()=>{
      const db=open.result
      try{
        const tx=db.transaction('blocks',mode)
        const requests=run(tx.objectStore('blocks'))
        tx.oncomplete=()=>resolve(requests.map(r=>r.result))
        tx.onabort=()=>reject(tx.error||unavailable())
      }catch{reject(unavailable())}finally{db.close()}
    }
  })
}
// Every block starts with the salt of the key that sealed it.
function sealedWith(mode,salts,visit){
  const starts=salts.map(salt=>JSON.stringify({v:1,salt}).slice(0,-1)+',')
  return transaction(mode,store=>{
    const request=store.openCursor()
    request.onsuccess=()=>{
      const cursor=request.result
      if(!cursor)return
      if(typeof cursor.value==='string'&&starts.some(start=>cursor.value.startsWith(start)))visit(cursor)
      cursor.continue()
    }
    return []
  })
}
export const blocks={
  read:ids=>transaction('readonly',store=>ids.map(id=>store.get(id))),
  async write(rows,reused){
    const ids=await transaction('readwrite',store=>[
      ...reused.map(id=>store.getKey(id)),...rows.map(([id,value])=>store.add(value,id))
    ])
    if(ids.some(id=>!id))throw unavailable()
  },
  remove:ids=>transaction('readwrite',store=>ids.map(id=>store.delete(id))),
  async matching(salt){
    const rows=[]
    await sealedWith('readonly',[salt],({key,value})=>rows.push([key,value]))
    return rows
  },
  removeMatching:salts=>sealedWith('readwrite',salts,cursor=>cursor.delete())
}

// Starting over cannot name the blocks of a locked journal, so it leaves their
// salts here first. A sweep removes them once no saved journal uses the salt,
// also after an interruption. A replacement that was never saved goes the same way.
const sweepKey='menumoir-journal-sweep-v1'
const marks=storage=>{
  try{return JSON.parse(storage.getItem(sweepKey))||{}}catch{return {}}
}
export function markSweep(old,fresh,storage=localStorage){
  storage.setItem(sweepKey,JSON.stringify({...marks(storage),[old]:'old',...(fresh&&{[fresh]:'new'})}))
}
export async function sweepBlocks(storage=localStorage,io=blocks){
  const marked=marks(storage),salts=Object.keys(marked)
  if(!salts.length)return
  const saved=[]
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i)
    if(key.startsWith('menumoir-pwa-v1:'))saved.push(storage.getItem(key))
  }
  const used=salt=>saved.some(value=>value.includes(salt))
  const unused=salts.filter(salt=>!used(salt))
  if(unused.length)await io.removeMatching(unused)
  // Another saved copy can share the old salt. Try again after it is gone.
  const left=salts.filter(salt=>marked[salt]==='old'&&used(salt))
  if(left.length)storage.setItem(sweepKey,JSON.stringify(Object.fromEntries(left.map(salt=>[salt,'old']))))
  else storage.removeItem(sweepKey)
}

export async function openLocal(snapshot,secret,io=blocks,access){
  const {blob,segmented}=JSON.parse(snapshot)
  if(!segmented)return access?openReplica(blob,access):openJournalFile(blob,secret)
  const keys=typeof secret==='string'?await withPassword(()=>derive(secret,JSON.parse(blob).salt)):secret
  const read=(value,tag)=>access?openReplica(value,access,tag):unseal(value,keys,tag)
  const parts=await (typeof secret==='string'?withPassword(()=>read(blob,directory)):read(blob,directory))
  const values=await io.read(parts.map(p=>p.id))
  const events=[]
  for(const [i,{id,count,size}] of parts.entries()){
    if(!values[i]||values[i].length!==size)throw unavailable()
    const rows=await read(values[i],purpose(id))
    if(!Array.isArray(rows)||rows.length!==count)throw unavailable()
    events.push(...rows)
  }
  return {events:readRecords(()=>mergeHistory([],events)),keys:access?.keys??keys}
}

// Other tabs can append revisions to the open journal. A different key, account,
// storage mode, Drive file or generation is a different journal.
export function sameJournal(left,right){
  const identity=text=>{
    const {mode,account,anchor,generation,recoveryAccount,blob}=JSON.parse(text)
    return JSON.stringify([mode,account||'',anchor||'',generation||0,recoveryAccount||'',JSON.parse(blob).salt])
  }
  try{return left===right||identity(left)===identity(right)}
  catch{return false}
}

// The localStorage pointer is the commit point. Never replace it until every
// new encrypted block has committed and passed a separate readback.
export async function saveLocal({slot,snapshot,storage,io=blocks,events,keys,metadata,
  previous=[],prior,access,check=()=>{},threshold=2000000}){
  const current=JSON.parse(snapshot||'{}')
  function commit(value){
    check()
    if((storage.getItem(slot)||'')!==snapshot)throw changed()
    const next=JSON.stringify({...metadata,...value})
    storage.setItem(slot,next)
    return next
  }
  if(!current.segmented){
    const blob=await seal(events,keys)
    if(blob.length<=threshold){
      try{return commit({blob})}
      catch(error){if(error.name!=='QuotaExceededError')throw error}
    }
  }
  const old=!current.segmented?[]:access?await openReplica(current.blob,access,directory):
    await unseal(current.blob,prior||keys,directory)
  const parts=[],writes=[],reused=[]
  let size=0
  for(let start=0;start<events.length;start+=batch){
    const rows=events.slice(start,start+batch)
    const existing=old[parts.length]
    // An append only rewrites a partial tail. Older copies can lack follow-up
    // details under the same revision, so an ID match alone cannot reuse a block.
    if(prior?.salt===keys.salt&&existing?.count===rows.length&&rows.every((row,i)=>{
      const saved=previous[start+i]
      return row.rev===saved?.rev&&!!row.value?.followUp===!!saved.value?.followUp
    })){
      parts.push(existing)
      reused.push(existing.id)
      size+=existing.size
    }else{
      const id=crypto.randomUUID()
      const data=await seal(rows,keys,purpose(id))
      writes.push([id,data])
      parts.push({id,count:rows.length,size:data.length})
      size+=data.length
    }
    if(size>journalLimit)throw Error('Journal capacity reached. Export an encrypted backup before continuing.')
  }
  const blob=await seal(parts,keys,directory)
  check()
  let result
  try{
    await io.write(writes,reused)
    if(writes.length){
      const verified=await io.read(writes.map(([id])=>id))
      if(writes.some(([,data],i)=>data!==verified[i]))throw unavailable()
    }
    result=commit({blob,segmented:true,size})
  }catch(error){
    if(writes.length)await io.remove(writes.map(([id])=>id)).catch(()=>{})
    if(error.name==='QuotaExceededError')throw Error('Browser storage full. Export an encrypted backup and free space.')
    throw error
  }
  const keep=new Set(parts.map(p=>p.id))
  const retired=old.map(p=>p.id).filter(id=>!keep.has(id))
  if(retired.length)void io.remove(retired).catch(()=>{})
  return result
}
