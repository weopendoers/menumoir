// Only this database holds image bytes. Keep the journal and chat replicas text-only.
const day=86400000
export const limits={meal:{age:day,count:10,bytes:20000000},chat:{age:30*day,count:Infinity,bytes:50000000}}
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
    async function encrypt(list,preview){
      const parts=[]
      for(const [index,file] of list.entries()){
        const iv=crypto.getRandomValues(new Uint8Array(12))
        const bytes=await crypto.subtle.encrypt(params(slot,item,preview,index,iv),keys.key,await file.arrayBuffer())
        item.size+=iv.length+bytes.byteLength
        parts.push({iv,bytes})
      }
      return parts
    }
    if(!files.length)return change({drop:row=>matches(item,row)})
    if(!(await change()).state[kind])return false
    const write={full:await encrypt(files,false),thumbs:await encrypt(thumbs,true)}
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
    return Promise.all(data.map(async({iv,bytes},index)=>{
      const plain=await crypto.subtle.decrypt(params(slot,item,preview,index,iv),keys.key,bytes)
      return new File([plain],'photo.jpg',{type:'image/jpeg',lastModified:item.at})
    }))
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
