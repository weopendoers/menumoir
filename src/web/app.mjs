import {suggestTargets} from './target-review.mjs'
import {nutrients as N} from './nutrients.mjs'
import {$,icon,esc,num,zone,local,today,addDays,dayName,monthDay,groupByDay,total,bar,empty,row,fields,readTargetInput,targetInputValue} from './ui.mjs'
import {maxPhotos,maxJpegBytes,maxMealDescription} from './photo-limits.mjs'
import {guideContent,guideTitle,nutrientExplanation} from './nutrient-guide.mjs'
import {goalFocus,goalProgress,goalSuggestion,reviewDay,reviewMeals} from './daily-review.mjs'
import {openReports,summaryCards} from './health-summaries.mjs'

export function mount({api,chat,autoCheck,preferences,aiEnabled,lock,install,download,exportReadable,readDraft,writeDraft,clearDraft}){
let unlocked=false
const main=$('main'), header=$('header'), dialog=$('dialog')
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
let logEntries=[],logBefore=null,logSeq=0,logTimer
let fromDate='',toDate=''
let state,day=today(),range=7,metric='kcal',query='',page='daily',lastDay=day,seq=0,toastTimer,loading=0
const targetChanges=new Map(), targetExpected=new Map()
let savingTargets=false,targetError=''
const tabs={daily:['House','Overview'],log:['NotebookText','Food log'],trends:['ChartNoAxesCombined','Trends'],
  summaries:['Yummary','Yummary'],goal:['Target','Goal'],chat:['Sparkles','Chat']}
let guideLanguage='en'
function toast(text){
  $('#toast').textContent=text
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('#toast').textContent='',3600)
}
const btn=(action,label,ico,cls='')=>`<button type="button" class="${cls}" data-do="${action}">${ico?icon(ico):''}${label}</button>`
const ib=(action,ico,label)=>`<button type="button" class="ib" title="${label}" aria-label="${label}" data-do="${action}">${icon(ico)}</button>`
function selectedView(){
  const name=location.hash.slice(1)
  return Object.hasOwn(tabs,name)?name:'daily'
}
async function refresh(force=false){
  if(!unlocked||(!force&&loading))return
  const req=++seq
  loading=req
  try{
    const view=selectedView()
    if(lastDay!==today()){
      if(day===lastDay)day=today()
      lastDay=today()
      force=true
    }
    if(!force&&state&&view!=='summaries'){
      const status=await api('status')
      if(req!==seq)return
      if(status.revision===state.revision&&status.reportModels.join()===state.reportModels.join()){
        state.sync=status.sync
        syncLabel()
        renderTargetStatus()
        return
      }
    }
    const next=await api('state?'+new URLSearchParams({view,day:view==='summaries'?lastDay:day,range,metric}))
    if(req!==seq)return
    page=view
    const changed=state?.revision!==next.revision
    const summariesChanged=view==='summaries'&&JSON.stringify(state?.summaries)!==JSON.stringify(next.summaries)
    state=next
    if(force||view==='daily'||view==='trends')render()
    else if(view==='summaries'){
      syncLabel()
      if(summariesChanged)$('#summary-cards').innerHTML=summaryCards(state.summaries)
      $('[data-do="summary-archive"]').hidden=!state.hasSummaryArchive
    }else if(view==='chat'){syncLabel();chat.show(main,photoJpeg)}
    else syncLabel()
    if(view==='log')await loadLog()
    if(changed)refreshGoalNote()
    if(changed)refreshTargetFields()
    renderTargetStatus()
  }catch(e){
    if(req!==seq)return
    if(e.status===403||!state){
      state=null; dialog.close();header.innerHTML=''
      document.title='Menumoir · Reconnect'
      main.innerHTML=`<section class="login card">${brand}<p>${esc(e.message)}</p>${btn('retry','Reconnect','RefreshCw','primary')}
        </section>`
    }else{
      syncLabel({state:'offline',message:'Connection lost'})
      if(force)toast(e.message)
    }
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
  el.setAttribute('aria-label','Privacy and sync · '+info.message)
  const [i,t]=({local:['LockKeyhole',info.sample?'Sample':'This browser'],synced:['CloudCheck','Synced'],syncing:['CloudUpload','Syncing…'],failed:['CloudAlert','Sync failed'],pending:['CloudUpload','Sync pending'],blocked:['CloudAlert','Sync paused'],offline:['CloudAlert','Offline']}[info.state]??['CloudUpload','Sync pending'])
  el.innerHTML=icon(i)+'<span>'+t+'</span>'
}
const reference=k=>state.goals[k]??N[k].reference
const pct=(k,v)=>reference(k)?v/reference(k)*100:0
function summary(rows){
  const get=k=>rows.length?total(rows,k):0
  const kcal=get('kcal'), energy=pct('kcal',kcal)
  const macros=[['protein','Drumstick','#cf664a'],['carbs','Wheat','#ca8a20'],['fat','Droplet','#4c8e88']]
  return `<section class="hero">
    <div class="energy"><button type="button" class="label nutrient-name" data-explain="kcal" aria-haspopup="dialog">${icon('Flame',21)}Calories</button>
    <div class="big">${num(kcal==null?null:Math.round(kcal))} <span>kcal</span></div>
    ${bar(energy,'#27624a')}
    <button data-do="goals" class="ref">${state.goals.kcal?'Goal':'Reference'} ${num(reference('kcal'))} kcal ${icon('Settings2',14)}<b>${kcal==null?'—':Math.round(energy)+'%'}</b></button></div>
    <div class="macros">${macros.map(([k,i,c])=>{
      const v=get(k)
      return `<div><div class="macro"><button type="button" class="nutrient-name" data-explain="${k}" aria-haspopup="dialog"><span style="color:${c}">${icon(i,18)}</span>${N[k].name}</button><strong>${num(v)}</strong><small>/ ${num(reference(k))} g</small></div>${bar(pct(k,v),c)}</div>`
    }).join('')}</div><img src="/harvest.svg" alt="" class="dish"></section>`
}
function nutrientList(rows,keys,scope){
  return `<div class="nutrient-list">${keys.map(k=>{
    const n=N[k], v=total(rows,k), ref=reference(k)
    const partial=v!=null&&rows.some(e=>e.nutrients[k]==null)
    const ordinary=ref!=null&&!n.kind
    let detail=''
    if(ref!=null){
      if(n.limit)detail=`≤${num(ref)} ${n.unit} ${n.kind==='referenceLimit'?'reference limit':'limit'}`
      else if(n.kind==='range')detail=`${ref.map(num).join('–')} ${n.unit} range`
      else if(n.kind==='flexible')detail=`${num(ref)} ${n.unit} flexible target`
      else if(n.kind==='minimize')detail=`Aim near ${num(ref)} ${n.unit}`
    }
    const id=`${scope}-explanation-${k}`
    return `<button type="button" class="nutrient" data-explain="${k}" aria-expanded="false" aria-controls="${id}">
    <span class="nutrient-row-name">${icon('ChevronDown',14)}<span>${n.name}${partial?' *':''}</span></span>
    ${ordinary?bar(pct(k,v),'#77a076'):'<span></span>'}
    <span>${num(v)} <small>${ordinary?'/ '+num(ref)+' ':''}${n.unit}</small>
    ${detail?`<small class="target-caption">${detail}</small>`:''}</span></button>
    <div hidden id="${id}" class="nutrient-explanation" data-nutrient="${k}"></div>`
  }).join('')}</div>`
}
function dailyReview(){
  if(day>today())return ''
  const previous=addDays(day,-1)
  const rows=state.entries.filter(e=>e.local.startsWith(previous))
  if(!rows.length)return ''
  const focus=goalFocus(state.goalNote??'')
  const reviewed=reviewMeals(rows,state.goals,Infinity)
  const {gaps,anyData}=reviewed
  const findings=reviewed.findings.sort((a,b)=>Number(b.ceiling)-Number(a.ceiling)||
    Number(focus.keys.includes(b.key))-Number(focus.keys.includes(a.key))).slice(0,3)
  const goalDays=state.goalNote?[reviewDay(rows,state.goals)]:[]
  const progress=state.goalNote?goalProgress(focus,goalDays):''
  const nextStep=state.goalNote?goalSuggestion(focus,goalDays):''
  return `<section class="card daily-review"><div class="caption"><h2>${icon('Activity')}${day===today()?'Yesterday’s review':'Previous day review'}</h2>
    <button class="link after" data-day="${previous}">${monthDay(previous)}${icon('ChevronRight',16)}</button></div>
    ${findings.length?`<ul>${findings.slice(0,1).map(({key,value,partial,bound,comparison})=>
      `<li><strong>${N[key].name} · ${partial?'at least ':''}${num(value)} ${N[key].unit}</strong> <span>${comparison} (${num(bound)} ${N[key].unit})</span></li>`).join('')}</ul>`:''}
    <details class="review-details"><summary>Review details ${icon('ChevronDown',16)}</summary>
    ${findings.length?`<ul>${findings.map(({key,value,partial,meal,mealValue,bound,comparison,tip})=>{
      const {name,unit}=N[key]
      return `<li><strong>${name} · ${partial?'at least ':''}${num(value)} ${unit}</strong> <span>${comparison} (${num(bound)} ${unit})</span>
        <p>${meal?`Top logged source: ${esc(meal.name)} (${num(mealValue)} ${unit}). `:''}${tip}</p></li>`
    }).join('')}</ul>`:`<p>${anyData?'No priority flags in the recorded values.':'Add nutrient estimates to get a more useful review.'}</p>`}
    ${progress?`<p class="review-goal"><strong>Your goal</strong> · ${esc(progress)} ${esc(nextStep)}</p>`:''}
    <p class="foot">${rows.length} logged ${rows.length===1?'meal':'meals'} · ${gaps?'Some nutrient values are missing · ':''}Look for patterns over several days.</p></details>
    ${day===today()?`<a class="link review-reports" href="${location.pathname}#summaries">${icon('Yummary',16)}Open Yummary${icon('ChevronRight',14)}</a>`:''}</section>`
}
function daily(){
  const rows=state.entries.filter(e=>e.local.startsWith(day))
  const date=day===today()?'Today':day.slice(0,4)
  return `<div class="heading"><div><div class="date"><h1>${monthDay(day)} <span>${dayName(day)}</span></h1>
    <div class="picker">${ib('prev','ChevronLeft','Previous day')}<label title="Choose date">${icon('CalendarDays',18)}<input type="date" value="${day}" aria-label="Choose date" id="date"></label>${ib('next','ChevronRight','Next day')}</div>
    ${day!==today()?btn('today','Today',null,'link'):''}</div>
    <div class="timezone">${icon('Globe2',14)} ${date} · ${esc(zone())}</div></div>
    ${btn('add','Log food','Plus','primary')}</div>
    ${summary(rows)}
    <div class="split"><section class="card meals"><div class="caption"><h2>${icon('Utensils')}Meal timeline <span class="badge">${rows.length} ${rows.length===1?'meal':'meals'}</span></h2>${btn('log','View log','ChevronRight','link after')}</div>
    ${rows.length?rows.map(e=>row(e)).join(''):`<div class="blank">${empty('No meals logged yet')}
    <div class="actions">${state.owner?btn('photo','Describe or add photos','Camera','outline'):''}${btn('manual','Add manually','Pencil','outline')}</div></div>`}
    ${rows.some(e=>Object.keys(N).slice(0,4).some(k=>e.nutrients[k]==null))?'<p>Some values are missing. Totals include only recorded nutrients.</p>':''}
    </section><section class="card other"><div class="caption"><h2>${icon('Leaf')}More nutrients</h2>${btn('all','View all','ChevronRight','link after')}</div>
    ${btn('guide','Nutrient guide','CircleHelp','guide-entry')}
    ${nutrientList(rows,['fiber','sodium','potassium','calcium','iron','vitaminC'],'overview')}
    <p class="foot">— Unlogged${rows.length?' · * Partial total':''}</p></section></div>
    ${dailyReview()}`
}
function historyRows(){
  const dates=Object.entries(groupByDay(logEntries))
  const more=logBefore?btn('more','Load earlier dates','ChevronDown','outline more'):''
  return dates.map(([d,rows])=>`
    <section class="card history"><div class="caption"><button class="link" data-day="${d}">${d} ${dayName(d)} ${icon('ChevronRight',15)}</button>
    <b>${rows.length} ${rows.length===1?'meal':'meals'} · ${num(total(rows,'kcal'))} kcal</b></div>${rows.map(e=>row(e,true)).join('')}</section>`).join('')+more||'<section class="card blank">'+empty(query||fromDate||toDate?'No matching entries':'No entries yet')+'</section>'
}
async function loadLog(before=null){
  const panel=$('#results')
  if(!panel)return
  const req=++logSeq
  panel.setAttribute('aria-busy','true')
  try{
    const data=await api('log?'+new URLSearchParams({q:query,from:fromDate,to:toDate,...(before?{before}:{})}))
    if(req!==logSeq||!panel.isConnected)return
    logEntries=before?[...logEntries,...data.entries]:data.entries
    logBefore=data.before
    panel.innerHTML=historyRows()
  }catch(e){
    if(req===logSeq&&panel.isConnected)toast(e.message)
  }finally{
    if(req===logSeq)panel.removeAttribute('aria-busy')
  }
}
function render(){
  if(!state)return
  document.title='Menumoir · '+tabs[page][1]
  header.innerHTML=`<div class="wrap">${brand}<nav>${Object.entries(tabs).map(([k,[i,t]])=>`<a href="${location.pathname}#${k}"${page===k?' class="active" aria-current="page"':''}>${icon(i,18)}${t}</a>`).join('')}</nav>
    <div class="tools"><button id="sync" data-do="sync"></button>
    ${state.sync.sample?ib('goals','Settings2','Daily targets and export'):btn('providers','Storage and AI','Settings2','outline providers')}</div></div>`
  syncLabel()
  if(page==='chat')return chat.show(main,photoJpeg)
  main.innerHTML=page==='daily'?daily():page==='trends'?state.chart:page==='goal'?goalPage():page==='summaries'?summariesPage():
    `<div class="heading"><h1>Food log</h1>${btn('add','Log food','Plus','primary')}</div>
    <label class="search">${icon('Search')}<input type="search" id="query" value="${esc(query)}" placeholder="Search food, ingredients or dates" aria-label="Search entries"></label>
    <div class="log-filters"><label>From <input id="log-from" type="date" value="${fromDate}"></label>
    <label>To <input id="log-to" type="date" value="${toDate}"></label>${btn('clear-log','Clear filters',null,'link')}</div>
    <div id="results" aria-live="polite"></div>`
  if($('#query'))$('#query').oninput=e=>{
    query=e.target.value
    clearTimeout(logTimer)
    ++logSeq
    logTimer=setTimeout(loadLog,220)
  }
  if($('#log-from')){
    const dates=()=>{
      clearTimeout(logTimer)
      fromDate=$('#log-from').value
      toDate=$('#log-to').value
      void loadLog()
    }
    $('#log-from').onchange=dates
    $('#log-to').onchange=dates
  }
  if($('#date'))$('#date').onchange=e=>{if(e.target.value){day=e.target.value;void refresh(true)}}
  if($('#metric'))$('#metric').onchange=e=>{metric=e.target.value;void refresh(true)}
  if($('#goal-note'))bindGoalNote()
}
function summariesPage(){
  return `<div class="heading summaries-heading"><div><h1>Yummary</h1>
    <p>Nutrition summaries from your logged meals</p></div>
    <div class="summary-tools">
      <button type="button" class="link" data-do="summary-archive"${state.hasSummaryArchive?'':' hidden'}>${icon('CalendarRange',17)}Archive</button>
      ${state.owner?btn('report-schedule','Schedule','Clock3','link'):''}</div></div>
    <p id="autoStatus" role="status" class="foot" hidden></p>
    <div id="summary-cards" class="summary-cards">${summaryCards(state.summaries)}</div>`
}
function goalPage(){
  return `<div class="heading"><h1>Goal</h1></div><div class="goal-grid">
    <section class="card goal-card"><form id="goal-note"><label for="personal-goal">My nutrition goal</label>
      <textarea id="personal-goal" name="note" rows="5" placeholder="Eat more fiber by adding beans or whole grains to one meal a day.">${esc(state.goalNote)}</textarea>
      <p class="foot">AI summaries use the full saved goal. Longer goals can increase API costs. Leave out details you do not want to send.</p>
      <p role="alert"></p><div class="actions"><button type="submit" class="primary">${icon('Check')}Save goal</button><span role="status"></span></div>
    </form></section>
    <section class="card goal-card"><h2>${icon('Target')}Daily targets</h2><p>Set the amounts, ranges and limits used in Overview and the daily review.</p>
    ${state.sync.sample?'':btn('suggest','Suggest daily targets','Sparkles','primary')}
    ${btn('goals','Edit daily targets','Settings2','outline')}
    ${state.owner?btn('report-schedule','Yummary schedule','Clock3','link report-schedule'):''}</section></div>`
}
function reportSchedule(){
  const previous=state.reportSchedule
  const {time,zone:scheduleZone,model=state.reportDefaults.model,effort=state.reportDefaults.effort}=state.reportSchedule
  const options=(values,selected)=>values.map(value=>
    `<option value="${esc(value)}"${value===selected?' selected':''}>${esc(value)}</option>`).join('')
  const connected=state.reportModels.includes(model)
  modal('Yummary schedule',`<p>When your journal is open, Menumoir prepares local summaries after the start time.</p>
    <form class="report-settings">
      <label class="trust"><input type="checkbox" name="autoAI" ${previous.autoAI===false?'':'checked'}> Auto-generate AI summaries</label>
      <p class="foot">Send current and previous nutrient statistics, shorter summaries, meal names and food categories for daily reports and your full goal to the scheduled provider when you open the app. Each summary can use API credits or VIP quota. Enabling starts with periods due in the past seven days.</p>
      <div class="pair">
      <label>Start time<input type="time" name="time" value="${esc(time)}" required></label>
      <label>Time zone<input name="zone" list="schedule-zones" value="${esc(scheduleZone)}" required></label>
      <datalist id="schedule-zones">${[...new Set([scheduleZone,zone(),'UTC',...Intl.supportedValuesOf('timeZone')])].map(z=>'<option>'+esc(z)+'</option>').join('')}</datalist>
    </div><div class="pair">
      <label>AI model<select name="model" ${state.reportModels.length?'':'disabled'}>${connected?'':'<option value="">Keep saved setting</option>'}${options(state.reportModels,model)}</select></label>
      <label>Reasoning effort<select name="effort">${options(state.reportEfforts,effort)}</select></label>
    </div>
    ${connected?'':'<p class="foot">The scheduled provider is disconnected. Choose an available model or reconnect in Storage and AI. Local summaries still work.</p>'}
    <dl>
      <dt>Daily</dt><dd>Yesterday’s meals</dd>
      <dt>Monday</dt><dd>Previous Monday through Sunday</dd>
      <dt>1st of each month</dt><dd>Previous calendar month</dd>
      <dt>July 1</dt><dd>January through June</dd>
      <dt>January 1</dt><dd>July through December and the previous calendar year</dd>
    </dl></form>`)
  const fields=dialog.querySelector('.report-settings').elements
  fields.model.onchange=()=>{fields.effort.disabled=!fields.model.value}
  fields.model.onchange()
  submitForm('Save schedule',data=>api('report-schedule',{...data,model:data.model||model,
    effort:data.model?data.effort:effort,autoAI:data.autoAI==='on',previous}))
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
    button.disabled=true
    note.readOnly=true
    error.textContent=''
    status.textContent='Saving…'
    try{
      const saved=await api('goal',{note:note.value,previous:form.dataset.saved})
      note.value=form.dataset.saved=saved.note
      status.textContent=(await api('status')).sync.message
      await refresh()
    }catch(err){
      status.textContent=''
      error.textContent=err.message
      if(err.status===409){
        await refresh()
        form.dataset.saved=state?.goalNote??''
        error.textContent='Saved goal: '+(form.dataset.saved||'(empty)')+'. Review it before saving your draft again.'
      }
    }finally{
      button.disabled=false
      note.readOnly=false
    }
  }
}
function openGuide(fromAll=false){
  const back=fromAll?btn('all','Back to all nutrients','ArrowLeft','link guide-back'):''
  modal(guideTitle(guideLanguage),back+guideContent(guideLanguage))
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
  dialog.innerHTML=`<div class="caption"><h2>${title}</h2>${ib('close','X','Close')}</div>${content}`
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
function submitForm(label,onSave,left=''){
  const f=$('dialog form')
  f.insertAdjacentHTML('beforeend',`<p role="alert"></p><div class="footer">${left}<button class="primary" type="submit">${icon('Check')}${label}</button></div>`)
  f.onsubmit=async event=>{
    event.preventDefault()
    const data=Object.fromEntries(new FormData(f))
    const values=Object.fromEntries(Object.entries(data).filter(([k,v])=>k.startsWith('n.')&&v!=='').map(([k,v])=>[k.slice(2),Number(v)]))
    const submit=f.querySelector('[type=submit]')
    submit.disabled=true
    try{
      submit.textContent='Saving…'
      await onSave(data,values)
      dialog.close()
      const info=(await api('status')).sync
      toast(info.state==='syncing'?'Saved locally.':info.message)
      await refresh(true)
    }catch(e){
      const alert=f.querySelector('[role=alert]')
      alert.textContent=e.message
      submit.textContent=label
      submit.disabled=false
      const offsets=e.message.match(/[+-]\d{2}:\d{2}/g)
      if(offsets?.length===2){
        f.querySelector('.offset')?.remove()
        alert.insertAdjacentHTML('beforebegin',`<label class="offset">UTC offset for repeated hour <select name="offset" required><option value="">Choose offset</option>${offsets.map(o=>'<option>'+o+'</option>').join('')}</select></label>`)
      }
      alert.scrollIntoView({block:'center'})
    }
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
    ${state.sync.sample?'':'<p>For guided suggestions, open Goal → Suggest daily targets.</p>'}
    <p>Targets save automatically to your encrypted journal.</p>
    <form id="target-form">${fields({...state.goals,...Object.fromEntries(targetChanges)},true)}
      <div class="target-feedback">
        <p role="status"></p><p role="alert"></p>
        <button type="button" id="retry-targets" class="outline" hidden>Retry saving targets</button>
        ${btn('backup','Download encrypted journal','Download','link')}
        ${btn('export','Export JSON','Download','link')}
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
function openLogChoices(){
  const recent=state.recent.map(e=>`<button class="outline" data-reuse="${e.id}">${icon('Copy',16)}${esc(e.name)}</button>`).join('')
  modal('Log food',`<div class="entry-choices">
    ${state.owner?btn('photo','Estimate from text or photos','Sparkles','primary'):''}
    ${state.owner&&readDraft()?btn('resume-draft','Resume meal draft','Pencil','outline'):''}
    ${btn('manual','Enter manually','Pencil','outline')}
    ${recent?`<h3>Log again</h3>${recent}`:''}</div>`)
}
function editor(e={}){
  const edit=!!e.version, id=e.id||crypto.randomUUID(), t=e.local?e:timestamp(page==='daily'?day:today())
  const pending=Boolean(e.needsEstimate)
  modal(edit?'Edit entry':pending?'Save pending estimate':e.source==='photo'?'Review photo estimate':e.source==='text'?'Review text estimate':'Log food',`
    ${edit&&pending&&state.owner?btn('estimate-entry','Estimate this entry','Sparkles','photoOption'):''}
    ${e.usage?'<p class="foot">'+esc(e.usage)+'</p>':''}<form>${pending?'<p class="foot">Unknown nutrients can be filled in later. Keep the original meal time.</p>':''}<label>Food<input name="name" placeholder="Salmon and avocado bowl" value="${esc(e.name)}" required maxlength="200"></label>
    <div class="pair"><label>Local date and time<input type="datetime-local" name="local" value="${esc(t.local)}" step="1" required></label>
    </div>
    <details><summary>Time zone ${icon('ChevronDown',16)}</summary>
    <label>Time zone<input name="zone" required list="zones" value="${esc(t.zone)}"></label>
    </details>
    <datalist id="zones">${[...new Set([zone(),'UTC',...Intl.supportedValuesOf('timeZone')])].map(z=>'<option>'+esc(z)+'</option>').join('')}</datalist>
    <label>Ingredients and notes<textarea name="notes" maxlength="4000" rows="2" placeholder="Portions, sauces, cooking method…">${esc(e.notes)}</textarea></label>
    <details${edit||e.source==='photo'||e.source==='text'?' open':''}><summary>Nutrients ${icon('ChevronDown',16)}</summary>
    <p class="foot">Leave unknown values blank.</p>${fields(e.nutrients||{})}</details>
    ${edit&&pending?'<label class="pending-option"><input type="checkbox" name="needsEstimate" checked> Still needs an estimate</label>':''}</form>`)
  submitForm(edit?'Save changes':pending?'Save as pending':'Save entry',async(d,nutrients)=>{
    const saved=await api('entry',{id,version:e.version||0,source:e.source||'manual',local:d.local,zone:d.zone,offset:d.offset||((d.local===t.local&&d.zone===t.zone)?t.offset:undefined),
      name:d.name,notes:d.notes,nutrients,needsEstimate:pending&&(!edit||d.needsEstimate==='on')})
    if(e.draftId)await clearDraft(e.draftId)
    day=saved.local.slice(0,10)
    query=''
  },edit?btn('remove','Delete','Trash2','danger')+btn('copy','Log again','Copy','link'):'')
  if(edit){
    $('[data-do=remove]').onclick=async event=>{
      const b=event.currentTarget
      if(!b.dataset.confirm){b.dataset.confirm='yes';b.textContent='Confirm?';return}
      try{b.disabled=true;b.textContent='Deleting…';await api('remove',{id,version:e.version});dialog.close();toast('Entry deleted');await refresh(true)}
      catch(err){b.disabled=false;b.textContent='Confirm?';$('dialog [role=alert]').textContent=err.message}
    }
    $('[data-do=copy]').onclick=()=>editor({...e,...timestamp(),id:null,version:0})
    const estimate=$('[data-do=estimate-entry]')
    if(estimate)estimate.onclick=()=>photoDialog([],e,e.notes.slice(0,maxMealDescription),null,e)
  }
}
async function photoJpeg(file){
  const bitmap=await createImageBitmap(file)
  const canvas=document.createElement('canvas')
  try{
    const ratio=Math.min(1,1600/Math.max(bitmap.width,bitmap.height))
    canvas.width=Math.max(1,Math.round(bitmap.width*ratio))
    canvas.height=Math.max(1,Math.round(bitmap.height*ratio))
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
  }finally{bitmap.close()}
  const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88))
  if(!jpeg)throw Error('Could not read a photo. Try a JPEG.')
  if(jpeg.size>maxJpegBytes)throw Error('A converted photo is larger than 4 MB. Choose a smaller image.')
  return jpeg
}
function photoDialog(files=[],time=null,description='',draftId=null,entry=null){
  let pendingId=entry?.id??draftId??crypto.randomUUID(), failed=false
  modal('Estimate a meal',`<form class="upload">
  <label class="meal-description">Meal description<textarea name="description" rows="3" maxlength="${maxMealDescription}" placeholder="What did you eat? Include amounts, sauces, or what you left.">${esc(description)}</textarea></label>
  <label class="outline">Choose photos<input type="file" accept="image/*" multiple aria-label="Choose photos"></label>
  <ul class="photo-list" aria-label="Selected photos" hidden></ul>
  <p>Describe the meal, add up to ${maxPhotos} photos, or do both. Estimating sends these details to your selected AI provider for a paid estimate. Review the estimate before saving.</p>
  <p role="status" aria-live="polite"></p><p role="alert" hidden></p>
  <div class="actions"><button type="submit" class="primary" disabled>${icon('Sparkles')}Analyze</button>
  <button type="button" class="outline" id="save-draft">Save text draft</button>
  ${entry?'<button type="button" class="link" id="back-entry">Back to entry</button>':
    '<button type="button" class="outline" id="save-pending" hidden>Save as pending</button>'}
  ${draftId?'<button type="button" class="link" id="discard-draft">Clear saved draft</button>':''}
  <button type="button" class="link" id="scan-settings">${icon('Settings2')}Analysis settings</button></div></form>`)
  const form=$('dialog form')
  const input=form.querySelector('input')
  const notes=form.elements.description
  const analyze=form.querySelector('[type=submit]')
  const settingsButton=form.querySelector('#scan-settings')
  const saveDraft=form.querySelector('#save-draft')
  const savePending=form.querySelector('#save-pending')
  const backEntry=form.querySelector('#back-entry')
  if(backEntry)backEntry.onclick=()=>editor(entry)
  if(savePending)savePending.onclick=()=>{
    const text=notes.value.trim()
    editor({...(time??timestamp(page==='daily'?day:today())),id:draftId??pendingId,draftId,
      name:text.split(/[.!?\n]/)[0].slice(0,120),notes:text,needsEstimate:true})
  }
  const list=form.querySelector('ul')
  const status=form.querySelector('[role=status]')
  const alert=form.querySelector('[role=alert]')
  const showError=message=>{alert.textContent=message;alert.hidden=!message}
  const update=()=>{
    list.innerHTML=files.map((file,index)=>`<li><span>${esc(file.name)}</span><button type="button" class="link" data-index="${index}" aria-label="Remove ${esc(file.name)}">Remove</button></li>`).join('')
    list.hidden=!files.length
    analyze.disabled=!files.length&&!notes.value.trim()
    saveDraft.disabled=!notes.value.trim()
    if(savePending)savePending.hidden=!failed||analyze.disabled
    status.textContent=files.length?`${files.length} of ${maxPhotos} photos selected`:''
    showError('')
  }
  update()
  notes.oninput=()=>{
    if(notes.value.trim())time??=timestamp(page==='daily'?day:today())
    update()
  }
  input.onchange=()=>{
    const selected=Array.from(input.files)
    input.value=''
    if(!selected.length)return
    if(files.length+selected.length>maxPhotos){
      showError(`Select up to ${maxPhotos} photos per meal.`)
      return
    }
    if(selected.some(file=>file.size>25000000)){
      showError('Choose photos smaller than 25 MB each.')
      return
    }
    time??=timestamp(page==='daily'?day:today())
    files.push(...selected)
    update()
  }
  list.onclick=event=>{
    const button=event.target.closest('button')
    if(!button || button.disabled)return
    const index=Number(button.dataset.index)
    files.splice(index,1)
    if(!files.length&&!notes.value.trim())time=null
    update()
    const next=list.querySelectorAll('button')[index]||input
    next.focus()
  }
  const discard=form.querySelector('#discard-draft')
  if(discard)discard.onclick=async()=>{
    await clearDraft(draftId)
    draftId=null
    discard.remove()
    status.textContent='Saved draft cleared.'
  }
  saveDraft.onclick=async()=>{
    try{
      draftId=(await writeDraft(notes.value.trim(),time??timestamp(page==='daily'?day:today()),draftId)).id
      showError('')
      status.textContent='Text draft saved in the encrypted journal.'
    }catch{
      showError('This browser could not save the draft.')
    }
  }
  settingsButton.onclick=()=>{
    const description=notes.value
    photoSettings(()=>photoDialog(files,time,description,draftId,entry))
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(analyze.disabled)return
    for(const control of form.elements)control.disabled=true
    showError('')
    status.textContent='Estimating nutrients…'
    let sending=false
    try{
      const upload=new FormData()
      const description=notes.value.trim()
      if(description)upload.append('description',description)
      for(const file of files){
        const jpeg=await photoJpeg(file)
        if(!dialog.open||!form.isConnected)return
        upload.append('photos',jpeg,'food.jpg')
      }
      sending=true
      const result=await api('photo',upload)
      if(dialog.open&&form.isConnected){
        if(result.provider)toast('Estimated with '+result.provider)
        const reported=description?'Meal description: '+description+'\n':''
        const original=entry?.notes?entry.notes+'\n\n':''
        const {local,zone,offset}=time??timestamp()
        editor({local,zone,offset,usage:result.usage,name:result.name,id:draftId??pendingId,version:entry?.version,
          draftId,needsEstimate:false,nutrients:{...result.nutrients,...entry?.nutrients},
          notes:original?(original+result.notes).slice(0,4000):reported+result.notes.slice(0,4000-reported.length),
          source:files.length?'photo':'text'})
      }
    }catch(err){
      if(!dialog.open||!form.isConnected)return
      for(const control of form.elements)control.disabled=false
      failed=true
      update()
      showError(sending?(err.message||'Could not reach meal analysis.'):'Could not prepare a photo. Try a smaller JPEG.')
      if(savePending){
        savePending.className='primary'
        analyze.className='outline'
        analyze.before(savePending)
      }
    }
  }
}
async function photoSettings(back){
  modal('Analysis settings','<p role="status">Loading settings…</p>')
  const loading=$('dialog [role=status]')
  let config
  try{
    config=await api('photo-settings')
  }catch(error){
    if(dialog.open && loading.isConnected){
      loading.textContent=error.message
      const button=document.createElement('button')
      button.textContent='Back to meal'
      button.onclick=back
      loading.after(button)
    }
    return
  }
  if(!dialog.open || !loading.isConnected)return
  const {settings,defaults,models,efforts}=config
  const options=(values,selected,labels={})=>values.map(value=>
    `<option value="${esc(value)}"${value===selected?' selected':''}>${esc(labels[value]||value)}</option>`).join('')
  modal('Analysis settings',`
    <p>Set the model used for paid meal estimates. Add or remove a key under Storage and AI.</p>
    <form class="photo-settings">
      <div class="pair">
        <label>AI model<select name="model" required ${models.length?'':'disabled'}>${models.includes(settings.model)?'':'<option value="">Choose model</option>'}${options(models,settings.model)}</select></label>
        <label>Reasoning effort<select name="effort">${options(efforts,settings.effort,{
          low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Max',ultra:'Ultra',
        })}</select></label>
      </div>
      <p role="alert"></p>
      <div class="footer">
        <button type="button" class="link" id="scan-back">Back to meal</button>
        <button type="button" class="link" id="restore-scan">Restore defaults</button>
        <button type="submit" class="primary">${icon('Check')}Save settings</button>
      </div>
    </form>`)
  const form=$('dialog form')
  $('#scan-back').onclick=back
  if(!models.length){
    form.querySelector('[role=alert]').textContent='Connect a provider in Storage and AI first.'
    for(const el of form.querySelectorAll('select,#restore-scan,[type=submit]'))el.disabled=true
  }
  $('#restore-scan').onclick=()=>{
    form.elements.model.value=models.includes(defaults.model)?defaults.model:models[0]
    form.elements.effort.value=defaults.effort
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    const submit=form.querySelector('[type=submit]')
    submit.disabled=true
    try{
      const {model,effort}=Object.fromEntries(new FormData(form))
      if(settings.model!==model||settings.effort!==effort){
        await api('photo-settings',{model,effort,previous:settings})
        Object.assign(settings,{model,effort})
      }
      if(dialog.open && form.isConnected) back()
      toast('Analysis settings saved')
    }catch(error){
      form.querySelector('[role=alert]').textContent=error.message
      submit.disabled=false
    }
  }
}
function go(view){
  dialog.close()
  if(page===view)void refresh(true)
  else location.hash=view
  scrollTo(0,0)
}
const actions={
  suggest:()=>suggestTargets({api,modal,dialog,aiEnabled,preferences,refresh,toast}),
  add:openLogChoices,manual:()=>editor(),photo:()=>photoDialog(),close:()=>dialog.close(),goals:settings,
  prev:()=>{day=addDays(day,-1);return refresh(true)},next:()=>{day=addDays(day,1);return refresh(true)},today:()=>{day=today();return refresh(true)},
  'resume-draft':()=>{
    const draft=readDraft()
    if(draft)photoDialog([],draft.time,draft.text,draft.id)
  },
  more:()=>{if($('#results')?.getAttribute('aria-busy')!=='true'&&logBefore)return loadLog(logBefore)},
  'clear-log':()=>{query=fromDate=toDate='';render();return loadLog()},
  log:()=>go('log'),retry:()=>refresh(true),
  all:()=>modal(monthDay(day)+' · All nutrients',
    btn('guide-from-all','Nutrient guide','CircleHelp','guide-entry')+
    '<p class="guide-hint">Select a nutrient to see what it does.</p>'+
    nutrientList(state.entries.filter(e=>e.local.startsWith(day)),Object.keys(N),'all')),
  guide:openGuide,
  'guide-from-all':()=>openGuide(true),
  'summary-archive':()=>openReports({api,modal,owner:state.owner}),
  'report-schedule':reportSchedule,

  sync:()=>modal('Privacy and sync',`<p id="sync-message">${esc(state.sync.message)}</p>
    <p>Your journal is encrypted on this device. Drive sync stores encrypted copies. AI requests may be billed separately.</p>
    ${state.sync.folder?`<a class="drive-link" target="_blank" rel="noopener noreferrer" href="${esc(state.sync.folder)}">Open in Google Drive ↗</a>`:''}
    <div class="actions sync-actions">${state.sync.drive?btn('resync','Sync now','RefreshCw','outline'):''}
    ${state.sync.sample?'':btn('providers','Storage and AI','Settings2','outline')}
    ${btn('install','Install and offline access','Download','link')}
    ${btn('logout',state.sync.sample?'Exit sample':'Lock journal','LockKeyhole','link')}
    ${state.sync.sample?'':btn('signout','Log out','ArrowRight','link')}</div>`),
  install:()=>{dialog.close();install()},
  providers:()=>{if(dialog.open)dialog.close();preferences()},
  backup:download,
  resync:async()=>{
    const button=dialog.querySelector('[data-do=resync]')
    button.disabled=true;button.textContent='Syncing…'
    try{
      await api('sync',{})
      if(!unlocked||!dialog.open||!button.isConnected)return
      dialog.close()
      await refresh()
      if(state)toast(state.sync.message)
    }
    finally{button.disabled=false}
  },
  signout:()=>document.getElementById('logout').click(),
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
    if(d.reuse){
      const entry=state.recent.find(e=>e.id===d.reuse)
      if(entry)editor({...entry,...timestamp(page==='daily'?day:today()),id:null,version:0})
    }
    if(d.metric){metric=d.metric;go('trends')}
    if(d.range){range=Number(d.range);await refresh(true)}
    if(d.period){
      const [from,to]=d.period.split(',')
      const {detail}=await api('period?'+new URLSearchParams({from,to,metric}))
      modal(from+' to '+to,detail)
    }
    if(d.day){day=d.day;go('daily')}
  }catch(err){toast(err.message)}
})
dialog.addEventListener('cancel',()=>{if($('#target-form'))document.activeElement.blur()})
window.onhashchange=()=>{void refresh(true);scrollTo(0,0)}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)refresh()})
setInterval(()=>{if(!document.hidden&&state)refresh()},8000)

function resetView(){
    loading=0
    unlocked=false;seq++;logSeq++;clearTimeout(logTimer);targetChanges.clear();targetExpected.clear()
    query=fromDate=toDate=targetError='';logEntries=[];logBefore=null;state=null
    dialog.close();dialog.replaceChildren();main.replaceChildren();header.replaceChildren();$('#toast').textContent=''
}
const resume=()=>{if(!unlocked)day=lastDay=today();unlocked=true;return refresh(!state||page!=='goal')}
resume.update=()=>refresh()
resume.sync=info=>{
  if(!unlocked||!state)return
  state.sync=info
  syncLabel()
  renderTargetStatus()
  if($('#sync-message'))$('#sync-message').textContent=info.message
}
resume.reset=resetView
return resume
}
