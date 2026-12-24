// Only fixed UI copy reaches the notification. Sync messages can contain service errors.
function storageFeedback(sync){
  if(sync?.sample)return 'Sample changes reset on reload.'
  switch(sync?.state){
    case 'local':return 'This browser only.'
    case 'syncing':return 'Syncing to Drive.'
    case 'synced':return sync.message==='Journal synced. API keys could not sync. Try Sync now.'?
      'Journal synced. API keys could not sync. Try Sync now.':'Synced to Drive.'
    case 'pending':return sync.message==='Saved locally. Reconnect Drive in Settings → Storage & sync.'?
      'Reconnect Drive in Settings → Storage & sync.':'Drive sync pending.'
    case 'offline':return 'Offline. Drive sync resumes when connected.'
    case 'failed':return 'Drive sync failed. Open Settings → Storage & sync.'
    case 'blocked':return 'Another tab changed the journal. Lock and reopen before editing.'
    default:return 'Couldn’t check storage status.'
  }
}

export function saveFeedback(result,sync,{refreshFailed=false}={}){
  let action='Changes saved.'
  if(result?.kind==='meal'){
    action=result.edited?'Meal updated.':'Meal added.'
    if(result.pending)action+=' Estimate pending.'
  }else if(result?.kind==='goal')action='Goal saved.'
  else if(result?.kind==='schedule')action='Schedule saved.'
  const parts=[action,storageFeedback(sync)]
  if(result?.photo==='limit')parts.push('Photos expired or exceeded the cache limit.')
  if(result?.photo==='failed')parts.push('Photos could not be cached.')
  if(refreshFailed)parts.push('Couldn’t refresh this view. Open it again to see your changes.')
  return parts.join(' ')
}
