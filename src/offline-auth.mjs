import {activityScope} from './activity-scope.mjs'
const key='menumoir-oauth-v2'
const appDataScope='https://www.googleapis.com/auth/drive.appdata'
const sites=['https://menumoir-pwa-preview.pages.dev','https://menumoir.weopendoers.org']
export const sameTab=()=>sites.includes(location.origin)
// Consume before the journal router sees a fragment. No OAuth credentials are cached.
if(typeof location!=='undefined'&&location.origin===sites[1]&&location.hash.startsWith('#mmreturn=')){
  const params=new URLSearchParams(location.hash.slice(1))
  history.replaceState(null,'',location.pathname)
  sessionStorage.setItem(key+':return',JSON.stringify({state:params.get('mmreturn'),code:params.get('code')}))
}
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
export async function begin(clientId,context){
  if(!sameTab())throw Error('Open the official Menumoir address to connect Google Drive.')
  if(!navigator.onLine)throw Error('Reconnect before signing in.')
  const vip=location.pathname==='/vip/'
  const state=(location.origin===sites[1]?(vip?'mm3v':'mm3r'):'')+random(),verifier=random()
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))
  const challenge=btoa(String.fromCharCode(...new Uint8Array(digest))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
  sessionStorage.setItem(key,JSON.stringify({state,verifier,context,vip,until:Date.now()+600000,view:location.hash}))
  const recoveryOnly=context?.recoveryOnly===true
  const scope=recoveryOnly?appDataScope:appDataScope+' https://www.googleapis.com/auth/drive.file'
  const query=new URLSearchParams({client_id:clientId,redirect_uri:location.origin+'/oauth-return',scope,
    response_type:'code',access_type:recoveryOnly?'online':'offline',prompt:'select_account consent',include_granted_scopes:'false',
    state,code_challenge:challenge,code_challenge_method:'S256'})
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?'+query)
}
export function returning(){
  if(!sameTab())return
  const raw=sessionStorage.getItem(key+':return')
  if(!raw)return
  sessionStorage.removeItem(key+':return')
  const pending=JSON.parse(sessionStorage.getItem(key)||'null')
  sessionStorage.removeItem(key)
  const data=JSON.parse(raw)
  if(!pending||pending.state!==data.state||pending.until<Date.now()||!data.code)throw Error('Sign-in canceled or expired. Please reconnect Google Drive.')
  if(/^#(goal|daily|trends|log|summaries)$/.test(pending.view))history.replaceState(null,'',pending.view)
  // A saved client may have started a relay sign-in just before an update.
  return {...pending.context,code:data.code,verifier:pending.verifier,relay:pending.relay===true,vip:pending.vip===true}
}
export async function exchange(payload,send=fetch){
  const log=activityScope()
  try{
    const grant=await requestGrant(payload,send)
    if(payload.ticket)log('renewed')
    return grant
  }catch(error){
    if(payload.ticket)log('renewalFailed')
    throw error
  }
}
async function requestGrant(payload,send){
  const response=await send('/oauth/session',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
    cache:'no-store',redirect:'error',body:JSON.stringify({...payload,generationAware:true}),signal:AbortSignal.timeout(22000)})
  if(response.status===409&&payload.code){
    const data=await response.json()
    if(data.error==='deletion_pending')return {deletion:data}
  }
  if(response.status===403)throw Object.assign(Error(payload.recoveryOnly?
    'Sign in again and allow private app-data access to verify your Google account.':
    'Reconnect Google Drive and allow both Menumoir files and private app data.'),{revoked:true})
  if(response.status===401)throw Object.assign(Error('Google sign-in expired. Reconnect Google Drive.'),{revoked:true})
  if(!response.ok)throw Error('Google sign-in temporarily unavailable. Try again when connected.')
  const grant=await response.json()
  if(!grant.token||!Number.isFinite(grant.seconds)||grant.seconds<60||!payload.recoveryOnly&&!grant.ticket)
    throw Error('Could not verify Google access.')
  if(payload.passwordRecovery&&
    (!grant.recoverySession||!/^[a-f0-9]{64}$/.test(grant.recoveryAccount)))
    throw Error('Google sign-in for Password recovery could not be verified. Sign in again.')
  return grant
}

export async function requestDeletion(payload,send=fetch){
  const response=await send('/oauth/delete',{method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',cache:'no-store',redirect:'error',body:JSON.stringify(payload),
    signal:AbortSignal.timeout(105000)})
  if(response.status===401)throw Object.assign(Error('Sign in again to continue deletion.'),{reconnect:true})
  const result=await response.json().catch(()=>null)
  if(!response.ok||!result)throw Error('Could not verify deletion. Retry when connected.')
  return result
}
