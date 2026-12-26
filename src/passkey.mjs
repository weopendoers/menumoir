import {material,importMaterial,seal,unseal,wrongPassword} from './core.mjs'

const random=()=>crypto.getRandomValues(new Uint8Array(32))
const unsupported='This browser or passkey cannot protect local keys. Use a device that supports passkey encryption (PRF).'
export const canceled='Device verification was canceled or unavailable. Try again.'
const context=(slot,record)=>JSON.stringify(['Menumoir device v1',slot,record.id,record.input])
const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)))
const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0))

export async function available(){
  try{
    return !!(globalThis.isSecureContext&&navigator.credentials?.create&&navigator.credentials.get&&
      await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  }catch{return false}
}

// Existing trusted keys are non-extractable. Confirm the passphrase against
// the in-use key before wrapping fresh material, without reading the journal.
export async function confirmPassphrase(pass,keys){
  const value=await material(pass,keys.salt)
  const tag='Menumoir device confirmation v1'
  const proof=await seal(true,keys,tag)
  try{await unseal(proof,await importMaterial(value),tag)}
  catch{throw wrongPassword()}
  return value
}

export async function registerDevice(credentials=navigator.credentials){
  const name='Menumoir '+crypto.randomUUID().slice(0,8)
  let created
  try{
    created=await credentials.create({publicKey:{
      rp:{name:'Menumoir'},user:{id:random(),name,displayName:name},challenge:random(),
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},
      extensions:{prf:{}},attestation:'none',timeout:60000
    }})
  }catch(error){throw Error(error.name==='NotSupportedError'?unsupported:canceled)}
  if(!created?.rawId?.byteLength||!created.getClientExtensionResults().prf?.enabled)throw Error(unsupported)
  return {id:encode(created.rawId),input:encode(random())}
}

// Local key possession, not a server sign-in. The PRF output never leaves
// this operation. A successful prompt alone cannot decrypt the saved key.
async function wrappingKey(record,credentials,signal){
  let result
  try{
    result=await credentials.get({signal,publicKey:{
      challenge:random(),userVerification:'required',timeout:60000,
      allowCredentials:[{type:'public-key',id:decode(record.id),transports:['internal']}],
      extensions:{prf:{eval:{first:decode(record.input)}}}
    }})
  }catch{throw Error(canceled)}
  if(!result||encode(result.rawId)!==record.id||!(new Uint8Array(result.response.authenticatorData)[32]&4))
    throw Error(canceled)
  const bytes=result.getClientExtensionResults().prf?.results?.first
  if(bytes?.byteLength!==32)throw Error(unsupported)
  return {key:await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']),salt:encode(decode(record.input).slice(0,16))}
}

export async function protectDevice(slot,record,value,credentials=navigator.credentials){
  const wrapping=await wrappingKey(record,credentials)
  const tag=context(slot,record)
  // A signed-out device retains only a verifier, so restoring trust still
  // requires the original credential even after the journal key is removed.
  if(record.verifier)await unseal(record.verifier,wrapping,tag+' check')
  const verifier=await seal(true,wrapping,tag+' check')
  const wrapped=await seal(value,wrapping,tag)
  return {id:record.id,input:record.input,verifier,wrapped,journalSalt:value.salt,revision:crypto.randomUUID()}
}

export async function verifyDeviceMaterial(slot,record,credentials=navigator.credentials,signal){
  const wrapping=await wrappingKey(record,credentials,signal)
  const tag=context(slot,record)
  try{
    await unseal(record.verifier,wrapping,tag+' check')
    if(record.wrapped)return await unseal(record.wrapped,wrapping,tag)
  }catch{throw Error('Device key unavailable. Use your Password or older recovery key.')}
}

export async function verifyDevice(slot,record,credentials,signal){
  const value=await verifyDeviceMaterial(slot,record,credentials,signal)
  if(value)return importMaterial(value)
}
