import {categories,nutrients,takesRange} from './nutrients.mjs'
import {esc,icon,readTargetInput,targetInputError,targetInputValue,markField} from './ui.mjs'
import {sentRequest} from './meal-dismissal.mjs'
import {modelNames,geminiNames,providerFor} from '../api.mjs'

const needsVerification=({key,value,fromGoal})=>value!=null&&value!==nutrients[key].reference&&fromGoal!==true

const changeCount=(total,changes)=>total+' reviewed · '+changes+' change'+(changes===1?'':'s')

export function targetReview(targets,goals){
  const rows=targets.map(target=>{
    const {key,value,reason}=target
    const {group,name,limit,unit,kind,reference}=nutrients[key]
    const current=goals[key]??reference
    const range=kind==='range'||Array.isArray(value)
    const title=name+(limit?' limit':range?' range':kind==='minimize'?' · aim low':'')
    const changed=value!=null&&targetInputValue(current)!==targetInputValue(value)
    const verify=needsVerification(target)
    const source=value==null?'No suggested value':value===reference?'Reference':
      verify?'Check against your goal':'From your goal'
    const status=goals[key]!=null?'Your target: '+targetInputValue(current)+' '+unit:
      changed&&reference!=null?'Reference: '+reference+' '+unit:''
    const type='type="text" autocomplete="off" '+(takesRange(key)?'':'inputmode="decimal" ')+'placeholder="'+(kind==='range'?'Min–max':'—')+'"'
    return {group,changed,reason,verify,html:`<div class="suggested-row">
      <label class="trust"><input type="checkbox" name="use.${key}" ${!changed?'disabled':goals[key]==null&&!verify?'checked':''}>
        <span>${title}<small>${source}${status?'<br>'+status:''}</small></span></label>
      <span class="draft-amount"><input aria-label="Suggested ${title} (${unit})" name="n.${key}" ${type}
        value="${esc(targetInputValue(value))}"><small>${unit}</small></span>
      ${reason?'<p>'+esc(reason)+'</p>':''}</div>`}
  })
  const changes=rows.filter(row=>row.changed).length
  const verify=rows.some(row=>row.changed&&row.verify)
  const groups=categories.map((group,index)=>{
    const items=rows.filter(row=>row.group===group)
    const expanded=items.some(row=>row.changed||row.reason)||(!changes&&index===0)
    return `<details${expanded?' open':''}><summary>${group} · ${items.length}${icon('ChevronDown',16)}</summary>
      ${items.map(row=>row.html).join('')}</details>`
  }).join('')
  return `<form id="reviewTargets" novalidate>
    <p><strong id="changeCount">${changeCount(rows.length,changes)}</strong></p>
    <p>Edit any value to select it. Your existing targets stay unchecked. Blank fields stay unchanged.</p>
    ${verify?'<p>Check the nutrient, amount and unit for suggestions marked “Check against your goal”. Select them individually to apply them.</p>':''}
    <label class="trust"><input type="checkbox" id="allChanges">${verify?'Select all verified changes':'Select all changes'}</label>
    ${groups}
    <div class="footer"><button type="button" data-do="close">Cancel</button>
      <button type="submit" class="primary">Apply selected</button><p role="alert"></p></div>
  </form>`
}

function bindReview({form,targets,goals,api,dialog,refresh,toast,track}){
  const submit=form.querySelector('[type=submit]')
  const alert=form.querySelector('[role=alert]')
  const all=form.querySelector('#allChanges')
  const items=targets.map(target=>{
    const {key}=target
    return {key,box:form.elements['use.'+key],input:form.elements['n.'+key],verify:needsVerification(target)}
  })
  const bulk=items.filter(item=>!item.verify)
  function count(){
    const available=bulk.filter(item=>!item.box.disabled).length
    const selectedForBulk=bulk.filter(item=>item.box.checked).length
    const selected=items.filter(item=>item.box.checked).length
    all.disabled=!available
    all.checked=!!available&&selectedForBulk===available
    all.indeterminate=selectedForBulk>0&&selectedForBulk<available
    // Counts edits too, so it never disagrees with the button.
    form.querySelector('#changeCount').textContent=changeCount(items.length,items.filter(item=>!item.box.disabled).length)
    submit.disabled=!selected
    submit.textContent=selected?'Apply selected ('+selected+')':'Apply selected'
    alert.textContent=''
  }
  count()
  // The answer may already be billed, so even an untouched review asks before it is lost.
  track(()=>true,()=>form.inert,{title:'Leave these suggestions?',keep:'Keep reviewing',discard:'Discard suggestions',
    detail:'Your saved targets stay the same. Getting suggestions again sends a new request, which can cost money.'})
  form.oninput=event=>{
    if(event.target===all){
      for(const {box} of bulk)if(!box.disabled)box.checked=all.checked
    }else if(event.target.name.startsWith('n.')){
      const input=event.target,key=input.name.slice(2)
      const box=form.elements['use.'+key]
      const current=goals[key]??nutrients[key].reference
      markField(input)
      const value=readTargetInput(input)
      const unchanged=value!=null&&targetInputValue(value)===targetInputValue(current)
      box.disabled=!input.value.trim()||unchanged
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
      if(value==null){
        input.closest('details').open=true
        markField(input,targetInputError(input))
        input.focus()
        alert.textContent='Check the amount for '+nutrients[key].name+'.'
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

export async function suggestTargets({api,modal,dialog,aiEnabled,featureModel,asksFirst,preferences,refresh,toast,track,clear}){
  const goal=document.querySelector('#personal-goal')
  if(!goal?.value.trim()){
    goal?.focus()
    toast('Write your nutrition goal first.')
    return
  }
  if(!aiEnabled('targets')){
    const provider=providerFor(featureModel('targets').model)==='gemini'?'Google Gemini':'OpenAI'
    preferences('aiSettings',{reason:'Target suggestions need AI. Connect '+provider+' here, then close Settings and choose Suggest daily targets again.'})
    return
  }
  const text=goal.value
  const {defaults,overrides}=await api('ai-features')
  const settings=overrides.targets||defaults
  const {goals}=await api('state?view=goal')
  const total=Object.keys(nutrients).length
  // One review per request. The send review already names the goal, recipient
  // and cost, so introduce the request here only when that review is skipped.
  const waiting=`Getting suggestions for all ${total} targets…`
  const reviewed=asksFirst('targets')
  modal('Suggest daily targets',reviewed?`
    <p role="status">${waiting}</p><p role="alert"></p>
    <div class="footer"><button type="button" data-do="close">Cancel</button>
    <button type="button" class="primary" id="requestTargets" hidden>Try again</button></div>`:`
    <p>Review all ${total} targets together. ${providerFor(settings.model)==='gemini'?'Gemini':'OpenAI'} receives this goal and standard nutrient references. Your meals and saved targets stay private.</p>
    <blockquote class="goal-preview">${esc(text)}</blockquote>
    <p>${esc(modelNames[settings.model]||geminiNames[settings.model])} · ${esc(settings.effort)} thinking</p>
    <p>Include specific daily amounts or ranges in your goal where needed. Review before applying. For medical needs, follow your clinician’s guidance.</p>
    <p role="alert"></p>
    <div class="footer"><button type="button" data-do="close">Cancel</button>
    <button type="button" class="primary" id="requestTargets">${icon('Sparkles')}Suggest all ${total}</button></div>`)
  const request=dialog.querySelector('#requestTargets')
  const status=dialog.querySelector('[role=status]')
  async function run(){
    request.disabled=true
    if(status){
      status.textContent=waiting
      dialog.querySelector('[role=alert]').textContent=''
    }else request.textContent='Getting suggestions…'
    // Leaving drops an answer that may already be billed, so ask first.
    track(()=>true,undefined,sentRequest('the suggestions'))
    try{
      const {note,targets}=await api('suggest-targets',{goal:text,settings})
      if(!dialog.open||!request.isConnected)return
      if(targets.length&&targets.length!==total)throw Error('Incomplete target review. No changes were made. Check usage before retrying.')
      modal('Review daily targets',`<p>${esc(note)}</p>`+(targets.length?targetReview(targets,goals):
        '<p>No changes suggested. Add more detail to your goal or edit targets manually.</p>'))
      const form=dialog.querySelector('#reviewTargets')
      if(form)bindReview({form,targets,goals,api,dialog,refresh,toast,track})
      dialog.querySelector('[data-do=close]').focus({preventScroll:true})
    }catch(err){
      if(!request.isConnected)return
      clear()
      // Canceling a paid repair is different: the first request was already sent.
      if(reviewed&&err.name==='ReviewCanceled'&&!err.repeat){
        dialog.close()
        toast('Nothing was sent.')
        return
      }
      if(status)status.textContent=''
      request.hidden=false
      dialog.querySelector('[role=alert]').textContent=err.message
      request.disabled=false
      request.textContent='Try again'
    }
  }
  request.onclick=run
  if(reviewed)await run()
}
