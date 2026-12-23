import {change,mergeHistory,heads,meal,summary,seal,unseal} from './core.mjs'

// The receiving tab alone retains the private key. A public code selects
// a recipient, not a sender. Check the sender's digest before confirming.
const curve={name:'ECDH',namedCurve:'P-256'}
const purpose='Menumoir:meal-transfer:v1'
const generate=()=>crypto.subtle.generateKey(curve,false,['deriveKey'])
const encode=async key=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('raw',key))))
async function shared(privateKey,code,salt){
  const peer=await crypto.subtle.importKey('raw',Uint8Array.from(atob(code),c=>c.charCodeAt(0)),curve,false,[])
  const key=await crypto.subtle.deriveKey({name:curve.name,public:peer},privateKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  return {key,salt}
}
export async function receiver(archive=false){
  const tag=archive?'Menumoir:yummary-transfer:v1':purpose
  const pair=await generate()
  const code=await encode(pair.publicKey)
  return {code,async read(text,destination){
    let payload
    try{
      const {sender,packet}=JSON.parse(text)
      const secret=await shared(pair.privateKey,sender,JSON.parse(packet).salt)
      payload=await unseal(packet,secret,tag)
    }catch{throw Error('Choose the encrypted file prepared for this transfer.')}
    if(!destination.includes('@')||payload.destination!==destination.toLowerCase())throw Error('This file is for a different Google account.')
    return archive?payload.archive:validate(payload.entries)
  }}
}
export async function prepare(code,destination,entries){
  const rows=validate(entries)
  return {file:await encryptTransfer(code,destination,{entries:rows},purpose),digest:await digest(rows)}
}
export async function prepareArchive(code,destination,archive){
  return encryptTransfer(code,destination,{archive},'Menumoir:yummary-transfer:v1')
}
async function encryptTransfer(code,destination,payload,tag){
  const pair=await generate()
  const secret=await shared(pair.privateKey,code,btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))))
  const packet=await seal({destination:destination.toLowerCase(),...payload},secret,tag)
  return JSON.stringify({sender:await encode(pair.publicKey),packet})
}
function validate(entries){
  if(!Array.isArray(entries)||!entries.length||entries.length>100000)throw Error('Check the number of meals.')
  const ids=new Set()
  return entries.map(({id,value})=>{
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)||ids.has(id))throw Error('Invalid or duplicate meal ID.')
    ids.add(id)
    const clean=meal(value)
    if(clean.offset!==value.offset||clean.name!==value.name||clean.notes!==value.notes)throw Error('A record would lose information.')
    return {id,value:clean}
  })
}
export async function digest(rows){
  const normalized=rows.map(({id,value})=>[id,{...meal(value),amounts:Object.entries(value.amounts).sort(([a],[b])=>a<b?-1:a>b?1:0)}])
  normalized.sort(([a],[b])=>a<b?-1:a>b?1:0)
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(normalized)))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
export function activeMeals(events){
  const {conflicts,meals}=summary(events,'')
  if(conflicts.length)throw Error('Resolve conflicting edits before replacing meals.')
  return meals
}
export function replacement(events,entries){
  const incoming=validate(entries)
  const current=activeMeals(events)
  const reserved=new Set(events.filter(e=>e.value?.type==='setting').map(e=>e.id))
  const next=new Map(current.map(e=>[e.id,null]))
  for(const {id,value} of incoming){
    if(reserved.has(id))throw Error('A meal ID conflicts with a journal setting.')
    next.set(id,value)
  }
  const parents=new Map()
  // A restored meal must supersede every concurrent deletion.
  for(const e of heads(events)){
    if(!parents.has(e.id))parents.set(e.id,[])
    parents.get(e.id).push(e)
  }
  return mergeHistory(events,Array.from(next,([id,value])=>change(parents.get(id)||[],id,value)))
}
