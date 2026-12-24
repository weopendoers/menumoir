import {seal,unseal} from './core.mjs'

const actions={
  openaiReply:'OpenAI · Reply received',
  openaiIncomplete:'OpenAI · Request incomplete',
  vipReply:'OpenDoers → OpenAI (VIP) · Reply received',
  vipIncomplete:'OpenDoers → OpenAI (VIP) · Request incomplete',
  geminiReply:'Google Gemini · Reply received',
  geminiIncomplete:'Google Gemini · Request incomplete',
  portableExport:'Encrypted transfer · Download requested',
  portableImport:'Encrypted transfer · Import verified',
  authorization:'Google · Drive sign-in requested',
  renewed:'OpenDoers → Google · Drive authorization renewed',
  renewalFailed:'OpenDoers → Google · Renewal unconfirmed',
  identity:'OpenDoers → Google · Account ID and email checked for membership',
  identityFailed:'OpenDoers → Google · Account check unconfirmed',
  reserved:'OpenDoers · Report period hash reserved to avoid duplicate requests',
  duplicate:'OpenDoers · Report period hash checked · Already reserved',
  reservationFailed:'OpenDoers · Report reservation unconfirmed',
  retrieved:'OpenAI · Background reply retrieved',
  retrieveFailed:'OpenAI · Background reply retrieval incomplete',
  deletion:'OpenAI · Response deletion requested',
  deleted:'OpenAI · Response deletion acknowledged',
  deletionFailed:'OpenAI · Response deletion unconfirmed',
  checked:'App host · Checked for updates',
  downloaded:'App host · Update files downloaded and verified',
  verified:'This browser · Saved app files verified',
  signed:'This browser · Release signature and current offline files verified',
  unsigned:'This browser · Release signature or files not verified',
  updateFailed:'App update · Check or change incomplete',
  switching:'This browser · Update and reload requested',
  scheduled:'This browser · Version change scheduled',
  unlock:'Journal unlocked',recover:'Unlocked with Google recovery',
  sync:'Journal synced with Drive',chats:'Chat history checked with Drive',
  backup:'Encrypted Drive backup verified',enc:'Encrypted backup requested',
  'chats.enc':'Encrypted chat backup requested',
  json:'Readable JSON requested',csv:'Readable CSV requested'
}
const features={meal:'Meal estimate',chat:'Chat',targets:'Target suggestions',report:'Yummary',repair:'Response repair',test:'API test'}
const routes={openai:'OpenAI',gemini:'Google Gemini',vip:'OpenDoers → OpenAI (VIP)'}
const known=(table,key)=>typeof key==='string'&&Object.hasOwn(table,key)
const limit=50

// Project onto a closed vocabulary before enqueueing. Never retain dispatch details.
function entry(kind,detail,at){
  if(known(actions,kind))return {kind,at}
  if(kind!=='ai'||!detail)return
  const {provider,feature,photos,context}=detail
  if(known(routes,provider)&&known(features,feature)&&typeof photos==='boolean'&&typeof context==='boolean')
    return {kind,at,provider,feature,photos,context}
}
export function describeActivity(item){
  if(item.kind!=='ai')return actions[item.kind]
  return features[item.feature]+' → '+routes[item.provider]+(item.photos?' · Photos':'')+(item.context?' · Context':'')
}

// Keep the preference and a random generation outside the ciphertext so a
// cleared or disabled log invalidates even writes waiting for another tab.
export function localActivity(storage,slot,keys,current,locks=globalThis.navigator?.locks){
  const name=slot+':activity-v1',purpose='Menumoir:activity:v1:'+slot
  let tail=Promise.resolve()
  function read(){
    const raw=storage.getItem(name)
    if(raw===null)return {enabled:false,raw}
    const {enabled,generation,blob}=JSON.parse(raw)
    if(typeof enabled!=='boolean'||typeof generation!=='string'||typeof blob!=='string')throw Error()
    return {enabled,generation,blob,raw}
  }
  async function items({blob}){
    if(!blob)return []
    const rows=await unseal(blob,keys,purpose)
    if(!Array.isArray(rows)||rows.length>limit)throw Error()
    return rows.map(row=>{
      const item=entry(row.kind,row,row.at)
      if(!item||!Number.isSafeInteger(item.at)||!Number.isFinite(new Date(item.at).getTime()))throw Error()
      return item
    })
  }
  // Every mutation, including a preference change in another tab, must
  // serialize its read and write. Leave async encryption outside the lock.
  async function configure(value){
    const update=()=>{
      if(!current()||value===true&&storage.getItem(slot+':logout'))throw Error()
      let enabled=value,blob=''
      if(value===undefined){
        try{enabled=read().enabled}catch{enabled=false} // Allow clearing a damaged record.
      }else blob=read().blob||''
      if(!enabled&&!blob)storage.removeItem(name)
      else storage.setItem(name,JSON.stringify({enabled,generation:crypto.randomUUID(),blob}))
    }
    if(locks)return locks.request(name,async()=>update())
    // Allow deletion and opt-out even where cross-tab exclusion is unavailable.
    if(value===true)throw Error()
    update()
  }
  async function record(kind,detail){
    const item=entry(kind,detail,Math.floor(Date.now()/60000)*60000)
    if(!item||!current()||!locks)return false
    const {enabled,generation}=read()
    if(!enabled||storage.getItem(slot+':logout'))return false
    async function append(){
      // Retry a concurrent append only while the preference and session remain unchanged.
      for(let attempt=0;attempt<3;attempt++){
        const state=read()
        if(!current()||generation!==state.generation||!state.enabled)return false
        const history=await items(state)
        const blob=await seal([item,...history.slice(0,limit-1)],keys,purpose)
        const saved=await locks.request(name,async()=>{
          if(!current()||storage.getItem(slot+':logout'))return false
          if(storage.getItem(name)!==state.raw)return
          storage.setItem(name,JSON.stringify({enabled,generation,blob}))
          return true
        })
        if(saved!==undefined)return saved
      }
      throw Error()
    }
    const job=tail.then(append)
    tail=job.catch(()=>{})
    return job
  }
  function stamp(){
    const state=read()
    return state.enabled?state.generation:null
  }
  return {name,record,stamp,clear:()=>configure(),enabled:()=>read().enabled,
    supported:!!locks,setEnabled:enabled=>configure(enabled),
    async list(){
      const state=read(),rows=await items(state)
      if(current()&&storage.getItem(name)===state.raw)return rows
    }}
}

export function activityPanel({session,storage}){
  const $=id=>document.getElementById(id)
  const panel=$('activityPanel'),toggle=$('activityEnabled'),list=$('activityList')
  const feedback=$('activityFeedback'),clear=$('clearActivity')
  let log,revision=0,missed=false
  function hide(){
    revision++
    panel.open=false
    list.replaceChildren()
    feedback.textContent=''
    toggle.checked=false
    $('activityState').textContent=''
  }
  async function refresh(message=''){
    const id=++revision
    if(!log||$('privacyPanel').hidden)return
    list.replaceChildren()
    feedback.textContent=''
    try{
      toggle.checked=log.enabled()
      $('activityState').textContent=!log.supported?'Unavailable':toggle.checked?'On':'Off'
      if(!panel.open)return
      feedback.textContent='Checking…'
      const rows=await log.list()
      if(id!==revision)return
      if(!rows){
        feedback.textContent='Activity changed. Reopen this panel to refresh.'
        return
      }
      for(const row of rows){
        const li=document.createElement('li'),time=document.createElement('time')
        const date=new Date(row.at)
        time.dateTime=date.toISOString()
        time.textContent=date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})
        li.append(describeActivity(row),time)
        list.append(li)
      }
      const status=!log.supported?'Recording requires browser support for Web Locks. You can still clear earlier entries.':
        missed?'Some activity could not be saved. Check browser storage.':
        rows.length?'Latest first · '+rows.length+' of '+limit:'No activity recorded here.'
      feedback.textContent=message||status
    }catch{
      if(id!==revision)return
      $('activityState').textContent='Unavailable'
      feedback.textContent='Could not read activity. Check browser storage or clear this log.'
    }
  }
  async function change(reset){
    const source=log,enabled=toggle.checked
    try{
      if(reset)await source.clear()
      else await source.setEnabled(enabled)
      if(log!==source)return
      if(reset)missed=false
      return refresh(reset?'Activity cleared.':enabled?'Recording new activity.':'Recording stopped. Earlier activity stays here.')
    }catch{
      if(log!==source)return
      return refresh(!source.supported?'Recording requires browser support for Web Locks.':
        'Could not save this change. Check browser storage and try again.')
    }
  }
  toggle.onchange=()=>change(false)
  clear.onclick=()=>{if(confirm('Clear all activity for this journal in this browser? This cannot be undone.'))return change(true)}
  panel.ontoggle=()=>refresh()
  window.addEventListener('storage',event=>{
    if(log&&(event.key===log.name||event.key===null))void refresh()
  })
  function record(kind,detail){
    const source=log
    if(!source)return
    return source.record(kind,detail).then(saved=>{
      if(saved&&log===source&&panel.open)void refresh()
    }).catch(()=>{
      if(log===source){missed=true;void refresh()}
    })
  }
  document.addEventListener('menumoir:ai-dispatch',event=>record('ai',event.detail))
  // Bind late completions to the originating journal AND recording period.
  // No pre-unlock queue, so switching accounts cannot replay private activity.
  document.addEventListener('menumoir:activity-scope',event=>{
    const source=log
    if(!source||event.detail.account&&event.detail.account!==session().account)return
    try{
      const generation=source.stamp()
      if(generation)event.detail.bind(kind=>{
        if(log===source&&source.stamp()===generation)return record(kind)
      })
    }catch{missed=true}
  })
  async function open(rotated=false){
    const {slot,keys}=session()
    const next=localActivity(storage,slot,keys,()=>{
      const state=session()
      return log===next&&state.valid&&state.slot===slot&&state.keys?.salt===keys.salt
    })
    log=next
    missed=false
    if(rotated){
      try{await next.clear()}catch{if(log===next)missed=true}
      if(log===next)void refresh()
    }
  }
  return {open,record,refresh,hide,close(){log=null;hide()}}
}
