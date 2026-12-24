import {historyOf} from './meal-follow-up.mjs'
import {knownSetting,validateSetting} from './journal-settings.mjs'
import { nutrients } from './web/nutrients.mjs'

const encoder = new TextEncoder()
function decode(str){
  const binary=atob(str),bytes=new Uint8Array(binary.length)
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i)
  return bytes
}
function encode(bytes) {
  let str = ''
  for (let i=0;i<bytes.length;i+=8192) str += String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(str)
}
const random = n => crypto.getRandomValues(new Uint8Array(n))
const tag = 'Menumoir:drive:v1'
export async function material(pass, salt=encode(random(16))) {
  if (Array.from(pass.trim()).length < 6) throw Error('Use a Password of at least 6 characters.')
  const base=await crypto.subtle.importKey('raw',encoder.encode(pass),'PBKDF2',false,['deriveBits'])
  const raw=await crypto.subtle.deriveBits({name:'PBKDF2',salt:decode(salt),hash:'SHA-256',iterations:600000},base,256)
  return {salt,raw:encode(new Uint8Array(raw))}
}
export async function importMaterial({salt,raw}){
  if(decode(salt).length!==16||decode(raw).length!==32)throw Error('Invalid unlock material.')
  const key=await crypto.subtle.importKey('raw',decode(raw),'AES-GCM',false,['encrypt','decrypt'])
  return {key,salt}
}
export async function derive(pass,salt){
  return importMaterial(await material(pass,salt))
}
export async function seal(events,{key,salt},purpose=tag) {
  const iv = random(12)
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(purpose)},key,encoder.encode(JSON.stringify(events)))
  return JSON.stringify({v:1,salt,iv:encode(iv),data:encode(new Uint8Array(cipher))})
}
export function unseal(text,secret,purpose=tag){
  return readEnvelope(text,secret,purpose,combine)
}
export function openJournalFile(text,secret){
  return readEnvelope(text,secret,tag,mergeHistory)
}
async function readEnvelope(text,secret,purpose,merge) {
  try {
    const {v,salt,iv,data} = JSON.parse(text)
    if (v!==1 || decode(salt).length!==16 || decode(iv).length!==12) throw Error()
    const keys = typeof secret==='string' ? await derive(secret,salt) : secret
    if (keys.salt!==salt) throw Error()
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:encoder.encode(purpose)},keys.key,decode(data))
    const value=JSON.parse(new TextDecoder().decode(bytes))
    if(purpose!==tag)return value
    return {keys,events:merge([],value)}
  } catch { throw Error('Cannot unlock this journal. Check the Password or older recovery key and file. Nothing was overwritten.') }
}

export function meal(input) {
  const {name,notes,local,zone,source,amounts} = input
  if(typeof name!=='string'||!name.trim()||name.length>200||typeof notes!=='string'||notes.length>4000 ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(local)||!Number.isFinite(Date.parse(local))||
    typeof zone!=='string'||!['manual','photo','text'].includes(source)||!amounts||Array.isArray(amounts)||typeof amounts!=='object')
    throw Error('Check the meal name, time and notes.')
  const clean={}
  for(const [k,v] of Object.entries(amounts)){
    if (!Object.hasOwn(nutrients,k)||!Number.isFinite(v)||v<0||v>10000000) throw Error('Check the nutrient amounts.')
    clean[k]=v
  }
  return {name:name.trim(),notes:notes.trim(),local,zone,source,amounts:clean,
    ...(input.followUp===undefined?{}:{followUp:historyOf(input.followUp)}),
    ...(input.needsEstimate?{needsEstimate:true}:{}),
    ...(/^[+-][0-9]{2}:[0-9]{2}$/.test(input.offset)?{offset:input.offset}:{})}
}
function record(value,historical=false){
  if(value===null)return null
  if(value.type!=='setting')return meal(value)
  if(historical){
    if(!knownSetting(value.kind,value.data))throw Error('Invalid journal setting.')
  }else validateSetting(value.kind,value.data)
  return {type:'setting',kind:value.kind,data:value.data}
}
export function change(events,id,value) {
  return {rev:crypto.randomUUID(),id,parents:heads(events).filter(e=>e.id===id).map(e=>e.rev),
    edited:new Date().toISOString(),value:record(value)}
}
export function heads(events) {
  const past = new Set(events.flatMap(e=>e.parents))
  return events.filter(e=>!past.has(e.rev))
}
// Keep every revision for future parent links. For display and conflict checks,
// concurrent deletions of one record represent a single possible outcome.
export function choices(events) {
  const deleted=new Set(),schedules=new Set()
  return heads(events).filter(e=>{
    // Two devices accepting the same schedule concurrently agree. Keep
    // both parents for subsequent edits, just like concurrent deletions.
    if(e.value?.kind==='schedule'){
      const key=JSON.stringify([e.id,e.value.data])
      if(schedules.has(key))return false
      schedules.add(key)
    }
    if(e.value!==null)return true
    if(deleted.has(e.id))return false
    deleted.add(e.id)
    return true
  })
}
// Revisions are immutable. Distinct competing edits need explicit resolution.
export function combine(left,right){return merge(left,right,false)}
// Only for existing journal revisions. New edits and incoming transfer
// packets still go through strict validation.
export function mergeHistory(left,right){return merge(left,right,true)}
function merge(left,right,historical) {
  if(!Array.isArray(right))throw Error('Invalid journal.')
  const index=new Map()
  const uuid=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x)
  for(const e of [...left,...right]){
    if(!uuid(e.id)||!uuid(e.rev)||!Array.isArray(e.parents)||!Number.isFinite(Date.parse(e.edited))||
      !e.parents.every(p=>index.get(p)?.id===e.id))throw Error('Invalid journal history.')
    const clean={rev:e.rev,id:e.id,parents:e.parents,edited:e.edited,value:record(e.value,historical)}
    const previous=index.get(e.rev)
    if(previous&&JSON.stringify(previous)!==JSON.stringify(clean)){
      // Older v1 writers omit optional follow-up data when copying a revision.
      // Only reconcile that omission, never different histories or meal values.
      const [full,legacy]=previous.value?.followUp?[previous,clean]:[clean,previous]
      if(!full.value?.followUp||legacy.value?.followUp||
        JSON.stringify({...full,value:{...full.value,followUp:undefined}})!==JSON.stringify(legacy))
        throw Error('Inconsistent revision.')
      index.set(e.rev,full)
      continue
    }
    index.set(e.rev,clean)
  }
  return Array.from(index.values())
}

export function followUpRevisionCount(events){
  let count=0
  for(const {value} of events)if(value?.followUp)count++
  return count
}

// Compare a validated merge to one of its inputs. The merge already rejected
// other changes to the same revision, so both counts suffice in any order.
export function historyExtends(base,merged){
  return base.length!==merged.length||followUpRevisionCount(base)!==followUpRevisionCount(merged)
}

export function sameHistory(left,right){
  if(left.length!==right.length)return false
  const merged=mergeHistory(left,right)
  return !historyExtends(left,merged)&&!historyExtends(right,merged)
}

// mergeHistory retains the left input's order and only appends new revisions.
export function restoredFollowUps(base,merged){
  return base.reduce((count,{value},i)=>count+Number(!value?.followUp&&!!merged[i].value?.followUp),0)
}

export function summary(events,day) {
  const groups = new Map()
  for(const e of choices(events)){
    if(!groups.has(e.id))groups.set(e.id,[])
    groups.get(e.id).push(e)
  }
  const conflicts=[], meals=[]
  for(const list of groups.values()){
    if(list.length>1)conflicts.push(list)
    else if(list[0].value?.local?.startsWith(day))meals.push(list[0])
  }
  meals.sort((a,b)=>b.value.local.localeCompare(a.value.local))
  const total={}
  for(const k of Object.keys(nutrients)){
    const values=meals.map(e=>e.value.amounts[k]).filter(Number.isFinite)
    total[k]={value:values.length?Math.round(values.reduce((a,b)=>a+b,0)*100)/100:null,count:values.length}
  }
  return {meals,conflicts,total}
}
export async function reconcile(events,keys,remote,pass) {
  if(!remote) return {events,keys,push:true}
  const existing=await openJournalFile(remote,pass||keys)
  const merged=mergeHistory(existing.events,events)
  return {events:merged,keys:existing.keys,push:historyExtends(existing.events,merged)}
}
