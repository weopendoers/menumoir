import {profileView} from './profile-view.mjs'
import {reportKinds} from './reports.mjs'
import {comparisons,hasMealLabels} from './report-context.mjs'
import {esc,icon,monthDay,num,today,addDays} from './ui.mjs'
import {recordedAmount,dayCountLabel,loggedCoverage} from './nutrient-display.mjs'
import {nutrients} from './nutrients.mjs'

export const reportLabels={daily:'Daily',weekly:'Weekly',monthly:'Monthly',quarterly:'Quarterly','half-year':'Half-year',annual:'Yearly'}
const timestampLabel=value=>new Date(value).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})
export const quotaTiming=(value,unknown=false)=>[
  unknown?'OpenAI did not provide a reset time for every limit.':'',
  value?'Next check after '+timestampLabel(value)+'.':'',
].filter(Boolean).join(' ')
const jobLabels={queued:'Queued in this tab.',running:'Menumoir is preparing this summary.',blocked:'Waiting for OpenAI.',
  retrying:'Summary generation will retry.',paused:'Summary generation needs a manual retry.'}
const dateLabel=date=>monthDay(date)+', '+date.slice(0,4)
const summaryTitles={daily:'Yesterday',weekly:'Latest weekly summary',monthly:'Latest monthly summary',
  quarterly:'Latest quarterly summary','half-year':'Latest half-year summary',annual:'Latest annual summary'}
const foodNotice='<p class="report-stale">Weekly food cards changed. Update this report in Archive to refresh the AI interpretation.</p>'
const staleNotice='<p class="report-stale">Meal records used in this report or its comparison have changed.</p>'

export function summaryCards(summaries,day=today()){
  if(!summaries.length)return `<section class="card">
    <h2>${icon('Yummary')}No recent summaries</h2>
    <p>Each daily summary covers the previous day’s logged meals. Check back after the scheduled run.</p>
    <a class="link review-reports" href="${globalThis.location?.pathname||'/'}#daily">Go to Overview${icon('ChevronRight',16)}</a>
  </section>`
  return summaries.map(summary=>{
    const {report}=summary
    const heading=report.kind==='daily'&&report.from!==addDays(day,-1)?'Latest daily summary':summaryTitles[report.kind]
    return `<section class="card"><h2>${icon('CalendarRange')}${heading}</h2>${reportVersions(summary)}</section>`
  }).join('')
}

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
  const different=rows.filter(row=>recordedAmount(row.previousCompleteAverage,row.unit)!==recordedAmount(row.currentCompleteAverage,row.unit))
  const highlights=different.slice(0,2).map(row=>{
    const before=esc(recordedAmount(row.previousCompleteAverage,row.unit))
    const after=esc(recordedAmount(row.currentCompleteAverage,row.unit))
    return `<li><strong>${esc(row.nutrient)}</strong> · ${before} → ${after} ${esc(row.unit)}<small>Previous ${periodName} · ${dayCountLabel(row.previousCompleteDays)} complete. This ${periodName} · ${dayCountLabel(row.currentCompleteDays)} complete.</small></li>`
  }).join('')
  return `${highlights?`<h3>Change in daily averages</h3><ul>${highlights}</ul>`:''}
    <details class="comparison">
      ${reportSummary('Compare with previous '+periodName)}
      ${changes.length?'<h3>Changes</h3><ul>'+changes.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul>':''}
      ${rows.length?`<p class="foot">${period} · ${previous.loggedDays} of ${previous.calendarDays} days logged. This period · ${loggedDays} of ${calendarDays} days logged.</p>
      <p class="foot">For each nutrient, complete days have values for every logged meal and no pending estimates. The counts below each average show how many days qualify.</p>
      <table><thead><tr><th scope="col">Nutrient</th><th scope="col">Previous</th><th scope="col">Current</th><th scope="col">Change</th></tr></thead>
      <tbody>${rows.map(row=>`<tr>
        <th scope="row">${esc(row.nutrient)}<small>${esc(row.unit)}</small></th>
        <td>${esc(recordedAmount(row.previousCompleteAverage,row.unit))}<small>${row.previousCompleteDays} ${row.previousCompleteDays===1?'day':'days'}</small></td>
        <td>${esc(recordedAmount(row.currentCompleteAverage,row.unit))}<small>${row.currentCompleteDays} ${row.currentCompleteDays===1?'day':'days'}</small></td>
        <td>${row.delta>0?'+':row.delta<0?'−':''}${esc(recordedAmount(Math.abs(row.delta),row.unit))}</td>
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

function localHighlights({kind,findings=[],pendingMeals,goalTip,coverageGap,loggedDays,shortfalls=[],coverage=[]}){
  const daily=kind==='daily'
  // Keep local cards short even when the analysis has dozens of findings.
  const eligible=pendingMeals?findings.filter(f=>f.direction!=='low'):findings
  const highlights=[...eligible.filter(f=>f.direction==='high').slice(0,3),
    ...eligible.filter(f=>f.direction==='low').slice(0,2)]
  const priorityTip=eligible[0]?.tip
  const recurring=shortfalls.filter(flag=>flag&&Object.hasOwn(nutrients,flag.key)&&[flag.bound,flag.lowDays,flag.completeDays].every(Number.isFinite)).slice(0,2)
  const shortfallTip=recurring.length?`Check that meals and portions were logged on those days. Use labels to verify the recorded ${nutrients[recurring[0].key].name.toLowerCase()} amounts when available.`:''
  const tips=[...new Set([priorityTip,shortfallTip,goalTip,...eligible.map(flag=>flag.tip)].filter(Boolean))].slice(0,2)
  if(!tips.length)tips.push(coverageGap?'Open the logged meals and fill in missing amounts from portions or labels when available.':'Compare another period to see whether the recorded amounts repeat.')
  const flags=highlights.map(({key,value,bound,partial,comparison,days,meal,mealValue})=>{
    const {name,unit}=nutrients[key]
    const amount=Number.isFinite(mealValue)?' ('+esc(recordedAmount(mealValue,unit))+' '+unit+')':''
    return daily?`<li><strong>${name}</strong> ${esc(recordedAmount(value,unit))} ${unit}, ${esc(comparison)} (${num(bound)} ${unit}).${partial?' Partial total.':''}${meal?' Top logged source · '+esc(meal)+amount+'.':''}</li>`:
      `<li><strong>${name}</strong> ${esc(comparison)} on ${loggedDays===1?'the only logged day':days+' of '+loggedDays+' logged days'}.${partial?' Includes partial totals.':''}</li>`
  })
  for(const {key,bound,lowDays,completeDays,targetSource} of recurring){
    const {name,unit}=nutrients[key]
    flags.push(`<li><strong>${name}</strong> below the ${esc(targetSource)} of ${num(bound)} ${unit} on ${num(lowDays)} of ${dayCountLabel(completeDays)} with complete values.</li>`)
  }
  if(!flags.length){
    for(const {key,average,complete,known} of coverage.filter(row=>Number.isFinite(row.average)).slice(0,2)){
      const {name,unit}=nutrients[key]
      const basis=daily?(complete?'Complete logged total':'Partial total'):
        `Recorded average over ${dayCountLabel(known)} · ${num(complete)} complete${complete<known?' · includes partial totals':''}`
      flags.push(`<li><strong>${name}</strong> · ${esc(recordedAmount(average,unit))} ${unit}<small>${basis}</small></li>`)
    }
  }
  return `${flags.length?'<h3>Nutrients to review</h3><ul>'+flags.join('')+'</ul>':''}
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
      const amount=average==null?'Unknown':esc(recordedAmount(average,unit))+' '+unit
      return `<li>${name} · ${amount}${partial?(daily?' · Partial total':' · Includes partial totals'):''}
        <small>${loggedCoverage(loggedDays,known,complete)}</small></li>`
    }).join('')}</ul></details>`
}

export function reportContent(report,showOverview=true,live=false){
  if(!report)return '<p>No summary for this period yet. Summaries appear after the scheduled time when the period has logged meals.</p>'
  const {kind,from,to,loggedDays,calendarDays,meals,first,last,loggedFoods,coverageGap,generatedAt,targetSnapshot,analysis,model,effort,coverage,pendingMeals}=report
  const daily=kind==='daily'
  const period=from===to?dateLabel(from):monthDay(from)+' – '+dateLabel(to)
  const foodPattern=loggedFoods.map(([food,count])=>daily?food.toLowerCase():food.toLowerCase()+' on '+count+' '+(count===1?'day':'days')).join(', ')
  const perDay=num(loggedDays?meals/loggedDays:0)
  const timing=first===last?`Average logged meal time: ${first} local time.`:
    `Average first and last meals: ${first} and ${last} local time.`
  const targets=Object.entries(targetSnapshot??{}).map(([key,value])=>
    nutrients[key]?`<li>${nutrients[key].name} · ${Array.isArray(value)?value.map(num).join('–'):num(value)} ${nutrients[key].unit}</li>`:'').join('')
  const targetReview=targets?`<details>${reportSummary('Daily targets at generation')}<ul>${targets}</ul></details>`:''
  const coverageNote=[
    pendingMeals?`${num(pendingMeals)} ${pendingMeals===1?'meal still needs':'meals still need'} an estimate.`:'',
    loggedDays&&coverage?.length===0?'Nutrient amounts are unknown for the logged meals.':
      coverageGap?'Some nutrient values are missing. Check which meals and portions were logged before interpreting shortfalls.':'',
  ].filter(Boolean).join(' ')
  const header=`<p class="report-period">${period} · ${loggedDays} of ${calendarDays} days logged · ${num(meals)} ${meals===1?'meal':'meals'}</p>
    ${coverageNote?'<p class="report-coverage">'+coverageNote+'</p>':''}`
  const amounts=nutrientAmounts(coverage,daily,loggedDays,targetSnapshot)
  if(analysis){
    const list=items=>'<ul>'+items.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul>'
    return `<article class="health-report">${header}
      ${hasMealLabels(analysis)?'<p class="report-stale">This report names a meal type that the summary data cannot confirm. The count reflects journal entries only.</p>':''}
      ${showOverview?'<h3>Overview</h3><p>'+esc(analysis.overview)+'</p>':''}
      ${comparisonView(report)}
      ${analysis.nextSteps.length?'<h3>Suggestions</h3>'+list(analysis.nextSteps):''}
      <h3>Risk analysis</h3>
      ${analysis.riskAnalysis?.length?list(analysis.riskAnalysis):'<p>This version did not include a risk assessment. You can request an update in Archive.</p>'}
      ${daily&&loggedDays?`<details>${reportSummary('Local nutrient review')}${localHighlights(report)}</details>`:''}
      ${amounts}
      ${analysis.patterns.length?'<h3>Patterns</h3>'+list(analysis.patterns):''}
      ${showOverview&&analysis.foodProfile&&!daily?'<h3>Food profile</h3>'+
        (!analysis.foodCards&&analysis.foodRevision===undefined?'<p class="foot">Earlier version based on keyword matches. Food names may be incorrect.</p>':'')+
        '<p>'+esc(analysis.foodProfile)+'</p>':''}
      ${briefView(report)}
      ${first?`<p class="foot">${esc(timing)}</p>`:''}
      ${targetReview}<p class="foot">Generated ${esc(timestampLabel(generatedAt))} by ${esc(report.provider??'OpenAI')} · ${esc(model)} · ${esc(effort)} reasoning</p>
      </article>`
  }
  return `<article class="health-report">${header}
    ${loggedDays?localHighlights(report):'<p>No logged meals are included in this period.</p>'}
    ${comparisonView(report)}
    ${amounts}
    ${loggedDays?`<h3>Eating pattern</h3>
    <p>${daily?`Logged ${first===last?'at '+first:'between '+first+' and '+last}.`:
      `${perDay} ${perDay==='1'?'meal':'meals'} per logged day. ${timing}`}
      ${foodPattern?`Food descriptions mentioned ${esc(foodPattern)}.`:''}</p>`:''}
    ${targetReview}
    <p class="foot">${live?'Calculated from the current journal':`${report.localRules?'Latest input edit':'Generated'} ${esc(timestampLabel(generatedAt))} · Saved local version`}</p>
  </article>`
}

function reportVersions({report,stale,localReport,liveLocal,reportConflicts},archive=false,showOverview=true){
  if(!localReport)return (stale?staleNotice:'')+reportContent(report,showOverview)
  const latest=`<section class="report-version"><h3>Latest local statistics</h3>
    ${reportConflicts?'<p class="foot">Meals with unresolved edits are excluded. Resolve them to save a new local version.</p>':''}
    ${reportContent(localReport,showOverview,liveLocal)}</section>`
  if(report.analysis)return `<div class="report-versions">
    <p class="report-stale">Meal records for this period or its comparison changed after the AI analysis was generated.</p>
    ${latest}<details class="report-version">${reportSummary('Saved AI analysis and data at generation')}${reportContent(report)}</details></div>`
  if(archive)return `<div class="report-versions">${staleNotice}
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
    <p class="foot report-run-status"></p>
    <div class="report-body" aria-live="polite" aria-busy="true"></div>
    <button type="button" class="link report-schedule" data-do="report-schedule">Yummary schedule</button>
    </section>`)
  const panel=document.querySelector('#health-summaries')
  const kind=panel.querySelector('[name=kind]')
  const from=panel.querySelector('[name=from]')
  const month=panel.querySelector('[name=month]')
  const version=panel.querySelector('[name=version]')
  const result=panel.querySelector('.report-body')
  const runStatus=panel.querySelector('.report-run-status')
  let revision=0,poll,lastMarkup
  function options(select,items,selected){
    select.replaceChildren(...items.map(([value,label])=>new Option(label,value,false,String(value)===String(selected))))
  }
  async function load(filters={},silent=false){
    clearTimeout(poll)
    const request=++revision
    if(!silent){
      result.setAttribute('aria-busy','true')
      result.innerHTML='<p>Loading summary…</p>'
      lastMarkup=null
    }
    try{
      const data=await api('health-reports?'+new URLSearchParams({kind:kind.value,...filters}))
      if(!panel.isConnected||request!==revision)return
      const {dates,months,month:selectedMonth,report,versions,canRefresh,job,pendingCount=0,lastHealthReportAt}=data
      const selected=data.from??report?.from
      const last=lastHealthReportAt?'Last AI summary '+timestampLabel(lastHealthReportAt)+'.':''
      runStatus.textContent=[last,pendingCount?pendingCount+' '+(pendingCount===1?'summary':'summaries')+' pending.':''].filter(Boolean).join(' ')
      const queue=job?`<div class="report-queue-status"><strong>${esc(jobLabels[job.state])}</strong>
        <p>${esc([job.message,quotaTiming(job.nextAt,job.resetUnknown)].filter(Boolean).join(' '))}</p>
        ${kind.value!=='half-year'&&job.canRetry?'<button type="button" class="outline" id="retry-report">Retry summary</button>':''}</div>`:''
      const refresh=!job&&kind.value!=='half-year'&&canRefresh
      const button=refresh?`<button type="button" class="outline" id="revise-report">${(data.hasAI??!!report.analysis)?'Update with AI':'Generate with AI'}</button>`:''
      const body=queue+(data.outdatedFoods?foodNotice:'')+
        button+(!report&&job?'':reportVersions(data,true))+'<p class="report-error" role="alert"></p>'
      const markup=JSON.stringify([dates,months,selectedMonth,selected,versions,filters.version,body])
      if(markup!==lastMarkup){
        lastMarkup=markup
        month.closest('label').hidden=months.length<2
        from.closest('label').hidden=!dates.length
        version.closest('label').hidden=versions.length<2
        options(month,months.map(value=>[value,new Date(value+'-01T12:00:00Z').toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})]),selectedMonth)
        options(from,dates.map(day=>[day,dateLabel(day)]),selected)
        options(version,versions.map((value,index)=>[index,(data.versionKinds?.[index]??(index===0?'Latest':'Archive'))+' · '+timestampLabel(value)]),filters.version??0)
        result.innerHTML=body
        const action=result.querySelector('#revise-report,#retry-report')
        if(action)action.onclick=async()=>{
          clearTimeout(poll)
          action.disabled=true
          try{
            await api('health-reports',{kind:kind.value,from:selected,retry:action.id==='retry-report'})
            if(panel.isConnected&&request===revision)await load({from:selected})
          }catch(e){
            if(panel.isConnected&&request===revision){
              action.disabled=false
              result.querySelector('.report-error').textContent=e.message
            }
          }
        }
      }
      const selectedFilters=selected?{from:selected,version:filters.version??0}:filters
      if(job||pendingCount)poll=setTimeout(()=>{if(panel.isConnected)void load(selectedFilters,true)},10000)
    }catch(err){
      if(!panel.isConnected||request!==revision)return
      if(silent)poll=setTimeout(()=>{if(panel.isConnected)void load(filters,true)},15000)
      else result.textContent=err.message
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

export function yummaryView(selection,showProfile=false,sourceKey){
  const {kind,report,older,newer,stale,profile,outdatedFoods}=selection
  const choice=(key,value,label,active)=>`<button type="button" class="${active?'active':''}" data-${key}="${value}" aria-pressed="${active}">${label}</button>`
  const periods=`<div class="seg report-periods" role="group" aria-label="Report period">
    ${reportKinds.map(k=>choice('report-kind',k,reportLabels[k],kind===k)).join('')}</div>`
  if(!report)return periods+`<section class="card">
    <h2>${icon('CalendarRange')}No ${reportLabels[kind].toLowerCase()} summary yet</h2>
    <p>After the scheduled time, open your journal to see completed periods with logged meals.</p>
    <a class="link review-reports" href="#daily">Go to Overview ${icon('ChevronRight',14)}</a></section>`
  const arrow=(date,label,iconName)=>`<button type="button" class="ib" aria-label="${label} report"
    data-report-date="${date||''}" ${date?'':'disabled'}>${icon(iconName)}</button>`
  const navigation=`<div class="report-picker">${arrow(older,'Previous','ChevronLeft')}
    <strong aria-live="polite">${periodTitle(report)}</strong>${arrow(newer,'Next','ChevronRight')}</div>`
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
