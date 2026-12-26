import {zoneProblem} from './time.mjs'
import {esc,markField,zone as here} from './ui.mjs'

// Show time zones by city and everyday name. Records keep the IANA name.
const renamed={Calcutta:'Kolkata',Katmandu:'Kathmandu',Kiev:'Kyiv',Rangoon:'Yangon',Saigon:'Ho Chi Minh City',
  Faeroe:'Faroe',Godthab:'Nuuk',Ponape:'Pohnpei',Truk:'Chuuk',Asmera:'Asmara'}
// Everyday places that share a listed city's zone.
const places={
  'America/Los_Angeles':['California','San Francisco','San Diego','San Jose','Seattle','Portland','Las Vegas','Sacramento'],
  'America/Chicago':['Texas','Houston','Dallas','Austin','San Antonio','Minneapolis','New Orleans'],
  'America/New_York':['Boston','Miami','Atlanta','Philadelphia','Washington DC','NYC'],
  'America/Phoenix':['Arizona'],'America/Denver':['Colorado','Salt Lake City'],'Pacific/Honolulu':['Hawaii'],
  'America/Toronto':['Montreal','Ottawa'],'Asia/Shanghai':['Beijing','Shenzhen','Guangzhou'],
  'Asia/Kolkata':['Mumbai','Delhi','New Delhi','Bangalore','Bengaluru','Chennai'],
  'Europe/London':['England','Manchester','Edinburgh'],'Europe/Berlin':['Munich','Hamburg','Frankfurt'],
  'Europe/Paris':['Lyon'],'Europe/Madrid':['Barcelona'],'Europe/Rome':['Milan'],'Asia/Tokyo':['Osaka','Kyoto'],
  'Australia/Sydney':['Canberra'],'America/Sao_Paulo':['Rio de Janeiro']
}
// One familiar choice for a name that covers several listed cities.
const preferred=['America/Los_Angeles','America/Denver','America/Chicago','America/New_York','America/Halifax',
  'America/Anchorage','Pacific/Honolulu','Europe/London','Europe/Paris','Europe/Athens','Asia/Shanghai','Asia/Kolkata','Asia/Calcutta',
  'Asia/Tokyo','Australia/Sydney','Pacific/Auckland']
const plain=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}+]+/gu,' ').trim()

function name(id,style,date=new Date()){
  try{
    return new Intl.DateTimeFormat('en-US',{timeZone:id,timeZoneName:style}).formatToParts(date)
      .find(part=>part.type==='timeZoneName').value
  }catch{return ''}
}
function city(id){
  const [,...parts]=id.split('/')
  const place=(parts.pop()??id).replaceAll('_',' ')
  return [renamed[place]??place,...parts.map(part=>part.replaceAll('_',' '))].join(', ')
}
const labels=new Map()
export function zoneLabel(id){
  if(labels.has(id))return labels.get(id)
  const common=id.includes('/')?name(id,'longGeneric'):''
  const label=common&&!/^GMT/.test(common)?city(id)+' · '+common:city(id)
  labels.set(id,label)
  return label
}

const listedIds=()=>[...new Set([here(),'UTC',...Intl.supportedValuesOf('timeZone')])]
const zones=()=>listedIds().map(id=>({id,label:zoneLabel(id)}))
const known=id=>{
  if(!/^(?:UTC|GMT|[A-Za-z_]+\/[A-Za-z0-9_+/-]+)$/.test(id))return false
  try{new Intl.DateTimeFormat('en-US',{timeZone:id});return true}
  catch{return false}
}
function choose(ids){
  return ids.length===1?ids[0]:[here(),...preferred].find(id=>ids.includes(id))
}
const withoutTime=text=>text.replace(/ (?:standard |daylight |summer )?time$/,'')

// Return unknown text unchanged so the journal reports it like any other invalid zone.
export function zoneId(text,current){
  text=text.trim()
  if(known(text))return text
  if(current&&text===zoneLabel(current))return current
  const query=plain(text)
  if(!query)return text
  const listed=zones()
  const exact=listed.find(zone=>zone.label===text)||listed.find(zone=>plain(zone.label)===query||plain(city(zone.id))===query)
  if(exact)return exact.id
  const place=Object.keys(places).find(id=>places[id].some(name=>plain(name)===query))
  if(place)return place
  const common=choose(listed.filter(zone=>{
    const names=[zone.label.split(' · ')[1]??'',name(zone.id,'shortGeneric')].map(plain)
    return names.some(name=>name&&(name===query||withoutTime(name)===withoutTime(query)))
  }).map(zone=>zone.id))
  if(common)return common
  const year=new Date().getUTCFullYear()
  const seasons=[0,6].map(month=>new Date(Date.UTC(year,month,15)))
  const short=[...new Set([here(),...preferred])].find(id=>seasons.some(date=>
    ['long','short'].some(style=>plain(name(id,style,date))===query)))
  if(short)return short
  const starts=query.length>2?listed.filter(zone=>plain(city(zone.id)).startsWith(query)):[]
  return starts.length===1?starts[0].id:text
}

export function zoneInput(id,attributes,list){
  return `<input ${attributes} list="${list}" value="${esc(zoneLabel(id))}" placeholder="City or time zone" spellcheck="false" autocapitalize="off" autocomplete="off">
    <datalist id="${list}"></datalist>`
}
export function bindZone(input,current){
  let listed=false
  input.onfocus=async()=>{
    input.select()
    if(listed)return
    listed=true
    // Naming every zone takes a moment on a phone, so let typing continue.
    for(const [i,id] of listedIds().entries()){
      if(i%20===19)await new Promise(resolve=>setTimeout(resolve))
      if(!input.isConnected)return
      zoneLabel(id)
    }
    input.list.innerHTML=zones().map(({label})=>'<option value="'+esc(label)+'"></option>').join('')
  }
  // Show which zone was understood before anything is saved.
  input.onchange=()=>{
    const id=zoneId(input.value,current)
    if(known(id))input.value=zoneLabel(id)
  }
}

// Mark a zone that was not understood and move there. Typing clears the mark.
export function checkZone(input,current){
  const id=zoneId(input.value,current)
  if(id===current||known(id))return true
  markField(input,zoneProblem)
  input.addEventListener('input',()=>markField(input),{once:true})
  input.focus()
  input.closest('label').scrollIntoView({block:'nearest'})
  return false
}
