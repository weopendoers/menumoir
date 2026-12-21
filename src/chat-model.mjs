import {efforts,geminiNames,modelNames,providerFor} from './api.mjs'
import {icon} from './web/ui.mjs'

// Keep quick choices in the unlocked Chat session. Never switch billing
// routes or change the journal defaults used by estimates and reports.
export function chatSelection(provider){
  let override
  const modelsFor=model=>providerFor(model)==='gemini'?geminiNames:modelNames
  function current(){
    const base=provider()
    const names=modelsFor(base.model)
    if(override&&(!base.ready||override.defaultModel!==base.model||
      override.defaultEffort!==base.effort||override.managed!==base.managed))override=null
    const model=override?.model??base.model,effort=override?.effort??base.effort
    const label=names[model]?(base.managed?'VIP · ':'')+names[model]:base.label
    return {...base,model,effort,label,names,custom:!!override}
  }
  function choose(model,effort){
    const {ready,model:defaultModel,effort:defaultEffort,managed}=provider()
    if(!ready||!Object.hasOwn(modelsFor(defaultModel),model)||!efforts.includes(effort))throw Error('Review the connected model and reasoning effort.')
    override=defaultModel===model&&defaultEffort===effort?null:{model,effort,defaultModel,defaultEffort,managed}
  }
  return {current,choose,reset(){override=null}}
}

export const quickControls=`
  <div class="chat-quick">
    <label title="Chat model"><span aria-hidden="true"></span>${icon('ChevronDown',15)}<select class="chat-model" aria-label="Chat model"></select></label>
    <label title="Reasoning effort"><span aria-hidden="true"></span>${icon('ChevronDown',15)}<select class="chat-effort" aria-label="Reasoning effort"></select></label>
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
  const head=root.querySelector('.chat-head')
  head.dataset.label=label
  head.dataset.effort=effort
  head.querySelector('.chat-quick').hidden=!ready
  head.querySelector('.chat-connect').hidden=ready
  const drawer=root.querySelector('.chat-drawer[open] .chat-settings')
  if(drawer){
    drawer.querySelector('.chat-fields').hidden=drawer.querySelector('.chat-scope').hidden=!ready
    const reset=drawer.querySelector('.chat-defaults')
    reset.hidden=!custom
    reset.onclick=()=>{selection.reset();refresh()}
    drawer.querySelector('.chat-provider').onclick=()=>drawer.closest('dialog').close()
  }
  if(!ready)return
  head.querySelector('.chat-model').parentElement.querySelector('span').textContent=label
  head.querySelector('.chat-effort').parentElement.querySelector('span').textContent=levels[effort]
  for(const box of drawer?[head,drawer]:[head]){
    const models=box.querySelector('.chat-model'),reasoning=box.querySelector('.chat-effort')
    fill(models,names,model)
    fill(reasoning,levels,effort)
    models.disabled=reasoning.disabled=disabled
    models.onchange=reasoning.onchange=()=>{
      try{selection.choose(models.value,reasoning.value)}
      catch(e){root.querySelector('.chat-error').textContent=e.message}
      refresh()
    }
  }
}
