import test from 'node:test'
import assert from 'node:assert/strict'
import {saveFeedback} from '../src/web/save-feedback.mjs'

const meal={kind:'meal'}
const local={state:'local'}
test('meal confirmations distinguish adds, updates and unresolved estimates',()=>{
  for(const [flags,expected] of [
    [{},'Meal added.'],[{edited:true},'Meal updated.'],
    [{pending:true},'Meal added. Estimate pending.'],[{edited:true,pending:true},'Meal updated. Estimate pending.']
  ]){
    assert.equal(saveFeedback({...meal,...flags},local),expected+' This browser only.')
  }
  assert.equal(saveFeedback({reportSchedule:{}},local),'Changes saved. This browser only.')
})

test('sync and sample feedback stays actionable without raw journal or service text',()=>{
  const privateText='Private synthetic detail'
  const result={...meal,name:privateText,notes:privateText,photo:privateText}
  for(const [sync,detail] of [
    [{state:'local',sample:true},'Sample changes reset on reload.'],
    [{state:'offline'},'Offline. Drive sync resumes when connected.'],
    [{state:'failed'},'Drive sync failed. Open Settings → Storage & sync.'],
    [{state:'blocked',message:'Another tab changed the journal. Lock and reopen before editing.'},'Another tab changed the journal. Lock and reopen before editing.'],
    [{state:'pending'},'Drive sync pending.'],
    [{state:'syncing'},'Syncing to Drive.'],
    [{state:'synced'},'Synced to Drive.'],
    [{state:'unknown'},'Couldn’t check storage status.']
  ]){
    assert.equal(saveFeedback(result,{message:privateText,...sync}),'Meal added. '+detail)
  }
  assert.equal(saveFeedback(result),'Meal added. Couldn’t check storage status.')
  const reconnect='Reconnect Drive in Settings → Storage & sync.'
  assert.equal(saveFeedback(meal,{state:'pending',message:'Saved locally. '+reconnect}),'Meal added. '+reconnect)
  const keyWarning='Journal synced. API keys could not sync. Try Sync now.'
  assert.equal(saveFeedback(meal,{state:'synced',message:keyWarning}),'Meal added. '+keyWarning)
})

test('cache warnings accompany the saved action and storage status',()=>{
  const offline={state:'offline'}
  const edited={...meal,edited:true}
  assert.equal(saveFeedback({...edited,photo:'limit'},offline),
    'Meal updated. Offline. Drive sync resumes when connected. Photos expired or exceeded the cache limit.')
  assert.equal(saveFeedback({...edited,photo:'failed'},offline),
    'Meal updated. Offline. Drive sync resumes when connected. Photos could not be cached.')
})

test('a stale view preserves the saved action, sync state and cache warning',()=>{
  const sync={state:'failed',message:'Private provider response'}
  const stale={refreshFailed:true}
  assert.equal(saveFeedback({...meal,edited:true,pending:true,photo:'failed'},sync,stale),
    'Meal updated. Estimate pending. Drive sync failed. Open Settings → Storage & sync. Photos could not be cached. Couldn’t refresh this view. Open it again to see your changes.')
  assert.equal(saveFeedback({kind:'goal'},local,stale),
    'Goal saved. This browser only. Couldn’t refresh this view. Open it again to see your changes.')
  assert.equal(saveFeedback({kind:'schedule'},local),'Schedule saved. This browser only.')
})
