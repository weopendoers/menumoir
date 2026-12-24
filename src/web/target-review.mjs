import {nutrients} from './nutrients.mjs'
import {esc,icon,num} from './ui.mjs'
import {modelNames,geminiNames,providerFor} from '../api.mjs'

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
  modal('Suggest daily targets',`
    <p>Only the goal below will be sent to ${providerFor(settings.model)==='gemini'?'Gemini':'OpenAI'}. Your meals and journal history stay private.</p>
    <blockquote class="goal-preview">${esc(text)}</blockquote>
    <p>${esc(modelNames[settings.model]||geminiNames[settings.model])} · ${esc(settings.effort)} reasoning · One paid request</p>
    <p>Review suggestions before applying. For general tracking only. Follow your clinician’s guidance for medical needs.</p>
    <p role="alert"></p>
    <div class="footer"><button type="button" data-do="close">Cancel</button>
    <button type="button" class="primary" id="requestTargets">${icon('Sparkles')}Get suggestions</button></div>`)
  const request=dialog.querySelector('#requestTargets')
  request.onclick=async()=>{
    request.disabled=true
    request.textContent='Getting suggestions…'
    try{
      const result=await api('suggest-targets',{goal:text,settings})
      if(!dialog.open||!request.isConnected)return
      const rows=result.targets.map(({key,value,reason})=>{
        const n=nutrients[key]
        const current=goals[key]??n.reference
        return `<div class="suggested-row">
          <label class="trust"><input type="checkbox" name="use.${key}" checked>
            ${n.name}${n.limit?' limit':''}</label>
          <span class="number"><input aria-label="Suggested ${n.name}" name="n.${key}" type="number" inputmode="decimal" min="0.000001" step="any" required value="${value}"><small>${n.unit}</small></span>
          <p>${goals[key]==null?'Reference':'Current'} · ${num(current)} ${n.unit}. ${esc(reason)}</p></div>`
      }).join('')
      modal('Review daily targets',`<p>${esc(result.note)}</p>
        ${rows?`<p>Edit values or uncheck items to keep your existing targets. Nothing has been saved.</p>
          <form id="reviewTargets">${rows}<p role="alert"></p>
            <div class="footer"><button type="button" data-do="close">Cancel</button>
            <button type="submit" class="primary">Apply selected</button></div></form>`:
          '<p>No changes suggested. Add more detail to your goal or edit targets manually.</p>'}`)
      const form=dialog.querySelector('#reviewTargets')
      if(!form)return
      form.onchange=event=>{
        if(event.target.type==='checkbox')form.elements['n.'+event.target.name.slice(4)].disabled=!event.target.checked
      }
      form.onsubmit=async event=>{
        event.preventDefault()
        const changes={},expected={}
        const submit=form.querySelector('[type=submit]')
        const alert=form.querySelector('[role=alert]')
        for(const {key} of result.targets){
          if(!form.elements['use.'+key].checked)continue
          changes[key]=form.elements['n.'+key].valueAsNumber
          expected[key]=goals[key]??null
        }
        if(!Object.keys(changes).length){alert.textContent='Select at least one target.';return}
        submit.disabled=true
        try{
          await api('goals',{changes,expected})
          if(form.isConnected)dialog.close()
          await refresh()
          toast('Selected targets saved.')
        }catch(err){alert.textContent=err.message;submit.disabled=false}
      }
    }catch(err){
      if(!request.isConnected)return
      dialog.querySelector('[role=alert]').textContent=err.message
      request.disabled=false
      request.textContent='Try again · paid'
    }
  }
}
