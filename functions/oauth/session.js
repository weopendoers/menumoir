import {recoveryIdentity} from '../lib/password-recovery.js'

const sites=['https://menumoir-pwa-preview.pages.dev','https://menumoir.weopendoers.org']
const appDataScope='https://www.googleapis.com/auth/drive.appdata'
const scope=appDataScope+' https://www.googleapis.com/auth/drive.file'
const bytes=s=>new TextEncoder().encode(s)
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}})
const denied=()=>reply({error:'reconnect'},401)
const temporary=()=>reply({error:'retry'},503)
const pack=data=>btoa(String.fromCharCode(...new Uint8Array(data)))
const unpack=text=>Uint8Array.from(atob(text),x=>x.charCodeAt(0))
async function envelope(secret,origin,client){
  const raw=await crypto.subtle.digest('SHA-256',bytes('menumoir:offline:v1:'+secret))
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
  const options=iv=>({name:'AES-GCM',iv,additionalData:bytes(origin+client+scope)})
  return {
    async seal(value){
      const iv=crypto.getRandomValues(new Uint8Array(12))
      return pack(iv)+'.'+pack(await crypto.subtle.encrypt(options(iv),key,bytes(value)))
    },
    async open(value){
      const [iv,data,...extra]=value.split('.')
      if(extra.length||iv.length!==16||!data)throw Error()
      return new TextDecoder().decode(await crypto.subtle.decrypt(options(unpack(iv)),key,unpack(data)))
    }
  }
}
export async function session(request,env,send=fetch){
  const origin=new URL(request.url).origin
  if(request.method!=='POST'||!sites.includes(origin)||request.headers.get('Origin')!==origin||
    request.headers.get('Content-Type')!=='application/json'||Number(request.headers.get('Content-Length'))>16000)return denied()
  const secret=env.GOOGLE_CLIENT_SECRET
  const client=env.GOOGLE_CLIENT_ID
  if(!secret||!client)return temporary()
  const cryptoBox=await envelope(secret,origin,client)
  const data=await request.json().catch(()=>null)
  const auth={client_id:client,client_secret:secret}
  const recoveryOnly=data?.recoveryOnly===true
  let fields
  if(typeof data?.code==='string'&&data.code.length<4096&&/^[\w-]{64}$/.test(data.verifier)){
    fields={grant_type:'authorization_code',code:data.code,code_verifier:data.verifier,redirect_uri:(data.relay===true&&origin===sites[1]?sites[0]:origin)+'/oauth-return'}
  }else if(!recoveryOnly&&typeof data?.ticket==='string'&&data.ticket.length<12000){
    try{fields={grant_type:'refresh_token',refresh_token:await cryptoBox.open(data.ticket)}}catch{return denied()}
  }else return denied()
  try{
    const result=await send('https://oauth2.googleapis.com/token',{method:'POST',redirect:'manual',
      body:new URLSearchParams({...auth,...fields}),signal:AbortSignal.timeout(15000)})
    const value=await result.json()
    if(!result.ok)return value.error==='invalid_grant'?denied():temporary()
    if(!value.access_token||!Number.isFinite(value.expires_in))return denied()
    // A ticket is bound to this exact scope set. Refresh can omit the scope field.
    if(fields.grant_type==='authorization_code'||value.scope!=null){
      const granted=String(value.scope||'').trim().split(/\s+/).sort().join(' ')
      if(granted!==(recoveryOnly?appDataScope:scope))return reply({error:'drive_permissions'},403)
    }
    const ticket=recoveryOnly?undefined:value.refresh_token?await cryptoBox.seal(value.refresh_token):data.ticket
    if(!recoveryOnly&&!ticket)return denied()
    const grant={token:value.access_token,seconds:value.expires_in,ticket}
    if(data.passwordRecovery===true&&fields.grant_type==='authorization_code'){
      const about=await send('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)',{
        headers:{Authorization:'Bearer '+value.access_token},redirect:'manual',signal:AbortSignal.timeout(10000)})
      if(!about.ok)return temporary()
      const id=(await about.json()).user?.permissionId
      if(typeof id!=='string'||!id)return denied()
      Object.assign(grant,await recoveryIdentity(env.PASSWORD_RECOVERY_SECRET,origin,id))
    }
    return reply(grant)
  }catch{return temporary()}
}
export const onRequest=({request,env})=>session(request,env).catch(temporary)
