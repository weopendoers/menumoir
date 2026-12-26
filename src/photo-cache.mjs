// Only this database holds image bytes. Keep the journal and chat replicas text-only.
import {limits} from './web/photo-limits.mjs'
export {limits}
const empty=()=>({meal:true,chat:true,items:[]})
const matches=(a,b)=>a.kind===b.kind&&a.owner===b.owner&&a.id===b.id

// One manifest per journal. Evict complete meals or turns, oldest first.
export function prune(state,now,drop=()=>false){
  const used={meal:0,chat:0},count={meal:0,chat:0}
  state.items=state.items.filter(item=>{
    const {kind,size,at}=item,limit=limits[kind]
    if(!state[kind]||drop(item)||at+limit.age<=now||at>now+60000)return false
    if(++count[kind]>limit.count||(used[kind]+=size)>limit.bytes)return false
    return true
  })
  return state
}

// Read metadata, enforce limits and change both metadata and blobs in one
// transaction. Never read the full cache to answer a size or retention query.
function transaction(slot,update){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('menumoir-photos-v1',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('cache')
    const fail=()=>reject(Error('Photo cache unavailable. Check browser storage.'))
    open.onerror=open.onblocked=fail
    open.onsuccess=()=>{
      const db=open.result
      try{
        const tx=db.transaction('cache','readwrite'),table=tx.objectStore('cache')
        const read=table.get(slot)
        let result
        tx.onabort=fail
        tx.oncomplete=()=>resolve(result())
        read.onsuccess=()=>{
          const state=read.result||empty(),before=JSON.stringify(state),old=state.items
          let action
          try{action=update(state)}catch(error){tx.abort();reject(error);return}
          const {item,write,preview}=action
          const kept=new Set(state.items)
          for(const row of old)if(!kept.has(row)){
            table.delete([slot,row.key,fullKey])
            table.delete([slot,row.key,thumbKey])
          }
          if(before!==JSON.stringify(state))table.put(state,slot)
          if(write&&item){
            table.put(write.full,[slot,item.key,fullKey])
            table.put(write.thumbs,[slot,item.key,thumbKey])
          }
          const data=item&&!write?table.get([slot,item.key,preview?thumbKey:fullKey]):null
          result=()=>({state,item,data:data?.result})
        }
      }catch{fail()}finally{db.close()}
    }
  })
}
const fullKey='full',thumbKey='thumb'
const params=(slot,item,preview,index,iv)=>({name:'AES-GCM',iv,
  additionalData:new TextEncoder().encode(JSON.stringify(['Menumoir:photos:v1',slot,item.kind,item.owner,item.id,item.key,preview,index]))})

async function encrypt(slot,item,keys,files,preview){
  const parts=[]
  for(const [index,file] of files.entries()){
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const bytes=await crypto.subtle.encrypt(params(slot,item,preview,index,iv),keys.key,await file.arrayBuffer())
    item.size+=iv.length+bytes.byteLength
    parts.push({iv,bytes})
  }
  return parts
}
const decrypt=(slot,item,keys,data,preview)=>Promise.all(data.map(({iv,bytes},index)=>
  crypto.subtle.decrypt(params(slot,item,preview,index,iv),keys.key,bytes)))

// A new Password brings a new key. Move each photo to it with its original
// date, before anything opens the cache with the new key and drops the rest.
// keyFor finds the earlier key by its salt. Returns false if a photo had to stay behind.
export async function rotatePhotos(slot,keyFor,keys,io=transaction){
  const {state}=await io(slot,()=>({}))
  let complete=true
  for(const old of state.items){
    if(old.salt===keys.salt)continue
    try{
      const source=await keyFor(old.salt)
      if(!source){complete=false;continue}
      const item={...old,key:crypto.randomUUID(),salt:keys.salt,size:0},write={}
      for(const [name,preview] of [['full',false],['thumbs',true]]){
        const {data}=await io(slot,saved=>({item:saved.items.find(row=>row.key===old.key),preview}))
        if(!data)throw Error('Photo unavailable.')
        const files=(await decrypt(slot,old,source,data,preview)).map(bytes=>new Blob([bytes]))
        write[name]=await encrypt(slot,item,keys,files,preview)
      }
      await io(slot,saved=>{
        if(!saved.items.some(row=>row.key===old.key))return {}
        saved.items=saved.items.map(row=>row.key===old.key?item:row)
        return {item,write}
      })
    }catch{complete=false}
  }
  return complete
}

export function photoCache(slot,keys,io=transaction,now=Date.now,guard=()=>{},paused=false){
  async function change({drop,settings,find,write,preview}={}){
    return io(slot,state=>{
      guard()
      // A settings toggle must not overwrite a change to the other cache in another tab.
      if(settings?.meal!==undefined)state.meal=settings.meal
      if(settings?.chat!==undefined)state.chat=settings.chat
      if(write&&state[find.kind]){
        state.items=[find,...state.items.filter(item=>!matches(item,find))].sort((a,b)=>b.at-a.at)
      }
      prune(state,now(),item=>item.salt!==keys.salt||drop?.(item))
      const item=find&&state.items.find(row=>matches(row,find))
      return {item,write,preview}
    })
  }
  async function put(kind,owner,id,files,thumbs=[]){
    if(paused)return false
    // Reanalyzing a cached meal must not restart its 24-hour clock.
    const at=kind==='meal'?Math.min(now(),...files.map(f=>f.lastModified??now())):now()
    const item={kind,owner,id,key:crypto.randomUUID(),salt:keys.salt,at,size:0}
    if(!files.length)return change({drop:row=>matches(item,row)})
    if(!(await change()).state[kind])return false
    const write={full:await encrypt(slot,item,keys,files,false),thumbs:await encrypt(slot,item,keys,thumbs,true)}
    if(item.size>limits[kind].bytes){
      await change({drop:row=>matches(item,row)})
      return false
    }
    const result=await change({find:item,write})
    return !!result.item
  }
  async function get(kind,owner,id,preview=false){
    if(paused)return []
    const {item,data}=await change({find:{kind,owner,id},preview})
    if(!item||!data)return []
    return (await decrypt(slot,item,keys,data,preview)).map(plain=>
      new File([plain],'photo.jpg',{type:'image/jpeg',lastModified:item.at}))
  }
  return {get,put,
    async inspect(){
      // Pausing writes is distinct from turning off a cache, which purges it.
      const {state}=await change()
      return paused?{...state,meal:false,chat:false}:state
    },
    configure(meal,chat){
      if(paused)throw Error('Photo saving is paused. Review Privacy & Security.')
      return change({settings:{meal,chat}})
    },
    clear:()=>change({drop:()=>true}),
    remove:(kind,owners)=>change({drop:item=>item.kind===kind&&owners.has(item.owner)})}
}
