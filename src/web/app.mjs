import {reviewHistory,historyView,changeView} from './meal-review.mjs'
import {photoJpeg,estimateDialog,mealPhoto,descriptionOf} from './meal-estimate.mjs'
import {autoApproved,autoDisclosure} from '../privacy-summary.mjs'
import {suggestTargets} from './target-review.mjs'
import {nutrients as N} from './nutrients.mjs'
import {$,icon,esc,num,zone,local,today,addDays,dayName,monthDay,groupByDay,total,completeNutrient,bar,empty,row,fields,readTargetInput,targetInputValue} from './ui.mjs'
import {guideContent,guideTitle,nutrientExplanation} from './nutrient-guide.mjs'
import {goalFocus,goalProgress,goalSuggestion,reviewDay,reviewMeals} from './daily-review.mjs'
import {sourcesView} from './profile-view.mjs'
import {openFoodGuide} from './food-guide.mjs'
import {openReports,yummaryView} from './health-summaries.mjs'

export function mount({api,chat,photos,autoCheck,preferences,aiEnabled,lock,install,download,exportReadable,readDraft,writeDraft,clearDraft}){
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
    const next=await api('state?'+new URLSearchParams({view,day:view==='summaries'?lastDay:day,range,metric,...(view==='summaries'?{kind:reportKind,from:reportFrom}:{})}))
    if(req!==seq)return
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
  el.setAttribute('aria-label',(info.sample?'Privacy and sync':'Storage & sync')+' · '+info.message)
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
    const partial=v!=null&&!completeNutrient(rows,k)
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
    ${rows.some(e=>e.needsEstimate||Object.keys(N).slice(0,4).some(k=>e.nutrients[k]==null))?'<p>Some values are missing. Totals include only recorded nutrients.</p>':''}
    </section><section class="card other"><div class="caption"><h2>${icon('Leaf')}More nutrients</h2>${btn('all','View all','ChevronRight','link after')}</div>
    <div class="guide-pair">${btn('guide','Nutrient guide','CircleHelp','guide-entry')}${btn('food-guide','Food guide','Apple','guide-entry')}</div>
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
    ${state.sync.sample?ib('goals','Settings2','Daily targets and export'):ib('settings','Settings','Settings')}</div></div>`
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
    <p>Nutrition and food patterns from your journal</p></div>
    <div class="summary-tools">
      <button type="button" class="link" data-do="summary-archive"${state.hasSummaryArchive?'':' hidden'}>${icon('CalendarRange',17)}Archive</button>
      ${state.owner?btn('report-schedule','Schedule','Clock3','link'):''}</div></div>
    <p id="autoStatus" role="status" class="foot" hidden></p>
    <div id="summary-cards" class="summary-cards">${reportView()}</div>`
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
function reportSchedule(current=state){
  const previous=current.reportSchedule
  const {time,zone:scheduleZone,model=current.reportDefaults.model,effort=current.reportDefaults.effort}=current.reportSchedule
  const options=(values,selected)=>values.map(value=>
    `<option value="${esc(value)}"${value===selected?' selected':''}>${esc(value)}</option>`).join('')
  const connected=current.reportModels.includes(model)
  modal('Yummary schedule',`<p>When your journal is open, Menumoir prepares local summaries after the start time.</p>
    <form class="report-settings">
      <label class="trust"><input type="checkbox" name="autoAI" aria-describedby="schedule-disclosure" ${previous.autoAI===undefined||autoApproved(previous)?'checked':''}> Auto-generate AI summaries</label>
      <p class="foot" id="schedule-disclosure">${previous.autoAI&&!autoApproved(previous)?'Weekly reports now include meal names. Check the box to resume automatic AI. ':''}${esc(autoDisclosure)} First use covers periods due in the past seven days.</p>
      <div class="pair">
      <label>Start time<input type="time" name="time" value="${esc(time)}" required></label>
      <label>Time zone<input name="zone" list="schedule-zones" value="${esc(scheduleZone)}" required></label>
      <datalist id="schedule-zones">${[...new Set([scheduleZone,zone(),'UTC',...Intl.supportedValuesOf('timeZone')])].map(z=>'<option>'+esc(z)+'</option>').join('')}</datalist>
    </div><div class="pair">
      <label>AI model<select name="model" ${current.reportModels.length?'':'disabled'}>${connected?'':'<option value="">Keep saved setting</option>'}${options(current.reportModels,model)}</select></label>
      <label>Reasoning effort<select name="effort">${options(current.reportEfforts,effort)}</select></label>
    </div>
    ${connected?'':'<p class="foot">The scheduled provider is disconnected. Choose an available model or reconnect in Settings → AI. Local summaries still work.</p>'}
    <dl>
      <dt>Daily</dt><dd>Yesterday’s meals</dd>
      <dt>Monday</dt><dd>Previous Monday through Sunday</dd>
      <dt>1st of each month</dt><dd>Previous calendar month</dd>
      <dt>January, April, July and October 1</dt><dd>Previous calendar quarter</dd>
      <dt>January 1</dt><dd>Previous calendar year</dd>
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
  dialog.innerHTML=`<div class="caption"><h2>${title}</h2>${ib('close','X','Close')}</div>${content}`
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
function nutrientValues(data){
  return Object.fromEntries([...data].filter(([k,v])=>k.startsWith('n.')&&v!=='').map(([k,v])=>[k.slice(2),Number(v)]))
}
function submitForm(label,onSave,left=''){
  const f=$('dialog form')
  f.insertAdjacentHTML('beforeend',`<p role="alert"></p><div class="footer">${left}<button class="primary" type="submit">${icon('Check')}${label}</button></div>`)
  f.onsubmit=async event=>{
    event.preventDefault()
    const fields=new FormData(f),data=Object.fromEntries(fields)
    const values=nutrientValues(fields)
    const submit=f.querySelector('[type=submit]')
    submit.disabled=true
    try{
      submit.textContent='Saving…'
      const warning=await onSave(data,values)
      dialog.close()
      const info=(await api('status')).sync
      toast(typeof warning==='string'?warning:info.state==='syncing'?'Saved locally.':info.message)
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
dialog.addEventListener('close',()=>{if(!dialog.open)dialog.replaceChildren()})
function editor(e={}){
  const cache=photos(),review=e.photoDraft
  const edit=!!e.version, id=e.id||crypto.randomUUID(), t=e.local?e:timestamp(page==='daily'?day:today())
  const pending=Boolean(e.needsEstimate)
  const canFollow=state.owner&&!pending
  const canEstimate=review||edit&&state.owner&&(pending||e.source==='photo'||e.source==='text')
  const editEstimate=review&&!e.previous&&!pending
  modal(e.previous?'Review changes':edit?'Edit entry':pending?'Save pending estimate':e.source==='photo'?'Review photo estimate':e.source==='text'?'Review text estimate':'Log food',`
    ${e.previous?`<section class="meal-update"><strong>${esc(e.followUp.turns.at(-1).change)}</strong>
      <div id="meal-diff" aria-live="polite">${changeView(e.previous.nutrients,e.nutrients)}</div>
      ${btn('undo-update','Undo follow-up','ArrowLeft','link')}</section>`:''}
    <div class="meal-actions">
      ${canFollow?btn('follow-up','Follow up','Sparkles','photoOption'):''}
      ${canEstimate?btn('estimate-entry',pending?'Estimate this entry':editEstimate?'Edit':'Reanalyze',pending?'Sparkles':editEstimate?'Pencil':'RefreshCw','photoOption'):''}
    </div>
    ${historyView(e.followUp)}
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
      name:d.name,notes:d.notes,nutrients,followUp:reviewHistory(e,form),draft:e.draft,needsEstimate:pending&&(!edit||d.needsEstimate==='on')})
    day=saved.local.slice(0,10)
    query=''
    if(review){
      try{
        const files=[]
        for(const file of review.files)files.push(await photoJpeg(file))
        const cached=await cache.put('meal',id,id,files)
        if(cached===false&&(await cache.inspect()).meal)return 'Meal saved. Photos expired or exceeded the cache limit.'
      }catch{return 'Meal saved. Photos could not be cached.'}
    }
  },edit?btn('remove','Delete','Trash2','danger')+btn('copy','Log again','Copy','link'):'')
  const form=$('dialog form'),follow=$('[data-do=follow-up]'),estimate=$('[data-do=estimate-entry]')
  if(e.previous){
    $('[data-do=undo-update]').onclick=()=>editor(e.previous)
    form.oninput=event=>{
      if(!event.target.name.startsWith('n.'))return
      const amounts=nutrientValues(new FormData(form))
      $('#meal-diff').innerHTML=changeView(e.previous.nutrients,amounts)
    }
    follow?.focus({preventScroll:true})
  }
  async function analyzeMeal(update){
    if(update&&!form.reportValidity())return
    const data=new FormData(form)
    const local=data.get('local')||t.local,zone=data.get('zone')||t.zone
    const time={local,zone,offset:data.get('offset')||(local===t.local&&zone===t.zone?t.offset:undefined)}
    const nutrients=nutrientValues(data)
    const followUp=reviewHistory(e,form)
    const overrides=Object.fromEntries((followUp?.fixed||[]).map(k=>[k,nutrients[k]??null]))
    const current={...e,...time,id,source:e.source||'manual',name:data.get('name'),notes:data.get('notes'),nutrients,followUp}
    let files=review?.files
    if(!files&&!edit)files=[]
    if(!files){
      for(const button of [estimate,follow])if(button)button.disabled=true
      try{files=(await cache.get('meal',id,id)).map(mealPhoto)}
      catch{files=[]}
      if(!dialog.open||!form.isConnected)return
    }
    if(update){
      const original=review?.description??(current.notes.startsWith('Meal description: ')?descriptionOf(current):'')
      current.followUp=followUp?.turns.length?followUp:{...followUp,original}
      photoDialog([],time,'',e.draft,current,overrides,id,{files})
      return
    }
    photoDialog(files,time,review?.description??descriptionOf(current,files.length>0),e.draft,current,overrides,id)
    if(!files.length&&e.source==='photo')$('dialog [role=status]').textContent='No photo available on this device. Use the description or add photos.'
  }
  if(estimate)estimate.onclick=()=>analyzeMeal(false)
  if(follow)follow.onclick=()=>analyzeMeal(true)
  if(edit){
    $('[data-do=remove]').onclick=async event=>{
      const b=event.currentTarget
      if(!b.dataset.confirm){b.dataset.confirm='yes';b.textContent='Confirm?';return}
      try{b.disabled=true;b.textContent='Deleting…';await api('remove',{id,version:e.version});dialog.close()
        try{await cache.remove('meal',new Set([id]));toast('Entry deleted')}
        catch{toast('Entry deleted. Photo cleanup pending.')}
        await refresh(true)}
      catch(err){b.disabled=false;b.textContent='Confirm?';$('dialog [role=alert]').textContent=err.message}
    }
    $('[data-do=copy]').onclick=()=>editor({...e,...timestamp(),id:null,version:0,draft:null,photoDraft:null,followUp:undefined,previous:null})
  }
}
const photoDialog=estimateDialog({api,dialog,modal,editor,toast,writeDraft,clearDraft,
  keyHint:'Add or remove a key under Settings → AI.',
  timestamp:()=>timestamp(page==='daily'?day:today())})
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
  'resume-draft':async()=>{
    const draft=readDraft()
    if(draft){
      let entry
      try{entry=await api('draft-entry',draft)}
      catch(error){
        if(error.status!==409)throw error
        if(confirm('This meal or draft changed. Discard the saved draft and reopen the meal?'))await clearDraft(draft)
        dialog.close()
        return
      }
      const time=draft.time?.local?draft.time:null
      photoDialog([],time,draft.text,draft,entry)
    }
  },
  more:()=>{if($('#results')?.getAttribute('aria-busy')!=='true'&&logBefore)return loadLog(logBefore)},
  'clear-log':()=>{query=fromDate=toDate='';render();return loadLog()},
  log:()=>go('log'),retry:()=>refresh(true),
  all:()=>modal(monthDay(day)+' · All nutrients',
    btn('guide-from-all','Nutrient guide','CircleHelp','guide-entry')+
    '<p class="guide-hint">Select a nutrient to see what it does.</p>'+
    nutrientList(state.entries.filter(e=>e.local.startsWith(day)),Object.keys(N),'all')),
  guide:openGuide,'food-guide':()=>foodGuide(),
  'guide-from-all':()=>openGuide(true),
  'summary-archive':()=>openReports({api,modal,owner:state.owner,selected:state.selected}),
  'report-schedule':reportSchedule,

  sync:()=>state.sync.sample?modal('Privacy and sync',`<p id="sync-message">${esc(state.sync.message)}</p>
    <div class="actions sync-actions">${btn('install','Install and offline access','Download','link')}
    ${btn('logout','Exit sample','LockKeyhole','link')}</div>`):preferences('yourData'),
  install:()=>{dialog.close();install()},
  settings:()=>preferences(),
  providers:()=>{if(dialog.open)dialog.close();preferences('aiSettings')},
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
    if(d.reuse){
      const entry=state.recent.find(e=>e.id===d.reuse)
      if(entry)editor({...entry,...timestamp(page==='daily'?day:today()),id:null,version:0,followUp:undefined})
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
    reportKind='daily';reportFrom='';showProfile=false;sourceKey='protein'
    loading=0
    unlocked=false;seq++;logSeq++;clearTimeout(logTimer);targetChanges.clear();targetExpected.clear()
    query=fromDate=toDate=targetError='';logEntries=[];logBefore=null;state=null
    $('#archiveWarning').textContent=''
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
resume.schedule=async()=>{
  const current=await api('state?view=goal')
  if(unlocked&&current.owner)reportSchedule(current)
}
resume.reset=resetView
return resume
}
