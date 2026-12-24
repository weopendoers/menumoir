import {manualFields} from '../meal-follow-up.mjs'
import {nutrients} from './nutrients.mjs'
import {esc,icon} from './ui.mjs'

const methods={manual:'Manual entry',photo:'Photo estimate',text:'Text estimate'}

function mealTime({local,zone,offset}){
  const time=(local.length===16?local+':00':local).replace('T',' ')
  return [time,zone,offset&&'UTC'+offset].filter(Boolean).join(' · ')
}

function attributes(meal){
  const {amounts,followUp}=meal
  const fields=new Map([
    ['Name',meal.name],['Meal time',mealTime(meal)],['Entry method',methods[meal.source]],
    ['Estimate status',meal.needsEstimate?'Needs estimate':'Logged'],
    ['Ingredients and notes',meal.notes||undefined]
  ])
  const fixed=new Set(manualFields({...meal,nutrients:amounts},[]))
  for(const [key,{name,unit}] of Object.entries(nutrients)){
    if(amounts[key]!=null)fields.set(name,amounts[key]+' '+unit)
  }
  for(const [key,{name}] of Object.entries(nutrients)){
    if(fixed.has(key))fields.set(name+' manual protection','Protected')
  }
  if(followUp?.original)fields.set('Original description',followUp.original)
  followUp?.turns.forEach(({text,photos,change},index)=>{
    const label='Follow-up '+(index+1)
    if(text)fields.set(label+' text',text)
    fields.set(label+' photos',photos+' photo'+(photos===1?'':'s'))
    fields.set(label+' summary',change)
  })
  return fields
}

function absent(label){
  if(label.endsWith(' manual protection'))return 'Unprotected'
  if(label.startsWith('Follow-up '))return 'None saved'
  return 'Not recorded'
}

function rows(fields,labels){
  return `<dl>${labels.map(label=>`<div><dt>${esc(label)}</dt>
    <dd>${esc(fields.get(label)??absent(label))}</dd></div>`).join('')}</dl>`
}

export function mealConflict(list){
  const versions=list.map(({value})=>value&&attributes(value))
  const meals=versions.filter(Boolean)
  const name=meals.every(fields=>fields.get('Name')===meals[0].get('Name'))?meals[0].get('Name'):''
  const labels=[...new Set(meals.flatMap(fields=>[...fields.keys()]))]
  const changed=labels.filter(label=>meals.some(fields=>fields.get(label)!==meals[0].get(label)))
  return `<h2>Meal conflict</h2>
    ${name?`<div class="meal-conflict-name">${esc(name)}</div>`:''}
    <p>Choose one version to keep. This meal stays out of totals until you choose.</p>
    ${meals.length>1&&!changed.length?'<p>The saved meal details match.</p>':''}
    <div class="meal-conflict-versions">${list.map(({edited},index)=>{
      const fields=versions[index],label='Version '+(index+1)
      const iso=new Date(edited).toISOString()
      const modified=iso.replace('T',' ').replace(/(?:\.000)?Z$/,' UTC')
      return `<article class="meal-conflict-version">
        <h3>${label}${fields?'':' · Deleted'}</h3>
        <p>Modified <time datetime="${iso}">${modified}</time></p>
        <button type="button" class="outline">${fields?'Keep '+label:'Keep deletion ('+label+')'}</button>
        ${fields?`${meals.length===1?rows(fields,['Meal time','Estimate status','Calories']):
          changed.length?`<div class="meal-conflict-differences">${rows(fields,changed)}</div>`:''}
          <details><summary>Full details for ${label} ${icon('ChevronDown',16)}</summary>
          ${rows(fields,[...fields.keys()])}</details>`:''}
      </article>`
    }).join('')}</div>`
}
