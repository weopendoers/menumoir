import {formatter,repairSource} from '../src/response-repair.mjs'
import {openAIUsage} from '../src/token-usage.mjs'
import {issue,member,redeem} from './invitations.mjs'
import {managedChat} from './chat.mjs'
import {openAI} from '../src/openai.mjs'
import {modelNames} from '../src/api.mjs'
import {activeGeneration,deletionControl,validGeneration} from './deletion.mjs'

const utf8=value=>new TextEncoder().encode(value)
const reply=(data,status=200,extra={})=>Response.json(data,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra
}})
const deny=()=>reply({error:'Sign in with an invited Google account.'},403)
const target='https://menumoir.weopendoers.org/vip/'
const retired="self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil((async()=>{await self.registration.unregister();for(const c of await self.clients.matchAll({type:'window',includeUncontrolled:true}))await c.navigate('"+target+"')})()))"
function providerError(code,upstream){
  const reasons=new Map([
    ['model_not_found','This API project cannot use the selected model.'],
    ['unsupported_value','OpenAI does not support a selected option for this model.'],
    ['invalid_api_key','OpenAI rejected the configured project key.'],
    ['insufficient_quota','This API project has insufficient quota.'],
    ['rate_limit_exceeded','The OpenAI rate limit was reached.']
  ])
  return reasons.get(code)||'OpenAI returned HTTP '+upstream.status+'. Check model access and billing.'
}

async function checkModels(key,provider){
  try{
    const response=await provider('https://api.openai.com/v1/models',{
      method:'GET',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+key}
    })
    const body=await response.json().catch(()=>null)
    if(response.status===403)return reply({error:'This project does not allow listing models. Estimate permissions may differ.'},403)
    if(!response.ok)return reply({error:providerError(body?.error?.code,response)},422)
    if(!Array.isArray(body?.data))throw Error()
    const available=new Set(body.data.map(item=>item.id))
    return reply({models:Object.keys(modelNames).filter(name=>available.has(name))})
  }catch{return reply({error:'Could not check OpenAI access. No estimate was requested.'},502)}
}

export async function handle(req,env,provider=fetch){
  const {pathname}=new URL(req.url)
  if(req.method==='GET'&&pathname==='/sw.js')return new Response(retired,{headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}})
  if(['GET','HEAD'].includes(req.method)&&!pathname.startsWith('/api/')){
    // Explicit empty fragment prevents propagation of legacy invitation fragments.
    return Response.redirect(target+'#',302)
  }
  if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return deny()
  const id=req.headers.get('X-Member')||'',admin=req.headers.get('X-Admin')==='1'
  const secret=env.MEMBERSHIP_SECRET
  if(!/^[a-f0-9]{64}$/.test(secret)||!/^[a-f0-9]{64}$/.test(id))return deny()
  const given=utf8(req.headers.get('Authorization')||''),expected=utf8('Bearer '+secret)
  if(given.length!==expected.length||!(crypto.subtle.timingSafeEqual?
     crypto.subtle.timingSafeEqual(given,expected):given.every((x,i)=>x===expected[i])))return deny()
  const length=Number(req.headers.get('content-length')||0)
  if(length>(['/api/estimate','/api/chat'].includes(pathname)?45000000:4096))return deny()
  if(pathname.startsWith('/api/deletion/')){
    const action=pathname.slice('/api/deletion/'.length)
    if(!['state','begin','status','lock','unlock','old-revoked','drive-done','complete'].includes(action))return deny()
    return deletionControl(env.DB,id,action,await req.json(),reply)
  }
  // A Pages deployment from before generation support can authorize only generation zero.
  const generationText=req.headers.get('X-Generation')??'0', generation=Number(generationText)
  if(!/^\d+$/.test(generationText)||!validGeneration(generation)||
    !(await env.DB.prepare('SELECT 1 WHERE '+activeGeneration).bind(id,generation,id).first()))return deny()
  if(pathname==='/api/status'){
    const active=await member(env.DB,id)
    const counts=admin?await env.DB.prepare(`SELECT count(*)+(SELECT count(*) FROM spent_invitations) AS total,
      count(account_hash)+(SELECT count(*) FROM spent_invitations) AS used FROM invitations`).first():undefined
    return reply({active,admin,counts})
  }
  if(!['/api/redeem','/api/issue','/api/estimate','/api/models','/api/reserve','/api/chat'].includes(pathname))return deny()
  if(env.LIMIT&&!(await env.LIMIT.limit({key:id})).success)return reply({error:'Please wait a minute before another request.'},429)
  // Available to every authenticated Drive user, with no access to the VIP key.
  if(pathname==='/api/reserve'){
    const {period,retry=false}=await req.json()
    if(typeof period!=='string'||!/^[0-9a-f]{64}$/.test(period)||typeof retry!=='boolean')
      return reply({error:'Invalid reservation.'},400)
    const claimKey=generation===0?'Yummary:1:'+id+':'+period:'Yummary:2:'+id+':'+generation+':'+period
    const bytes=await crypto.subtle.digest('SHA-256',utf8(claimKey))
    const hash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
    // Only a user-confirmed manual retry can replace a reservation. Never
    // expire an automatic attempt, even if its device is still offline.
    const [result]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO yummary_claims(claim_hash,claimed_at)
        SELECT ?,unixepoch() WHERE ${activeGeneration}
        ON CONFLICT(claim_hash) DO UPDATE SET claimed_at=excluded.claimed_at
        WHERE ?=1 AND claimed_at<=unixepoch()-300`).bind(hash,id,generation,id,Number(retry)),
      // Generation-zero claims made before ownership was indexed can be
      // attributed only when this verified account requests the exact period.
      env.DB.prepare(`INSERT OR IGNORE INTO yummary_claim_accounts(claim_hash,account_hash)
        SELECT claim_hash,? FROM yummary_claims WHERE claim_hash=? AND ${activeGeneration}`)
        .bind(id,hash,id,generation,id)
    ])
    return reply({granted:result.meta.changes===1})
  }
  if(pathname==='/api/issue'){
    if(!admin)return deny()
    const {count}=await req.json()
    if(!Number.isInteger(count)||count<1||count>25)return reply({error:'Choose 1 to 25 invitations.'},400)
    return reply({codes:await issue(env.DB,count)})
  }
  if(pathname==='/api/redeem'){
    const {code}=await req.json()
    if(await redeem(env.DB,id,code,generation)||await member(env.DB,id))return reply({active:true})
    return reply({error:'Invalid or already used invitation.'},409)
  }
  if(!await member(env.DB,id)||!env.OPENAI_API_KEY)return deny()
  if(pathname==='/api/models')return checkModels(env.OPENAI_API_KEY,provider)
  if(pathname==='/api/chat'){
    try{return await managedChat(req,env.OPENAI_API_KEY,provider)}
    catch{return reply({error:'VIP chat failed. Check usage before retrying.'},422)}
  }
  let failure='',tokenUsage,allowRepair=false
  try{
    const input=await req.json()
    if(!input||typeof input!=='object'||Array.isArray(input)||input.targets&&input.summary)throw Error()
    allowRepair=input.allowRepair===true&&!input.reformat
    if(input.reformat&&(input.model!==formatter.openai||input.effort!=='low'))throw Error()
    // Only the fixed Menumoir schemas, models and destination are allowed.
    const ai=openAI(async(url,options)=>{
      // Workerd rejects the browser's redirect mode. Never follow redirects with the key.
      const upstream=await provider(url,{...options,redirect:'manual'})
      if(!upstream.ok){
        // Discard provider diagnostics here. They can echo private input.
        const body=await upstream.json().catch(()=>null)
        tokenUsage=openAIUsage(body?.usage)
        failure=providerError(body?.error?.code,upstream)
        throw Error('Provider rejected request.')
      }
      return upstream
    })
    ai.configure(env.OPENAI_API_KEY)
    if(input.targets===true)input.legacyTargets=input.allTargets!==true
    const answer=await ai.run(input,{onUsage:value=>{tokenUsage=value}})
    // Cached clients without meal guidance expect a complete estimate or an error.
    if(!input.meal&&input.guidanceMode===undefined&&answer.mode==='clarify')
      throw Error('No food identified. Add portions or try another photo.')
    const result=reply({...answer,tokenUsage})
    return (await result.clone().text()).includes(env.OPENAI_API_KEY)?deny():result
  }catch(error){
    // Only the requesting member can opt into receiving the bounded reply
    // text for a metered repair. Never forward the provider envelope or errors.
    const repairText=allowRepair&&repairSource(error)
    if(repairText&&!repairText.includes(env.OPENAI_API_KEY)&&!repairText.includes(secret))
      return reply({tokenUsage,repairText,error:'Invalid AI reply.'},422)
    const safe=['Check the OpenAI key and model access.','OpenAI quota or rate limit reached. You can still save manually.',
      'No food identified. Add portions or try another photo.','OpenAI returned invalid daily targets. No changes were made.']
    return reply({tokenUsage,error:failure||(safe.includes(error?.message)?error.message:'VIP estimate failed. Check usage before retrying.')},422)
  }
}
export default {fetch:(request,env)=>handle(request,env).catch(()=>reply({error:'Request unavailable.'},503))}
