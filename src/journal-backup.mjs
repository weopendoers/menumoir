import {mergeHistory,openJournalFile,seal} from './core.mjs'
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
  if(!added)return {added:0,next:events,message:'All revisions are already in this journal.'}
  const {unusable,conflicts}=view(next)
  const lines=['Merge '+added+' new revisions, including edits and deletions?']
  if(conflicts.size)lines.push('Conflicting records after import: '+conflicts.size+'. Review them before relying on totals.')
  if(unusable.size)lines.push('Incompatible items ('+[...unusable].join(', ')+') will remain in history. New summaries will pause.')
  return {next,added,message:lines.join('\n')}
}
