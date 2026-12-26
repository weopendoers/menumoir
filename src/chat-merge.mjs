// Sync text and selection settings only. A deleted ID always wins over an
// offline edit. Reopening a deleted thread must create a fresh ID.
export const chatPurpose='Menumoir:chats:v1'
export function retain(chats,limit){
  if(limit==='all')return chats
  if(!Number.isSafeInteger(limit)||limit<0)throw Error('Choose zero, a positive whole number or All.')
  return chats.slice(0,limit)
}
const compare=(a,b)=>a<b?-1:a>b?1:0
const order=(a,b)=>a.at-b.at||compare(a.id,b.id)
const newer=(a,b,key)=>compare(a[key],b[key])>=0?a:b
const stamp=previous=>String(Math.max(Date.now(),Number(previous?.split('-')[0]||0)+1))+'-'+crypto.randomUUID()
function combine(a,b){
  if(!a)return b
  const turns=new Map([...a.turns,...b.turns].map(t=>[t.id,t]))
  const {title,named}=newer(a,b,'named'),{choice,selected}=newer(a,b,'selected')
  return {id:a.id,at:Math.max(a.at,b.at),title,named,choice,selected,turns:[...turns.values()].sort(order)}
}
export function mergeChats(...states){
  const all=new Map(),deleted=new Set()
  let policy={limit:5,changed:''}
  for(const state of states){
    const {limit,chats,changed=''}=state
    retain([],limit)
    // Existing browser records have neither timestamps nor turn IDs.
    policy=newer({limit,changed:changed||(limit===5?'':'0-'+limit)},policy,'changed')
    for(const id of state.deleted||[])deleted.add(id)
    chats.forEach((c,i)=>{
      if(c.temporary)return
      const {id,title,choice,named='',selected='',at=chats.length-i}=c
      const turns=c.turns.map(({id:tid,at,text,answer,photos,stopped},j)=>({
        id:tid??id+'-'+j,at:at??j,text,answer,photos,stopped
      }))
      all.set(id,combine(all.get(id),{id,at,title,named,choice,selected,turns}))
    })
  }
  const ordered=[...all.values()].filter(c=>!deleted.has(c.id)).sort((a,b)=>order(b,a))
  const chats=retain(ordered,policy.limit)
  for(const c of ordered.slice(chats.length))deleted.add(c.id)
  return {...policy,chats,deleted:[...deleted].sort()}
}
// Chats that a merge would drop only because of the conversation limit.
export function overLimit(merged,...states){
  const kept=new Set(merged.chats.map(c=>c.id))
  return mergeChats(...states.map(state=>({...state,limit:'all'}))).chats.filter(c=>!kept.has(c.id))
}
// An empty policy stamp means nobody has chosen a limit yet. Set next.decided
// to the newest known stamp to record an explicit choice, even of the default.
export function revise(previous,next){
  const ids=new Set(next.chats.map(c=>c.id))
  const deleted=[...previous.deleted,...previous.chats.filter(c=>!ids.has(c.id)).map(c=>c.id)]
  const chats=next.chats.map(c=>{
    const old=previous.chats.find(v=>v.id===c.id)
    const named=c.title===old?.title?old.named:stamp(old?.named)
    const selected=JSON.stringify(c.choice)===JSON.stringify(old?.choice)?old.selected:stamp(old?.selected)
    return {...c,named,selected,at:old?.turns.length===c.turns.length?old.at:Math.max(Date.now(),(previous.chats[0]?.at||0)+1)}
  })
  const {decided}=next
  const changed=next.limit===previous.limit&&decided===undefined?previous.changed:
    stamp(decided>previous.changed?decided:previous.changed)
  return mergeChats({chats,limit:next.limit,changed,deleted})
}

// Older browser histories require explicit consent before their first sync.
export const browserOnly=history=>history.deviceOnly??(history.changed==null&&(history.chats.length>0||history.limit!==5))
export function updated(history,chat){
  if(chat.temporary||!history.limit)return history
  const {id,title,turns,choice}=chat
  const item={id,title,choice:structuredClone(choice),
    turns:turns.map(({id,at,text,answer,photos,stopped})=>({id,at,text,answer,photos,stopped}))}
  return {...history,chats:retain([item,...history.chats.filter(c=>c.id!==id)],history.limit)}
}
