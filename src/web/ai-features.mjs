import {modelNames,geminiNames} from '../api.mjs'
import {autoApproved,autoDisclosure} from '../privacy-summary.mjs'
import {reportKinds} from './reports.mjs'
import {esc,zone} from './ui.mjs'

const labels={food:'Food logging',chat:'Chat',targets:'Target suggestions'}
const cadence={daily:'Yesterday’s meals',weekly:'Monday · previous week',monthly:'1st · previous month',
  quarterly:'Jan, Apr, Jul and Oct 1 · previous quarter',annual:'Jan 1 · previous year'}
const title=s=>s[0].toUpperCase()+s.slice(1)
const names={...modelNames,...geminiNames}
const modelName=id=>Object.hasOwn(names,id)?names[id]:id
export const modelLabel=({model,effort})=>model?modelName(model)+' · '+effort+' reasoning':'Review AI settings before sending'
const option=(id,label,selected)=>`<option value="${esc(id)}"${selected?' selected':''}>${esc(label)}</option>`

// An unavailable selection must stay selected until the user changes it.
export function modelFields(label,{models,efforts,defaults},choice,inherit=true){
  const {model,effort}=choice||defaults
  const connected=models.includes(model)
  return `<div class="pair ai-model">
    <label>${esc(label)}<select data-model>
      ${inherit?option('','Use defaults',!choice):''}
      ${choice&&!connected?option(model,modelName(model)+' · unavailable',true):''}
      ${models.map(id=>option(id,modelName(id),choice&&id===model)).join('')}
    </select></label>
    <label>Reasoning effort<select data-effort>
      ${[...new Set([...efforts,effort])].map(id=>option(id,title(id),id===effort)).join('')}
    </select></label>
  </div>`
}
export function bindModel(root,{models,defaults},choice){
  const model=root.querySelector('[data-model]'),effort=root.querySelector('[data-effort]')
  const update=()=>{
    effort.disabled=!models.includes(model.value)
    if(!model.value)effort.value=defaults.effort
    else if(effort.disabled)effort.value=choice.effort
  }
  model.onchange=update
  update()
  return ()=>model.value?{model:model.value,effort:effort.value}:null
}

export function scheduleFields(previous,config,scope){
  const {time,zone:tz,periods=reportKinds}=previous
  const approved=autoApproved(previous)
  const review=previous.autoAI&&!approved
  const zones=[...new Set([tz,zone(),'UTC',...Intl.supportedValuesOf('timeZone')])]
  return `<p class="hint">Local summaries are prepared after the start time while your journal is open. You can always request an AI summary manually.</p>
    <div class="pair">
      <label>Start time<input data-time type="time" value="${esc(time)}"></label>
      <label>Time zone<input data-zone list="${scope}-zones" value="${esc(tz)}"></label>
      <datalist id="${scope}-zones">${zones.map(z=>'<option>'+esc(z)+'</option>').join('')}</datalist>
    </div>
    ${modelFields('Yummary model',config,previous,false)}
    ${config.models.includes(previous.model)?'':'<p class="hint">The saved model is unavailable. Choose a connected model or reconnect in Settings → AI. Local summaries still work.</p>'}
    <label class="trust"><input type="checkbox" data-auto aria-describedby="${scope}-disclosure" ${approved?'checked':''}> Auto-generate AI summaries</label>
    <fieldset class="ai-periods"><legend>Automatic reports</legend>
      ${reportKinds.map(kind=>`<label class="trust"><input type="checkbox" value="${kind}" ${periods.includes(kind)?'checked':''}>
        <span>${title(kind)}<small>${cadence[kind]}</small></span></label>`).join('')}
    </fieldset>
    <p class="hint" id="${scope}-disclosure">${review?'Weekly reports now include meal names. Check the box to resume automatic AI. ':''}${esc(autoDisclosure)} New or re-enabled periods cover the last seven days.</p>`
}
export function bindSchedule(root,previous,config){
  const master=root.querySelector('[data-auto]'),periods=root.querySelector('.ai-periods')
  const selected=bindModel(root,config,previous)
  master.onchange=()=>{periods.disabled=!master.checked}
  master.onchange()
  return ()=>({
    time:root.querySelector('[data-time]').value,zone:root.querySelector('[data-zone]').value.trim(),
    ...selected(),autoAI:master.checked,periods:[...periods.querySelectorAll(':checked')].map(input=>input.value),
  })
}

export function featurePanel(panel,{store,changed}){
  let config=store.featureConfig(),schedule=config.schedule,busy=false
  const {defaults,overrides,models}=config
  panel.innerHTML=`<fieldset class="ai-section" data-on-demand><legend>On demand</legend>
    <p class="hint">Defaults · ${esc(modelLabel(defaults))}${models.includes(defaults.model)?'':' · unavailable'}. Choose a model to override these settings for one feature. Requests can use API credits or VIP quota.</p>
    ${Object.entries(labels).map(([key,label])=>`<div data-feature="${key}">${modelFields(label,config,overrides[key])}</div>`).join('')}
    <p class="hint">Food logging includes estimates and follow-ups. Manual entries always work. You can also change the model in Chat.</p>
    <button type="button" class="primary">Save model choices</button>
    <p class="hint" role="status"></p><p class="error" role="alert"></p>
  </fieldset>
  <fieldset class="ai-section report-settings" data-schedule><legend>Yummary schedule</legend>
    ${scheduleFields(schedule,config,'feature')}
    <button type="button" class="primary">Save schedule</button>
    <p class="hint" role="status"></p><p class="error" role="alert"></p>
  </fieldset>`
  const onDemand=panel.querySelector('[data-on-demand]'),reports=panel.querySelector('[data-schedule]')
  const readers=Object.keys(labels).map(key=>[key,bindModel(onDemand.querySelector('[data-feature='+key+']'),config,overrides[key])])
  const modelsNow=()=>Object.fromEntries(readers.map(([key,read])=>[key,read()]))
  const scheduleNow=bindSchedule(reports,schedule,config)
  function section(root,read,save){
    const button=root.querySelector('button'),status=root.querySelector('[role=status]'),error=root.querySelector('[role=alert]')
    let before=JSON.stringify(read())
    root.oninput=()=>{status.textContent=error.textContent=''}
    button.onclick=async()=>{
      if(busy)return
      const values=read()
      busy=onDemand.disabled=reports.disabled=true
      status.textContent='Saving…'
      error.textContent=''
      try{
        await save(values)
        before=JSON.stringify(values)
        status.textContent='Saved.'
        changed?.()
      }catch(e){
        status.textContent=''
        error.textContent=e.message
      }finally{busy=onDemand.disabled=reports.disabled=false}
    }
    return ()=>JSON.stringify(read())!==before
  }
  const modelsChanged=section(onDemand,modelsNow,async overrides=>{
    config=await store.api('ai-features',{previous:config,overrides})
  })
  const scheduleChanged=section(reports,scheduleNow,async values=>{
    const result=await store.api('report-schedule',{previous:schedule,...values})
    schedule=result.reportSchedule
  })
  return {canLeave:()=>!busy&&(!modelsChanged()&&!scheduleChanged()||confirm('Discard unsaved AI feature changes?'))}
}
