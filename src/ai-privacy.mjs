// Device preferences only. Never persist a credential or a membership decision.
export function readAIPrivacy(storage,slot){
  try{
    const saved=storage.getItem(slot+':ai-privacy')
    if(saved===null)return {background:false,personal:true,manual:false,repair:false}
    const {background,personal,manual,repair=false,explicit}=JSON.parse(saved)
    if([background,personal,manual,repair].every(v=>typeof v==='boolean')){
      // Old clients wrote their VIP and recovery defaults alongside unrelated
      // edits. Those booleans alone cannot establish affirmative consent.
      return {background:explicit===true&&background,personal:explicit!==true||personal,manual,repair}
    }
  }catch{}
  // Do not resume paid requests with unknown settings.
  return {background:false,personal:true,manual:true,repair:false}
}

export function checkAIPrivacy(storage,slot,previous){
  const current=readAIPrivacy(storage,slot)
  if(Object.keys(current).some(k=>previous[k]!==current[k]))
    throw Error('AI settings changed in another tab. Close and reopen settings to review them.')
}

export function saveAIPrivacy(storage,slot,previous,{background,personal,manual,repair}){
  checkAIPrivacy(storage,slot,previous)
  const next={background,personal,manual,repair:repair===true}
  if(Object.keys(next).some(k=>next[k]!==previous[k])){
    try{
      // Reverting a preference later must not reactivate the prior grant.
      scheduleConsent(storage,slot).revoke()
      storage.setItem(slot+':ai-privacy',JSON.stringify({...next,explicit:true}))
    }catch{throw Error('Could not save AI preferences. Check browser storage and try again.')}
  }
  return next
}

// A synced schedule is not consent to spend through a different browser's
// connection. Keep only the opaque schedule revision and delivery choices.
export function scheduleConsent(storage,slot){
  const key=slot+':ai-schedule'
  const signature=(revision,{provider,background,repair,drive,connection})=>
    JSON.stringify([revision,provider,background,repair,drive,connection])
  return {
    revoke(){
      try{storage.removeItem(key)}
      catch{throw Error('Could not clear automatic AI approval. Check browser storage.')}
    },
    allows(revision,route){
      try{return !!revision&&!!route&&storage.getItem(key)===signature(revision,route)}
      catch{return false}
    },
    save(revision,route){
      try{
        if(revision&&route)storage.setItem(key,signature(revision,route))
        else storage.removeItem(key)
      }catch{throw Error('Schedule saved. Could not save approval in this browser. Review before automatic AI resumes.')}
    }
  }
}
