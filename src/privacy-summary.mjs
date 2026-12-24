export const autoApproved=schedule=>schedule.autoAI===true&&schedule.dailyFoods===true&&
  schedule.foodProfile===true&&schedule.weeklyFoods===true

export const autoDisclosure='The scheduled provider receives your full goal, current and previous nutrient statistics and shorter summaries. Daily reports include meal names and categories. Weekly reports send a limited list of meal names with days and counts to create Food Profile and My foods in one request. Longer reports use AI food labels and counts. Notes and photos are excluded. Each request can use API credits or VIP quota. Longer requests can cost more. If you enable AI response repair, each report can use up to two extra paid requests.'

// Only describe settings and routes. Never put content, identifiers or key values in the panel.
export function dataRoutes({drive,synced,manual,providers,primary,targets=primary,chat,schedule,background,repair}){
  const rows=[]
  rows.push(['Journal',drive?
    'Encrypted in this browser. Google Drive sync '+(synced?'complete.':'pending.'):
    'Encrypted in this browser. Switching off sync leaves earlier Drive copies in place.'])
  const route=id=>providers[id]?.vip?'OpenDoers → OpenAI (VIP)':id==='gemini'?'Direct to Google Gemini':'Direct to OpenAI'
  const destination=id=>providers[id]?.ready?route(id):'Not connected'
  const names={openai:'OpenAI',gemini:'Gemini'}
  const keys=[]
  for(const [id,p] of Object.entries(providers)){
    if(p.key)keys.push(names[id]+(p.synced?' · encrypted copy in Drive':' · this tab only'))
    if(p.vip)keys.push('VIP · managed by OpenDoers')
  }
  const enabled=!manual&&Object.values(providers).some(p=>p.ready)
  if(enabled){
    rows.push(['Estimates',destination(primary)],['Target suggestions',destination(targets)],['Chat',destination(chat)])
    const reports=schedule.autoAI===false?'Off':!autoApproved(schedule)?'Ask before sending meal names':destination(schedule.provider)
    rows.push(['Auto Yummary',reports])
    rows.push(['Response repair',repair===true?
      'Local + AI · The same provider can reformat a reply and retry the original request once, including any photos. Applies to meals, targets and Yummary.':'Local only · No extra requests.'])
    if(providers.openai.ready&&!providers.openai.vip)
      rows.push(['OpenAI background processing',background?'On · OpenAI stores requests and replies for recovery. Temporary chats are excluded.':'Off for personal requests.'])
    rows.push(['Shared with AI','The selected provider receives text, photos and context. Daily and weekly AI summaries include meal names. Chat can include earlier messages and photos.'+
      (providers.openai.vip?' OpenDoers also processes VIP requests.':'')])
  }else rows.push(['AI requests',manual?'Off · Manual only':'No AI connected'])
  rows.push(['API keys',keys.join('\n')||'No personal key loaded'])
  if(drive)rows.push(['Drive services','OpenDoers handles sign-in, checks membership and reserves automatic reports using a hash.'])
  rows.push(['AI usage','Request metadata, including temporary chat usage, stays in your encrypted journal. No message text or photos in the usage log. Hosting and AI services may keep operational logs.'])
  return rows
}

export function cacheLocation(cache){
  if(!cache)return 'Could not check this browser’s photo settings.'
  if(!cache.meal&&!cache.chat)return 'Both caches are off.'
  return 'Encrypted in this browser. Meals '+(cache.meal?'up to 24 hours':'off')+' · Chat '+(cache.chat?'up to 30 days':'off')+'.'
}

export function chatLocation(settings,drive){
  if(!settings)return 'Could not check chat settings.'
  if(settings.limit===0)return 'Saving is off.'
  const limit=settings.limit==='all'?'All chats':'Latest '+settings.limit
  return limit+' · encrypted in this browser'+(drive&&!settings.local?' with Drive sync.':'.')
}
