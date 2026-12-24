// A single pinned Sigstore profile. Web Crypto performs all signature checks.
// The trust material comes from the app, never the selected files.
const encode=text=>new TextEncoder().encode(text)
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
export const sha256=async bytes=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
function check(condition){
  if(!condition)throw Error('Unsupported or invalid signature evidence.')
}
function bytes(value){
  check(typeof value==='string'&&value.length>0)
  const binary=atob(value)
  check(btoa(binary)===value)
  return Uint8Array.from(binary,c=>c.charCodeAt(0))
}
export const digestHex=value=>hex(bytes(value))
function only(items){
  check(Array.isArray(items)&&items.length===1)
  return items[0]
}
function object(raw){
  const text=decode(raw),value=JSON.parse(text)
  check(value&&typeof value==='object'&&!Array.isArray(value))
  // JSON is already syntactically valid. Reject ambiguous duplicate keys,
  // including escaped names, before interpreting any signed fields.
  const stack=[]
  for(const [token,name,colon] of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g)){
    if(token==='{')stack.push(new Set())
    else if(token==='}')stack.pop()
    else if(colon){
      const keys=stack.at(-1),key=JSON.parse(name)
      check(!keys.has(key))
      keys.add(key)
    }
  }
  return value
}

// Decode only the definite-length DER fields used below. Keep the original
// signed bytes, require exact field order and reject trailing fields.
function fields(data,tags){
  let offset=0
  const result=[]
  while(offset<data.length){
    const start=offset,tag=data[offset++]
    let length=data[offset++]
    if(length===129){length=data[offset++];check(length>=128)}
    else if(length===130){length=data[offset++]*256+data[offset++];check(length>=256)}
    else check(length<128)
    const end=offset+length
    check(end<=data.length)
    result.push({tag,raw:data.subarray(start,end),value:data.subarray(offset,end)})
    offset=end
  }
  if(tags)check(tags.length===result.length&&tags.every((tag,i)=>result[i].tag===tag))
  return result
}
const inside=(data,tag)=>fields(data,[tag])[0].value
async function verify(spki,signature,message,size=32){
  // Web Crypto accepts fixed-width r || s, while X.509 and Sigstore use DER.
  const raw=new Uint8Array(size*2)
  fields(inside(signature,48),[2,2]).forEach(({value},i)=>{
    check(value.length>0&&value[0]<128)
    if(value[0]===0){check(value[1]>=128);value=value.subarray(1)}
    check(value.length<=size)
    raw.set(value,(i+1)*size-value.length)
  })
  const key=await crypto.subtle.importKey('spki',spki,{name:'ECDSA',namedCurve:'P-'+size*8},false,['verify'])
  check(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-'+size*8},key,raw,message))
}
function utc(data){
  const time=decode(data)
  check(/^[2-4]\d{11}Z$/.test(time))
  const iso='20'+time.slice(0,2)+'-'+time.slice(2,4)+'-'+time.slice(4,6)+'T'+time.slice(6,8)+':'+time.slice(8,10)+':'+time.slice(10,12)+'.000Z'
  const date=new Date(iso)
  check(date.toISOString()===iso)
  return date.valueOf()
}
function extensions(data){
  const result=new Map()
  for(const ext of fields(inside(data,48))){
    check(ext.tag===48)
    const parts=fields(ext.value),critical=parts.length===3
    check((critical||parts.length===2)&&parts[0].tag===6&&parts.at(-1).tag===4)
    const oid=hex(parts[0].value)
    check(!result.has(oid)&&oid!=='551d13') // no CA certificates
    if(critical)check(hex(parts[1].raw)==='0101ff'&&['551d0f','551d11'].includes(oid))
    result.set(oid,parts.at(-1).value)
  }
  return result
}
const repo='https://github.com/weopendoers/menumoir',ref='refs/heads/main'
const path='.github/workflows/verify.yml',workflow=repo+'/'+path+'@'+ref
const ownerID='361452249',repoID='1501051605'
async function signer(der,issuer,time,commit,run){
  const [tbs,algorithm,signature]=fields(inside(der,48),[48,48,3])
  check(hex(algorithm.value)==='06082a8648ce3d040303'&&signature.value[0]===0)
  await verify(bytes(issuer),signature.value.subarray(1),tbs.raw,48)
  const [version,serial,inner,name,validity,subject,spki,ext]=fields(tbs.value,[160,2,48,48,48,48,48,163])
  check(hex(version.value)==='020102'&&serial.value.length&&hex(inner.value)===hex(algorithm.value))
  check(hex(name.raw)==='303731153013060355040a130c73696773746f72652e646576311e301c0603550403131573696773746f72652d696e7465726d656469617465'&&!subject.value.length)
  const [start,end]=fields(validity.value,[23,23])
  check(utc(start.value)<=time&&time<=utc(end.value))
  const values=extensions(ext.value)
  check(hex(values.get('551d0f'))==='03020780'&&hex(values.get('551d25'))==='300a06082b06010505070303')
  check(decode(inside(inside(values.get('551d11'),48),134))===workflow)
  // Fulcio OIDs 1.3.6.1.4.1.57264.1.* bind GitHub OIDC claims to the key.
  for(const [id,expected] of Object.entries({
    8:'https://token.actions.githubusercontent.com',9:workflow,10:commit,11:'github-hosted',
    12:repo,13:commit,14:ref,15:repoID,17:ownerID,18:workflow,19:commit,20:'push',21:run,22:'public'
  })){
    const oid='2b0601040183bf3001'+Number(id).toString(16).padStart(2,'0')
    check(decode(inside(values.get(oid),12))===expected)
  }
  return spki.raw
}
async function logTime(entry,rekor,certificate,payload,signature){
  const key=bytes(rekor),logID=await sha256(key)
  check(digestHex(entry.logId.keyId)===logID&&entry.kindVersion.kind==='dsse'&&entry.kindVersion.version==='0.0.1')
  const body=entry.canonicalizedBody,integratedTime=Number(entry.integratedTime),logIndex=Number(entry.logIndex)
  check(Number.isSafeInteger(logIndex)&&logIndex>=0&&String(logIndex)===entry.logIndex)
  check(Number.isSafeInteger(integratedTime)&&String(integratedTime)===entry.integratedTime)
  // Rekor v1 signed entry timestamp, with lexicographically ordered keys.
  const signed=encode(JSON.stringify({body,integratedTime,logID,logIndex}))
  await verify(key,bytes(entry.inclusionPromise.signedEntryTimestamp),signed)
  const {kind,apiVersion,spec}=object(bytes(body)),record=only(spec.signatures)
  check(kind==='dsse'&&apiVersion==='0.0.1'&&spec.payloadHash.algorithm==='sha256'&&spec.payloadHash.value===await sha256(payload))
  const pem='-----BEGIN CERTIFICATE-----\n'+certificate.match(/.{1,64}/g).join('\n')+'\n-----END CERTIFICATE-----\n'
  check(record.signature===signature&&decode(bytes(record.verifier))===pem)
  // Intersection of pinned Fulcio intermediate and Rekor key validity.
  const time=integratedTime*1000
  check(time>=Date.parse('2022-04-13T20:06:15Z')&&time<=Date.parse('2031-10-05T13:56:58Z'))
  return time
}
export async function signedDigest(raw,commit,{fulcio,rekor}){
  check(typeof commit==='string'&&/^[a-f0-9]{40}$/.test(commit))
  const {mediaType,verificationMaterial:material,dsseEnvelope:envelope}=object(raw)
  check(mediaType==='application/vnd.dev.sigstore.bundle.v0.3+json'&&envelope.payloadType==='application/vnd.in-toto+json')
  const payload=bytes(envelope.payload),signature=only(envelope.signatures).sig,certificate=material.certificate.rawBytes
  const time=await logTime(only(material.tlogEntries),rekor,certificate,payload,signature)
  const statement=object(payload),{buildDefinition:build,runDetails}=statement.predicate
  const key=await signer(bytes(certificate),fulcio,time,commit,runDetails.metadata.invocationId)
  const prefix=encode('DSSEv1 '+envelope.payloadType.length+' '+envelope.payloadType+' '+payload.length+' ')
  const message=new Uint8Array(prefix.length+payload.length)
  message.set(prefix)
  message.set(payload,prefix.length)
  await verify(key,bytes(signature),message)
  check(statement._type==='https://in-toto.io/Statement/v1'&&statement.predicateType==='https://slsa.dev/provenance/v1')
  check(build.buildType==='https://actions.github.io/buildtypes/workflow/v1'&&runDetails.builder.id===workflow)
  const source=only(build.resolvedDependencies),job=build.externalParameters.workflow,github=build.internalParameters.github
  check(job.repository===repo&&job.path===path&&job.ref===ref)
  check(github.event_name==='push'&&github.runner_environment==='github-hosted'&&github.repository_id===repoID&&github.repository_owner_id===ownerID)
  check(source.uri==='git+'+repo+'@'+ref&&source.digest.gitCommit===commit)
  const subject=only(statement.subject)
  check(subject.name==='checksums.txt'&&typeof subject.digest.sha256==='string'&&/^[a-f0-9]{64}$/.test(subject.digest.sha256))
  return subject.digest.sha256
}
