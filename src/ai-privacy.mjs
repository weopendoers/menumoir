// Device preferences only. Never persist a credential or a membership decision.
export function readAIPrivacy(storage,slot){
  try{
    const saved=storage.getItem(slot+':ai-privacy')
    if(saved===null)return {background:true,personal:false,manual:false,repair:false}
    const {background,personal,manual,repair=false}=JSON.parse(saved)
    if([background,personal,manual,repair].every(v=>typeof v==='boolean'))return {background,personal,manual,repair}
  }catch{}
  // Do not resume paid requests with unknown settings.
  return {background:true,personal:true,manual:true,repair:false}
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
    try{storage.setItem(slot+':ai-privacy',JSON.stringify(next))}
    catch{throw Error('Could not save AI preferences. Check browser storage and try again.')}
  }
  return next
}
