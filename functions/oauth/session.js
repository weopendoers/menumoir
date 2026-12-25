import {accountHash,control,deletionReceipt,denied,driveAccountHash,envelope,googleIdentity,googleToken,
  renewGoogle,reply,requestOrigin,serviceConfig,signInOrigin,temporary,tokenError} from './deletion-auth.js'
import {recoveryIdentity} from '../lib/password-recovery.js'

const appDataScope='https://www.googleapis.com/auth/drive.appdata'

export async function session(request,env,send=fetch){
  const origin=requestOrigin(request)
  if(!origin)return denied()
  const secret=env.GOOGLE_CLIENT_SECRET,client=env.GOOGLE_CLIENT_ID
  if(!secret||!client)return temporary()
  try{
    const service=serviceConfig(env)
    const box=await envelope(secret,origin,client)
    const data=await request.json().catch(()=>null)
    const fresh=typeof data?.code==='string'&&data.code.length<4096&&/^[\w-]{64}$/.test(data.verifier)
    // A Picker grant cannot renew a session, change generation or unlock data.
    // Return only the identity for comparison with the current Drive grant.
    if(data?.folderSelection===true){
      if(origin!==signInOrigin||!fresh||!data.code||Object.keys(data).length!==3)return denied()
      const grant=await googleToken(env,{grant_type:'authorization_code',code:data.code,code_verifier:data.verifier,
        redirect_uri:origin+'/oauth-return'},send,'https://www.googleapis.com/auth/drive.file')
      if(grant.error)return tokenError(grant.error)
      const owner=await googleIdentity(grant.access_token,send)
      return reply({accountId:owner.permissionId})
    }
    const recoveryOnly=data?.recoveryOnly===true
    if(recoveryOnly&&(!fresh||data.passwordRecovery!==true))return denied()
    let proof,user,state,value
    if(fresh){
      if(origin!==signInOrigin)return denied()
      value=await googleToken(env,{grant_type:'authorization_code',code:data.code,code_verifier:data.verifier,
        redirect_uri:signInOrigin+'/oauth-return'},send,recoveryOnly?appDataScope:undefined)
    }else{
      try{proof=await box.open(data?.ticket)}catch{return denied()}
      if(proof.kind!=='session'||(!service&&proof.account))return denied()
      if(proof.account){
        state=await control(service,proof.account,'state',{},send)
        if(state.error)return temporary()
        if(state.state==='pending'||state.generation!==proof.generation)return denied()
      }
      value=await renewGoogle(env,proof.refresh,send)
    }
    if(value.error)return tokenError(value.error)
    const refresh=value.refresh_token||proof?.refresh
    if(!recoveryOnly&&!refresh)return denied()
    let generation=0,ticket
    if(service){
      if(!proof?.account)user=await googleIdentity(value.access_token,send)
      const account=proof?.account||await accountHash(user.permissionId)
      state=await control(service,account,'state',{},send)
      if(state.error)return temporary()
      generation=state.generation
      const driveAccount=proof?.driveAccount||await driveAccountHash(user.permissionId)
      if(state.state==='pending'){
        if(fresh&&!recoveryOnly&&data.generationAware===true)
          return reply({error:'deletion_pending',...await deletionReceipt(box,{account,driveAccount,refresh,
            cleanup:state.step==='reauthorize'},state)},409)
        return denied()
      }
      if(fresh?generation>0&&data.generationAware!==true:proof.generation!==generation)return denied()
      if(!recoveryOnly)ticket=proof?.account&&refresh===proof.refresh?data.ticket:await box.issue({kind:'session',account,driveAccount,generation,refresh})
    }else if(!recoveryOnly)ticket=value.refresh_token?await box.legacy(refresh):data.ticket
    const grant={token:value.access_token,seconds:value.expires_in,ticket,...(service?{generation}:{})}
    if(fresh&&data.passwordRecovery===true){
      user??=await googleIdentity(value.access_token,send)
      Object.assign(grant,await recoveryIdentity(env.PASSWORD_RECOVERY_SECRET,origin,user.permissionId,undefined,generation))
    }
    return reply(grant)
  }catch{return temporary()}
}
export const onRequest=({request,env})=>session(request,env)
