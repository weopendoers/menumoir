import {checkEnvelope,journalLimit} from './api.mjs'
import {change,mergeHistory,seal,unseal} from './core.mjs'
import {view} from './journal.mjs'
import {overviewState,trendState} from './overview.mjs'
import {readBudget} from './usage.mjs'
import {readChats,exportChats} from './chat-backup.mjs'

const purpose='Menumoir:account-transfer:v1'
export const portableLimit=2*journalLimit
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)

// Device settings and credentials have separate stores. Also reject unexpected
// private fields in older, loosely validated setting payloads. Never silently
// rewrite a historical revision under the same ID.
function checkFields(value){
  if(!value||typeof value!=='object')return
  for(const [key,item] of Object.entries(value)){
    if(/^(?:apiKeys?|credentials?|accessToken|refreshToken|token|tickets?|grant|passphrase|recoveryKey|passkey|secret|deviceOnly|autoConsent|deviceKey|activity|attachments?|images?|photoCache)$/i.test(key.replace(/[-_ ]/g,''))||key==='__proto__'||
      /^photos?$/i.test(key)&&!Number.isSafeInteger(item)||
      typeof item==='string'&&/^data:image\//i.test(item))
      throw Error('Unexpected private fields in journal settings. Keep the original journal.')
    checkFields(item)
  }
}
function history(events){
  const rows=mergeHistory([],events)
  for(const {value} of rows)if(value?.type==='setting')checkFields(value.data)
  return rows
}
export async function exportPortable(events,keys,chat){
  const rows=history(events)
  const {chats,deleted}=await readChats(await chat.backup({allowEmpty:true}),keys)
  const payload={version:1,events:rows,chats,deleted}
  const file=await seal(payload,keys,purpose)
  checkEnvelope(file,portableLimit)
  if(!same(await unseal(file,keys,purpose),payload))throw Error('Transfer verification failed. Export again.')
  return file
}

function pauseSchedule(next,state){
  const data=state.values.schedule
  if(!data||!data.autoAI&&!data.selectiveAI)return
  // Keep conflict branches intact and leave inactive layout, budget and
  // usage metadata alone. A fresh revision also invalidates other devices'
  // approvals tied to an existing destination schedule.
  const row=[...state.current.values()].find(e=>e.value?.kind==='schedule'&&e.value.data===data)
  next.push(change(next,row.id,{type:'setting',kind:'schedule',
    data:{...data,autoAI:false,selectiveAI:false,dailyFoods:false,foodProfile:false,weeklyFoods:false}}))
}

export async function planPortable(events,keys,chat,file,pass){
  let payload
  try{
    checkEnvelope(file,portableLimit)
    payload=await unseal(file,pass,purpose)
  }catch{throw Error('Cannot open transfer. Check the original key or passphrase and the .transfer.enc file.')}
  if(payload?.version!==1||!payload.chats)throw Error('Incomplete or unsupported transfer. Keep the original file.')
  const rows=history(payload.events)
  const next=mergeHistory(events,rows)
  const added=next.length-events.length
  // A legacy writer may have omitted follow-up evidence without changing
  // a revision ID. Do not reuse that encrypted block on the destination.
  const enriched=events.some((e,i)=>!e.value?.followUp&&next[i].value?.followUp)
  const journalChanged=!!added||enriched
  const state=view(next),source=view(rows)
  // Reuse the chat allowlist, retention check, draft protection and sync policy.
  const incoming={limit:'all',changed:'',chats:payload.chats,deleted:payload.deleted}
  const chats=await chat.review(await exportChats(incoming,keys),keys,{verify:true})
  const changed=journalChanged||chats.changed
  if(changed)pauseSchedule(next,state)
  const metadata=new Set(rows.filter(e=>e.value?.kind==='schedule'&&
    (e.value.data.overview||e.value.data.trends||e.value.data.usageV1||e.value.data.budgetV1)).map(e=>e.id))
  const removed=rows.filter(e=>!e.value&&!metadata.has(e.id)).length
  const overview=overviewState(next),trends=trendState(next)
  const message=[
    'File · '+source.entries.length+' meals · '+source.reports.length+' Yummary reports · '+source.entries.reduce((n,e)=>n+Object.keys(e.nutrients).length,0)+' nutrient values.',
    'Goal notes: '+Number(!!source.values.goal)+' · Daily targets: '+Object.keys(source.values.goals||{}).length+'.',
    'Journal revisions: '+added+' new · '+(rows.length-added)+' existing. File includes '+removed+' deletion revisions.',
    enriched?'Restores missing follow-up details.':'',
    overview.conflicts.length||overview.incompatible?'Review conflicting or incompatible Overview settings.':'',
    trends.conflicts.length||trends.incompatible?'Review conflicting or incompatible Trends settings.':'',
    readBudget(next).conflict?'Review conflicting budgets in Usage & cost.':'',
    'Journal conflicts after merge: '+state.conflicts.size+'.'+(state.conflicts.size?' Choose versions before using totals.':''),
    state.unusable.size?'Incompatible settings remain in history. New summaries will pause.':'',
    chats.message,
    changed?'Merge into this journal and pause automatic AI? The source stays intact.':'Everything is already covered. Verify saved copies without changing them.'
  ].filter(Boolean).join('\n')
  return {
    message,changed,
    async commit({check,revoke,save,read}){
      check()
      await chats.check()
      check()
      if(changed)revoke()
      let step='Journal save unconfirmed.'
      try{
        if(next.length!==events.length||journalChanged)await save(next,enriched)
        step='Journal verification failed.'
        if(!same(await read(),next))throw Error('The saved revisions differ.')
        check()
        step='Journal verified. Chats unconfirmed.'
        await chats.commit()
        check()
      }catch(error){
        throw Error(step+' '+error.message+' Reopen the destination and import this same file again. Existing revisions are matched by ID.')
      }
    }
  }
}
