import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {bundle} from '../build.mjs'
import {setupUpdates} from '../src/updates.mjs'
import {installation} from './update-worker.mjs'
import {verifyManifest,verifyProof,verifyRelease} from '../src/attest.mjs'
import {signedDigest} from '../src/attest-sigstore.mjs'

const sha=data=>createHash('sha256').update(data).digest('hex')
const base64=data=>Buffer.from(data).toString('base64')
const json=data=>Buffer.from(JSON.stringify(data))
const hex=data=>Buffer.from(data,'hex')
const commit='a'.repeat(40),repo='https://github.com/weopendoers/menumoir'
const ref='refs/heads/main',path='.github/workflows/verify.yml',workflow=repo+'/'+path+'@'+ref
const run=repo+'/actions/runs/1/attempts/1'
const keys=(namedCurve='prime256v1')=>generateKeyPairSync('ec',{namedCurve})
const ca=keys('secp384r1'),log=keys(),leaf=keys()
const spki=pair=>pair.publicKey.export({type:'spki',format:'der'})
const anchors={fulcio:base64(spki(ca)),rekor:base64(spki(log))}

// Encode fictional test certificates only. No network, real bundles or saved keys.
function field(tag,...parts){
  const data=Buffer.concat(parts),n=data.length
  const length=n<128?[n]:n<256?[129,n]:[130,n>>8,n&255]
  return Buffer.concat([Buffer.from([tag,...length]),data])
}
const sequence=(...parts)=>field(48,...parts)
const ext=(oid,data)=>sequence(field(6,hex(oid)),field(4,data))
function certificate(options){
  const claims={
    8:'https://token.actions.githubusercontent.com',9:workflow,10:commit,11:'github-hosted',
    12:repo,13:commit,14:ref,15:'1501051605',17:'361452249',18:workflow,19:commit,20:'push',21:run,22:'public',
    ...options.claims
  }
  const algorithm=hex('300a06082a8648ce3d040303')
  const tbs=sequence(hex('a003020102020101'),algorithm,
    hex('303731153013060355040a130c73696773746f72652e646576311e301c0603550403131573696773746f72652d696e7465726d656469617465'),
    sequence(field(23,Buffer.from('260101000000Z')),field(23,Buffer.from('260101001000Z'))),
    sequence(),spki(leaf),field(163,sequence(
      ext('551d0f',hex('03020780')),ext('551d25',hex('300a06082b06010505070303')),
      ext('551d11',sequence(field(134,Buffer.from(options.san||workflow)))),
      ...Object.entries(claims).map(([id,value])=>ext('2b0601040183bf3001'+Number(id).toString(16).padStart(2,'0'),field(12,Buffer.from(value)))))))
  return sequence(tbs,algorithm,field(3,Buffer.from([0]),sign('sha384',tbs,(options.ca||ca).privateKey)))
}
function fixture(digest,options={}){
  const statement={
    _type:'https://in-toto.io/Statement/v1',predicateType:'https://slsa.dev/provenance/v1',
    subject:[{name:'checksums.txt',digest:{sha256:digest}}],
    predicate:{buildDefinition:{
      buildType:'https://actions.github.io/buildtypes/workflow/v1',externalParameters:{workflow:{repository:repo,ref,path}},
      internalParameters:{github:{event_name:'push',runner_environment:'github-hosted',repository_id:'1501051605',repository_owner_id:'361452249'}},
      resolvedDependencies:[{uri:'git+'+repo+'@'+ref,digest:{gitCommit:commit}}]
    },runDetails:{builder:{id:workflow},metadata:{invocationId:run}}}
  }
  options.edit?.(statement)
  const payload=json(statement),payloadType='application/vnd.in-toto+json'
  const message=Buffer.concat([Buffer.from('DSSEv1 28 '+payloadType+' '+payload.length+' '),payload])
  const sig=base64(sign('sha256',message,(options.leaf||leaf).privateKey))
  const rawBytes=base64(certificate(options))
  const verifier=base64('-----BEGIN CERTIFICATE-----\n'+rawBytes.match(/.{1,64}/g).join('\n')+'\n-----END CERTIFICATE-----\n')
  const body=base64(json({kind:'dsse',apiVersion:'0.0.1',spec:{
    payloadHash:{algorithm:'sha256',value:sha(payload)},signatures:[{signature:sig,verifier}]
  }}))
  const integratedTime=Date.parse('2026-01-01T00:03:00Z')/1000+(options.delay||0)
  const logID=sha(spki(log)),logIndex=4567890123
  const signedEntryTimestamp=base64(sign('sha256',json({body,integratedTime,logID,logIndex}),(options.log||log).privateKey))
  return {mediaType:'application/vnd.dev.sigstore.bundle.v0.3+json',
    dsseEnvelope:{payload:base64(payload),payloadType,signatures:[{sig}]},
    verificationMaterial:{certificate:{rawBytes},tlogEntries:[{
      logIndex:String(logIndex),integratedTime:String(integratedTime),canonicalizedBody:body,
      logId:{keyId:base64(hex(logID))},kindVersion:{kind:'dsse',version:'0.0.1'},inclusionPromise:{signedEntryTimestamp}
    }]}}
}

test('offline signatures bind the signed time, certificate, payload and exact public workflow',async()=>{
  const digest=sha('example'),proof=fixture(digest)
  assert.equal(await signedDigest(json(proof),commit,anchors),digest)
  await assert.rejects(verifyProof(json({...proof,anchors}),commit),/Could not verify/)
  await assert.rejects(signedDigest(json(proof),'b'.repeat(40),anchors))
  for(const options of [
    {ca:keys('secp384r1')},{leaf:keys()},{log:keys()},{delay:600},{delay:-600},{san:workflow+'-fork'},
    {claims:{8:'https://example.org'}},{claims:{11:'self-hosted'}},{claims:{14:'refs/heads/test'}},{claims:{15:'1'}},
    {edit:s=>s.subject[0].name='release.txt'},{edit:s=>s.subject.push(s.subject[0])},
    {edit:s=>s.predicate.buildDefinition.externalParameters.workflow.path='other.yml'},
    {edit:s=>s.predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit='b'.repeat(40)}
  ])await assert.rejects(signedDigest(json(fixture(digest,options)),commit,anchors))
  for(const edit of [
    p=>p.dsseEnvelope.payload=base64('{}'),
    p=>p.dsseEnvelope.signatures[0].sig=base64('wrong'),
    p=>p.verificationMaterial.certificate.rawBytes=base64(certificate({})),
    p=>p.verificationMaterial.tlogEntries[0].logIndex='1',
    p=>delete p.verificationMaterial.tlogEntries[0].inclusionPromise
  ]){
    const copy=structuredClone(proof)
    edit(copy)
    await assert.rejects(signedDigest(json(copy),commit,anchors))
  }
  const duplicate=Buffer.from('{"mediaType":"fake",'+JSON.stringify(proof).slice(1))
  await assert.rejects(signedDigest(duplicate,commit,anchors))
})

test('signed checksum bytes must cover the exact release manifest and every cached asset',async()=>{
  const site=bundle(''),raw=Buffer.from(site['checksums.txt'])
  const current={...JSON.parse(site['release.txt']),hash:sha(site['release.txt'])}
  const digest=await signedDigest(json(fixture(sha(raw))),commit,anchors)
  await verifyManifest(raw,digest,current)
  await assert.rejects(verifyManifest(Buffer.concat([raw,Buffer.from('\n')]),digest,current),/different checksums/)
  await assert.rejects(verifyManifest(raw,digest,{...current,build:'b'.repeat(20)}),/saved release/)
  for(const bad of [
    raw.toString().replace(/^.+  app\.mjs\n/m,''),
    raw.toString().replace(/^.+  release\.txt$/m,'0'.repeat(64)+'  release.txt'),
    raw.toString().replace(/^.+  app\.mjs$/m,'0'.repeat(64)+'  app.mjs'),
    raw.toString()+raw.toString()
  ])await assert.rejects(verifyManifest(Buffer.from(bad),sha(bad),current),/saved release/)
})

test('failed imports stay local and omit file content from error messages',async()=>{
  await assert.rejects(verifyRelease(null,null,{commit:null}),/no source commit/)
  await assert.rejects(verifyRelease(null,null,{commit}),/Choose both/)
  await assert.rejects(verifyRelease(new Blob([new Uint8Array(131073)]),new Blob(['x']),{commit}),/128 KiB/)
  await assert.rejects(verifyRelease(new Blob(['fictional sensitive text']),new Blob(['x']),{commit}),
    e=>/Could not verify/.test(e.message)&&!e.message.includes('sensitive'))
})

test('worker rechecks only the selected cache even when the host has changed',async()=>{
  const site=bundle(''),app=installation(site)
  for(const page of ['index.html','vip/index.html']){
    for(const id of ['attestProof','attestList','attestCommit','attestUpdate'])assert(site[page].includes('id="'+id+'"'))
  }
  await app.cycle()
  const first=await app.send()
  app.release(bundle('123-demo.apps.googleusercontent.com'))
  const state=await app.send('check',first)
  app.online(false)
  const count=app.requests.length,hash=state.current.hash
  await assert.rejects(app.send('attest',first,{hash}),/changed/)
  await assert.rejects(app.send('attest',state,{hash:state.pending.hash}),/changed/)
  app.corrupt(state.pending)
  const result=await app.send('attest',state,{hash})
  assert.equal(result.verifiedHash,hash)
  assert.deepEqual(await app.send(),state)
  app.corrupt(state.current)
  await assert.rejects(app.send('attest',state,{hash}),/verification failed/)
  assert.equal(app.requests.length,count)
})

test('signature controls focus safe errors, clear selections and recover for another try',async t=>{
  const site=bundle(''),app=installation(site)
  await app.cycle()
  // Give an uncommitted test build a source ID to exercise the file picker.
  const state=await app.send()
  state.current.commit=commit
  const worker={postMessage(data,[port]){
    assert.equal(data.action,'status')
    port.postMessage({state})
  }}
  const nodes=new Map(),events={}
  function control(){
    return {options:[],files:[],querySelector:control,querySelectorAll:()=>[],append(){},replaceChildren(){},
      contains:()=>false,focus(){document.activeElement=this}}
  }
  function get(id){
    if(!nodes.has(id))nodes.set(id,control())
    return nodes.get(id)
  }
  const globals={
    navigator:{onLine:false,serviceWorker:{controller:worker,addEventListener:(event,fn)=>events[event]=fn}},
    window:{isSecureContext:true,addEventListener(){},location:{href:'https://example.org/'}},
    document:{getElementById:get,createElement:control,querySelector:()=>({content:state.current.build}),addEventListener(){}}
  }
  for(const [name,value] of Object.entries(globals)){
    const original=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>original?Object.defineProperty(globalThis,name,original):delete globalThis[name])
  }
  const ready=Promise.withResolvers()
  setupUpdates(ready.resolve,()=>{})
  await ready.promise
  const result=get('updateResult'),click=get('attestUpdate').onclick
  await click()
  assert.match(result.textContent,/Choose both/)
  assert.equal(document.activeElement,result)
  for(const id of ['attestProof','attestList']){
    get(id).files=[new Blob(['fictional file'])]
    get(id).value='selected'
    get(id).onchange()
  }
  assert.equal(result.textContent,'')
  await click()
  assert.match(result.textContent,/Could not verify/)
  assert.equal(get('attestProof').value,'')
  assert.equal(get('attestList').value,'')
  globals.navigator.serviceWorker.controller=null
  events.controllerchange()
  assert.equal(result.textContent,'')
})
