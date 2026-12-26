import {material,importMaterial,seal,unseal,openJournalFile,withPassword} from './core.mjs'

export function parseAccess(data){
  const value=JSON.parse(data)
  if(data.length>64000||value?.v!==1||typeof value.account!=='string'||!value.anchor||
    typeof value.salt!=='string'||value.salt.length!==24||typeof value.history!=='string'||
    (value.recovery!==null&&typeof value.recovery!=='string'))throw Error('Invalid journal protection settings.')
  return value
}
const context=(record,role)=>['Menumoir',role,'v1',record.account,record.anchor,record.salt].join(':')
export async function openAccess(record,pass){
  return withPassword(async()=>accessFromMaterial(record,await material(pass,record.salt)))
}
export async function accessFromMaterial(record,current){
  if(current.salt!==record.salt)throw Error('Recovery does not match this journal.')
  const keys=await importMaterial(current)
  const history=await unseal(record.history,keys,context(record,'history'))
  if(!Array.isArray(history))throw Error('Invalid journal protection history.')
  return {keys,current,history}
}
export async function prepareAccess(account,anchor,prior,newPass,nextMaterial){
  const current=nextMaterial||await material(newPass)
  const keys=await importMaterial(current)
  // A new Password can repair interrupted writes and merge older offline edits.
  // No earlier key can unwrap the current key.
  const history=[prior.current,...prior.history]
  const record={v:1,account,anchor,salt:keys.salt,recovery:null}
  record.history=await seal(history,keys,context(record,'history'))
  parseAccess(JSON.stringify(record))
  return {keys,history,record}
}
// A new Drive copy has a new file ID. The open key alone can bind the settings
// to it, so the Password and the older keys keep working.
export async function reanchor(record,anchor,keys){
  const history=await unseal(record.history,keys,context(record,'history'))
  const next={...record,anchor}
  next.history=await seal(history,keys,context(next,'history'))
  parseAccess(JSON.stringify(next))
  return next
}
// The key that sealed a local copy, if this account still holds it.
export async function replicaKeys(salt,access){
  if(salt===access.keys.salt)return access.keys
  const prior=access.history.find(k=>k.salt===salt)
  return prior&&importMaterial(prior)
}
export async function openReplica(data,access,purpose){
  const keys=await replicaKeys(JSON.parse(data).salt,access)
  if(!keys)throw Error('Journal changed. Reconnect and enter the latest Password.')
  return purpose===undefined?openJournalFile(data,keys):unseal(data,keys,purpose)
}
