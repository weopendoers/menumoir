import {efforts} from './api.mjs'
import {icon} from './web/ui.mjs'

// A quick choice never changes the journal defaults for estimates or reports.
// If a saved model is unavailable, wait for a selection before sending.
export function chatSelection(provider){
  let override
  function current(){
    const base=provider(),{names,clientFor}=base
    if(override&&(override.defaultModel!==base.model||override.defaultEffort!==base.effort))override=null
    if(override&&(!Object.hasOwn(names,override.model)||override.managed!==!!clientFor(override.model).managed)){
      // Losing a key must not silently send the draft through a different provider.
      override.model=''
    }
    const model=override?.model??base.model,effort=override?.effort??base.effort
    const ready=Object.hasOwn(names,model)
    const client=ready?clientFor(model):null,managed=!!client?.managed
    const label=ready?(managed?'VIP · ':'')+names[model]:'Choose model'
    return {client,ready,managed,model,effort,label,names,custom:!!override&&Object.hasOwn(names,base.model)}
  }
  function choose(model,effort){
    const {model:defaultModel,effort:defaultEffort,names,clientFor}=provider()
    if(!Object.hasOwn(names,model)||!efforts.includes(effort))throw Error('Review the connected model and reasoning effort.')
    const managed=!!clientFor(model).managed
    override=defaultModel===model&&defaultEffort===effort?null:{model,effort,defaultModel,defaultEffort,managed}
  }
  return {current,choose,reset(){override=null}}
}

export const quickControls=`
  <div class="chat-quick">
    <label title="Chat model"><span aria-hidden="true"></span>${icon('ChevronDown',14)}<select class="chat-model" aria-label="Chat model"></select></label>
    <label title="Reasoning effort"><span aria-hidden="true"></span>${icon('ChevronDown',14)}<select class="chat-effort" aria-label="Reasoning effort"></select></label>
  </div>
  <button class="link chat-connect" data-do="providers">Connect AI</button>`

export const drawerControls=`
  <section class="chat-settings" aria-label="Chat settings">
    <div class="chat-fields">
      <label>Chat model<select class="chat-model"></select></label>
      <label>Reasoning effort<select class="chat-effort"></select></label>
    </div>
    <p class="chat-scope">Model and effort apply only to Chat in this tab.</p>
    <div class="chat-settings-links">
      <button type="button" class="link chat-defaults">Use defaults</button>
      <button type="button" class="link chat-provider" data-do="providers">Storage and AI ${icon('ChevronRight',14)}</button>
    </div>
  </section>`

const levels=Object.fromEntries(efforts.map(e=>[e,e[0].toUpperCase()+e.slice(1)]))
function fill(select,options,value){
  const list=Object.keys(options).join()
  if(select.dataset.list!==list){
    select.dataset.list=list
    select.replaceChildren()
    for(const [id,name] of Object.entries(options)){
      const option=document.createElement('option')
      option.value=id
      option.textContent=name
      select.append(option)
    }
  }
  select.value=value
}
export function showModels(root,selection,connection,disabled,refresh){
  const {ready,model,effort,label,names,custom}=connection
  const controls=root.querySelector('.chat-controls')
  controls.dataset.label=label
  controls.dataset.effort=effort
  const connected=Object.keys(names).length>0
  controls.querySelector('.chat-quick').hidden=!connected
  controls.querySelector('.chat-connect').hidden=connected
  const drawer=root.querySelector('.chat-drawer[open] .chat-settings')
  if(drawer){
    drawer.querySelector('.chat-fields').hidden=drawer.querySelector('.chat-scope').hidden=!connected
    const reset=drawer.querySelector('.chat-defaults')
    reset.hidden=!custom
    reset.onclick=()=>{selection.reset();refresh()}
    drawer.querySelector('.chat-provider').onclick=()=>drawer.closest('dialog').close()
  }
  controls.querySelector('.chat-model').parentElement.querySelector('span').textContent=label
  controls.querySelector('.chat-effort').parentElement.querySelector('span').textContent=levels[effort]
  for(const box of drawer?[controls,drawer]:[controls]){
    const models=box.querySelector('.chat-model'),reasoning=box.querySelector('.chat-effort')
    fill(models,ready?names:{'':'Choose model',...names},ready?model:'')
    if(!ready)models.options[0].disabled=true
    fill(reasoning,levels,effort)
    models.disabled=disabled||!connected
    reasoning.disabled=disabled||!ready
    models.onchange=reasoning.onchange=()=>{
      try{selection.choose(models.value,reasoning.value)}
      catch(e){root.querySelector('.chat-error').textContent=e.message}
      refresh()
    }
  }
}
