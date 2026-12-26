import {modelNames,geminiNames} from '../api.mjs'
import {autoApproved,autoDisclosure} from '../privacy-summary.mjs'
import {reportKinds} from './reports.mjs'
import {esc,icon} from './ui.mjs'
import {bindZone,checkZone,zoneId,zoneInput} from './zone-field.mjs'

export const featureNames={food:'Food logging',chat:'Chat',targets:'Target suggestions'}
const cadence={daily:'Yesterday’s meals',weekly:'Mondays',monthly:'First day of the month',
  quarterly:'Jan 1, Apr 1, Jul 1 and Oct 1',annual:'January 1'}
const title=s=>s[0].toUpperCase()+s.slice(1)
const names={...modelNames,...geminiNames}
const modelName=id=>Object.hasOwn(names,id)?names[id]:id
export const modelLabel=({model,effort})=>model?modelName(model)+' · '+effort+' thinking':'Review AI settings before sending'
const option=(id,label,selected)=>`<option value="${esc(id)}"${selected?' selected':''}>${esc(label)}</option>`

// An unavailable selection must stay selected until the user changes it.
export function modelFields(label,{models,efforts,defaults},choice,inherit=true){
  const {model,effort}=choice||defaults
  const connected=models.includes(model)
  return `<div class="ai-model">
    <label>${esc(label)}<select data-model>
      ${inherit?option('','Use defaults',!choice):''}
      ${choice&&!connected?option(model,modelName(model)+' · not connected',true):''}
      ${models.map(id=>option(id,modelName(id),choice&&id===model)).join('')}
    </select></label>
    <label class="ai-effort"${choice?'':' hidden'}>Thinking level<select data-effort aria-label="${esc(label)} thinking level">
      ${[...new Set([...efforts,effort])].map(id=>option(id,title(id),id===effort)).join('')}
    </select></label>
  </div>`
}
export function bindModel(root,{models,defaults},choice){
  const model=root.querySelector('[data-model]'),effort=root.querySelector('[data-effort]')
  const update=()=>{
    effort.closest('label').hidden=!model.value
    effort.disabled=!models.includes(model.value)
    if(!model.value)effort.value=defaults.effort
    else if(effort.disabled)effort.value=choice.effort
  }
  model.onchange=update
  update()
  return ()=>model.value?{model:model.value,effort:effort.value}:null
}

export function rememberScheduleField(scope){
  return `<label class="trust"><input type="checkbox" data-remember-schedule aria-describedby="${scope}-remember-hint"> Don’t ask again in this browser</label>
    <p class="hint" id="${scope}-remember-hint">After reopening, this schedule can use API credits with the same saved key. Uncheck in Yummary → Schedule to ask again.</p>`
}

export function scheduleFields(previous,config,scope){
  const {time,zone:tz,periods=reportKinds}=previous
  const approved=autoApproved(previous)
  const review=previous.autoAI&&!approved
  return `<p class="hint schedule-intro">Local summaries run after the start time while your journal is open. You can also request AI reports manually.</p>
    <div class="schedule-time">
      <label>Start time<span class="native-field"><input data-time type="time" value="${esc(time)}"></span></label>
      <label>Time zone${zoneInput(tz,'data-zone',scope+'-zones')}</label>
    </div>
    ${modelFields('Yummary model',config,previous,false)}
    ${config.models.includes(previous.model)?'':'<p class="hint">This model is unavailable. Choose a connected model or reconnect in Settings → AI. Local summaries still work.</p>'}
    <label class="trust auto-choice"><input type="checkbox" data-auto aria-describedby="${scope}-disclosure" ${approved?'checked':''}> Auto-generate AI summaries</label>
    <fieldset class="ai-periods"><legend>Automatic reports</legend>
      ${reportKinds.map(kind=>`<label class="trust"><input type="checkbox" value="${kind}" ${periods.includes(kind)?'checked':''}>
        <span>${title(kind)}</span><small>${cadence[kind]}</small></label>`).join('')}
    </fieldset>
    <div data-remember-choice hidden>${rememberScheduleField(scope)}</div>
    <div class="ai-disclosure" id="${scope}-disclosure">
      ${review?'<p class="hint">Weekly reports now include meal names. Check the box to resume automatic AI.</p>':''}
      <p class="hint" data-cost>Automatic requests can cost money. They use your API key, or VIP access if you have it.</p>
      <div data-sharing>
        <p class="hint">Reports cover the previous period. New or re-enabled schedules can catch up on the last seven days.</p>
        <strong>Data sharing &amp; cost</strong>
        <p class="hint" data-summary></p>
        <details><summary>All details</summary>
          <p class="hint" data-route></p>
          <p class="hint">${esc(autoDisclosure)}</p>
        </details>
      </div>
    </div>`
}
export function bindSchedule(root,previous,config){
  const master=root.querySelector('[data-auto]'),periods=root.querySelector('.ai-periods')
  const remember=root.querySelector('[data-remember-schedule]'),choice=root.querySelector('[data-remember-choice]')
  const selected=bindModel(root,config,previous)
  const model=root.querySelector('[data-model]'),updateModel=model.onchange
  const route=()=>config.routes?.[model.value]
  const zone=root.querySelector('[data-zone]')
  bindZone(zone,previous.zone)
  function showChoice(){
    choice.hidden=!master.checked||!route()?.deviceRevision
    if(choice.hidden)remember.checked=false
  }
  function showRoute(){
    showChoice()
    const reconnect='Reconnect and review the destination before automatic requests can run.'
    root.querySelector('[data-summary]').textContent=route()?.summary||reconnect
    root.querySelector('[data-route]').textContent=route()?.notice||reconnect
  }
  model.onchange=()=>{updateModel();showRoute()}
  showRoute()
  remember.checked=!choice.hidden&&route().remembered===true
  // A prior approval cannot silently follow edits to a different plan.
  root.addEventListener('input',event=>{
    if(event.target!==remember)remember.checked=false
  })
  master.onchange=()=>{
    showChoice()
    periods.disabled=periods.hidden=!master.checked
    root.querySelector('[data-sharing]').hidden=!master.checked
    root.querySelector('[data-cost]').hidden=master.checked
  }
  master.onchange()
  return ()=>({
    remember:!choice.hidden&&remember.checked,
    time:root.querySelector('[data-time]').value,zone:zoneId(zone.value,previous.zone),
    ...selected(),...(route()?{route:route()}:{}),autoAI:master.checked,periods:[...periods.querySelectorAll(':checked')].map(input=>input.value),
  })
}

export function featurePanel(panel,{store,changed}){
  let config=store.featureConfig(),schedule=config.schedule,busy=false
  const {defaults,overrides,models,routes}=config
  panel.innerHTML=`<div class="feature-nav"><div class="feature-switch" role="group" aria-label="AI features">
    <button type="button" aria-pressed="true" aria-controls="onDemandModels">On demand</button>
    <button type="button" aria-pressed="false" aria-controls="yummarySchedule">Yummary</button>
  </div></div>
  <fieldset id="onDemandModels" class="ai-section" data-on-demand aria-label="On demand">
    <div class="ai-defaults">${icon('Sparkles',20)}<div>Default model<strong>${esc(modelLabel(defaults))}${models.includes(defaults.model)?'':' · not connected'}</strong></div></div>
    <p class="hint">Select a model to set its thinking level for that feature.</p>
    ${Object.entries(featureNames).map(([key,label])=>`<div data-feature="${key}">${modelFields(label,config,overrides[key])}</div>`).join('')}
    <p class="hint">Food logging includes estimates and follow-ups. You can still log manually or change models in Chat.</p>
    <button type="button" class="primary">Save model choices</button>
    <p class="hint" role="status"></p><p class="error" role="alert"></p>
  </fieldset>
  <fieldset id="yummarySchedule" class="ai-section report-settings" data-schedule aria-label="Yummary schedule" hidden>
    ${scheduleFields(schedule,config,'feature')}
    <button type="button" class="primary">Save schedule</button>
    <p class="hint" role="status"></p><p class="error" role="alert"></p>
  </fieldset>`
  const onDemand=panel.querySelector('[data-on-demand]'),reports=panel.querySelector('[data-schedule]')
  const sections=[onDemand,reports]
  const switches=Array.from(panel.querySelectorAll('.feature-switch button'))
  switches.forEach((button,index)=>{
    button.onclick=()=>{
      if(busy||!sections[index].hidden)return
      for(const [i,section] of sections.entries()){
        section.hidden=i!==index
        switches[i].setAttribute('aria-pressed',String(i===index))
      }
      panel.parentElement.scrollTop=0
    }
  })
  const readers=Object.keys(featureNames).map(key=>[key,bindModel(onDemand.querySelector('[data-feature='+key+']'),config,overrides[key])])
  const modelsNow=()=>Object.fromEntries(readers.map(([key,read])=>[key,read()]))
  const scheduleNow=bindSchedule(reports,schedule,config)
  function section(root,read,save,check=()=>true){
    const button=root.querySelector('button'),status=root.querySelector('[role=status]'),error=root.querySelector('[role=alert]')
    let before=JSON.stringify(read())
    const edited=()=>JSON.stringify(read())!==before
    const toggle=switches[sections.indexOf(root)]
    root.oninput=()=>{status.textContent=error.textContent=''}
    function showEdits(){
      if(edited())toggle.setAttribute('aria-description','Unsaved changes')
      else toggle.removeAttribute('aria-description')
    }
    root.onchange=showEdits
    button.onclick=async()=>{
      if(busy||!check())return
      const values=read()
      busy=onDemand.disabled=reports.disabled=true
      status.textContent='Saving…'
      error.textContent=''
      try{
        await save(values)
        before=JSON.stringify(values)
        showEdits()
        status.textContent='Saved.'
        status.scrollIntoView({block:'nearest'})
        changed?.()
      }catch(e){
        status.textContent=''
        error.textContent=e.message
        error.scrollIntoView({block:'nearest'})
      }finally{busy=onDemand.disabled=reports.disabled=false}
    }
    return edited
  }
  const modelsChanged=section(onDemand,modelsNow,async overrides=>{
    config=await store.api('ai-features',{previous:config,overrides})
  })
  const scheduleChanged=section(reports,scheduleNow,async values=>{
    const result=await store.api('report-schedule',{previous:schedule,...values})
    schedule=result.reportSchedule
    // Keep the open editor's consent snapshot current after its own save.
    for(const route of Object.values(routes??{})){
      if(route.deviceRevision)route.remembered=values.remember&&route.deviceRevision===values.route.deviceRevision
    }
  },()=>checkZone(reports.querySelector('[data-zone]'),schedule.zone))
  return {canLeave:()=>!busy&&(!modelsChanged()&&!scheduleChanged()||confirm('Discard unsaved AI feature changes?'))}
}
