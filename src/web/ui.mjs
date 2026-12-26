import {nutrients as N,categories} from './nutrients.mjs'
export const $ = s => document.querySelector(s)
export const icon=(name,size=19)=>`<svg width="${size}" height="${size}" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
export const num=v=>v==null?'—':v.toLocaleString('en-US',{maximumFractionDigits:2})
// Keep a small recorded amount distinguishable from a recorded zero.
export const amount=v=>v&&Math.abs(v)<0.01?v.toLocaleString('en-US',{maximumSignificantDigits:2}):num(v)
export const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone
export const local=(d=new Date())=>new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,19)
export const today=()=>local().slice(0,10)
export const addDays=(date,n)=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10)
export const dayName=date=>['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(date).getUTCDay()]
const monthFormat=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric'})
export const monthDay=date=>monthFormat.format(new Date(date))
export const short=date=>+date.slice(5,7)+'/'+Number(date.slice(8))
export const groupByDay=rows=>Object.groupBy(rows,e=>e.local.slice(0,10))
// A known zero counts. A pending estimate can add to the recorded total.
export const completeNutrient=(rows,key)=>rows.length>0&&rows.every(row=>!row.needsEstimate&&row.nutrients[key]!=null)
export function total(rows,key) {
  if(key==='count') return rows.length || null
  const vals=rows.map(r=>r.nutrients[key]).filter(v=>v!=null)
  return vals.length?vals.reduce((a,b)=>a+b,0):null
}
export const groupOptions=(key,available=Object.keys(N))=>categories.map(group=>{
  const keys=available.filter(k=>N[k].group===group)
  return keys.length?`<optgroup label="${group}">${keys.map(k=>`<option value="${k}" ${k===key?'selected':''}>${N[k].name} · ${N[k].unit}</option>`).join('')}</optgroup>`:''
}).join('')
export const bar=(pct,color,partial=false)=>`<span class="bar"${partial?' data-partial':''} aria-hidden="true"><i style="width:${Math.min(pct||0,100)}%;background-color:${color}"></i></span>`
export const empty=(title,sub='')=>`<div class="empty"><div class="doodle">${icon('Salad',57)}</div><b>${title}</b><p>${sub}</p></div>`
// The estimator can save the original description alongside its own notes.
function mealNote(entry){
  const normalize=text=>text.trim().replace(/^Meal description:\s*/i,'').replace(/[.!?]+$/,'').toLowerCase()
  const seen=new Set([normalize(entry.name)])
  return (entry.notes||'').trim().split(/\n\s*\n/).map(paragraph=>{
    const lines=paragraph.split('\n')
    if(lines.length>1&&normalize(lines[0])===normalize(entry.name))lines.shift()
    return lines.join('\n').trim()
  }).filter(paragraph=>{
    const key=normalize(paragraph)
    if(!key||seen.has(key))return false
    seen.add(key)
    return true
  }).join('\n\n')
}

export function mealRows(rows,sharedZone){
  const sharedOffsets=new Set(rows.filter(e=>e.zone===sharedZone&&e.offset).map(e=>e.offset))
  return rows.map(e=>{
    const showZone=!sharedZone||e.zone!==sharedZone
    return row(e,showZone,showZone||sharedOffsets.size>1)
  }).join('')
}

export function row(e,showZone=false,showOffset=true){
  const note=mealNote(e)||(e.source==='manual'?'Manual entry':'')
  const offset=e.offset?'UTC'+e.offset:''
  const timeLabel=[e.zone,offset].filter(Boolean).join(' · ')
  const source=e.needsEstimate?'Needs estimate':e.source==='photo'?'Photo estimate':e.source==='text'?'Text estimate':''
  const tags=['protein','carbs','fat'].filter(k=>e.nutrients[k]!=null)
    .map(k=>'<span>'+N[k].name+' '+amount(e.nutrients[k])+' g</span>').join('')
  return `<button class="entry" data-edit="${esc(e.id)}">
    <span class="time" title="${esc(timeLabel)}">${esc(e.local.slice(11,16))}${showOffset&&offset?'<small>'+esc(offset)+'</small>':''}</span>
    <span class="detail"><b>${esc(e.name)}</b>${note?'<small>'+esc(note)+'</small>':''}
    ${source||tags?'<span class="tags">'+(source?'<em>'+source+'</em>':'')+tags+'</span>':''}
    ${showZone&&e.zone?'<small>'+esc(e.zone)+'</small>':''}</span>
    <span class="amount">${amount(e.nutrients.kcal)} <small>kcal</small></span>${icon('ChevronRight',16)}</button>`
}
const targetLabels={limit:'limit',referenceLimit:'reference limit',range:'range',flexible:'flexible target',minimize:'aim low'}
export const targetInputValue=value=>Array.isArray(value)?value.join('–'):value??''
// Browsers drop characters they dislike from number inputs, so 5–10 can become
// 510. Nutrient fields hold plain text and this is the only place that reads it.
// Blank is null. Anything uncertain is undefined, including 1,800, which means
// 1.8 in many countries.
export function readAmount(text){
  const value=text.trim()
  if(!value)return null
  if(/^[1-9]\d{0,2},\d{3}$/.test(value))return
  const plain=value.replace(/^(\d+),(\d+)$/,'$1.$2')
  if(!/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(plain))return
  const number=Number(plain)
  if(Number.isFinite(number))return number
}
const dash=/\s*(?:[-‐-―−~～〜]|\bto\b)\s*/i
export function readTargetInput(input){
  const {kind}=N[input.name.slice(2)]
  if(kind!=='range'){
    const value=readAmount(input.value)
    return value===0&&kind!=='minimize'?undefined:value
  }
  if(!input.value.trim())return null
  const bounds=input.value.trim().split(dash).map(readAmount)
  if(bounds.length===2&&bounds[0]>0&&bounds[1]>bounds[0])return bounds
}
export const rangeHint=Object.values(N).filter(n=>n.kind==='range').map(n=>n.name).join(' and ')+' take a range such as 5–10. For the others, enter the low end of your range, or the high end for a limit.'
export function targetInputError(input){
  const {name,kind,limit}=N[input.name.slice(2)]
  if(kind==='range')return 'Enter a range with the lower amount first, such as 5–10.'
  const parts=input.value.trim().split(dash)
  if(parts.length===2&&parts.every(readAmount))return name+' takes one amount, not a range. Enter the '+(limit?'high':'low')+' end, such as '+parts[limit?1:0].trim()+'.'
  return 'Enter one amount '+(kind==='minimize'?'of 0 or more':'above 0')+', such as 1800 or 2.5.'
}
// Show the problem beside the field and announce it with the field.
export function markField(input,message=''){
  const box=input.closest('label')??input.parentElement
  box.querySelector('.field-error')?.remove()
  input.removeAttribute('aria-invalid')
  input.removeAttribute('aria-describedby')
  if(!message)return
  const id='error-'+input.name
  input.setAttribute('aria-invalid','true')
  input.setAttribute('aria-describedby',id)
  box.insertAdjacentHTML('beforeend','<span class="field-error" id="'+id+'">'+esc(message)+'</span>')
}
export function fields(values,goal=false){
  const field=key=>{
    const {name,unit,reference,kind}=N[key]
    const label=goal&&targetLabels[kind]?`${name} · ${targetLabels[kind]}`:name
    const range=goal&&kind==='range'
    const type='type="text" autocomplete="off"'+(range?'':' inputmode="decimal"')
    const placeholder=range?'Min–max':goal?reference??'—':'—'
    return `<label>${label}<span class="number"><input name="n.${key}" ${type} placeholder="${placeholder}" value="${esc(targetInputValue(values[key]))}"><small>${unit}</small></span></label>`
  }
  const top=['kcal','protein','carbs','fat','fiber','sodium']
  return '<div class="fields">'+top.map(field).join('')+'</div>'+categories.slice(1).map(group=>{
    const keys=Object.keys(N).filter(k=>N[k].group===group&&!top.includes(k))
    const count=keys.filter(k=>values[k]!=null).length
    return `<details><summary>${group} ${count?'· '+count+' entered':''}${icon('ChevronDown',15)}</summary><div class="fields">${keys.map(field).join('')}</div></details>`
  }).join('')
}
