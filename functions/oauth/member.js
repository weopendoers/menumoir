import {session} from './session.js'
import {accountHash,googleIdentity} from './deletion-auth.js'

const site='https://menumoir.weopendoers.org'
const error=(message,status=403)=>Response.json({error:message},{status,headers:{'Cache-Control':'no-store'}})
const unavailable=()=>error('VIP service unavailable. Try again later.',503)
export async function membership(request,env,send=fetch){
  if(request.method!=='POST'||new URL(request.url).origin!==site||
     request.headers.get('Origin')!==site||request.headers.get('Content-Type')!=='application/json')return error('Sign in to Menumoir.')
  const service=env.MEMBERSHIP_SERVICE
  if(!env.MEMBERSHIP_SECRET||!/^https:\/\/[a-z0-9.-]+$/i.test(service||''))return unavailable()
  const size=Number(request.headers.get('Content-Length')||0)
  if(size>45000000)return error('Request too large.',413)
  const {ticket,action,input}=await request.json()
  if(!['status','issue','redeem','estimate','models','reserve','chat'].includes(action)||typeof ticket!=='string'||
     ticket.length>12000||!['estimate','chat'].includes(action)&&size>16384)return error('Invalid membership request.',400)
  // Authenticate with our own sealed OAuth grant. Never trust a browser-provided
  // email, account identifier, admin flag, or token issued to another app.
  const auth=await session(new Request(site+'/oauth/session',{method:'POST',
    headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify({ticket})}),env,send)
  if(!auth.ok)return auth.status===401?error('Reconnect Google Drive.',401):unavailable()
  const {token,generation}=await auth.json()
  const user=await googleIdentity(token,send,true)
  const admin=!!env.ADMIN_EMAIL&&user.emailAddress?.toLowerCase()===env.ADMIN_EMAIL.toLowerCase()
  if(action==='issue'&&!admin)return error('Administrator access required.')
  const id=await accountHash(user.permissionId)
  const result=await send(service+'/api/'+action,{method:'POST',cache:'no-store',redirect:'manual',
    headers:{'Content-Type':'application/json','X-Member':id,'X-Admin':admin?'1':'0','X-Generation':String(generation),
      Authorization:'Bearer '+env.MEMBERSHIP_SECRET},body:JSON.stringify(input??{}),
    signal:action==='chat'?AbortSignal.any([request.signal,AbortSignal.timeout(107000)]):AbortSignal.timeout(action==='estimate'?107000:12000)})
  if(action==='chat'&&result.ok&&result.headers.get('Content-Type')?.startsWith('text/event-stream'))
    return new Response(result.body,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
  // Never relay a platform failure page or diagnostic body to the client.
  if(result.status>=500||!result.headers.get('Content-Type')?.includes('application/json'))return unavailable()
  return Response.json(await result.json(),{status:result.status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
}
export const onRequest=({request,env})=>membership(request,env).catch(unavailable)
