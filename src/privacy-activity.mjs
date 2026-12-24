import {seal,unseal} from './core.mjs'

const actions={
  unlock:'Journal unlocked',recover:'Unlocked with Google recovery',
  sync:'Journal synced with Drive',chats:'Chat history checked with Drive',
  backup:'Encrypted Drive backup verified',enc:'Encrypted backup requested',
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
  function configure(enabled,blob){
    if(!current())throw Error()
    if(!enabled&&!blob)storage.removeItem(name)
    else storage.setItem(name,JSON.stringify({enabled,generation:crypto.randomUUID(),blob}))
  }
  function clear(){
    // Preserve the latest preference, even if another tab just switched it.
    let enabled=false
    try{enabled=read().enabled}catch{} // A damaged log must still be removable.
    configure(enabled,'')
  }
  async function record(kind,detail){
    const item=entry(kind,detail,Math.floor(Date.now()/60000)*60000)
    if(!item||!current())return false
    const {enabled,generation}=read()
    if(!enabled)return false
    async function append(){
      const state=read()
      if(!current()||generation!==state.generation)return false
      const history=await items(state)
      const blob=await seal([item,...history.slice(0,limit-1)],keys,purpose)
      if(!current()||storage.getItem(name)!==state.raw)return false
      storage.setItem(name,JSON.stringify({enabled,generation,blob}))
      return true
    }
    const job=tail.then(()=>locks?locks.request(name,append):append())
    tail=job.catch(()=>{})
    return job
  }
  return {name,record,clear,enabled:()=>read().enabled,
    setEnabled:enabled=>configure(enabled,read().blob||''),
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
      $('activityState').textContent=toggle.checked?'On':'Off'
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
      feedback.textContent=message||(missed?'Some activity could not be saved. Check browser storage.':
        rows.length?'Latest first · '+rows.length+' of 50':'No activity recorded here.')
    }catch{
      if(id!==revision)return
      $('activityState').textContent='Unavailable'
      feedback.textContent='Could not read activity. Check browser storage or clear this log.'
    }
  }
  function change(reset){
    try{
      if(reset){log.clear();missed=false}
      else log.setEnabled(toggle.checked)
      return refresh(reset?'Activity cleared.':toggle.checked?'Recording new activity.':'Recording stopped. Earlier activity stays here.')
    }catch{
      if(!reset)toggle.checked=!toggle.checked
      feedback.textContent='Could not save this change. Check browser storage and try again.'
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
    void source.record(kind,detail).then(saved=>{
      if(saved&&log===source&&panel.open)void refresh()
    }).catch(()=>{
      if(log===source){missed=true;void refresh()}
    })
  }
  document.addEventListener('menumoir:ai-dispatch',event=>record('ai',event.detail))
  function open(rotated=false){
    const {slot,keys}=session()
    const next=localActivity(storage,slot,keys,()=>{
      const state=session()
      return log===next&&state.valid&&state.slot===slot&&state.keys?.salt===keys.salt
    })
    log=next
    missed=false
    if(rotated){
      try{log.clear()}catch{missed=true}
      void refresh()
    }
  }
  return {open,record,refresh,hide,close(){log=null;hide()}}
}
