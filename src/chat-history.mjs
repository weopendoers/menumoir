import {seal,unseal} from './core.mjs'
import {openReplica} from './protection.mjs'
import {retain} from './chat-merge.mjs'

export {retain}
// Older browser histories require explicit consent before their first sync.
export const browserOnly=history=>history.deviceOnly??(history.changed==null&&(history.chats.length>0||history.limit!==5))
export function updated(history,chat){
  if(chat.temporary||!history.limit)return history
  const {id,title,turns,choice}=chat
  const item={id,title,choice:structuredClone(choice),
    turns:turns.map(({id,at,text,answer,photos,stopped})=>({id,at,text,answer,photos,stopped}))}
  return {...history,chats:retain([item,...history.chats.filter(c=>c.id!==id)],history.limit)}
}

// Keep conversation storage independent of the replicated journal and its
// localStorage quota. Compare the last ciphertext inside the write transaction.
function transaction(slot,before,after,guard){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('menumoir-chat-v1',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('history')
    const fail=()=>reject(Error('Chat history unavailable. Check browser storage or use Temporary chat.'))
    open.onerror=open.onblocked=fail
    open.onsuccess=()=>{
      const db=open.result
      try{
        const tx=db.transaction('history',after?'readwrite':'readonly')
        const table=tx.objectStore('history'),read=table.get(slot)
        tx.onabort=fail
        tx.oncomplete=()=>resolve(read.result)
        read.onsuccess=()=>{
          if(!after)return
          try{guard?.()}catch(error){reject(error);tx.abort();return}
          if(read.result!==before){
            reject(Error('History changed in another tab. Reload before saving.'))
            tx.abort()
          }else table.put(after,slot)
        }
      }catch{fail()}finally{db.close()}
    }
  })
}
const purpose=slot=>'Menumoir:chat:v1:'+slot
export async function historyStore(slot,keys,io=transaction,guard=()=>{}){
  let previous=await io(slot)
  // Keep this browser's preference out of the replicated history and backups.
  const {newChatContext,...initial}=previous?await unseal(previous,keys,purpose(slot)):{limit:5,chats:[]}
  let preference=newChatContext
  async function save(value,choice=preference){
    const next=await seal({...value,newChatContext:choice??undefined},keys,purpose(slot))
    guard()
    await io(slot,previous,next,guard)
    previous=next
    preference=choice
  }
  return {initial,save,get newChatContext(){return preference},current:async()=>await io(slot)===previous}
}
export async function rotateChats(slot,prior,keys,access,io=transaction){
  const before=await io(slot)
  if(!before||JSON.parse(before).salt===keys.salt)return
  const value=access?.history?await openReplica(before,access,purpose(slot)):await unseal(before,prior,purpose(slot))
  await io(slot,before,await seal(value,keys,purpose(slot)))
}
