import {nutrients as N,categories} from './nutrients.mjs'
export const $ = s => document.querySelector(s)
export const icon=(name,size=19)=>`<svg width="${size}" height="${size}" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
export const num=v=>v==null?'—':v.toLocaleString('en-US',{maximumFractionDigits:2})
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
export const bar=(pct,color)=>`<div class="bar"><i style="width:${Math.min(pct||0,100)}%;background:${color}"></i></div>`
export const empty=(title,sub='')=>`<div class="empty"><div class="doodle">${icon('Salad',57)}</div><b>${title}</b><p>${sub}</p></div>`
export function row(e,full=false){
  return `<button class="entry" data-edit="${e.id}">
    <span class="time">${e.local.slice(11,16)}<small>UTC${e.offset}</small></span>
    <span class="detail"><b>${esc(e.name)}</b><small>${esc(e.notes)|| (e.source==='manual'?'Manual entry':'')}</small>
    <span class="tags">${e.needsEstimate?'<em>Needs estimate</em> ':e.source==='photo'?'<em>Photo estimate</em> ':e.source==='text'?'<em>Text estimate</em> ':''}${['protein','carbs','fat'].filter(k=>e.nutrients[k]!=null).map(k=>'<span>'+N[k].name+' '+num(e.nutrients[k])+' g</span>').join('')}</span>
    ${full?'<small>'+esc(e.zone)+'</small>':''}</span>
    <span class="amount">${num(e.nutrients.kcal)} <small>kcal</small></span>${icon('ChevronRight',16)}</button>`
}
const targetLabels={limit:'limit',referenceLimit:'reference limit',range:'range',flexible:'flexible target',minimize:'aim low'}
export const targetInputValue=value=>Array.isArray(value)?value.join('–'):value??''
export function readTargetInput(input){
  const key=input.name.slice(2)
  if(N[key].kind!=='range')return input.value===''?null:input.valueAsNumber
  const value=input.value.trim()
  if(!value)return null
  const match=value.match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/)
  const bounds=match?.slice(1).map(Number)
  if(bounds?.every(Number.isFinite)&&bounds[0]>0&&bounds[1]>bounds[0])return bounds
}
export function fields(values,goal=false){
  const field=key=>{
    const {name,unit,reference,kind}=N[key]
    const label=goal&&targetLabels[kind]?`${name} · ${targetLabels[kind]}`:name
    const range=goal&&kind==='range'
    const min=goal&&kind!=='minimize'?0.000001:0
    const type=range?'type="text"':`type="number" step="any" inputmode="decimal" min="${min}"`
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
