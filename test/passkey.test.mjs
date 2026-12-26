import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,importMaterial,seal,unseal} from '../src/core.mjs'
import {confirmPassphrase,registerDevice,protectDevice,verifyDevice,verifyDeviceMaterial} from '../src/passkey.mjs'
import {deviceUpdate} from '../src/device.mjs'
import {faceIDReady,lockMinutes,lockDue,foregroundPrompt} from '../src/privacy-controls.mjs'
import {authenticator} from './passkey-fixture.mjs'

const slot='journal A',pass='Fictional oats only',keys=await derive(pass)
const value=await confirmPassphrase(pass,keys)
async function setup(){
  const client=authenticator()
  const registered=await registerDevice(client)
  const record=await protectDevice(slot,registered,value,client)
  return {client,record}
}

test('passkey protects the same non-exportable journal key and binds it to one profile',async()=>{
  const {client,record}=await setup()
  const saved=deviceUpdate(keys,'protect',record)
  assert(!saved.key&&!saved.raw&&!saved.salt)
  for(const secret of [pass,value.raw])assert(!JSON.stringify(saved).includes(secret))
  const local=await seal([],keys)
  const reopened=await verifyDevice(slot,structuredClone(saved),client)
  assert.equal(reopened.key.extractable,false)
  assert.deepEqual((await unseal(local,reopened)).events,[])
  const [create,setupGet,unlock]=client.calls
  assert.equal(create.authenticatorSelection.authenticatorAttachment,'platform')
  assert.equal(create.authenticatorSelection.userVerification,'required')
  assert.equal(unlock.userVerification,'required')
  assert.deepEqual(unlock.allowCredentials,setupGet.allowCredentials)
  assert.deepEqual(unlock.extensions,setupGet.extensions)
  assert.notDeepEqual(unlock.challenge,setupGet.challenge)
  await assert.rejects(verifyDevice('journal B',saved,client))
  await assert.rejects(verifyDevice(slot,{...saved,wrapped:saved.verifier},client))
  await assert.rejects(verifyDevice(slot,saved,authenticator(2)))
})

test('wrong passphrase, missing PRF, cancellation and failed user verification cannot unlock',async()=>{
  await assert.rejects(confirmPassphrase('wrong one',keys),{wrongPassword:true,message:'That Password is not correct. Try again.'})
  const {client,record}=await setup()
  const canceled=async()=>{throw new DOMException('declined','NotAllowedError')}
  await assert.rejects(registerDevice({create:canceled}),/canceled/)
  await assert.rejects(registerDevice({create:async()=>({rawId:new ArrayBuffer(16),getClientExtensionResults:()=>({})})}),/PRF/)
  await assert.rejects(verifyDevice(slot,record,{get:canceled}),/canceled/)
  for(const modify of [
    result=>new Uint8Array(result.response.authenticatorData).fill(0),
    result=>result.getClientExtensionResults=()=>({}),
    result=>result.getClientExtensionResults=()=>({prf:{results:{first:new ArrayBuffer(32)}}})
  ]){
    const bad={get:async options=>{const result=await client.get(options);modify(result);return result}}
    await assert.rejects(verifyDevice(slot,record,bad))
  }
})

test('Password reset needs a fresh verification with the enrolled protected key',async()=>{
  const {client,record}=await setup()
  const saved=deviceUpdate(keys,'protect',record)
  const ciphertext=await seal([],keys)
  await verifyDevice(slot,saved,client)
  const used=client.calls.at(-1)
  const confirmed=await verifyDeviceMaterial(slot,saved,client)
  assert.notDeepEqual(client.calls.at(-1).challenge,used.challenge)
  assert.deepEqual((await unseal(ciphertext,await importMaterial(confirmed))).events,[])
  await assert.rejects(verifyDeviceMaterial(slot,saved,{get:async()=>null}),/canceled/)
  await assert.rejects(verifyDeviceMaterial('other journal',saved,client))
  assert.equal(await verifyDeviceMaterial(slot,deviceUpdate(saved,'delete'),client),undefined)
})

test('logout removes wrapped key, retains verification and rejects concurrent trust downgrades',async()=>{
  const {client,record}=await setup()
  assert.throws(()=>deviceUpdate(record,'put',keys),/changed/)
  const signedOut=deviceUpdate(record,'delete')
  assert(!signedOut.wrapped&&!signedOut.key)
  assert.throws(()=>deviceUpdate(signedOut,'put',keys,record.revision),/changed/)
  assert.throws(()=>deviceUpdate(signedOut,'protect',record,record.revision),/changed/)
  assert.equal(await verifyDevice(slot,signedOut,client),undefined)
  await assert.rejects(protectDevice(slot,signedOut,value,authenticator(2)))
  const updated=await protectDevice(slot,signedOut,value,client)
  const restored=deviceUpdate(signedOut,'protect',updated,signedOut.revision)
  const unlocked=await verifyDevice(slot,restored,client)
  assert.throws(()=>deviceUpdate(restored,'put',unlocked,updated.revision),/Invalid/)
  assert.throws(()=>deviceUpdate(undefined,'put',unlocked),/Invalid/)
  assert.throws(()=>deviceUpdate(restored,'forget',null,record.revision),/changed/)
  assert.equal(deviceUpdate(restored,'forget',null,updated.revision),undefined)
  assert.equal(deviceUpdate(unlocked,'delete'),undefined)
})

test('auto-lock handles delayed timers, exact boundaries and clock rollback',()=>{
  assert(!lockDue(null,0,20))
  assert(lockDue(20,0,20))
  assert(lockDue(20,5,19))
  for(const minutes of [1,2,3,5,17,36000]){
    assert(!lockDue(10,minutes,minutes*60000+9))
    assert(lockDue(10,minutes,minutes*60000+10))
    assert(lockDue(10,minutes,minutes*60000+50000))
  }
})

test('Face ID auto-lock requires a current enrolled key and defaults to two minutes',async()=>{
  const {record}=await setup()
  assert(faceIDReady(record,keys))
  assert(!faceIDReady(undefined,keys))
  assert(!faceIDReady(keys,keys))
  assert(!faceIDReady(record,null))
  assert(!faceIDReady(record,{salt:'rekeyed'}))
  assert(!faceIDReady(deviceUpdate(record,'delete'),keys))
  for(const saved of [null,undefined,'','bad','-1','1.5','2e2',' ','9007199254740991'])assert.equal(lockMinutes(saved),1)
  assert.equal(lockMinutes('',null),null)
  assert.equal(lockMinutes('007'),7)
  for(const minutes of [0,1,2,3,4,5,17,36000])assert.equal(lockMinutes(String(minutes)),minutes)
})

test('an automatic Face ID request waits for foreground and consumes each prompt only once',()=>{
  let visible=false,calls=0
  const prompt=foregroundPrompt(()=>visible)
  const request=()=>{calls++;prompt.run()}
  prompt.request(request)
  prompt.run()
  assert.equal(calls,0)
  visible=true
  prompt.run()
  prompt.run()
  assert.equal(calls,1)
  prompt.request(request)
  assert.equal(calls,2)
  visible=false
  prompt.request(request)
  prompt.cancel()
  visible=true
  prompt.run()
  assert.equal(calls,2)
})
