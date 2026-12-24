import {categories,nutrients} from './nutrients.mjs'
import {esc,icon,readTargetInput,targetInputValue} from './ui.mjs'
import {modelNames,geminiNames,providerFor} from '../api.mjs'

export function targetReview(targets,goals){
  const rows=targets.map(({key,value,reason})=>{
    const {group,name,limit,unit,kind,reference}=nutrients[key]
    const current=goals[key]??reference
    const range=kind==='range'
    const title=name+(limit?' limit':range?' range':kind==='minimize'?' · aim low':'')
    const changed=value!=null&&targetInputValue(current)!==targetInputValue(value)
    const source=value==null?'No suggested value':value===reference?'Label reference':'From your goal'
    const status=goals[key]!=null?'Current: '+targetInputValue(current)+' '+unit:
      changed&&reference!=null?'Reference: '+reference+' '+unit:''
    const type=range?'type="text" placeholder="Min–max"':
      `type="number" inputmode="decimal" min="${kind==='minimize'?0:0.000001}" step="any" placeholder="—"`
    return {group,changed,reason,html:`<div class="suggested-row">
      <label class="trust"><input type="checkbox" name="use.${key}" ${!changed?'disabled':goals[key]==null?'checked':''}>
        <span>${title}<small>${source}${status?'<br>'+status:''}</small></span></label>
      <span class="draft-amount"><input aria-label="Suggested ${title} (${unit})" name="n.${key}" ${type}
        value="${esc(targetInputValue(value))}"><small>${unit}</small></span>
      ${reason?'<p>'+esc(reason)+'</p>':''}</div>`}
  })
  const changes=rows.filter(row=>row.changed).length
  const groups=categories.map((group,index)=>{
    const items=rows.filter(row=>row.group===group)
    const expanded=items.some(row=>row.changed||row.reason)||(!changes&&index===0)
    return `<details${expanded?' open':''}><summary>${group} · ${items.length}${icon('ChevronDown',16)}</summary>
      ${items.map(row=>row.html).join('')}</details>`
  }).join('')
  return `<form id="reviewTargets" novalidate>
    <p><strong>${rows.length} reviewed · ${changes} proposed change${changes===1?'':'s'}</strong></p>
    <p>Edit any value to select it. Existing custom targets stay unchecked. Blank fields stay unchanged.</p>
    <label class="trust"><input type="checkbox" id="allChanges">Select all changes</label>
    ${groups}
    <div class="footer"><button type="button" data-do="close">Cancel</button>
      <button type="submit" class="primary">Apply selected</button><p role="alert"></p></div>
  </form>`
}

function bindReview({form,targets,goals,api,dialog,refresh,toast}){
  const submit=form.querySelector('[type=submit]')
  const alert=form.querySelector('[role=alert]')
  const all=form.querySelector('#allChanges')
  const items=targets.map(({key})=>({key,box:form.elements['use.'+key],input:form.elements['n.'+key]}))
  function count(){
    const available=items.filter(item=>!item.box.disabled).length
    const selected=items.filter(item=>item.box.checked).length
    all.disabled=!available
    all.closest('label').hidden=!available
    all.checked=!!available&&selected===available
    all.indeterminate=selected>0&&selected<available
    submit.disabled=!selected
    submit.textContent=selected?'Apply selected ('+selected+')':'Apply selected'
    alert.textContent=''
  }
  count()
  form.oninput=event=>{
    if(event.target===all){
      for(const {box} of items)if(!box.disabled)box.checked=all.checked
    }else if(event.target.name.startsWith('n.')){
      const input=event.target,key=input.name.slice(2)
      const box=form.elements['use.'+key]
      const current=goals[key]??nutrients[key].reference
      const value=readTargetInput(input)
      const unchanged=value!=null&&targetInputValue(value)===targetInputValue(current)
      box.disabled=!input.validity.badInput&&(!input.value.trim()||unchanged)
      box.checked=!box.disabled
    }
    count()
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(submit.disabled)return
    const changes={},expected={}
    for(const {key,box,input} of items){
      if(!box.checked)continue
      const value=readTargetInput(input)
      if(!input.validity.valid||value==null){
        input.closest('details').open=true
        input.focus()
        alert.textContent=nutrients[key].kind==='range'?'Enter a positive range such as 5–10.':'Check the amount for '+nutrients[key].name+'.'
        return
      }
      changes[key]=value
      expected[key]=goals[key]??null
    }
    form.inert=true
    submit.disabled=true
    try{
      await api('goals',{changes,expected})
      if(form.isConnected)dialog.close()
      await refresh()
      toast('Selected targets saved.')
    }catch(err){form.inert=false;alert.textContent=err.message;submit.disabled=false}
  }
}

export async function suggestTargets({api,modal,dialog,aiEnabled,preferences,refresh,toast}){
  const goal=document.querySelector('#personal-goal')
  if(!goal?.value.trim()){
    goal?.focus()
    toast('Write your nutrition goal first.')
    return
  }
  if(!aiEnabled('targets')){preferences('aiSettings');return}
  const text=goal.value
  const {defaults,overrides}=await api('ai-features')
  const settings=overrides.targets||defaults
  const {goals}=await api('state?view=goal')
  const total=Object.keys(nutrients).length
  modal('Suggest daily targets',`
    <p>Review all ${total} targets together. ${providerFor(settings.model)==='gemini'?'Gemini':'OpenAI'} receives this goal and standard nutrient references. Your meals and saved targets stay private.</p>
    <p>This request is paid. If you’ve enabled AI response repair, up to two extra requests may incur charges.</p>
    <blockquote class="goal-preview">${esc(text)}</blockquote>
    <p>${esc(modelNames[settings.model]||geminiNames[settings.model])} · ${esc(settings.effort)} reasoning</p>
    <p>Include specific daily amounts or ranges in your goal where needed. Review before applying. For medical needs, follow your clinician’s guidance.</p>
    <p role="alert"></p>
    <div class="footer"><button type="button" data-do="close">Cancel</button>
    <button type="button" class="primary" id="requestTargets">${icon('Sparkles')}Suggest all ${total}</button></div>`)
  const request=dialog.querySelector('#requestTargets')
  request.onclick=async()=>{
    request.disabled=true
    request.textContent='Getting suggestions…'
    try{
      const {note,targets}=await api('suggest-targets',{goal:text,settings})
      if(!dialog.open||!request.isConnected)return
      if(targets.length&&targets.length!==total)throw Error('Incomplete target review. No changes were made. Check usage before retrying.')
      modal('Review daily targets',`<p>${esc(note)}</p>`+(targets.length?targetReview(targets,goals):
        '<p>No changes suggested. Add more detail to your goal or edit targets manually.</p>'))
      const form=dialog.querySelector('#reviewTargets')
      if(form)bindReview({form,targets,goals,api,dialog,refresh,toast})
      dialog.querySelector('[data-do=close]').focus({preventScroll:true})
    }catch(err){
      if(!request.isConnected)return
      dialog.querySelector('[role=alert]').textContent=err.message
      request.disabled=false
      request.textContent='Try again · paid'
    }
  }
}
