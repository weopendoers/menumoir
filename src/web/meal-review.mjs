import {esc,icon,num} from './ui.mjs'
import {nutrients as N} from './nutrients.mjs'
import {historyOf,manualFields} from '../meal-follow-up.mjs'

const amount=value=>value===''?null:Number(value)

export function reviewHistory(entry,form){
  const changed=Array.from(form.querySelectorAll('input[name^="n."]'))
    .filter(input=>amount(input.value)!==amount(input.defaultValue)).map(input=>input.name.slice(2))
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
    return `<div><span>${N[key].name}</span><b>${num(a)} → ${num(b)} ${N[key].unit}</b>
      <span>${a==null||b==null?'':(delta>0?'+':'')+num(delta)}</span></div>`
  })
  return rows.length?rows.slice(0,5).join('')+
    (rows.length>5?`<details><summary>${rows.length-5} more changes ${icon('ChevronDown',16)}</summary>${rows.slice(5).join('')}</details>`:'')+
    (keys.some(k=>after[k]==null)?'<small>— means the new total is unknown.</small>':''):'<small>Nutrient totals unchanged.</small>'
}
