import {material,importMaterial,seal,unseal,openJournalFile} from './core.mjs'

export function parseAccess(data){
  const value=JSON.parse(data)
  if(data.length>64000||value?.v!==1||typeof value.account!=='string'||!value.anchor||
    typeof value.salt!=='string'||value.salt.length!==24||typeof value.history!=='string'||
    (value.recovery!==null&&typeof value.recovery!=='string'))throw Error('Invalid journal protection settings.')
  return value
}
const context=(record,role)=>['Menumoir',role,'v1',record.account,record.anchor,record.salt].join(':')
export async function openAccess(record,pass,proof){
  const {salt}=record
  let current
  if(proof){
    if(!record.recovery)throw Error('Google recovery was not enabled for this journal.')
    const wrapping=await importMaterial({salt,raw:proof})
    current=await unseal(record.recovery,wrapping,context(record,'recovery'))
  }else current=await material(pass,salt)
  return accessFromMaterial(record,current)
}
export async function accessFromMaterial(record,current){
  if(current.salt!==record.salt)throw Error('Recovery does not match this journal.')
  const keys=await importMaterial(current)
  const history=await unseal(record.history,keys,context(record,'history'))
  if(!Array.isArray(history))throw Error('Invalid journal protection history.')
  return {keys,current,history}
}
export async function prepareAccess(account,anchor,prior,newPass,proof,nextMaterial){
  if(proof||!newPass)throw Error('Use a new passphrase. Legacy Google recovery enrollment is closed.')
  const current=nextMaterial||await material(newPass)
  const keys=await importMaterial(current)
  // A new passphrase can repair interrupted writes and merge older offline edits.
  // No earlier key can unwrap the current key.
  const history=[prior.current,...prior.history]
  const record={v:1,account,anchor,salt:keys.salt,recovery:null}
  record.history=await seal(history,keys,context(record,'history'))
  parseAccess(JSON.stringify(record))
  return {keys,history,record}
}
export async function openReplica(data,access,purpose){
  const salt=JSON.parse(data).salt
  const prior=access.history.find(k=>k.salt===salt)
  const keys=salt===access.keys.salt?access.keys:prior&&await importMaterial(prior)
  if(!keys)throw Error('Journal changed. Reconnect and enter the latest recovery key or passphrase.')
  return purpose===undefined?openJournalFile(data,keys):unseal(data,keys,purpose)
}
