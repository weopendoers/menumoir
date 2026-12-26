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

function rows(fields,labels,missing){
  return `<dl>${labels.map(label=>`<div><dt>${esc(label)}</dt>
    <dd>${esc(fields.get(label)??missing(label))}</dd></div>`).join('')}</dl>`
}

export const editTime=(edited,timeZone)=>new Intl.DateTimeFormat('en-US',{year:'numeric',month:'short',day:'numeric',
  hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short',timeZone}).format(new Date(edited))

// Fields map labels to readable text. A missing map marks a deleted version.
export function versionConflict(list,versions,{title,name='',note,same,missing,brief}){
  const kept=versions.filter(Boolean)
  const labels=[...new Set(kept.flatMap(fields=>[...fields.keys()]))]
  const changed=labels.filter(label=>kept.some(fields=>fields.get(label)!==kept[0].get(label)))
  return `<h2>${esc(title)}</h2>
    ${name?`<div class="meal-conflict-name">${esc(name)}</div>`:''}
    <p>${note}</p>
    ${kept.length>1&&!changed.length?`<p>${same}</p>`:''}
    <div class="meal-conflict-versions">${list.map(({edited},index)=>{
      const fields=versions[index],label='Version '+(index+1)
      return `<article class="meal-conflict-version">
        <h3>${label}${fields?'':' · Deleted'}</h3>
        <p>Modified <time datetime="${new Date(edited).toISOString()}">${editTime(edited)}</time></p>
        <button type="button" class="outline">${fields?'Keep '+label:'Keep deletion ('+label+')'}</button>
        ${fields?`${kept.length===1?rows(fields,brief??labels,missing):
          changed.length?`<div class="meal-conflict-differences">${rows(fields,changed,missing)}</div>`:''}
          <details><summary>Full details for ${label} ${icon('ChevronDown',16)}</summary>
          ${rows(fields,[...fields.keys()],missing)}</details>`:''}
      </article>`
    }).join('')}</div>`
}

export function mealConflict(list){
  const versions=list.map(({value})=>value&&attributes(value))
  const names=new Set(versions.filter(Boolean).map(fields=>fields.get('Name')))
  return versionConflict(list,versions,{title:'Meal conflict',name:names.size===1?[...names][0]:'',
    note:'Choose one version to keep. This meal stays out of totals until you choose.',
    same:'The saved meal details match.',missing:absent,brief:['Meal time','Estimate status','Calories']})
}
