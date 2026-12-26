import {amount,esc,icon,readAmount} from './ui.mjs'
import {nutrients as N} from './nutrients.mjs'
import {historyOf,manualFields} from '../meal-follow-up.mjs'

export function reviewHistory(entry,form){
  const changed=Array.from(form.querySelectorAll('input[name^="n."]'))
    .filter(input=>readAmount(input.value)!==readAmount(input.defaultValue)).map(input=>input.name.slice(2))
  const fixed=manualFields(entry,changed)
  if(entry.followUp||fixed.length)return historyOf({...entry.followUp,fixed})
}

export function historyView({turns=[],original}={}){
  if(!turns.length)return ''
  return `<details class="meal-history"><summary>Follow-ups (${turns.length}) ${icon('ChevronDown',16)}</summary>
    ${original?'<p>'+esc(original)+'</p>':''}
    <ol>${turns.map(({text,photos,change})=>`<li>${esc(text)}
      ${photos?`<small> · ${photos} photo${photos===1?'':'s'}</small>`:''}<p>${esc(change)}</p></li>`).join('')}</ol></details>`
}

export function changeView(before,after){
  const keys=Object.keys(N).filter(key=>before[key]!==after[key])
  const rows=keys.map(key=>{
    const a=before[key],b=after[key],delta=b-a
    return `<div><span>${N[key].name}</span><b>${amount(a)} → ${amount(b)} ${N[key].unit}</b>
      <span>${a==null||b==null?'':(delta>0?'+':'')+amount(delta)}</span></div>`
  })
  return rows.length?rows.slice(0,5).join('')+
    (rows.length>5?`<details><summary>${rows.length-5} more changes ${icon('ChevronDown',16)}</summary>${rows.slice(5).join('')}</details>`:'')+
    (keys.some(k=>after[k]==null)?'<small>— means the new total is unknown.</small>':''):'<small>Nutrient totals unchanged.</small>'
}

// The version another tab or device saved, limited to what differs from this form.
export function latestView(meal,typed){
  if(!meal)return `<section class="meal-update meal-latest"><strong>This meal was deleted</strong>
    <p>Save changes adds it back with what you typed.</p></section>`
  const facts=[['Food',meal.name,typed.name],['Ingredients and notes',meal.notes||'None',typed.notes||'None'],
    ['Time',...[meal,typed].map(({local,zone})=>local.slice(0,16).replace('T',' ')+' · '+zone)]]
  return `<section class="meal-update meal-latest"><strong>Saved version compared with yours</strong>
    ${facts.filter(([,saved,yours])=>saved!==yours).map(([label,saved])=>`<p>${label}, saved: ${esc(saved)}</p>`).join('')}
    <div class="meal-diff">${changeView(meal.nutrients,typed.nutrients)}</div>
    <p>Save changes replaces the saved version with yours.</p>
    <button type="button" class="link" data-latest>Open the saved version</button></section>`
}
