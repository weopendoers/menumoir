import {fingerprint} from './yummary-transfer.mjs'
import {reportKinds} from './web/reports.mjs'
import {addDays} from './web/ui.mjs'
import {clock} from './web/time.mjs'

export const periodId=r=>r.kind+'/'+r.from
export function initialStart(schedule,now=new Date()){
  // Do not silently bill for an entire imported history on first use.
  return addDays(clock(schedule.zone,now).local.slice(0,10),-6)
}
export function candidates({reports,entries,conflicts},schedule,now=new Date()){
  if(conflicts.size||schedule.autoAI===false)return []
  const enabled=schedule.periods??reportKinds
  const [day,time]=clock(schedule.zone,now).local.split('T')
  const cutoff=time.slice(0,5)<schedule.time?addDays(day,-1):day
  const start=schedule.autoFrom||initialStart(schedule,now)
  const done=new Set(reports.filter(r=>r.analysis).map(periodId))
  const due=new Map()
  for(const r of reports){
    const id=periodId(r)
    if(!reportKinds.includes(r.kind)||!r.due||r.due<start||r.due>cutoff||done.has(id)||due.has(id))continue
    if(!enabled.includes(r.kind)||r.due<schedule.periodStarts?.[r.kind])continue
    // Newly introduced quarters must not silently bill for the entire journal.
    if(r.kind==='quarterly'&&r.due<(schedule.quarterlyFrom||initialStart(schedule,now)))continue
    if(entries.some(e=>e.local.slice(0,10)>=r.from&&e.local.slice(0,10)<=r.to))due.set(id,r)
  }
  // Resolve earlier dates first, and children before parents on the same day.
  return [...due.values()].sort((a,b)=>a.due.localeCompare(b.due)||reportKinds.indexOf(a.kind)-reportKinds.indexOf(b.kind))
}

// Say why automatic AI summaries are waiting. Someone who never turned them on
// gets no message, because the local summaries need nothing.
export function waitingNote({schedule,conflicts,due,syncing,ready,online}){
  if(schedule.autoAI!==true)return ''
  if(conflicts)return 'Resolve conflicting edits to resume automatic summaries.'
  if(!due)return ''
  if(syncing)return 'Waiting for Google Drive sync before requesting AI summaries.'
  if(ready)return ''
  return online?'Local summaries available. Connect the scheduled AI provider in Settings → AI.':'Offline. AI summaries will wait for a connection.'
}

// Send only an opaque period identifier. The Worker derives the account from
// the authenticated grant. Never fall back to a local claim for a Drive journal.
export async function reserveReport(report,{drive,account,member,slot,storage,locks,check},retry=false){
  const period=await fingerprint(['Yummary',account,periodId(report)])
  check()
  if(drive){
    if(!account||!member||member.state.unavailable)throw Error('Reconnect Google Drive to check for another device.')
    const result=await member.request('reserve',{period,retry})
    return result.granted===true
  }
  const key=slot+':yummary:'+period
  function reserve(){
    check()
    const last=Number(storage.getItem(key))
    if(last&&(!retry||Date.now()-last<300000))return false
    storage.setItem(key,String(Date.now()))
    return true
  }
  return locks?locks.request(key,reserve):reserve()
}
