import {validGeneration,validMode,validOperation} from '../../vip/deletion.mjs'

export const signInOrigin='https://menumoir.weopendoers.org'
// Saved grants remain bound to their issuing host for renewal and deletion.
const sites=[signInOrigin,'https://menumoir-pwa-preview.pages.dev']
export const bytes=s=>new TextEncoder().encode(s)
export const pack=data=>btoa(String.fromCharCode(...new Uint8Array(data)))
const unpack=text=>Uint8Array.from(atob(text),x=>x.charCodeAt(0))
const scope='https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file'
const prefix='menumoir:grant:v2:'

export const reply=(body,status=200)=>Response.json(body,{status,headers:{
  'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'
}})
export const denied=()=>reply({error:'reconnect'},401)
export const temporary=()=>reply({error:'retry'},503)
export function requestOrigin(request){
  const origin=new URL(request.url).origin
  if(request.method==='POST'&&sites.includes(origin)&&request.headers.get('Origin')===origin&&
    request.headers.get('Content-Type')==='application/json'&&!(Number(request.headers.get('Content-Length'))>16000))return origin
}
export function serviceConfig(env){
  if(!env.MEMBERSHIP_SERVICE&&!env.MEMBERSHIP_SECRET)return
  if(!/^[a-f0-9]{64}$/.test(env.MEMBERSHIP_SECRET||'')||
    !/^https:\/\/[a-z0-9.-]+$/i.test(env.MEMBERSHIP_SERVICE||''))throw Error('Invalid account service configuration')
  return {origin:env.MEMBERSHIP_SERVICE,secret:env.MEMBERSHIP_SECRET}
}
export async function envelope(secret,origin,client){
  const raw=await crypto.subtle.digest('SHA-256',bytes('menumoir:offline:v1:'+secret))
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
  const options=iv=>({name:'AES-GCM',iv,additionalData:bytes(origin+client+scope)})
  return {
    async legacy(refresh){return seal(refresh)},
    async issue(value){return seal(prefix+JSON.stringify(value))},
    async open(value){
      if(typeof value!=='string'||value.length>=12000)throw Error()
      const [iv,data,...extra]=value.split('.')
      if(extra.length||iv.length!==16||!data)throw Error()
      const text=new TextDecoder().decode(await crypto.subtle.decrypt(options(unpack(iv)),key,unpack(data)))
      if(!text.startsWith(prefix))return {kind:'session',generation:0,refresh:text}
      const proof=JSON.parse(text.slice(prefix.length))
      if(!/^[a-f0-9]{64}$/.test(proof.account)||!/^[a-f0-9]{64}$/.test(proof.driveAccount)||!validGeneration(proof.generation)||
        typeof proof.refresh!=='string'||!proof.refresh||
        !(proof.kind==='session'||proof.kind==='deletion'&&validOperation(proof.operationId)))throw Error()
      return proof
    }
  }
  async function seal(value){
    const iv=crypto.getRandomValues(new Uint8Array(12))
    return pack(iv)+'.'+pack(await crypto.subtle.encrypt(options(iv),key,bytes(value)))
  }
}

export async function googleToken(env,fields,send,requiredScope=scope){
  const result=await send('https://oauth2.googleapis.com/token',{method:'POST',redirect:'manual',
    body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,...fields}),
    signal:AbortSignal.timeout(12000)})
  const value=await result.json()
  if(!result.ok)return {error:value.error==='invalid_grant'?'reconnect':'retry'}
  if(typeof value.access_token!=='string'||!value.access_token||!Number.isFinite(value.expires_in))return {error:'reconnect'}
  if(fields.grant_type==='authorization_code'||value.scope!=null){
    const granted=String(value.scope||'').trim().split(/\s+/).sort().join(' ')
    if(granted!==requiredScope)return {error:'drive_permissions'}
  }
  return value
}
export const renewGoogle=(env,refresh,send)=>googleToken(env,{grant_type:'refresh_token',refresh_token:refresh},send)
export function tokenError(error){
  if(error==='drive_permissions')return reply({error},403)
  return error==='reconnect'?denied():temporary()
}
async function digest(value){
  const hash=await crypto.subtle.digest('SHA-256',bytes(value))
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
export const accountHash=id=>digest('Menumoir:vip:account:v1:'+id)
export const driveAccountHash=id=>digest('Menumoir Drive '+id)

export async function googleIdentity(token,send,email=false){
  const response=await send('https://www.googleapis.com/drive/v3/about?fields=user(permissionId'+(email?',emailAddress':'')+')',{
    headers:{Authorization:'Bearer '+token},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(7500)})
  if(!response.ok)throw Error('Google account unavailable')
  const user=(await response.json()).user
  if(typeof user?.permissionId!=='string'||!user.permissionId)throw Error('Google account unavailable')
  return user
}

export async function control(service,account,action,data,send){
  const response=await send(service.origin+'/api/deletion/'+action,{method:'POST',redirect:'manual',cache:'no-store',
    headers:{Authorization:'Bearer '+service.secret,'X-Member':account,'Content-Type':'application/json'},
    body:JSON.stringify(data),signal:AbortSignal.timeout(5000)})
  if(response.status>=500||!response.headers.get('Content-Type')?.includes('application/json'))throw Error('Account service unavailable')
  const state=await response.json()
  if(!response.ok){
    if(response.status===401)return {error:'deletion_expired',status:401}
    if(response.status===409)return {error:'deletion_conflict',status:409}
    throw Error('Account service unavailable')
  }
  if(!(state.state==='active'&&state.generation===0||validGeneration(state.generation)&&state.generation>0&&
    validOperation(state.operationId)&&validMode(state.mode)&&
    (state.state==='pending'&&['revoke-old','reauthorize','revoke'].includes(state.step)||state.state==='complete'&&state.step==='complete')))
    throw Error('Invalid account state')
  return state
}

export async function deletionReceipt(box,proof,state){
  const receipt={operationId:state.operationId,accountId:proof.driveAccount,mode:state.mode,state:state.state,step:state.step,
    generation:state.generation,needsSignIn:state.step==='reauthorize'&&proof.cleanup!==true,
    legacyYummary:true,driveFoldersMayRemain:true}
  if(state.state==='pending'&&proof.refresh)receipt.deletionTicket=await box.issue({
    kind:'deletion',refresh:proof.refresh,account:proof.account,driveAccount:proof.driveAccount,
    generation:state.generation,operationId:state.operationId,cleanup:proof.cleanup===true
  })
  return receipt
}
