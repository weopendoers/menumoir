import {unseal} from './core.mjs'
import {openReplica} from './protection.mjs'
import {profiles} from './accounts.mjs'

const directory='Menumoir:journal-index:v1'
const accountId=/^[a-f0-9]{64}$/
const blockId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const isBlockId=id=>typeof id==='string'&&blockId.test(id)
const scopedKeys=['activity-v1','address','ai-offer','ai-privacy','ai-schedule','delay','device-change','drive-backup',
  'drive-key-change','endAway','grant','lock','logout','maximum-privacy','preview',
  'recovery-offer','verification']
const scopedPrefixes=['ai-review:','device-credential:','password-recovery:','password-rotation:','yummary:']
const oauth='menumoir-oauth-v2'
const changed=()=>Error('The saved journal changed. Reopen it before retrying deletion.')
const unavailable=()=>Error('Could not finish clearing this browser. Check browser storage and retry deletion.')

function checkSlot(root,slot){
  if(typeof root==='string'&&root.startsWith('menumoir-pwa-v1:')&&(slot===root||
    typeof slot==='string'&&slot.startsWith(root+':account:')&&accountId.test(slot.slice(root.length+9))))return
  throw Error('Could not identify the selected journal for deletion.')
}
async function snapshotHash(snapshot){
  if(snapshot===null)return null
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(snapshot))
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}

// Capture while the selected journal is unlocked. The app can retain the plan
// for retries before deleting remote data or clearing credentials. It contains
// only a slot, ciphertext fingerprint and opaque block IDs, never a key or grant.
export async function planLocalDeletion({root,slot,keys,access,locked=false,storage=globalThis.localStorage}){
  checkSlot(root,slot)
  const snapshot=storage.getItem(slot)
  const saved=JSON.parse(snapshot)||{}
  // Without a key the block IDs are unknown. The caller sweeps those blocks.
  const parts=saved.segmented&&!locked?(access?await openReplica(saved.blob,access,directory):
    await unseal(saved.blob,keys,directory)):[]
  if(!Array.isArray(parts)||parts.some(part=>!isBlockId(part?.id)))throw unavailable()
  const hash=await snapshotHash(snapshot)
  if(storage.getItem(slot)!==snapshot)throw changed()
  return {slot,hash,blocks:[...new Set(parts.map(part=>part.id))]}
}

function erase(indexedDB,name,store,remove){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open(name,1)
    let failed=false
    const fail=()=>{failed=true;reject(unavailable())}
    open.onerror=open.onblocked=fail
    open.onupgradeneeded=()=>{
      if(failed)open.transaction.abort()
      else open.result.createObjectStore(store)
    }
    open.onsuccess=()=>{
      const db=open.result
      try{
        if(failed)return
        const tx=db.transaction(store,'readwrite')
        tx.oncomplete=()=>resolve()
        tx.onabort=fail
        try{remove(tx.objectStore(store))}catch{
          tx.abort()
          fail()
        }
      }catch{fail()}finally{db.close()}
    }
  })
}

function oauthState(storage,key){
  const raw=storage.getItem(key)
  try{return JSON.parse(raw)}catch{return null}
}
function clearSession(session,slot){
  session.removeItem(slot+':grant')
  const pending=oauthState(session,oauth)
  if(pending?.context?.source!==slot)return
  const result=oauthState(session,oauth+':return')
  if(result?.state===pending.state)session.removeItem(oauth+':return')
  session.removeItem(oauth)
}

// The app must fence the slot and stop its pending writes before calling this.
// This uses the same storage lock as journal commits. Call outside that lock.
// App-owned deletion markers (for example slot+':deletion:fence') and progress
// records are outside the explicit key list. The app owns their retention.
// A replacement takes the slot in one write, so an interruption leaves the old
// or the new journal. Names in keep are settings that stay with it.
export async function purgeLocalData({root,slot,plan,storage=globalThis.localStorage,
  session=globalThis.sessionStorage,indexedDB=globalThis.indexedDB,range=globalThis.IDBKeyRange,
  locks=globalThis.navigator?.locks,replacement,keep=[]}){
  checkSlot(root,slot)
  if(plan?.slot!==slot||plan.hash!==null&&(typeof plan.hash!=='string'||!accountId.test(plan.hash))||
    !Array.isArray(plan.blocks)||plan.blocks.some(id=>!isBlockId(id)))throw unavailable()
  async function purge(){
    const snapshot=storage.getItem(slot)
    if((snapshot!==null&&await snapshotHash(snapshot)!==plan.hash)||storage.getItem(slot)!==snapshot)throw changed()
    // Legacy journal blocks have UUID keys without owner metadata. Remove only
    // the IDs named by this slot's authenticated index.
    const results=await Promise.allSettled([
      plan.blocks.length&&erase(indexedDB,'menumoir-journal-v1','blocks',table=>{
        for(const id of plan.blocks)table.delete(id)
      }),
      erase(indexedDB,'menumoir-device-v1','trusted',table=>table.delete(slot)),
      erase(indexedDB,'menumoir-chat-v1','history',table=>table.delete(slot)),
      erase(indexedDB,'menumoir-photos-v1','cache',table=>{
        table.delete(slot)
        table.delete(range.bound([slot],[slot,[]],true,true))
      })
    ])
    if(results.some(result=>result.status==='rejected'))throw unavailable()
    if(storage.getItem(slot)!==snapshot)throw changed()

    // Fails without changing any setting when browser storage is full.
    if(replacement)try{storage.setItem(slot,replacement)}
    catch{throw Error('Browser storage is full. The locked journal is still here, but its saved chats and photos were removed.')}
    try{
      clearSession(session,slot)
      const settings=[]
      for(let i=0;i<storage.length;i++){
        const key=storage.key(i)
        if(key&&scopedPrefixes.some(prefix=>key.startsWith(slot+':'+prefix)))settings.push(key)
      }
      for(const key of [...settings,...scopedKeys.filter(name=>!keep.includes(name)).map(name=>slot+':'+name)])storage.removeItem(key)
      if(replacement)return
      for(const name of ['active','return']){
        const pointer=root+':'+name
        if(storage.getItem(pointer)===slot)storage.removeItem(pointer)
      }
      // Remove the pointer last. A retry can still match the same saved plan.
      storage.removeItem(slot)
      profiles(root,storage).pruneAddresses()
    }catch{throw unavailable()}
  }
  return locks?locks.request(slot+':storage',purge):purge()
}
