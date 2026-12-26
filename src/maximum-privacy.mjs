import {requestChoice} from './updates.mjs'

export const maximumSuffix=':maximum-privacy'
export const maximumNotice='Maximum Privacy is on. Turn it off in Privacy & Security to change this setting.'
export const pausedNotice='Saving is paused. Review previous settings in Privacy & Security.'
export const changedNotice='Privacy changed in another tab. Lock and reopen the journal before continuing.'

// A separate generation survives leaving the mode. A pre-transition approval
// or a stale tab must never become current again, even after an on/off cycle.
export function maximumState(storage,slot){
  try{
    const value=storage.getItem(slot+maximumSuffix)
    if(value==null)return {enabled:false,paused:false,photosPaused:false,keysPaused:false}
    const {enabled,paused,photosPaused,keysPaused,epoch}=JSON.parse(value)
    if([enabled,paused,photosPaused,keysPaused].every(x=>typeof x==='boolean')&&
       (!enabled||paused&&photosPaused&&keysPaused)&&typeof epoch==='string'&&epoch)
      return {enabled,paused,photosPaused,keysPaused,epoch}
  }catch{}
  return {enabled:true,paused:true,photosPaused:true,keysPaused:true,invalid:true,epoch:'unavailable'}
}

export function checkMaximum(storage,slot,previous){
  const state=maximumState(storage,slot)
  if(previous?.epoch!==state.epoch)throw Error(changedNotice)
  return state
}

export function guardPersonal(state,{managed,background,repair,automatic,synced,drive}){
  if(state.invalid)throw Error('Check browser storage before enabling AI.')
  if(state.enabled&&(managed||background||repair||automatic||synced||drive))throw Error(maximumNotice)
}

export async function changeMaximum({storage,slot,previous,action,manualOnly,makeLocal,check}){
  function current(){
    check()
    return checkMaximum(storage,slot,previous)
  }
  const prior=current()
  if(action==='enable'){
    await manualOnly()
    current()
    await makeLocal()
  }else if(['paused','photosPaused','keysPaused'].includes(action)){
    if(prior.enabled||!prior[action])throw Error(changedNotice)
  }else if(action!=='disable'||!prior.enabled)throw Error(changedNotice)
  current()
  const epoch=crypto.randomUUID()
  const next=action==='enable'||action==='disable'?
    {enabled:action==='enable',paused:true,photosPaused:true,keysPaused:true,epoch}:{...prior,[action]:false,epoch}
  // Restrict legacy readers too. A failed final write cannot authorize AI.
  try{
    storage.removeItem(slot+':ai-schedule')
    storage.setItem(slot+':ai-privacy',JSON.stringify({
      background:false,personal:true,manual:true,repair:false,explicit:true,epoch:next.epoch
    }))
    storage.setItem(slot+maximumSuffix,JSON.stringify(next))
  }catch{throw Error('Could not save the privacy change. Check browser storage and retry. Earlier steps may still apply.')}
  return checkMaximum(storage,slot,next)
}

// A cleared browser forgets these choices. Bring back only what limits sharing.
// Whether Maximum Privacy was on is unknown here, so a local journal gets it.
export function restoreChoices(storage,slot,{manual,epoch},mode){
  if(epoch)storage.setItem(slot+maximumSuffix,JSON.stringify(
    {enabled:mode==='local',paused:true,photosPaused:true,keysPaused:true,epoch}))
  storage.setItem(slot+':ai-privacy',JSON.stringify(
    {background:false,personal:true,manual,repair:false,explicit:true,...(epoch?{epoch}:{})}))
}

// Update mode belongs to the installation, shared by all journals and routes.
export function manualRequired(storage,root){
  try{
    for(let i=0;i<storage.length;i++){
      const key=storage.key(i)
      if(key?.startsWith(root)&&key.endsWith(maximumSuffix)&&maximumState(storage,key.slice(0,-maximumSuffix.length)).enabled)return true
    }
    return false
  }catch{return true}
}

// Only the saved offline copy can stop automatic updates.
export async function savedApp(service){
  const worker=service?.controller||(await service?.getRegistration?.().catch(()=>{}))?.active
  if(!worker)throw Error('Maximum Privacy works only after this browser saves Menumoir for offline use. Allow this site to store data, reload while online and try again.')
  return worker
}

export async function manualUpdates(service,choice=requestChoice){
  const worker=await savedApp(service)
  const state=await choice(worker,'status')
  const next=state.mode==='manual'?state:await choice(worker,'mode',state,{mode:'manual'})
  if((service.controller&&service.controller!==worker)||next.mode!=='manual')throw Error('Manual update checks could not be verified. Try again.')
  return next
}

export function protectUpdates(storage,root,select,service){
  const required=()=>manualRequired(storage,root)
  function display(){
    const active=required()
    for(const option of select.options)if(option.value!=='manual')option.disabled=active
    if(active){
      for(const option of select.options)option.defaultSelected=option.value==='manual'
      select.value='manual'
    }
    return active
  }
  // Capture before the updater's onchange. Re-read storage to catch a change
  // whose storage event is still queued in this tab.
  select.addEventListener('change',event=>{
    if(required()){
      event.stopImmediatePropagation()
      display()
    }
  },true)
  const policy={display,verify,manualOnly,required,ready:()=>savedApp(service)}
  async function manualOnly(){
    const next=await manualUpdates(service)
    if(next)policy.onManual?.(next)
  }
  async function verify(){
    if(!display())return
    try{await manualOnly()}
    catch{document.getElementById('updateResult').textContent='Could not verify manual update checks. Reopen online and check App updates.'}
  }
  window.addEventListener('storage',event=>{
    if(!event.key||event.key.endsWith(maximumSuffix))void verify()
  })
  service?.addEventListener('controllerchange',verify)
  service?.addEventListener('message',e=>{
    if(e.source===service.controller&&e.data?.type==='app-choice-changed')void verify()
  })
  return policy
}

// Both schedule editors are created on demand. Keep their old schedule data
// intact. The separate request checks enforce the restriction without the UI.
export function protectSchedule(panel,active){
  const observer=new MutationObserver(()=>{
    const box=panel.querySelector('[data-auto]')
    if(!box||box.disabled||!active())return
    box.checked=false
    box.disabled=true
    box.onchange?.()
    box.closest('label').insertAdjacentText('afterend',maximumNotice)
  })
  observer.observe(panel,{childList:true,subtree:true})
}
