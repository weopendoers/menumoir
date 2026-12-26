import {mergeHistory,openJournalFile,restoredFollowUps,seal,unseal} from './core.mjs'
import {chatPurpose} from './chat-merge.mjs'
import {savedMeals,view} from './journal.mjs'
import {checkEnvelope,journalLimit} from './api.mjs'
import {backupNames,checkBackup} from './backup-file.mjs'
import {blocksLimit,copyBlocks,isBlocks,openBlocks} from './journal-blocks.mjs'
import {favoriteMealSource} from './meal-favorites.mjs'

export function journalDeletionCount(history){
  const metadata=new Set(),mealIds=new Set()
  for(const row of history){
    const {id,value}=row
    if(value?.amounts)mealIds.add(id)
    if(value?.kind==='schedule'&&
      (value.data.overview||value.data.trends||value.data.usageV1||value.data.budgetV1||value.data.targetRangesV1||favoriteMealSource(row)))metadata.add(id)
  }
  return history.filter(({id,value})=>value===null&&(!metadata.has(id)||mealIds.has(id))).length
}

// Never hand out a local block index as a portable backup. A locked journal has
// no events here, so a large one is copied block by block.
export async function exportBackup(snapshot,events,keys,io){
  const saved=JSON.parse(snapshot)
  if(saved.segmented&&!keys)return copyBlocks(snapshot,io)
  const file=saved.segmented?await seal(events,keys):saved.blob
  checkEnvelope(file)
  return file
}

export const backupLimit=blocksLimit
export async function readBackup(file,kind='journal'){
  if(!file)throw Error('Choose '+backupNames[kind]+'.')
  if(file.size>(kind==='chats'?journalLimit:backupLimit))throw Error('This file is too large. Choose '+backupNames[kind]+'.')
  const text=await file.text()
  if(kind!=='journal'||!isBlocks(text))checkBackup(text,kind)
  return text
}
export async function openBackup(file,pass){
  const large=isBlocks(file)
  if(!large)checkBackup(file,'journal')
  try{return await (large?openBlocks:openJournalFile)(file,pass)}
  catch(error){
    if(error.wrongPassword&&!large&&await unseal(file,pass,chatPurpose).then(()=>true,()=>false))
      throw Error('This is a chat backup. It has no meals. Choose a journal backup (.enc) here, or use Import chats for this file.')
    if(error.wrongPassword)throw Error('That Password does not open this backup, or the file is damaged. Try again or choose another file.')
    throw error
  }
}

const dayFormat=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric'})
const showDay=day=>dayFormat.format(new Date(day))
const count=(n,word)=>n+' '+word+(n===1?'':'s')
function mealDates(ids,{current}){
  const days=[...new Set([...ids].flatMap(id=>current.get(id).value?.local.slice(0,10)??[]))].sort()
  return !days.length?'':days.length<4?' ('+days.map(showDay).join('; ')+')':
    ' on '+days.length+' days ('+showDay(days[0])+' to '+showDay(days.at(-1))+')'
}
export function describeBackup(events){
  const meals=savedMeals(events)
  return 'Backup checked. It holds '+count(meals.size,'meal')+mealDates(meals,view(events))+'.'
}
// Compare what a person sees before and after, never revisions.
function describe(events,next){
  const before=view(events),after=view(next),had=savedMeals(events),has=savedMeals(next)
  const added=[...has].filter(id=>!had.has(id)),removed=[...had].filter(id=>!has.has(id)).length
  const old=new Map(before.entries.map(meal=>[meal.id,meal.version]))
  const edited=after.entries.filter(meal=>old.has(meal.id)&&old.get(meal.id)!==meal.version).length
  const settings=Object.entries(before.values).some(([kind,data])=>after.values[kind]&&JSON.stringify(after.values[kind])!==JSON.stringify(data))
  const when=mealDates(added,after)
  const result=[added.length&&count(added.length,'meal')+' added'+when,edited&&count(edited,'meal')+' updated',
    removed&&count(removed,'meal')+' deleted'].filter(Boolean).join(', ')||'no meals changed'
  const lines=['Add '+(added.length?count(added.length,'meal')+when:'this backup')+'?']
  if(!added.length&&!edited&&!removed)lines.push('It has no new meals. It adds saved details such as earlier versions, targets, reports or favorites.')
  if(edited)lines.push(count(edited,'meal')+' already here will change to a newer version from the backup.')
  if(removed)lines.push(count(removed,'meal')+' already here will be deleted, because the backup records a later deletion.')
  lines.push((edited||removed?'All other meals':'Meals')+' in this journal stay as they are.')
  if(settings)lines.push('Newer targets or settings in the backup replace the current ones.')
  return {after,lines,result}
}

// Preview the exact union before asking for confirmation. Callers commit it
// using the destination journal's keys and the normal stale-tab guard.
export async function planRestore(events,file,pass){
  const restored=await openBackup(file,pass)
  const next=mergeHistory(events,restored.events)
  const added=next.length-events.length
  const enriched=restoredFollowUps(events,next)
  if(!added&&!enriched)return {added,next:events,message:'Everything in this backup is already in this journal. Nothing was changed.'}
  const {after:{unusable,conflicts},lines,result}=describe(events,next)
  if(enriched)lines.push('It also restores missing follow-up details and amounts you set yourself.')
  if(conflicts.size)lines.push(count(conflicts.size,'item')+(conflicts.size===1?' has':' have')+' more than one version. Afterwards, choose which to keep at the top of your journal. Totals leave out undecided meals.')
  if(unusable.size)lines.push('Incompatible items ('+[...unusable].join(', ')+') will remain in history. New summaries will pause.')
  return {
    next,added,enriched,message:lines.join('\n'),
    done:'Import finished: '+result+'. Close Settings to see your journal'+(conflicts.size?' and choose which versions to keep.':'.'),
    async commit({check,save,read}){
      check()
      await save(next)
      try{
        const saved=await read()
        if(saved.length!==next.length||saved.some((row,i)=>JSON.stringify(row)!==JSON.stringify(next[i])))
          throw Error('The saved revisions differ.')
      }catch{
        throw Error('Backup restore verification failed. Reopen the journal and review the backup again.')
      }
      check()
    }
  }
}
