import {checkEnvelope} from './api.mjs'
import {openJournalFile,seal,unseal} from './core.mjs'
import {checkBackup} from './backup-file.mjs'
import {chatPurpose,mergeChats,retain} from './chat-merge.mjs'
import {periods} from './chat-context.mjs'
import {maxPhotos} from './web/photo-limits.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const idOf=id=>typeof id==='string'&&uuid.test(id)
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000
const stamp=s=>s===''||typeof s==='string'&&/^\d{1,16}-/.test(s)&&time(Number(s.split('-')[0]))&&idOf(s.slice(s.indexOf('-')+1))
const date=s=>typeof s==='string'&&(!s||/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s)))
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function requireValid(ok){
  if(!ok)throw Error('Invalid or incompatible chat history. Keep the original file.')
}

// Only saved transcript fields and context selections may leave this device.
// Never spread session objects, attachments, provider settings or credentials.
function context({goal,targets,period,includeToday,from,to,detail,prior,previous,ids}){
  requireValid([goal,targets,detail].every(x=>typeof x==='boolean')&&
    [includeToday,previous].every(x=>x===undefined||typeof x==='boolean')&&
    typeof period==='string'&&Object.hasOwn(periods,period)&&date(from)&&date(to)&&
    (prior===undefined||Number.isInteger(prior)&&prior>=0&&prior<=40)&&Array.isArray(ids)&&ids.every(idOf))
  return {goal,targets,period,includeToday,from,to,detail,prior,previous,ids}
}
function portable({limit,changed,chats,deleted}){
  retain([],limit)
  requireValid(Array.isArray(deleted)&&deleted.every(idOf)&&Array.isArray(chats)&&
    (stamp(changed)||changed==='0-'+limit))
  const seen=new Set(deleted)
  const rows=chats.filter(c=>!c.temporary).map(({id,at,title,named,choice,selected,turns})=>{
    requireValid(idOf(id)&&!seen.has(id)&&time(at)&&typeof title==='string'&&stamp(named)&&stamp(selected)&&choice&&Array.isArray(turns))
    seen.add(id)
    const messages=turns.map(({id:turn,at,text,answer,photos,stopped},i)=>{
      // Pre-sync histories received synthetic turn IDs during migration.
      requireValid((idOf(turn)||turn===id+'-'+i)&&!seen.has(turn)&&time(at)&&typeof text==='string'&&
        typeof answer==='string'&&(photos===undefined||Number.isInteger(photos)&&photos>=0&&photos<=maxPhotos)&&
        (stopped===undefined||typeof stopped==='boolean'))
      seen.add(turn)
      return {id:turn,at,text,answer,photos,stopped}
    })
    return {id,at,title,named,choice:context(choice),selected,turns:messages}
  })
  requireValid(limit==='all'||rows.length<=limit)
  return {limit,changed,chats:rows,deleted:[...new Set(deleted)].sort()}
}
export async function exportChats(history,keys){
  const file=await seal(portable(history),keys,chatPurpose)
  checkEnvelope(file)
  return file
}
export async function readChats(file,pass){
  let value
  checkBackup(file,'chats')
  try{value=await unseal(file,pass,chatPurpose)}
  catch{
    if(await openJournalFile(file,pass).then(()=>true,error=>!!error.outdated))
      throw Error('This is a journal backup, not a chat backup. Use Import backup for this file.')
    throw Error('That Password does not open this chat backup, or the file is damaged. Try again or choose another file.')
  }
  try{return portable(value)}
  catch{throw Error('Invalid or incompatible chat history. Keep the original file.')}
}

// Match the sync rules, but never accept a foreign retention policy or
// silently evict conversations to fit the destination.
export function planChats(history,imported){
  const before=portable(history)
  const prior=new Map(before.chats.map(c=>[c.id,c]))
  const turns=new Map(before.chats.flatMap(c=>c.turns.map(t=>[t.id,{owner:c.id,turn:t}])))
  for(const c of imported.chats)for(const t of c.turns){
    const old=turns.get(t.id)
    if(old&&(old.owner!==c.id||!same(old.turn,t)))throw Error('Conflicting chat turns. Keep both backups and review them separately.')
  }
  const {chats,deleted}=mergeChats({...before,limit:'all'},{...imported,limit:'all'})
  if(before.limit!=='all'&&chats.length>before.limit)
    throw Error('This merge needs space for '+chats.length+' conversations. Increase the limit in Chat history first.')
  const next={...before,chats,deleted}
  const added=chats.filter(c=>!prior.has(c.id)).length
  const updated=chats.filter(c=>prior.has(c.id)&&!same(c,prior.get(c.id))).length
  const removed=before.chats.length+added-chats.length
  const markers=deleted.length-before.deleted.length
  const changed=!!(added||updated||markers)
  const message=changed?[
    'Conversations to add: '+added+' · update: '+updated+' · delete: '+removed+'.',
    'New deletion markers: '+markers+'. Deleted chats stay deleted, even after importing older copies.',
    'Conversation limit here: '+before.limit+'. Review saved Context before sending a message.'
  ].join('\n'):'No chat changes. Saved chats and deletions are already covered.'
  return {next,changed,message}
}
