import {eraseDrive} from '../../src/drive-deletion.mjs'
import {eraseAccountRecovery} from '../lib/password-recovery.js'
import {validMode,validOperation} from '../../vip/deletion.mjs'
import {accountHash,control,deletionReceipt,denied,driveAccountHash,envelope,googleIdentity,renewGoogle,
  reply,requestOrigin,serviceConfig,temporary,tokenError} from './deletion-auth.js'

const files='https://www.googleapis.com/drive/v3/files'
const commandError=state=>reply({error:state.error},state.status)
const reauthenticate=()=>reply({error:'deletion_reauthenticate'},401)

async function cleanDrive(proof,token,send){
  const deadline=AbortSignal.timeout(20000)
  const check=()=>deadline.throwIfAborted()
  const call=async(url,method='GET')=>{
    check()
    const response=await send(url,{method,redirect:'manual',cache:'no-store',
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.any([deadline,AbortSignal.timeout(6000)])})
    if(!response.ok&&response.status!==404)throw Error('Drive deletion request failed')
    return response
  }
  const query=async spaces=>{
    const result=[],seen=new Set()
    let pageToken
    do{
      const search=new URLSearchParams({spaces,pageSize:'100',
        fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,parents,ownedByMe,appProperties)'})
      if(pageToken)search.set('pageToken',pageToken)
      const page=await (await call(files+'?'+search)).json()
      if(!Array.isArray(page?.files)||page.files.some(file=>!file||typeof file!=='object')||page.incompleteSearch||
        page.nextPageToken!=null&&(typeof page.nextPageToken!=='string'||seen.has(page.nextPageToken)))throw Error('Incomplete Drive listing')
      result.push(...page.files)
      pageToken=page.nextPageToken
      if(pageToken)seen.add(pageToken)
    }while(pageToken)
    return result
  }
  const verifyAccount=async()=>{
    check()
    const user=await googleIdentity(token,send)
    if(await accountHash(user.permissionId)!==proof.account)throw Error('Drive account changed')
  }
  return eraseDrive({query,check,verifyAccount,
    remove:async id=>(await call(files+'/'+id,'DELETE')).ok,
    exists:async id=>(await call(files+'/'+id+'?fields=id')).ok
  })
}

async function revokeGoogle(refresh,send){
  const response=await send('https://oauth2.googleapis.com/revoke',{method:'POST',redirect:'manual',
    body:new URLSearchParams({token:refresh}),signal:AbortSignal.timeout(7500)})
  if(response.ok)return
  // A lost response can leave Google revoked while the operation remains pending.
  if(response.status===400&&(await response.json().catch(()=>null))?.error==='invalid_token')return
  throw Error('Google revocation unavailable')
}

async function begin(data,box,env,service,send){
  if(!validMode(data.mode)||!/^[a-f0-9]{64}$/.test(data.accountId))return reply({error:'invalid_deletion'},400)
  let proof
  try{proof=await box.open(data.ticket)}catch{return denied()}
  if(proof.kind!=='session')return denied()
  if(proof.account){
    if(data.accountId!==proof.driveAccount)return denied()
    const existing=await control(service,proof.account,'state',{},send)
    if(existing.error)return commandError(existing)
    const sameGeneration=existing.generation===proof.generation+1||
      existing.state==='complete'&&existing.generation===proof.generation
    // The original proof can replay its receipt even after Google revoked it.
    if(sameGeneration&&existing.operationId===data.operationId&&existing.mode===data.mode)
      return reply(await deletionReceipt(box,proof,existing))
    if(existing.state==='pending'||existing.generation!==proof.generation)return reply({error:'deletion_conflict'},409)
  }
  // Creating a new fence requires a currently valid Google grant, even when
  // the account is already bound in the encrypted ticket.
  const value=await renewGoogle(env,proof.refresh,send)
  if(value.error)return tokenError(value.error)
  const {permissionId}=await googleIdentity(value.access_token,send)
  const [account,driveAccount]=await Promise.all([accountHash(permissionId),driveAccountHash(permissionId)])
  if(data.accountId!==driveAccount||proof.account&&proof.account!==account)return denied()
  proof={...proof,account,driveAccount,refresh:value.refresh_token||proof.refresh}
  const state=await control(service,proof.account,'begin',
    {operationId:data.operationId,mode:data.mode,generation:proof.generation},send)
  if(state.error)return commandError(state)
  return reply(await deletionReceipt(box,proof,state))
}

export async function deleteAccountData(request,env,send=fetch){
  const origin=requestOrigin(request),secret=env.GOOGLE_CLIENT_SECRET,client=env.GOOGLE_CLIENT_ID
  if(!origin)return denied()
  if(!secret||!client)return temporary()
  try{
    const service=serviceConfig(env)
    if(!service)return temporary()
    const data=await request.json().catch(()=>null)
    if(!['begin','status','finalize'].includes(data?.action)||!validOperation(data.operationId))return reply({error:'invalid_deletion'},400)
    const box=await envelope(secret,origin,client)
    if(data.action==='begin')return await begin(data,box,env,service,send)
    let proof
    try{proof=await box.open(data.deletionTicket)}catch{return denied()}
    if(proof.kind!=='deletion'||proof.operationId!==data.operationId)return denied()
    const details={operationId:proof.operationId,generation:proof.generation}
    const state=await control(service,proof.account,'status',details,send)
    if(state.error)return commandError(state)
    if(data.action==='status'||state.state==='complete')return reply(await deletionReceipt(box,proof,state))
    const lock={...details,lease:crypto.randomUUID()}
    const locked=await control(service,proof.account,'lock',lock,send)
    if(locked.error)return commandError(locked)
    if(locked.operationId!==proof.operationId||locked.generation!==proof.generation)return denied()
    if(!locked.locked)return reply(await deletionReceipt(box,proof,locked))
    try{
      let progress
      if(locked.step==='revoke-old'){
        await revokeGoogle(proof.refresh,send)
        const advanced=await control(service,proof.account,'old-revoked',lock,send)
        if(advanced.error)return commandError(advanced)
        return reply(await deletionReceipt(box,proof,advanced))
      }
      if(locked.step==='reauthorize'){
        // The cleanup grant must come from a fresh code exchange after revoking
        // the old Drive grant. An already-issued bearer cannot run the sweep.
        if(!proof.cleanup)return reauthenticate()
        const value=await renewGoogle(env,proof.refresh,send)
        if(value.error)return value.error==='reconnect'?reauthenticate():tokenError(value.error)
        proof.refresh=value.refresh_token||proof.refresh
        progress=await cleanDrive(proof,value.access_token,send)
        if(!progress.complete)return reply({...await deletionReceipt(box,proof,locked),drive:progress})
        const advanced=await control(service,proof.account,'drive-done',lock,send)
        if(advanced.error)return commandError(advanced)
      }
      await revokeGoogle(proof.refresh,send)
      if(env.PASSWORD_RECOVERY_DB)await eraseAccountRecovery(env.PASSWORD_RECOVERY_DB,proof.driveAccount,proof.generation)
      else if(env.PASSWORD_RECOVERY_SECRET)throw Error('Password recovery database unavailable')
      const complete=await control(service,proof.account,'complete',lock,send)
      if(complete.error)return commandError(complete)
      return reply({...await deletionReceipt(box,proof,complete),...(progress&&{drive:progress})})
    }finally{
      await control(service,proof.account,'unlock',lock,send).catch(()=>{})
    }
  }catch{return temporary()}
}
export const onRequest=({request,env})=>deleteAccountData(request,env)
