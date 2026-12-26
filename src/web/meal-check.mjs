import {nutrients as N} from './nutrients.mjs'
import {resolveTime} from './time.mjs'
import {zoneId} from './zone-field.mjs'
import {addDays,amount,esc,markField,num,readAmount,strayComma,today} from './ui.mjs'

const most=10000000
function amountError(input){
  const {name,unit}=N[input.name.slice(2)]
  const value=readAmount(input.value)
  if(value===undefined)return strayComma(input.value)?'Leave out the comma in '+name+', such as 1800 or 2.5.':
    'Enter one number for '+name+', such as 1800 or 2.5.'
  if(value>most)return name+' can be up to '+most.toLocaleString('en-US')+' '+unit+'.'
  return ''
}

// The field shows minutes. An untouched time keeps its seconds, which order meals logged together.
// A blank offset is an unanswered question, so only a form without one uses the saved answer.
export function enteredTime({local,zone,offset},saved){
  zone=zoneId(zone,saved.zone)
  const sameTime=local===saved.local.slice(0,16)
  return {local:sameTime?saved.local:local,zone,offset:offset??(sameTime&&zone===saved.zone?saved.offset:undefined)}
}

// When clocks go back, one local time happens twice. Show both, first to second,
// with the saved one selected. Any other time needs no choice.
export function offerHour(form,{local,zone,offset}){
  form.querySelector('.offset')?.remove()
  let offsets
  try{resolveTime({local,zone})}catch(error){offsets=error.offsets}
  if(!offsets)return null
  const at=offset=>Date.parse(local.slice(0,16)+offset)
  const name=offset=>new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'long'})
    .formatToParts(at(offset)).find(part=>part.type==='timeZoneName').value
  const options=offsets.toSorted((a,b)=>at(a)-at(b)).map((value,i)=>
    `<option value="${value}"${value===offset?' selected':''}>${i?'Second':'First'} (${esc(name(value))})</option>`)
  form.querySelector('.pair').insertAdjacentHTML('afterend',
    `<label class="offset">The clocks went back, so this time happened twice<select name="offset">${
      offsets.includes(offset)?'':'<option value="">Choose which one</option>'}${options.join('')}</select></label>`)
  return form.querySelector('.offset select')
}

// Mark every field that needs attention, open its section and focus the first one.
export function checkMeal(form,time){
  const {name,local,zone}=form.elements
  const errors=[[name,name.value.trim()?'':'Enter a name for this food.']]
  for(const input of form.querySelectorAll('input[name^="n."]'))errors.push([input,amountError(input)])
  let timeField=local,timeError=''
  const year=Number(local.value.split('-')[0])
  if(!local.value)timeError='Enter the date and time.'
  else if(year<1900||year>9999)timeError='Check the year. Use four digits, such as '+new Date().getFullYear()+'.'
  else{
    try{resolveTime(time)}
    catch(error){
      timeError=error.message
      if(error.offsets){
        timeField=offerHour(form,time)
        timeError='Choose the first or second time.'
      }else if(/time zone/.test(error.message))timeField=zone
    }
  }
  for(const field of [local,zone])if(field!==timeField)errors.push([field,''])
  errors.push([timeField,timeError])
  for(const [field,message] of errors)markField(field,message)
  const wrong=errors.filter(([,message])=>message).map(([field])=>field)
  for(const field of wrong)
    for(let box=field.closest('details');box;box=box.parentElement.closest('details'))box.open=true
  wrong[0]?.focus()
  // Show the question and message too, clear of the button bar.
  wrong[0]?.closest('label').scrollIntoView({block:'nearest'})
  return !wrong.length
}

// Return walks through the fields outside closed sections to the save button, which saves when
// pressed there. A half-filled meal is never saved from inside a field.
export function returnMoves(form){
  form.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing||event.keyCode===229||!event.target.matches('input'))return
    event.preventDefault()
    const fields=[...form.elements]
    const next=fields.slice(fields.indexOf(event.target)+1).find(field=>
      field.matches('input,select,textarea,[type=submit]')&&!field.disabled&&!field.closest('details:not([open])'))
    next?.focus()
    if(next?.matches('input'))next.select()
  })
}

// A correction clears its old message. A new time asks about its own repeated hour,
// and returning to an earlier time restores the last choice made for it here.
export function clearFixed(form,readTime){
  const chosen=new Map(),key=({local,zone})=>local.slice(0,16)+zone
  form.addEventListener('input',({target})=>{
    if(target.name)markField(target)
    if(target.name==='offset')chosen.set(key(readTime()),target.value)
    if(target.name!=='local'&&target.name!=='zone')return
    form.querySelector('.offset')?.remove()
    const time=readTime()
    offerHour(form,{...time,offset:chosen.get(key(time))||time.offset})
  })
}

// Far above what one meal holds, so ordinary large meals never raise a question.
function unusual(key,value){
  const {unit,group,reference}=N[key]
  const bounds={kcal:5000,water:5000,caffeine:1000,omega3EpaDha:10000}
  const bound=bounds[key]??(unit==='g'?500:reference*(group==='Vitamins and choline'?100:10))
  return value>bound
}
// Ask once about a likely typing slip. Values already saved with this meal stay unquestioned.
export function unlikely({local,nutrients},known={}){
  const parts=[],date=local.slice(0,10)
  if(date!==known.local?.slice(0,10)){
    const label=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',dateStyle:'long'}).format(new Date(date))
    if(date>addDays(today(),1))parts.push(label+' is in the future.')
    else if(date<addDays(today(),-5*365))parts.push(label+' is more than five years ago.')
  }
  const large=Object.entries(nutrients).filter(([key,value])=>value!==known.nutrients?.[key]&&unusual(key,value))
    .map(([key,value])=>N[key].name+' '+num(value)+' '+N[key].unit)
  if(large.length)parts.push(large.join(', ')+(large.length>1?' are':' is')+' a lot for one meal.')
  for(const [part,whole] of [['solubleFiber','fiber'],['addedSugar','sugar']])
    if(nutrients[part]>nutrients[whole]&&[part,whole].some(key=>nutrients[key]!==known.nutrients?.[key]))
      parts.push(N[part].name+' '+amount(nutrients[part])+' g is more than the total, '+amount(nutrients[whole])+' g.')
  return parts.length?'Is this right? '+parts.join(' '):''
}
