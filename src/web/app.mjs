import {bindTrendDrag,editWindow,shiftEnd} from './trend-window.mjs'
import {saveFeedback} from './save-feedback.mjs'
import {logAgain} from './meal-picker.mjs'
import {guidanceView,bindGuidance,scalePortion} from './meal-guidance.mjs'
import {reviewHistory,historyView,changeView} from './meal-review.mjs'
import {mealDismissal} from './meal-dismissal.mjs'
import {photoJpeg,estimateDialog,mealPhoto,descriptionOf} from './meal-estimate.mjs'
import {scheduleFields,bindSchedule} from './ai-features.mjs'
import {suggestTargets} from './target-review.mjs'
import {nutrients as N} from './nutrients.mjs'
import {$,icon,esc,zone,local,today,addDays,dayName,monthDay,groupByDay,empty,mealRows,fields,readTargetInput,targetInputValue} from './ui.mjs'
import {guideContent,guideTitle,nutrientExplanation} from './nutrient-guide.mjs'
import {customize,highlights,nutrientList} from './overview.mjs'
import {foodLogDay} from './food-log-day.mjs'
import {sourcesView} from './profile-view.mjs'
import {openFoodGuide} from './food-guide.mjs'
import {openReports,yummaryView} from './health-summaries.mjs'

export function mount({api,featureModel,chat,photos,autoCheck,preferences,aiEnabled,lock,download,exportReadable,readDraft,writeDraft,clearDraft}){
let unlocked=false
const main=$('main'), header=$('header'), dialog=$('dialog')
const meal=mealDismissal(dialog)
let viewHash=location.hash
const brand=`<div class="brand">
  <a href="${location.pathname}#daily" aria-label="Menumoir">
    <svg class="bowl" aria-hidden="true"><use href="/icons.svg#Menumoir"/></svg>
    <svg class="wordmark" aria-hidden="true"><use href="/icons.svg#MenumoirName"/></svg>
  </a>
  <a class="credit" href="https://weopendoers.org/" target="_blank" rel="noopener noreferrer" aria-label="by OpenDoers (opens in a new tab)">
    <img src="/opendoers.svg" width="16" height="11" alt="">
    <svg width="79" height="13" aria-hidden="true"><use href="/icons.svg#ByOpenDoers"/></svg>
  </a>
</div>`
let logEntries=[],logBefore=null,logFilter='',logSeq=0,logTimer
let fromDate='',toDate=''
let state,day=today(),trendEnd='',range=7,metric='',query='',page='daily',lastDay=day,seq=0,toastTimer,loading=0
const targetChanges=new Map(), targetExpected=new Map()
let savingTargets=false,targetError=''
const tabs={daily:['House','Overview'],log:['NotebookText','Food log'],trends:['ChartNoAxesCombined','Trends'],
  summaries:['Yummary','Yummary'],goal:['Target','Goal'],chat:['Sparkles','Chat']}
let guideLanguage='en'
let reportKind='daily',reportFrom='',showProfile=false,sourceKey='protein'
const reportView=()=>yummaryView(state.selected,showProfile,sourceKey)
async function foodGuide(id){
  const view=state
  const {entries,foods,revision}=await api('guide-entries')
  if(!unlocked||view!==state)return
  if(id&&view.revision!==revision){
    await refresh(true)
    return toast('Your journal changed. Select the food again.')
  }
  openFoodGuide({modal,dialog,entries,foods,language:guideLanguage,setLanguage:lang=>{guideLanguage=lang},
    onDay:date=>{day=date;go('daily')},id})
}
function repaintReport(button,paint=true){
  const panel=$('#summary-cards')
  const key=Object.keys(button?.dataset??{}).find(k=>['reportKind','reportView','sourceKey','reportDate'].includes(k))
  if(paint)panel.innerHTML=reportView()
  if(!key)return
  const target=[...panel.querySelectorAll('button')].find(b=>!b.disabled&&(key==='reportDate'?
    b.hasAttribute('data-report-date')&&b.ariaLabel===button.ariaLabel:b.dataset[key]===button.dataset[key]))
  const focus=target||panel.querySelector('.report-periods .active')
  focus?.focus({preventScroll:true})
}
function toast(text){
  $('#toast').textContent=text
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('#toast').textContent='',Math.min(16000,Math.max(3600,text.length*65)))
}
async function refreshAfterSave(result,show,force=true){
  let sync
  try{sync=(await api('status')).sync}
  catch{if(state?.sync?.sample)sync=state.sync}
  if(!unlocked)return
  if(state&&sync){
    state.sync=sync
    syncLabel()
  }
  show(saveFeedback(result,sync))
  const onRefreshError=()=>{
    if(unlocked)show(saveFeedback(result,sync,{refreshFailed:true}))
  }
  await refresh(force,onRefreshError).catch(onRefreshError)
}
const btn=(action,label,ico,cls='')=>`<button type="button" class="${cls}" data-do="${action}">${ico?icon(ico):''}${label}</button>`
const ib=(action,ico,label)=>`<button type="button" class="ib" title="${label}" aria-label="${label}" data-do="${action}">${icon(ico)}</button>`
function selectedView(){
  const name=viewHash.slice(1)
  return Object.hasOwn(tabs,name)?name:'daily'
}
async function refresh(force=false,onRefreshError){
  if(!unlocked||(!force&&loading&&!onRefreshError))return
  const req=++seq
  loading=req
  try{
    const view=selectedView()
    if(lastDay!==today()){
      if(day===lastDay)day=today()
      if(trendEnd===lastDay)trendEnd=today()
      lastDay=today()
      force=true
    }
    if(!force&&!onRefreshError&&state&&view!=='summaries'){
      const status=await api('status')
      if(req!==seq)return
      if(status.revision===state.revision&&status.reportModels.join()===state.reportModels.join()){
        state.sync=status.sync
        syncLabel()
        renderTargetStatus()
        return
      }
    }
    if(view==='trends')trendEnd=shiftEnd(trendEnd||day,range||7,0)
    const date=view==='summaries'?lastDay:view==='trends'?trendEnd:day
    const next=await api('state?'+new URLSearchParams({view,day:date,range,metric,...(view==='summaries'?{kind:reportKind,from:reportFrom}:{})}))
    if(req!==seq)return
    // A temporary metric must not mask a layout synced from another device.
    if(metric&&state?.trends&&next.trends&&state.trends.revisions.join()!==next.trends.revisions.join()){
      metric=''
      return refresh(true,onRefreshError)
    }
    if(view!=='trends')metric=''
    page=view
    const changed=state?.revision!==next.revision
    const summariesChanged=view==='summaries'&&JSON.stringify(state?.selected)!==JSON.stringify(next.selected)
    state=next
    const warning=$('#archiveWarning')
    warning.hidden=!state.archiveWarning
    warning.textContent=state.archiveWarning
    if(force||view==='daily'||view==='trends')render()
    else if(view==='summaries'){
      syncLabel()
      if(summariesChanged)repaintReport(document.activeElement)
      $('[data-do="summary-archive"]').hidden=!state.hasSummaryArchive
    }else if(view==='chat'){syncLabel();chat.show(main,photoJpeg)}
    else syncLabel()
    if(view==='log')await loadLog(null,onRefreshError)
    if(changed)refreshGoalNote()
    if(changed)refreshTargetFields()
    renderTargetStatus()
  }catch(e){
    if(req!==seq)return
    if(e.status===403||!state){
      state=null; meal.clear(); dialog.close();header.innerHTML=''
      document.title='Menumoir · Reconnect'
      main.innerHTML=`<section class="login card">${brand}<p>${esc(e.message)}</p>${btn('retry','Reconnect','RefreshCw','primary')}
        </section>`
    }else if(!onRefreshError){
      syncLabel({state:'offline',message:'Connection lost'})
      if(force)toast(e.message)
    }
    onRefreshError?.()
  }finally{
    if(loading===req)loading=0
    if(unlocked&&state)autoCheck?.()
  }
}
function syncLabel(info=state.sync){
  const el=$('#sync')
  if(!el)return
  el.className=info.state
  el.title=info.message
  el.setAttribute('aria-label',(info.sample?'Privacy and sync':'Storage & sync')+' · '+info.message)
  const [i,t]=({local:['LockKeyhole',info.sample?'Sample':'This browser'],synced:['CloudCheck','Synced'],syncing:['CloudUpload','Syncing…'],failed:['CloudAlert','Sync failed'],pending:['CloudUpload','Sync pending'],blocked:['CloudAlert','Sync paused'],offline:['CloudAlert','Offline']}[info.state]??['CloudUpload','Sync pending'])
  el.innerHTML=icon(i)+'<span>'+t+'</span>'
}
let moreOpen=true
function moreNutrients(rows,keys){
  return `<section class="card other">
    <div class="caption"><h2><button type="button" data-do="toggle-more" aria-expanded="${moreOpen}" aria-controls="more-nutrients">
      ${icon('Leaf')}More nutrients ${icon('ChevronDown',16)}</button></h2>${btn('all','View all','ChevronRight','link after')}</div>
    <div id="more-nutrients"${moreOpen?'':' hidden'}>
      ${keys.length?nutrientList(rows,keys,'overview',state.goals)+'<p class="foot">— No value recorded</p>':'<p>Use Customize to add nutrients here.</p>'}
      <div class="guide-pair">${btn('guide','Nutrient guide','CircleHelp','guide-entry')}${btn('food-guide','Food guide','Apple','guide-entry')}</div>
    </div></section>`
}
function daily(){
  const rows=state.entries.filter(e=>e.local.startsWith(day))
  const date=day===today()?'Today':day.slice(0,4)
  return `<div class="heading"><div><div class="date"><h1>${monthDay(day)} <span>${dayName(day)}</span></h1>
    <div class="picker">${ib('prev','ChevronLeft','Previous day')}<label title="Choose date">${icon('CalendarDays',18)}<input type="date" value="${day}" aria-label="Choose date" id="date"></label>${ib('next','ChevronRight','Next day')}</div>
    ${day!==today()?btn('today','Today',null,'link'):''}</div>
    <div class="timezone">${icon('Globe2',14)} ${date} · ${esc(zone())}</div></div>
    ${btn('add','Log food','Plus','primary')}</div>
    ${state.overview.incompatible?'<p role="alert">Update Menumoir to edit your saved layout.</p>':
      state.overview.conflicts.length?'<p role="alert">Different layouts were saved. Showing defaults until you choose one in Customize.</p>':''}
    ${highlights(rows,state.goals,state.overview.layout)}
    <div class="split">${moreNutrients(rows,state.overview.layout.additional)}<section class="card meals"><div class="caption"><h2>${icon('Utensils')}Meal timeline <span class="badge">${rows.length} ${rows.length===1?'meal':'meals'}</span></h2>${btn('log','View log','ChevronRight','link after')}</div>
    ${rows.length?mealRows(rows,zone()):`<div class="blank">${empty('No meals logged yet')}
    <div class="actions">${btn('photo','Describe or add photos','Camera','outline')}${btn('manual','Add manually','Pencil','outline')}</div></div>`}
    </section></div>`
}
function historyRows(filtered){
  const dates=Object.entries(groupByDay(logEntries))
  const more=logBefore?btn('more','Load earlier dates','ChevronDown','outline more'):''
  return dates.map(([date,rows])=>foodLogDay(date,rows,filtered)).join('')+more||'<section class="card blank">'+empty(filtered?'No matching entries':'No entries yet')+'</section>'
}
async function loadLog(before=null,onRefreshError){
  const panel=$('#results')
  if(!panel)return
  clearTimeout(logTimer)
  const q=query.trim()
  const params=new URLSearchParams({q,from:fromDate,to:toDate})
  const filter=params.toString()
  const filtered=Boolean(q||fromDate||toDate)
  const append=Boolean(before&&filter===logFilter)
  if(append)params.set('before',before)
  const req=++logSeq
  panel.setAttribute('aria-busy','true')
  try{
    const data=await api('log?'+params)
    if(req!==logSeq||!panel.isConnected)return
    logEntries=append?[...logEntries,...data.entries]:data.entries
    logBefore=data.before
    logFilter=filter
    panel.innerHTML=historyRows(filtered)
  }catch(e){
    if(req===logSeq&&panel.isConnected){
      if(onRefreshError)onRefreshError()
      else toast(e.message)
    }
  }finally{
    if(req===logSeq)panel.removeAttribute('aria-busy')
  }
}
function dateFilter(id,label,value){
  return `<label>${label}<span class="native-field">
    <input id="log-${id}" type="date" value="${esc(value)}">
    <span aria-hidden="true"${value?' hidden':''}>Any date${icon('CalendarDays',16)}</span>
  </span></label>`
}
function render(){
  if(!state)return
  const focused=document.activeElement
  const focusedTab=focused?.closest?.('header nav a')?.hash
  const headerAction=focused?.closest?.('header .tools button')?.dataset.do
  const pageAction=focused?.closest?.('.heading button,.log-filters button')?.dataset.do
  document.title='Menumoir · '+tabs[page][1]
  header.innerHTML=`<div class="wrap">${brand}<nav>${Object.entries(tabs).map(([k,[i,t]])=>`<a href="${location.pathname}#${k}"${page===k?' class="active" aria-current="page"':''}>${icon(i,18)}${t}</a>`).join('')}</nav>
    <div class="tools"><button id="sync" data-do="sync"></button>
    ${ib('settings','Settings','Settings')}</div></div>`
  syncLabel()
  if(focusedTab&&Object.hasOwn(tabs,focusedTab.slice(1)))
    header.querySelector('a[href$="'+focusedTab+'"]')?.focus({preventScroll:true})
  if(headerAction)header.querySelector('[data-do="'+CSS.escape(headerAction)+'"]')?.focus({preventScroll:true})
  if(page==='chat')return chat.show(main,photoJpeg)
  main.innerHTML=page==='daily'?daily():page==='trends'?state.chart:page==='goal'?goalPage():page==='summaries'?summariesPage():
    `<div class="heading"><h1>Food log</h1>${btn('add','Log food','Plus','primary')}</div>
    <label class="search">${icon('Search')}<input type="search" id="query" value="${esc(query)}" placeholder="Search food, ingredients or dates" aria-label="Search entries"></label>
    <div class="log-filters">${dateFilter('from','From',fromDate)}${dateFilter('to','To',toDate)}
    ${btn('clear-log','Clear filters',null,'link')}</div>
    <div id="results" aria-live="polite"></div>`
  if($('#query'))$('#query').oninput=e=>{
    query=e.target.value
    clearTimeout(logTimer)
    ++logSeq
    logTimer=setTimeout(loadLog,220)
  }
  if($('#log-from')){
    const dates=event=>{
      event.target.nextElementSibling.hidden=!!event.target.value
      clearTimeout(logTimer)
      fromDate=$('#log-from').value
      toDate=$('#log-to').value
      void loadLog()
    }
    $('#log-from').onchange=dates
    $('#log-to').onchange=dates
  }
  if($('#date'))$('#date').onchange=e=>{if(e.target.value){trendEnd=day=e.target.value;void refresh(true)}}
  if(page==='trends'){
    const picker=$('#metric')
    if(picker)picker.onchange=e=>{metric=e.target.value;void changeWindow(trendEnd,range,'#metric')}
    const days=Number($('.trend-dates')?.dataset.days)
    for(const plot of main.querySelectorAll('.pannable')){
      bindTrendDrag(plot,trendEnd,range,days,end=>changeWindow(end,range))
    }
  }
  if($('#goal-note'))bindGoalNote()
  if(focused?.id==='date')$('#date')?.focus({preventScroll:true})
  if(pageAction){
    const action=main.querySelector('[data-do="'+CSS.escape(pageAction)+'"]')
    const target=action||(pageAction==='today'?$('#date'):null)
    target?.focus({preventScroll:true})
  }
}
async function changeWindow(end,nextRange,focus){
  trendEnd=end
  range=nextRange
  await refresh(true)
  if(page==='trends'&&focus){
    const button=main.querySelector(focus)
    const target=button&&!button.disabled?button:main.querySelector('[data-window]')
    target?.focus({preventScroll:true})
  }
}
function summariesPage(){
  return `<div class="heading summaries-heading"><div><h1>Yummary</h1>
    <p>Nutrition and food patterns from your journal</p></div>
    <div class="summary-tools">
      <button type="button" class="link" data-do="summary-archive"${state.hasSummaryArchive?'':' hidden'}>${icon('CalendarRange',17)}Archive</button>
      ${btn('report-schedule','Schedule','Clock3','link')}</div></div>
    <p id="autoStatus" role="status" class="foot" hidden></p>
    <div id="summary-cards" class="summary-cards">${reportView()}</div>`
}
function goalPage(){
  return `<div class="heading"><h1>Goal</h1></div><div class="goal-grid">
    <section class="card goal-card"><form id="goal-note"><label for="personal-goal">My nutrition goal</label>
      <textarea id="personal-goal" name="note" rows="5" placeholder="Eat more fiber by adding beans or whole grains to one meal a day.">${esc(state.goalNote)}</textarea>
      <p class="foot">AI summaries use the full saved goal. Leave out details you do not want to send.</p>
      <p role="alert"></p><div class="actions"><button type="submit" class="primary">${icon('Check')}Save goal</button><span role="status"></span></div>
    </form></section>
    <section class="card goal-card"><h2>${icon('Target')}Daily targets</h2><p>Set the amounts, ranges and limits used in Overview, Trends and the daily review.</p>
    ${btn('suggest','Suggest daily targets','Sparkles','primary')}
    ${btn('goals','Edit daily targets','Settings2','outline')}
    ${btn('report-schedule','Yummary schedule','Clock3','link report-schedule')}</section></div>`
}
function reportSchedule(){
  const previous=state.reportSchedule
  const config={defaults:state.reportDefaults,models:state.reportModels,efforts:state.reportEfforts,routes:state.reportRoutes}
  modal('Yummary schedule',`<form class="report-settings">${scheduleFields(previous,config,'schedule')}</form>`)
  const readSchedule=bindSchedule(dialog.querySelector('.report-settings'),previous,config)
  submitForm('Save schedule',async()=>{
    await api('report-schedule',{...readSchedule(),previous})
    return {kind:'schedule'}
  })
}
function refreshGoalNote(){
  const form=$('#goal-note')
  if(form&&form.elements.note.value===form.dataset.saved){
    form.elements.note.value=state.goalNote??''
    form.dataset.saved=form.elements.note.value
  }
}
function bindGoalNote(){
  const form=$('#goal-note')
  const note=form.elements.note,status=form.querySelector('[role=status]'),error=form.querySelector('[role=alert]')
  form.dataset.saved=state.goalNote??''
  note.oninput=()=>{status.textContent='';error.textContent=''}
  form.onsubmit=async event=>{
    event.preventDefault()
    const button=form.querySelector('[type=submit]')
    if(button.disabled)return
    button.disabled=true
    note.readOnly=true
    error.textContent=''
    status.textContent='Saving…'
    try{
      let saved
      try{saved=await api('goal',{note:note.value,previous:form.dataset.saved})}
      catch(err){
        status.textContent=''
        error.textContent=err.message
        if(err.status===409){
          await refresh()
          form.dataset.saved=state?.goalNote??''
          error.textContent='Saved goal: '+(form.dataset.saved||'(empty)')+'. Review it before saving your draft again.'
        }
        return
      }
      if(!form.isConnected)return
      note.value=form.dataset.saved=saved.note
      await refreshAfterSave({kind:'goal'},message=>{
        if(form.isConnected)status.textContent=message
        else toast(message)
      },false)
    }finally{
      button.disabled=false
      note.readOnly=false
    }
  }
}
function openGuide(fromAll=false){
  const back=fromAll?btn('all','Back to all nutrients','ArrowLeft','link guide-back'):''
  modal(guideTitle(guideLanguage),back+guideContent(guideLanguage)+
    btn('food-guide',guideLanguage==='zh'?'食物指南':'Food guide','Apple','guide-entry'))
  $('dialog h2').lang=guideLanguage==='zh'?'zh-Hans':'en'
}
function explainNutrient(button){
  const key=button.dataset.explain
  const list=button.closest('.nutrient-list')
  if(!list){
    modal('Nutrient guide',`<div class="nutrient-explanation" data-nutrient="${key}">${nutrientExplanation(key,guideLanguage)}</div>`)
    return
  }
  const previous=list.querySelector('[aria-expanded=true]')
  if(previous){
    previous.setAttribute('aria-expanded','false')
    previous.nextElementSibling.hidden=true
  }
  if(previous===button)return
  const panel=button.nextElementSibling
  panel.innerHTML=nutrientExplanation(key,guideLanguage)
  panel.hidden=false
  button.setAttribute('aria-expanded','true')
  panel.scrollIntoView({block:'nearest'})
}
function modal(title,content){
  meal.track(null)
  dialog.innerHTML=`<div class="caption"><h2>${title}</h2>${ib('close','X','Close')}</div>${content}`
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
function nutrientValues(data){
  return Object.fromEntries([...data].filter(([k,v])=>k.startsWith('n.')&&v!=='').map(([k,v])=>[k.slice(2),Number(v)]))
}
function submitForm(label,onSave,left='',freeze=false){
  const f=$('dialog form')
  f.insertAdjacentHTML('beforeend',`<p role="alert"></p><div class="footer">${left}<button class="primary" type="submit">${icon('Check')}${label}</button></div>`)
  f.onsubmit=async event=>{
    event.preventDefault()
    const fields=new FormData(f),data=Object.fromEntries(fields)
    const values=nutrientValues(fields)
    const submit=f.querySelector('[type=submit]')
    if(submit.disabled)return
    const focused=document.activeElement
    const alert=f.querySelector(':scope > [role=alert]')
    alert.textContent=''
    submit.disabled=true
    if(freeze)f.inert=true
    let result
    try{
      submit.textContent='Saving…'
      result=await onSave(data,values)
    }catch(e){
      if(!dialog.open||!f.isConnected)return
      alert.textContent=e.message
      submit.textContent=label
      submit.disabled=false
      if(freeze)f.inert=false
      const offsets=e.message.match(/[+-]\d{2}:\d{2}/g)
      if(offsets?.length===2){
        f.querySelector('.offset')?.remove()
        alert.insertAdjacentHTML('beforebegin',`<label class="offset">UTC offset for repeated hour <select name="offset" required><option value="">Choose offset</option>${offsets.map(o=>'<option>'+o+'</option>').join('')}</select></label>`)
        f.querySelector('.offset select')?.focus({preventScroll:true})
      }else if(freeze)focused?.focus({preventScroll:true})
      alert.scrollIntoView({block:'center'})
      return
    }
    if(!dialog.open||!f.isConnected)return
    meal.clear()
    dialog.close()
    await refreshAfterSave(result,toast)
  }
}
function renderTargetStatus(){
  const form=$('#target-form')
  if(!form||!dialog.open||!state)return
  const info=form.querySelector('[role=status]')
  const error=form.querySelector('[role=alert]')
  const retry=form.querySelector('#retry-targets')
  info.textContent=savingTargets?'Saving targets…':targetError?'':state.sync.message
  error.textContent=targetError
  retry.hidden=!targetError
}
function refreshTargetFields(){
  const form=$('#target-form')
  if(!form||!dialog.open)return
  for(const input of form.querySelectorAll('input')){
    const key=input.name.slice(2)
    if(input===document.activeElement||targetChanges.has(key))continue
    input.value=targetInputValue(state.goals[key])
    input.setCustomValidity('')
  }
}
async function saveTargets(){
  if(savingTargets||!targetChanges.size)return
  savingTargets=true
  targetError=''
  renderTargetStatus()
  try{
    while(targetChanges.size){
      const changes=Object.fromEntries(targetChanges)
      const expected=Object.fromEntries(Object.keys(changes).map(key=>[key,targetExpected.get(key)??null]))
      const saved=await api('goals',{changes,expected})
      for(const [key,value] of Object.entries(changes)){
        if(targetChanges.get(key)===value){
          targetChanges.delete(key)
          targetExpected.delete(key)
        }else targetExpected.set(key,saved.goals[key]??null)
      }
    }
    await refresh()
  }catch(err){
    if(err.status===409){
      targetChanges.clear()
      targetExpected.clear()
      await refresh(true)
      refreshTargetFields()
    }
    targetError='Could not save targets. '+err.message
    if(!dialog.open||!$('#target-form'))toast(targetError)
  }finally{
    savingTargets=false
    renderTargetStatus()
    if(!targetError&&targetChanges.size)void saveTargets()
  }
}
function settings(){
  modal('Daily targets',`<p>Enter an amount or a range such as 5–10. Clear a field to restore its label reference when available. Limits are upper bounds.</p>
    <p>For guided suggestions, open Goal → Suggest daily targets.</p>
    <p>Targets save automatically ${state.sync.sample?'until you reload':'to your encrypted journal'}.</p>
    <form id="target-form">${fields({...state.goals,...Object.fromEntries(targetChanges)},true)}
      <div class="target-feedback">
        <p role="status"></p><p role="alert"></p>
        <button type="button" id="retry-targets" class="outline" hidden>Retry saving targets</button>
        ${btn('backup','Download encrypted journal','Download','link')+btn('export','Export JSON','Download','link')}
      </div>
    </form>`)
  const form=$('#target-form')
  form.onfocusin=event=>{
    const key=event.target.name?.slice(2)
    if(key&&!targetChanges.has(key))targetExpected.set(key,state.goals[key]??null)
  }
  form.onchange=event=>{
    const input=event.target
    if(!input.name?.startsWith('n.'))return
    const value=readTargetInput(input)
    input.setCustomValidity(value===undefined?'Enter a positive range with the lower value first, such as 5–10.':'')
    if(!input.reportValidity())return
    const key=input.name.slice(2)
    if(!targetExpected.has(key))targetExpected.set(key,state.goals[key]??null)
    targetChanges.set(key,value)
    void saveTargets()
  }
  form.onsubmit=event=>{
    event.preventDefault()
    document.activeElement.blur()
  }
  $('#retry-targets').onclick=saveTargets
  renderTargetStatus()
}
function timestamp(date){
  const now=new Date()
  const east=-now.getTimezoneOffset()
  return {local:(date||today())+local(now).slice(10),zone:zone(),offset:(east<0?'-':'+')+String(Math.floor(Math.abs(east)/60)).padStart(2,'0')+':'+String(Math.abs(east)%60).padStart(2,'0')}
}
function logOptions(){
  return `<div class="meal-alternatives">
    <button type="button" class="outline" id="meal-reuse" aria-expanded="false" aria-controls="meal-log-picker">${icon('Copy')}Log again</button>
    ${btn('manual','Enter manually','Pencil','outline')}
  </div><section id="meal-log-picker" class="meal-picker" hidden></section>`
}
function mountLogPicker(){
  const toggle=dialog.querySelector('#meal-reuse'),picker=dialog.querySelector('#meal-log-picker')
  let mounted=false
  toggle.onclick=()=>{
    picker.hidden=!picker.hidden
    toggle.setAttribute('aria-expanded',String(!picker.hidden))
    if(picker.hidden||mounted)return
    logAgain(picker,api,entry=>meal.leave(()=>{
      editor({...entry,...timestamp(page==='daily'?day:today()),id:null,version:0,followUp:undefined})
      dialog.querySelector('[name=name]').focus({preventScroll:true})
    }))
    mounted=true
  }
}
dialog.addEventListener('close',()=>{
  if(dialog.open)return
  meal.clear()
  dialog.replaceChildren()
})
function editor(e={},session){
  const cache=photos?.(),review=e.photoDraft
  const edit=!!e.version, id=e.id||crypto.randomUUID(), t=e.local?e:timestamp(page==='daily'?day:today())
  const pending=Boolean(e.needsEstimate)
  const canFollow=!pending
  const canEstimate=review||edit&&(pending||e.source==='photo'||e.source==='text')
  const editEstimate=review&&!e.previous&&!pending
  modal(e.previous?'Review changes':edit?'Edit entry':pending?'Review pending entry':e.source==='photo'?'Review photo estimate':e.source==='text'?'Review text estimate':'Log food',`
    <form class="meal-editor">
    ${e.previous?`<section class="meal-update"><strong>${esc(e.followUp.turns.at(-1).change)}</strong>
      <div id="meal-diff" aria-live="polite">${changeView(e.previous.nutrients,e.nutrients)}</div>
      ${btn('undo-update','Undo follow-up','ArrowLeft','link')}</section>`:''}
    ${e.referenceUse?`<details class="meal-history reference-use"><summary>How references were used ${icon('ChevronDown',16)}</summary><p>${esc(e.referenceUse)}</p></details>`:''}
    ${canFollow&&['photo','text'].includes(e.source)?guidanceView(e):''}
    <div class="meal-actions">
      ${canFollow?btn('follow-up','Follow up','Sparkles','photoOption'):''}
      ${canEstimate?btn('estimate-entry',pending?'Estimate this entry':editEstimate?'Edit description':'Reanalyze',pending?'Sparkles':editEstimate?'Pencil':'RefreshCw','photoOption'):''}
    </div>
    ${historyView(e.followUp)}
    ${e.usage?'<p class="foot">'+esc(e.usage)+'</p>':''}${pending?'<p class="foot">Unknown nutrients can be filled in later. Keep the original meal time.</p>':''}<label>Food<input name="name" placeholder="Salmon and avocado bowl" value="${esc(e.name)}" required maxlength="200"></label>
    <details${edit||e.source==='photo'||e.source==='text'?' open':''}><summary>Nutrients ${icon('ChevronDown',16)}</summary>
    <p class="foot">Leave unknown values blank.</p>${fields(e.nutrients||{})}</details>
    <label>Ingredients and notes<textarea name="notes" maxlength="4000" rows="2" placeholder="Portions, sauces, cooking method…">${esc(e.notes)}</textarea></label>
    <div class="pair"><label>Local date and time<span class="native-field"><input type="datetime-local" name="local" value="${esc(t.local)}" step="1" required></span></label>
    </div>
    <details><summary>Time zone ${icon('ChevronDown',16)}</summary>
    <label>Time zone<input name="zone" required list="zones" value="${esc(t.zone)}"></label>
    </details>
    <datalist id="zones">${[...new Set([zone(),'UTC',...Intl.supportedValuesOf('timeZone')])].map(z=>'<option>'+esc(z)+'</option>').join('')}</datalist>
    ${edit&&pending?`<label class="pending-option"><input type="checkbox" name="needsEstimate" ${e.pendingSelection===false?'':'checked'}> Still needs an estimate</label>`:''}</form>`)
  const form=$('dialog form'),follow=$('[data-do=follow-up]'),estimate=$('[data-do=estimate-entry]')
  form.elements.notes.value=e.notes??''
  const initialLocal=form.elements.local.value,initialZone=form.elements.zone.value
  const entryTime=({local,zone,offset})=>({local,zone,offset:offset||(local===initialLocal&&zone===initialZone?t.offset:undefined)})
  submitForm(edit?'Save changes':pending?'Save as pending':'Save entry',async(d,nutrients)=>{
    const saved=await api('entry',{id,version:e.version||0,source:e.source||'manual',...entryTime(d),
      name:d.name,notes:d.notes,nutrients,followUp:reviewHistory(e,form),draft:e.draft,needsEstimate:pending&&(!edit||d.needsEstimate==='on')})
    day=saved.local.slice(0,10)
    query=''
    const result={kind:'meal',edited:edit,pending:saved.needsEstimate}
    if(review&&cache){
      try{
        const files=[]
        for(const file of review.files)files.push(await photoJpeg(file))
        const cached=await cache.put('meal',id,id,files)
        if(cached===false&&(await cache.inspect()).meal)result.photo='limit'
      }catch{result.photo='failed'}
    }
    return result
  },edit?btn('remove','Delete','Trash2','danger')+btn('copy','Log again','Copy','link'):'',true)
  let deleting=false
  const snapshot=()=>{
    const fields=new FormData(form)
    const data=Object.fromEntries(fields)
    const invalid=[...form.elements].filter(field=>field.validity?.badInput).map(field=>field.name)
    return JSON.stringify([data.name,data.notes,entryTime(data),
      pending&&(!edit||data.needsEstimate==='on'),e.source||'manual',nutrientValues(fields),
      reviewHistory(e,form),!!review,invalid])
  }
  const initial=snapshot()
  session??={initial,unsaved:!edit&&Boolean(e.name||review)}
  const changed=()=>session.unsaved||snapshot()!==session.initial
  const reopen=next=>editor(next,session)
  meal.track(changed,()=>deleting||form.querySelector('[type=submit]').disabled)
  if(e.previous){
    $('[data-do=undo-update]').onclick=()=>meal.leave(()=>reopen(e.previous),{check:()=>snapshot()!==initial})
    form.oninput=event=>{
      if(!event.target.name.startsWith('n.'))return
      const amounts=nutrientValues(new FormData(form))
      $('#meal-diff').innerHTML=changeView(e.previous.nutrients,amounts)
    }
    $('[data-do=undo-update]').focus({preventScroll:true})
  }
  bindGuidance(e,analyzeMeal)
  async function analyzeMeal(update,answer='',percent=0){
    if(!form.reportValidity())return
    let files=review?.files
    if(!percent&&!files){
      files=[]
      if(edit){
        for(const button of [estimate,follow])if(button)button.disabled=true
        try{files=(await cache?.get('meal',id,id)??[]).map(mealPhoto)}
        catch{files=[]}
        if(!dialog.open||!form.isConnected)return
        for(const button of [estimate,follow])if(button)button.disabled=false
        if(!form.reportValidity())return
      }
    }
    const fields=new FormData(form),data=Object.fromEntries(fields)
    const time=entryTime(data)
    const nutrients=nutrientValues(fields)
    const followUp=reviewHistory(e,form)
    const overrides=Object.fromEntries((followUp?.fixed||[]).map(k=>[k,nutrients[k]??null]))
    const current={...e,...time,id,source:e.source||'manual',name:data.name,notes:data.notes,nutrients,followUp,
      pendingSelection:data.needsEstimate==='on'}
    if(percent){
      try{
        const updated=scalePortion(current,percent)
        reopen({...current,...updated,previous:current,questions:[],assumptions:[],usage:''})
      }catch(error){$('.meal-portion [role=alert]').textContent=error.message}
      return
    }
    const flow={editor:reopen,entryChanged:changed()}
    if(update){
      const original=review?.description??(current.notes.startsWith('Meal description: ')?descriptionOf(current):'')
      const context={...current,followUp:followUp?.turns.length?followUp:{...followUp,turns:[],original}}
      photoDialog({time,description:answer,draft:e.draft,entry:context,overrides,pendingId:id,follow:{files},
        flow:{...flow,priorEntry:current}})
      return
    }
    photoDialog({files,time,description:review?.description??descriptionOf(current,files.length>0),draft:e.draft,
      entry:current,overrides,pendingId:id,flow:{...flow,photoUnavailable:!files.length&&e.source==='photo'}})
  }
  if(estimate)estimate.onclick=()=>analyzeMeal(false)
  if(follow)follow.onclick=()=>analyzeMeal(true)
  if(edit){
    $('[data-do=remove]').onclick=async event=>{
      const b=event.currentTarget
      if(!b.dataset.confirm){b.dataset.confirm='yes';b.textContent='Delete entry?';return}
      meal.leave(async()=>{
        try{
          deleting=true;form.inert=true;b.disabled=true;b.textContent='Deleting…'
          await api('remove',{id,version:e.version})
          const visible=dialog.open&&form.isConnected
          if(visible)closeMeal()
          let message='Entry deleted'
          try{await cache?.remove('meal',new Set([id]))}
          catch{message='Entry deleted. Photo cleanup pending.'}
          if(visible&&unlocked){toast(message);await refresh(true)}
        }catch(err){
          if(!form.isConnected)return
          form.inert=false;b.disabled=false;b.textContent='Delete entry?';form.querySelector(':scope > [role=alert]').textContent=err.message
        }finally{deleting=false}
      })
    }
    $('[data-do=copy]').onclick=()=>meal.leave(()=>editor({...e,...timestamp(),id:null,version:0,draft:null,photoDraft:null,references:[],
      referenceUse:undefined,followUp:undefined,previous:null,questions:[],assumptions:[]}))
  }
}
const photoDialog=estimateDialog({api,featureModel,dialog,modal,meal,toast,writeDraft,clearDraft,
  availability:()=>state?.sync.sample?'sample':navigator.onLine===false?'offline':aiEnabled('food')?'ready':'disconnected',
  connect:()=>preferences('aiSettings'),logOptions,mountLogPicker,
  resumeDraft:()=>readDraft()?btn('resume-draft','Resume meal draft','Pencil','link'):'',
  editor:(entry,estimated)=>editor(entry,estimated?{unsaved:true}:undefined),
  keyHint:'Add or remove a key under Settings → AI.',
  draftMessage:()=>state.sync.sample?'Text draft saved until you reload.':'Text draft saved in the encrypted journal.',
  timestamp:()=>timestamp(page==='daily'?day:today())})
function closeMeal(){
  meal.clear()
  dialog.close()
}
function go(view){
  meal.leave(()=>{
    closeMeal()
    if(page===view)void refresh(true)
    else location.hash=view
    scrollTo(0,0)
  })
}
const openLog=()=>meal.leave(()=>photoDialog({logging:true}))
const actions={
  customize:()=>state.overview.incompatible?toast('Update Menumoir to edit your layout.'):
    customize({overview:state.overview,modal,dialog,api,refresh,toast}),
  'customize-trends':()=>state.trends.incompatible?toast('Update Menumoir to edit this layout.'):
    customize({trends:state.trends,modal,dialog,api,toast,sample:state.sync.sample,
      refresh:()=>{metric='';return refresh(true)}}),
  'toggle-more':()=>{
    moreOpen=!moreOpen
    $('#more-nutrients').hidden=!moreOpen
    $('[data-do=toggle-more]').setAttribute('aria-expanded',String(moreOpen))
  },
  suggest:()=>suggestTargets({api,modal,dialog,aiEnabled,preferences,refresh,toast}),
  add:openLog,photo:openLog,manual:()=>meal.leave(()=>editor()),close:()=>meal.leave(closeMeal),goals:settings,
  prev:()=>{trendEnd=day=addDays(day,-1);return refresh(true)},next:()=>{trendEnd=day=addDays(day,1);return refresh(true)},today:()=>{trendEnd=day=today();return refresh(true)},
  'resume-draft':async()=>{
    const draft=readDraft()
    if(draft){
      const composer=dialog.querySelector('.upload')
      let entry
      try{entry=await api('draft-entry',draft)}
      catch(error){
        if(!dialog.open||!composer?.isConnected)return
        if(error.status!==409)throw error
        if(confirm('This meal or draft changed. Clear the outdated text draft?')){
          await clearDraft(draft)
          composer.querySelector('[data-do=resume-draft]')?.remove()
        }
        return
      }
      if(!dialog.open||!composer?.isConnected)return
      const time=draft.time?.local?draft.time:null
      meal.leave(()=>photoDialog({time,description:draft.text,draft,entry,logging:!entry}))
    }
  },
  more:()=>{if($('#results')?.getAttribute('aria-busy')!=='true'&&logBefore)return loadLog(logBefore)},
  'clear-log':()=>{query=fromDate=toDate='';render();return loadLog()},
  log:()=>go('log'),retry:()=>refresh(true),
  all:()=>modal(monthDay(day)+' · All nutrients',
    btn('guide-from-all','Nutrient guide','CircleHelp','guide-entry')+
    '<p class="guide-hint">Select a nutrient to see what it does.</p>'+
    nutrientList(state.entries.filter(e=>e.local.startsWith(day)),Object.keys(N),'all',state.goals)),
  guide:openGuide,'food-guide':()=>foodGuide(),
  'guide-from-all':()=>openGuide(true),
  'summary-archive':()=>openReports({api,modal,selected:state.selected}),
  'report-schedule':reportSchedule,

  sync:()=>state.sync.sample?modal('Privacy and sync',`<p id="sync-message">${esc(state.sync.message)}</p>
    <p>These meals are fictional. Your journal stays separate. Sign-in, Drive sync and AI are off.</p>
    <div class="actions sync-actions">${btn('reset-sample','Reset sample','RefreshCw','outline')}
    ${btn('logout','Exit sample','ArrowRight','link')}</div>`):preferences('yourData'),
  'reset-sample':()=>location.reload(),
  settings:()=>preferences(),
  providers:()=>meal.leave(()=>{if(dialog.open)closeMeal();preferences('aiSettings')}),
  backup:download,
  logout:()=>{
    lock()
    resetView()
  },
  export:()=>exportReadable('json')
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('button')
  const d=button?.dataset
  if(!d)return
  try{
    if(d.do&&Object.hasOwn(actions,d.do))await actions[d.do]()
    if(d.food)await foodGuide(d.food)
    if(d.reportKind||d.reportDate){
      reportKind=d.reportKind||state.selected.kind
      reportFrom=d.reportDate||''
      if(reportKind==='daily')showProfile=false
      await refresh(true)
      if(page==='summaries'&&state?.selected)repaintReport(button,false)
    }
    if(d.reportView){
      showProfile=d.reportView==='profile'
      repaintReport(button)
    }
    if(d.sourceKey){
      sourceKey=d.sourceKey
      button.closest('.food-sources').outerHTML=sourcesView(state.selected.profile,sourceKey)
      repaintReport(button,false)
    }
    if(d.explain)explainNutrient(button)
    if(d.language){
      guideLanguage=d.language
      const panel=button.closest('.nutrient-explanation')
      if(panel){
        panel.innerHTML=nutrientExplanation(panel.dataset.nutrient,guideLanguage)
        panel.querySelector(`[data-language="${guideLanguage}"]`).focus({preventScroll:true})
      }else{
        const expanded=[...dialog.querySelectorAll('.guide-group')].map(group=>group.open)
        const scroll=dialog.scrollTop
        openGuide(Boolean(dialog.querySelector('.guide-back')))
        dialog.querySelectorAll('.guide-group').forEach((group,i)=>group.open=expanded[i])
        dialog.scrollTop=scroll
        dialog.querySelector(`[data-language="${guideLanguage}"]`).focus({preventScroll:true})
      }
    }
    if(d.edit){
      const entry=(page==='log'?logEntries:state.entries)?.find(e=>e.id===d.edit)
      if(entry)editor(entry)
    }
    if(d.metric){metric=d.metric;go('trends')}
    if(d.range)await changeWindow(trendEnd,Number(d.range),`[data-range="${d.range}"]`)
    if(d.shift){
      const end=d.shift==='today'?today():shiftEnd(trendEnd,range,Number(d.shift))
      await changeWindow(end,range,`[data-shift="${d.shift}"]`)
    }
    if(d.window!=null){
      const days=Number($('.trend-dates')?.dataset.days||7)
      editWindow(modal,dialog,trendEnd,days,(end,k)=>changeWindow(end,k,'.seg [data-window]'))
    }
    if(d.period){
      const [from,to]=d.period.split(',')
      const key=button.closest('[data-chart]').dataset.chart
      const {detail}=await api('period?'+new URLSearchParams({from,to,metric:key}))
      modal(from+' to '+to,detail)
    }
    if(d.day){day=d.day;go('daily')}
  }catch(err){toast(err.message)}
})
dialog.addEventListener('cancel',event=>{
  if($('#target-form'))document.activeElement.blur()
  // Escape in the reference picker returns to the meal without leaving it.
  if(!meal.active()||dialog.querySelector(':scope > .meal-picker'))return
  event.preventDefault()
  meal.leave(closeMeal)
})
window.onhashchange=()=>{
  if(location.hash===viewHash)return
  const navigate=()=>{
    if(meal.active())closeMeal()
    viewHash=location.hash
    void refresh(true)
    scrollTo(0,0)
  }
  const keep=()=>{
    if(location.hash!==viewHash)history.pushState(history.state,'',location.pathname+location.search+viewHash)
  }
  if(meal.active())meal.leave(navigate,{keep})
  else navigate()
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)refresh()})
setInterval(()=>{if(!document.hidden&&state)refresh()},8000)

function resetView(){
    moreOpen=true
    reportKind='daily';reportFrom='';showProfile=false;sourceKey='protein'
    loading=0
    unlocked=false;seq++;logSeq++;clearTimeout(logTimer);targetChanges.clear();targetExpected.clear()
    trendEnd=metric='';range=7
    query=fromDate=toDate=targetError=logFilter='';logEntries=[];logBefore=null;state=null
    $('#archiveWarning').textContent=''
    meal.clear()
    viewHash=location.hash
    dialog.close();dialog.replaceChildren();main.replaceChildren();header.replaceChildren();$('#toast').textContent=''
}
const resume=()=>{
  if(!unlocked){
    day=lastDay=today()
    viewHash=location.hash
  }
  unlocked=true
  return refresh(!state||page!=='goal')
}
resume.update=()=>refresh()
resume.sync=info=>{
  if(!unlocked||!state)return
  state.sync=info
  syncLabel()
  renderTargetStatus()
  if($('#sync-message'))$('#sync-message').textContent=info.message
}
resume.pendingTargets=()=>savingTargets||targetChanges.size>0
resume.reset=resetView
return resume
}
