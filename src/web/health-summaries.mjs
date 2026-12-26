import {profileView} from './profile-view.mjs'
import {currentPeriod,reportKinds} from './reports.mjs'
import {comparisons,hasMealLabels} from './report-context.mjs'
import {amount,esc,icon,monthDay,num,today,addDays} from './ui.mjs'
import {reportedAmount,dayCountLabel,loggedCoverage} from './nutrient-display.mjs'
import {nutrients} from './nutrients.mjs'

export const reportLabels={daily:'Daily',weekly:'Weekly',monthly:'Monthly',quarterly:'Quarterly','half-year':'Half-year',annual:'Yearly'}
const timestampLabel=value=>new Date(value).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})
const dateLabel=date=>monthDay(date)+', '+date.slice(0,4)
const foodNotice='<p class="report-stale">Weekly food cards changed. Update this report in Archive to refresh the AI interpretation.</p>'
const staleNotice='<p class="report-stale">Meal records used in this report or its comparison have changed.</p>'

const targetNotice='<p class="report-stale">Your daily targets changed after this version was saved. It keeps the targets from that time.</p>'
const aiTargetNotice=archive=>'<p class="report-stale">Your daily targets changed after this AI report. It still uses the earlier ones. To use your current targets, '+(archive?'':'open Archive and ')+'choose Update with AI.</p>'

const previousLabels={daily:'day',weekly:'week',monthly:'month',quarterly:'quarter','half-year':'half-year',annual:'year'}
const reportSummary=label=>`<summary>${esc(label)}${icon('ChevronDown',16)}</summary>`
function comparisonView(report){
  const {previous,analysis,loggedDays,calendarDays,kind}=report
  if(!previous)return ''
  const periodName=previousLabels[kind]
  const label='Previous '+periodName
  const period=previous.from===previous.to?dateLabel(previous.from):dateLabel(previous.from)+' – '+dateLabel(previous.to)
  const rows=report.coverage&&previous.metrics?comparisons(report).filter(r=>r.delta!==null):[]
  const changes=analysis?.changes||[]
  const unavailable=`<p class="foot">${label} · ${period} · ${previous.loggedDays?'No comparable averages from complete days.':'No logged meals.'}</p>`
  if(!rows.length&&!changes.length)return unavailable
  const different=rows.filter(row=>reportedAmount(row.previousCompleteAverage,row.unit)!==reportedAmount(row.currentCompleteAverage,row.unit))
  const highlights=different.slice(0,2).map(row=>{
    const before=esc(reportedAmount(row.previousCompleteAverage,row.unit))
    const after=esc(reportedAmount(row.currentCompleteAverage,row.unit))
    return `<li><strong>${esc(row.nutrient)}</strong> · ${before} → ${after} ${esc(row.unit)}<small>Previous ${periodName} · ${dayCountLabel(row.previousCompleteDays)} complete. ${periodName[0].toUpperCase()+periodName.slice(1)} shown · ${dayCountLabel(row.currentCompleteDays)} complete.</small></li>`
  }).join('')
  return `${highlights?`<h3>Change in daily averages</h3><ul>${highlights}</ul>`:''}
    <details class="comparison">
      ${reportSummary('Compare with previous '+periodName)}
      ${changes.length?'<h3>Changes</h3><ul>'+changes.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul>':''}
      ${rows.length?`<p class="foot">${period} · ${previous.loggedDays} of ${previous.calendarDays} days logged. Period shown · ${loggedDays} of ${calendarDays} days logged.</p>
      <p class="foot">For each nutrient, complete days have values for every logged meal and no pending estimates. The counts below each average show how many days qualify.</p>
      <table><thead><tr><th scope="col">Nutrient</th><th scope="col">Previous</th><th scope="col">Current</th><th scope="col">Change</th></tr></thead>
      <tbody>${rows.map(row=>`<tr>
        <th scope="row">${esc(row.nutrient)}<small>${esc(row.unit)}</small></th>
        <td>${esc(reportedAmount(row.previousCompleteAverage,row.unit))}<small>${row.previousCompleteDays} ${row.previousCompleteDays===1?'day':'days'}</small></td>
        <td>${esc(reportedAmount(row.currentCompleteAverage,row.unit))}<small>${row.currentCompleteDays} ${row.currentCompleteDays===1?'day':'days'}</small></td>
        <td>${row.delta>0?'+':row.delta<0?'−':''}${esc(reportedAmount(Math.abs(row.delta),row.unit))}</td>
      </tr>`).join('')}</tbody></table>`:unavailable}
    </details>`
}
function briefView({analysis,sources=[]}){
  const brief=analysis.brief
  if(!brief)return ''
  const labels={highlights:'Highlights',concerns:'Concerns',patterns:'Patterns',actions:'Actions'}
  const lines=Object.entries(labels).flatMap(([k,label])=>brief[k]?.length?
    [`<p><strong>${label}</strong> · ${brief[k].map(esc).join(' · ')}</p>`]:[])
  const ai=sources.filter(s=>s.source==='AI'||s.source==='legacy').length
  const local=sources.filter(s=>s.source==='local'||s.source==='partial week').length
  const skipped=sources.length-ai-local
  return `${lines.length?'<details>'+reportSummary('Short version')+lines.join('')+'</details>':''}
    ${sources.length?`<p class="foot">Based on ${ai} shorter AI ${ai===1?'summary':'summaries'} and ${local} local ${local===1?'summary':'summaries'}.${skipped?' Unlogged periods skipped · '+skipped+'.':''}</p>`:''}`
}

// Calories lead, then amounts above a limit or goal, then the person's own targets.
function reviewOrder(flags,targets){
  const rank=({key,direction})=>key==='kcal'?0:direction==='high'?1:Object.hasOwn(targets??{},key)?2:3
  return flags.toSorted((a,b)=>rank(a)-rank(b))
}

// Saved reports keep the first words. Show the ones used across the app.
const shownSource={'custom target':'your target','range minimum':'your range minimum','daily reference':'the reference'}
const shownFlags=5
function localHighlights({kind,findings=[],pendingMeals,goalTip,coverageGap,loggedDays,shortfalls=[],coverage=[],targetSnapshot}){
  const daily=kind==='daily'
  const eligible=reviewOrder(pendingMeals?findings.filter(f=>f.direction!=='low'):findings,targetSnapshot)
  const recurring=reviewOrder(shortfalls.filter(flag=>flag&&Object.hasOwn(nutrients,flag.key)&&
    [flag.bound,flag.lowDays,flag.completeDays].every(Number.isFinite)),targetSnapshot)
  const label=recurring.find(flag=>flag.key!=='kcal')
  const shortfallTip=recurring.length?'Check that meals and portions were logged on those days.'+
    (label?` Use labels to verify the recorded ${nutrients[label.key].name.toLowerCase()} amounts when available.`:''):''
  const tips=[...new Set([eligible[0]?.tip,shortfallTip,goalTip,...eligible.map(flag=>flag.tip)].filter(Boolean))].slice(0,2)
  if(!tips.length)tips.push(coverageGap?'Open the logged meals and fill in missing amounts from portions or labels when available.':'Compare another period to see whether the recorded amounts repeat.')
  const flags=reviewOrder([...eligible,...recurring],targetSnapshot).map(({key,value,bound,partial,comparison,days,meal,mealValue,lowDays,completeDays,targetSource})=>{
    const {name,unit}=nutrients[key]
    if(completeDays)return `<li><strong>${name}</strong> below ${esc(shownSource[targetSource]??'the '+targetSource)} of ${amount(bound)} ${unit} on ${num(lowDays)} of ${dayCountLabel(completeDays)} with complete values.</li>`
    const mealAmount=Number.isFinite(mealValue)?' ('+esc(reportedAmount(mealValue,unit))+' '+unit+')':''
    return daily?`<li><strong>${name}</strong> ${esc(reportedAmount(value,unit))} ${unit}, ${esc(comparison.replace('your goal','your target'))} (${amount(bound)} ${unit}).${partial?' Partial total.':''}${meal?' Top logged source · '+esc(meal)+mealAmount+'.':''}</li>`:
      `<li><strong>${name}</strong> ${esc(comparison.replace('your goal','your target'))} on ${loggedDays===1?'the only logged day':days+' of '+loggedDays+' logged days'}.${partial?' Includes partial totals.':''}</li>`
  })
  if(!flags.length){
    for(const {key,average,complete,known} of coverage.filter(row=>Number.isFinite(row.average)).slice(0,2)){
      const {name,unit}=nutrients[key]
      const basis=daily?(complete?'Complete logged total':'Partial total'):
        `Recorded average over ${dayCountLabel(known)} · ${num(complete)} complete${complete<known?' · includes partial totals':''}`
      flags.push(`<li><strong>${name}</strong> · ${esc(reportedAmount(average,unit))} ${unit}<small>${basis}</small></li>`)
    }
  }
  const more=flags.splice(shownFlags)
  return `${flags.length?'<h3>Nutrients to review</h3><ul>'+flags.join('')+'</ul>':''}
    ${more.length?'<details class="more-flags">'+reportSummary('Show '+more.length+' more')+'<ul>'+more.join('')+'</ul></details>':''}
    <h3>Suggestions</h3><ul>${tips.map(tip=>`<li>${esc(tip)}</li>`).join('')}</ul>`
}

function nutrientAmounts(coverage,daily,loggedDays,targets={}){
  if(!coverage||!loggedDays)return ''
  const recorded=new Set(coverage.map(row=>row.key))
  const missingTargets=Object.keys(targets).filter(key=>Object.hasOwn(nutrients,key)&&!recorded.has(key))
    .map(key=>({key,known:0,complete:0}))
  const rows=[...coverage,...missingTargets]
  if(!rows.length)return ''
  return `<details>${reportSummary(daily?'Logged nutrient totals':'Logged nutrient averages')}
    <p class="foot">For each nutrient, complete days have values for every logged meal and no pending estimates. Partial totals can increase. Days without a recorded value are excluded from averages.</p>
    <ul>${rows.map(({key,average,known,complete})=>{
      const {name,unit}=nutrients[key]
      const partial=known-complete
      const amount=average==null?'Unknown':esc(reportedAmount(average,unit))+' '+unit
      return `<li>${name} · ${amount}${partial?(daily?' · Partial total':' · Includes partial totals'):''}
        <small>${loggedCoverage(loggedDays,known,complete)}</small></li>`
    }).join('')}</ul></details>`
}

const nutrientNames=new Intl.ListFormat('en-US')
// Name a few of the nutrients without a value for every logged meal.
function missingValues(coverage,loggedDays){
  const complete=new Set(coverage?.filter(row=>row.complete===loggedDays).map(row=>row.key))
  const missing=Object.keys(nutrients).filter(key=>!complete.has(key)).map(key=>nutrients[key].name)
  if(!coverage||!missing.length)return 'Some nutrient values are missing.'
  return missing.length<4?`Some values are missing for ${nutrientNames.format(missing)}.`:
    `Some values are missing for ${missing.length} nutrients, including ${nutrientNames.format(missing.slice(0,3))}.`
}

export function reportContent(report,live=false){
  if(!report)return '<p>No summary for this period yet. Summaries appear after the scheduled time when the period has logged meals.</p>'
  const {kind,from,to,loggedDays,calendarDays,meals,first,last,loggedFoods,coverageGap,generatedAt,targetSnapshot,analysis,model,effort,coverage,pendingMeals}=report
  const daily=kind==='daily'
  const period=from===to?dateLabel(from):monthDay(from)+' – '+dateLabel(to)
  const foodPattern=loggedFoods.map(([food,count])=>daily?food.toLowerCase():food.toLowerCase()+' on '+count+' '+(count===1?'day':'days')).join('; ')
  const perDay=num(Number((loggedDays?meals/loggedDays:0).toFixed(1)))
  const timing=first===last?`Average logged meal time: ${first} local time.`:
    `Average first and last meals: ${first} and ${last} local time.`
  const targets=Object.entries(targetSnapshot??{}).map(([key,value])=>
    nutrients[key]?`<li>${nutrients[key].name} · ${Array.isArray(value)?value.map(amount).join('–'):amount(value)} ${nutrients[key].unit}</li>`:'').join('')
  const targetReview=targets?`<details>${reportSummary(live?'Current daily targets':'Daily targets at generation')}<ul>${targets}</ul></details>`:''
  const coverageNote=[
    pendingMeals?`${num(pendingMeals)} ${pendingMeals===1?'meal still needs':'meals still need'} an estimate.`:'',
    loggedDays&&coverage?.length===0?'Nutrient amounts are unknown for the logged meals.':
      coverageGap?(pendingMeals?'Some nutrient values are missing.':missingValues(coverage,loggedDays))+' Check which meals and portions were logged before interpreting shortfalls.':'',
  ].filter(Boolean).join(' ')
  const header=`<p class="report-period">${period} · ${loggedDays} of ${calendarDays} days logged · ${num(meals)} ${meals===1?'meal':'meals'}</p>
    ${coverageNote?'<p class="report-coverage">'+coverageNote+'</p>':''}`
  const amounts=nutrientAmounts(coverage,daily,loggedDays,targetSnapshot)
  if(analysis){
    const list=items=>'<ul>'+items.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul>'
    return `<article class="health-report">${header}
      ${hasMealLabels(analysis)?'<p class="report-stale">This report names a meal type that the summary data cannot confirm. The count reflects journal entries only.</p>':''}
      <h3>Overview</h3><p>${esc(analysis.overview)}</p>
      ${comparisonView(report)}
      ${analysis.nextSteps.length?'<h3>Suggestions</h3>'+list(analysis.nextSteps):''}
      <h3>Risk analysis</h3>
      ${analysis.riskAnalysis?.length?list(analysis.riskAnalysis):'<p>This version did not include a risk assessment. You can request an update in Archive.</p>'}
      ${daily&&loggedDays?`<details>${reportSummary('Local nutrient review')}${localHighlights(report)}</details>`:''}
      ${amounts}
      ${analysis.patterns.length?'<h3>Patterns</h3>'+list(analysis.patterns):''}
      ${analysis.foodProfile&&!daily?'<h3>Food profile</h3>'+
        (!analysis.foodCards&&analysis.foodRevision===undefined?'<p class="foot">Earlier version based on keyword matches. Food names may be incorrect.</p>':'')+
        '<p>'+esc(analysis.foodProfile)+'</p>':''}
      ${briefView(report)}
      ${first?`<p class="foot">${esc(timing)}</p>`:''}
      ${targetReview}<p class="foot">Generated ${esc(timestampLabel(generatedAt))} by ${esc(report.provider??'OpenAI')} · ${esc(model)} · ${esc(effort)} thinking</p>
      </article>`
  }
  return `<article class="health-report">${header}
    ${loggedDays?localHighlights(report):'<p>No logged meals are included in this period.</p>'}
    ${comparisonView(report)}
    ${amounts}
    ${loggedDays?`<h3>Eating pattern</h3>
    <p>${daily?`Logged ${first===last?'at '+first:'between '+first+' and '+last}.`:
      `${perDay} ${perDay==='1'?'meal':'meals'} per logged day. ${timing}`}
      ${foodPattern?`Food groups in your log: ${esc(foodPattern)}.`:''}</p>`:''}
    ${targetReview}
    <p class="foot">${live?'Calculated from the current journal':`${report.localRules?'Latest input edit':'Generated'} ${esc(timestampLabel(generatedAt))} · Saved local version`}</p>
  </article>`
}

function reportVersions({report,stale,retargeted,localReport,liveLocal,reportConflicts},archive=false){
  if(!localReport)return (stale?staleNotice:'')+(retargeted?aiTargetNotice(archive):'')+reportContent(report)
  const latest=`<section class="report-version"><h3>Latest local statistics</h3>
    ${reportConflicts?'<p class="foot">Meals with unresolved edits are excluded. Resolve them to save a new local version.</p>':''}
    ${reportContent(localReport,liveLocal)}</section>`
  if(report.analysis)return `<div class="report-versions">
    <p class="report-stale">Meal records for this period or its comparison changed after the AI analysis was generated.</p>
    ${latest}<details class="report-version">${reportSummary('Saved AI analysis and data at generation')}${reportContent(report)}</details></div>`
  if(archive)return `<div class="report-versions">${stale?staleNotice:''}${retargeted?targetNotice:''}
    <section class="report-version"><h3>Earlier local version</h3>${reportContent(report)}</section>${latest}</div>`
  return latest
}

export function openReports({api,modal,selected}) {
  modal('Yummary archive',`<section id="health-summaries">
    <div class="report-filters">
      <label>Frequency<select name="kind">${Object.entries(reportLabels).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select></label>
      <label id="report-month" hidden>Archive month<select name="month"></select></label>
      <label id="report-date" hidden>Period starting<select name="from"></select></label>
      <label id="report-version" hidden>Version<select name="version"></select></label>
    </div>
    <div class="report-body" aria-live="polite" aria-busy="true"></div>
    <button type="button" class="link report-schedule" data-do="report-schedule">Yummary schedule</button>
    </section>`)
  const panel=document.querySelector('#health-summaries')
  const kind=panel.querySelector('[name=kind]')
  const from=panel.querySelector('[name=from]')
  const month=panel.querySelector('[name=month]')
  const version=panel.querySelector('[name=version]')
  const result=panel.querySelector('.report-body')
  let revision=0
  function options(select,items,selected){
    select.replaceChildren(...items.map(([value,label])=>new Option(label,value,false,String(value)===String(selected))))
  }
  async function load(filters={}){
    const request=++revision
    result.setAttribute('aria-busy','true')
    result.innerHTML='<p>Loading summary…</p>'
    try{
      const data=await api('health-reports?'+new URLSearchParams({kind:kind.value,...filters}))
      if(!panel.isConnected||request!==revision)return
      const {dates,months,month:selectedMonth,report,versions,canRefresh}=data
      const selected=data.from??report?.from
      const refresh=kind.value!=='half-year'&&canRefresh
      const button=refresh?`<button type="button" class="outline" id="revise-report">${(data.hasAI??!!report.analysis)?'Update with AI':'Generate with AI'}</button>`:''
      month.closest('label').hidden=months.length<2
      from.closest('label').hidden=!dates.length
      version.closest('label').hidden=versions.length<2
      options(month,months.map(value=>[value,new Date(value+'-01T12:00:00Z').toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})]),selectedMonth)
      options(from,dates.map(day=>[day,dateLabel(day)]),selected)
      options(version,versions.map((value,index)=>[index,(data.versionKinds?.[index]??(index===0?'Latest':'Archive'))+' · '+timestampLabel(value)]),filters.version??0)
      result.innerHTML=(data.outdatedFoods?foodNotice:'')+button+reportVersions(data,true)+'<p class="report-error" role="alert"></p>'
      const action=result.querySelector('#revise-report')
      if(action)action.onclick=async()=>{
        action.disabled=true
        try{
          await api('health-reports',{kind:kind.value,from:selected})
          if(panel.isConnected&&request===revision)await load({from:selected})
        }catch(e){
          if(panel.isConnected&&request===revision){
            action.disabled=false
            result.querySelector('.report-error').textContent=e.message
          }
        }
      }
    }catch(err){
      if(panel.isConnected&&request===revision)result.textContent=err.message
    }finally{
      if(request===revision)result.setAttribute('aria-busy','false')
    }
  }
  kind.onchange=()=>void load()
  month.onchange=()=>void load({month:month.value})
  from.onchange=()=>void load({from:from.value})
  version.onchange=()=>void load({from:from.value,version:version.value})
  if(selected)kind.value=selected.kind
  void load(selected?.report?{from:selected.report.from}:{})
}

function periodTitle({kind,from,to}){
  const year=from.slice(0,4)
  if(kind==='annual')return year
  if(kind==='quarterly')return 'Q'+Math.ceil(Number(from.slice(5,7))/3)+' · '+year
  if(kind==='monthly')return new Date(from).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})
  if(kind==='daily')return dateLabel(from)
  const fmt=date=>new Date(date).toLocaleString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
  return fmt(from)+(to.startsWith(year)?'':', '+year)+' – '+fmt(to)+', '+to.slice(0,4)
}

// Say when the current period appears, so an older or missing one is no surprise.
function upcoming(kind,report){
  const {from,to}=currentPeriod(kind,today())
  const name=previousLabels[kind]
  const skipped=report&&report.to<addDays(from,-1)?` ${name[0].toUpperCase()+name.slice(1)}s without logged meals are skipped.`:''
  return `This ${name}’s summary appears after ${dateLabel(to)}, if it has logged meals.${skipped}`
}

export function yummaryView(selection,showProfile=false,sourceKey){
  const {kind,report,older,newer,stale,profile,outdatedFoods}=selection
  const choice=(key,value,label,active)=>`<button type="button" class="${active?'active':''}" data-${key}="${value}" aria-pressed="${active}">${label}</button>`
  const periods=`<div class="seg report-periods" role="group" aria-label="Report period">
    ${reportKinds.map(k=>choice('report-kind',k,reportLabels[k],kind===k)).join('')}</div>`
  if(!report)return periods+`<section class="card">
    <h2>${icon('CalendarRange')}No ${reportLabels[kind].toLowerCase()} summary yet</h2>
    <p>${kind==='daily'?'After the scheduled time, open your journal to see completed periods with logged meals.':upcoming(kind)}</p>
    <a class="link review-reports" href="#daily">Go to Overview ${icon('ChevronRight',14)}</a></section>`
  const arrow=(date,label,iconName)=>`<button type="button" class="ib" aria-label="${label} report"
    data-report-date="${date||''}" ${date?'':'disabled'}>${icon(iconName)}</button>`
  const navigation=`<div class="report-picker">${arrow(older,'Previous','ChevronLeft')}
    <strong aria-live="polite">${periodTitle(report)}</strong>${arrow(newer,'Next','ChevronRight')}</div>`+
    (kind==='daily'||newer?'':'<p class="foot report-upcoming">'+upcoming(kind,report)+'</p>')
  if(kind==='daily')return periods+navigation+`<section class="card">
    <h2>${icon('CalendarRange')}${report.from===addDays(today(),-1)?'Yesterday':'Daily summary'}</h2>
    ${reportVersions(selection)}</section>`
  const views=`<div class="seg report-views" role="group" aria-label="Report view">
    ${choice('report-view','nutrition','Nutrition Summary',!showProfile)}
    ${choice('report-view','profile','Food Profile',showProfile)}
  </div>`
  if(!showProfile)return periods+navigation+views+`<section class="card"><h2>${icon('Yummary')}${reportLabels[kind]} overview</h2>
    ${outdatedFoods?foodNotice:''}${reportVersions(selection)}</section>`
  const note=stale?staleNotice+'<p>Edited weeks are excluded from food counts. Update them in Archive to restore their AI cards.</p>':''
  const {loggedDays,meals,foods}=profile
  const overview=!stale&&report.analysis?.overview
  const current=kind==='weekly'?report.analysis?.foodCards?.length:report.analysis?.foodRevision!==undefined
  return periods+navigation+views+`<section class="report-overview">
    <h2>${icon('Yummary')}${reportLabels[kind]} overview</h2>
    ${note}${outdatedFoods?foodNotice:''}${overview?'<p>'+esc(overview)+'</p>':''}
    <dl><div><dt>Days logged</dt><dd>${loggedDays}/${report.calendarDays}</dd></div>
    <div><dt>Entries</dt><dd>${meals}</dd></div>
    <div><dt>AI foods</dt><dd>${foods.length}</dd></div></dl>
    </section>`+profileView(profile,stale||outdatedFoods||!current?null:report.analysis,sourceKey)
}
