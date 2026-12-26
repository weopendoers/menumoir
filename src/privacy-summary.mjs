import {deviceName} from './device-name.mjs'

export const autoApproved=schedule=>schedule.autoAI===true&&schedule.dailyFoods===true&&
  schedule.foodProfile===true&&schedule.weeklyFoods===true

export const autoDisclosure='Saving an enabled schedule authorizes automatic requests without individual previews. App updates do not grant consent. The scheduled provider receives your full goal, daily targets, current and previous nutrient statistics and shorter summaries. Daily reports include meal names and categories. Weekly reports send a limited list of meal names with days and counts to create Food Profile and My foods in one request. Longer reports use AI food labels and counts. Notes and photos are excluded. Each request can use API credits or VIP quota. Longer requests can cost more. If you enable AI response repair, each report can use up to two extra paid requests. Drive journals also reserve a hashed period through Menumoir.'

// Only describe settings and routes. Never put content, identifiers or key values in the panel.
export function dataRoutes({drive,synced,state,linked,renewal,member,recovery,trusted,protectedKey,manual,providers,primary,targets=primary,chat,schedule,background,repair}){
  const rows=[]
  const syncStatus={offline:'offline',syncing:'in progress',failed:'failed',blocked:'blocked by another tab'}
  const status=state==='blocked'?syncStatus.blocked:linked===false?'paused · reconnect to sync':synced?'complete':syncStatus[state]||'pending'
  rows.push(['Journal',drive?'Encrypted in this browser. Google Drive sync '+status+'.':
    'Encrypted in this browser. Switching off sync leaves earlier Drive copies in place.'])
  rows.push(['Device access',protectedKey?deviceName+' or system verification protects the saved key. Your Password or older recovery key also works.':
    trusted?'Trusted · Anyone using this browser profile can reopen automatically. Lock journal removes ordinary trust.':
    'Automatic opening is off. Keep your Password or older recovery key safe.'])
  rows.push(['Password recovery',recovery===true?(drive?
    'On at last check · Online reset needs the linked Google account, a security answer and access to the synced journal.':
    'On at last check · Online reset needs the linked Google account, a security answer and this browser’s encrypted journal.'):
    recovery===false?'Off at last check · Add questions in Password recovery.':
    'Unknown · Review your options in Password recovery.'])
  const route=id=>providers[id]?.vip?'OpenDoers → OpenAI (VIP)':id==='gemini'?'Direct to Google Gemini':'Direct to OpenAI'
  const destination=id=>providers[id]?.ready?route(id):'Not connected'
  const names={openai:'OpenAI',gemini:'Gemini'}
  const keys=[]
  for(const id of Object.keys(names)){
    const p=providers[id]||{}
    if(p.key&&(!p.source&&!p.synced||p.source==='tab'))keys.push(names[id]+' · this tab only')
    if(p.device)keys.push(names[id]+(p.source==='device'?' · using encrypted key in this browser':
      p.devicePaused?' · encrypted key in this browser, paused':
      p.deviceUnreadable?' · encrypted key in this browser could not be opened':' · encrypted key in this browser'))
    if(p.synced)keys.push(names[id]+(p.syncUnknown?' · Drive copy unverified':
      p.source==='drive'?' · using encrypted copy in Drive':' · encrypted copy in Drive'))
    if(p.vip)keys.push('VIP · managed by OpenDoers')
  }
  const enabled=!manual&&Object.values(providers).some(p=>p.ready)
  if(enabled){
    rows.push(['AI requests',Object.keys(names).filter(id=>providers[id]?.ready).map(route).join(' · ')])
    rows.push(['Estimates',destination(primary)],['Target suggestions',destination(targets)],['Chat',destination(chat)])
    const reports=schedule.autoAI===false?'Off':!autoApproved(schedule)?'Ask before sending meal names':
      !providers[schedule.provider]?.ready?'Not connected':schedule.review?'Review required before automatic requests can resume':
      destination(schedule.provider)
    rows.push(['Manual Yummary',destination(schedule.provider)],['Auto Yummary',reports])
    rows.push(['Response repair',repair===true?
      'Local + AI · The same provider can reformat a reply and retry the original request once, including any photos. Applies to meals, targets and Yummary.':'Local only · No extra requests.'])
    if(providers.openai?.ready&&!providers.openai.vip)
      rows.push(['OpenAI background processing',background?'On · OpenAI stores requests and replies for recovery. Menumoir requests deletion after retrieval. Interruptions can prevent cleanup. Temporary chats and reformatting skip background storage.':'Off for personal requests.'])
    rows.push(['Shared with AI','The selected provider receives text, photos and context. Selected reference meals share names, notes, nutrients and manual field markers. Daily and weekly AI summaries include meal names. Chat can include earlier messages and photos.'+
      (providers.openai?.vip?' OpenDoers also processes VIP requests.':'')])
  }else rows.push(['AI requests',manual?'Off · Manual only':'No AI connected'])
  rows.push(['API keys',keys.join('\n')||'No personal key loaded'])
  if(drive||linked)rows.push(['Drive services',!linked?'Reconnect to check authorization.':
    (drive?'Connected':'Connected · journal sync off')+(renewal?' · this browser keeps an encrypted connection until you log out.':' · short-lived session.')])
  rows.push(['Membership',!linked||!member?'Not checked for this connection':
    member.unavailable?'Check unavailable · Reconnect Drive to retry.':
    member.active?'VIP member at last check':'No VIP membership at last check'])
  rows.push(['AI usage','Request metadata, including temporary chat usage, goes into the encrypted journal, backups and readable JSON.'+
    (drive?' It syncs with Drive.':'')+' No message text or photos in the usage log. Hosting and AI services may keep operational logs.'])
  return rows
}

export function cacheLocation(cache){
  if(cache?.paused)return 'Saving paused · '+cache.items.length+' saved items. Existing photos keep their usual expiry.'
  if(typeof cache?.meal!=='boolean'||typeof cache.chat!=='boolean')return 'Could not check this browser’s photo settings.'
  if(!cache.meal&&!cache.chat)return 'Both caches are off.'
  return 'Encrypted here. Meals '+(cache.meal?'up to 24 hours, 10 meals or 20 MB':'off')+' · Chat '+(cache.chat?'up to 30 days or 50 MB':'off')+'.'
}

export function chatLocation(settings,drive){
  if(settings?.paused)return 'New chats are temporary. Earlier chats remain saved.'
  if(!settings)return 'Could not check chat settings.'
  if(settings.limit===0)return 'Saving is off.'
  if(settings.limit!=='all'&&(!Number.isSafeInteger(settings.limit)||settings.limit<1))return 'Could not check chat settings.'
  const limit=settings.limit==='all'?'All chats':'Latest '+settings.limit
  return limit+' · encrypted in this browser'+(drive&&!settings.local?' · Drive sync enabled separately.':'.')
}
