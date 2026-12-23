import {digest} from './transfer.mjs'
import {combine,mergeHistory,heads} from './core.mjs'
import {activeMeals} from './transfer.mjs'
import {reportContent,reportLabels} from './web/health-summaries.mjs'
import {nutrients} from './web/nutrients.mjs'

// Browser revision IDs change on meal import. Compare the actual data instead.
export function periodDigest(entries,{from,to}){
  return digest(entries.filter(e=>e.local.slice(0,10)>=from&&e.local.slice(0,10)<=to)
    .map(({id,nutrients,...fields})=>({id,value:{...fields,
      local:fields.local.length===16?fields.local+':00':fields.local,amounts:nutrients}})))
}

export async function isStale(entries,report,localStamp){
  if(!report)return false
  if(!report.importedMeals)return localStamp(entries,report)!==report.stamp
  return report.importedStale===true||await periodDigest(entries,report)!==report.importedMeals
}


export async function fingerprint(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
}
export const targetPairs=goals=>Object.keys(goals).sort().map(k=>[k,goals[k]])
export async function archivePacket(reports,meals,goal,goals){
  const checks={meals:await digest(meals),goal:await fingerprint(goal),targets:await fingerprint(targetPairs(goals))}
  return {reports,checks}
}
function validReport(e){
  const value=e.value,r=value?.data
  if(e.parents.length||value?.type!=='setting'||value.kind!=='report'||!r||
    !Object.hasOwn(reportLabels,r.kind)||typeof r.importedStale!=='boolean'||!/^\w{64}$/.test(r.importedMeals)||
    r.generatedAt!==e.edited||![r.from,r.to].every(d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d)))||r.from>r.to)return false
  if(![r.calendarDays,r.loggedDays,r.meals,r.pendingMeals??0].every(x=>Number.isSafeInteger(x)&&x>=0)||
    ![r.first,r.last].every(t=>t==null||typeof t==='string'&&/^[\d: APMamp.]+$/.test(t))||
    !Object.entries(r.targetSnapshot||{}).every(([k,v])=>Object.hasOwn(nutrients,k)&&(Array.isArray(v)?v.every(Number.isFinite):Number.isFinite(v)))||
    !(r.coverage||[]).every(v=>Object.hasOwn(nutrients,v.key)&&[v.known,v.complete].every(Number.isSafeInteger)&&(v.average==null||Number.isFinite(v.average)))||
    !r.findings.every(v=>Object.hasOwn(nutrients,v.key)&&[v.value,v.bound,v.days].every(n=>n==null||Number.isFinite(n))))return false
  reportContent(r)
  return true
}
export async function planArchive(events,packet){
  const meals=activeMeals(events),live=heads(events)
  const goal=live.find(e=>e.value?.kind==='goal')?.value.data??''
  const goals=live.find(e=>e.value?.kind==='goals')?.value.data??{}
  const {checks}=await archivePacket([],meals,goal,goals)
  for(const key of ['meals','goal','targets'])if(checks[key]!==packet.checks[key])throw Error('Journal mismatch. Review '+key+' before importing Yummary.')
  const reports=combine([],packet.reports)
  if(!reports.length||reports.length!==packet.reports.length||!reports.every(validReport))throw Error('Invalid Yummary archive.')
  const existing=new Map(events.map(e=>[e.id,e.rev]))
  const ids=new Set()
  for(const e of reports){
    if(ids.has(e.id)||e.id.startsWith('00000000-0000-4000-8000-')||existing.has(e.id)&&existing.get(e.id)!==e.rev)throw Error('Conflicting report ID.')
    ids.add(e.id)
  }
  const next=mergeHistory(events,reports)
  const active=new Map(heads(next).map(e=>[e.id,e]))
  const received=reports.map(e=>active.get(e.id))
  if(received.some((e,i)=>e?.rev!==reports[i].rev))throw Error('A report changed. Review this journal.')
  const hash=await fingerprint({reports:received,checks})
  if(hash!==await fingerprint(packet))throw Error('Yummary data could not be verified.')
  return {next,hash,added:next.length-events.length,count:reports.length,summary:meals.length+' meals, goal and '+Object.keys(goals).length+' targets matched'}
}
