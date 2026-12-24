import {mergeHistory,openJournalFile,restoredFollowUps,seal} from './core.mjs'
import {view} from './journal.mjs'
import {checkEnvelope} from './api.mjs'

// Never hand out a local block index as a portable backup.
export async function exportBackup(snapshot,events,keys){
  const saved=JSON.parse(snapshot)
  const file=saved.segmented?await seal(events,keys):saved.blob
  checkEnvelope(file)
  return file
}

// Preview the exact union before asking for confirmation. Callers commit it
// using the destination journal's keys and the normal stale-tab guard.
export async function planRestore(events,file,pass){
  checkEnvelope(file)
  const restored=await openJournalFile(file,pass)
  const next=mergeHistory(events,restored.events)
  const added=next.length-events.length
  const enriched=restoredFollowUps(events,next)
  if(!added&&!enriched)return {added,next:events,message:'All revisions are already in this journal.'}
  const {unusable,conflicts}=view(next)
  const lines=[]
  if(added)lines.push('Merge '+added+' new revisions, including edits and deletions?')
  if(enriched)lines.push('Restores missing follow-up details and any saved manual protections in '+enriched+' existing '+(enriched===1?'revision.':'revisions.'))
  if(conflicts.size)lines.push('Conflicting records after import: '+conflicts.size+'. Review them before relying on totals.')
  if(unusable.size)lines.push('Incompatible items ('+[...unusable].join(', ')+') will remain in history. New summaries will pause.')
  return {
    next,added,enriched,message:lines.join('\n'),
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
