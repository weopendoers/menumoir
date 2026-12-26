import {nutrients as N} from './nutrients.mjs'
import {icon,num,addDays,short,monthDay,esc,total,completeNutrient,groupOptions,groupByDay,dayName,today} from './ui.mjs'
import {recordedAmount,dayCountLabel,loggedCoverage} from './nutrient-display.mjs'
import {trendHeading,windowStart} from './trend-window.mjs'

const span=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000+1
const metricFor=key=>N[key]||{unit:'meals',name:'Meal count'}
const plural=(n,label)=>num(n)+' '+label+(n===1?'':'s')
const unitFor=(metric,value)=>metric.unit==='meals'&&value===1?'meal':metric.unit
const monthFormat=new Intl.DateTimeFormat('en-US',{month:'short',year:'2-digit',timeZone:'UTC'})
const mean=days=>days.length?days.reduce((sum,d)=>sum+d.value,0)/days.length:null
const peak=days=>days.reduce((max,d)=>Math.max(max,d.value??0),0)

function measure(date,rows,key){
  return {date,rows,value:total(rows,key),complete:key==='count'||completeNutrient(rows,key)}
}
function daysWithEntries(entries,key){
  return Object.entries(groupByDay(entries)).sort(([a],[b])=>a.localeCompare(b))
    .map(([date,rows])=>measure(date,rows,key))
}

function bucket(from,to,chunk){
  const filled=chunk.filter(d=>d.value!=null)
  return {from,to,chunk,value:mean(filled),filled:filled.length}
}

// All charts share date boundaries and meal rows. Only their totals differ.
function forMetric(data,key){
  const items=data.items.map(({from,to,chunk})=>bucket(from,to,chunk.map(d=>measure(d.date,d.rows,key))))
  const recorded=items.flatMap(item=>item.chunk)
  return {...data,items,recorded,known:recorded.filter(d=>d.value!=null)}
}

// Only occupied dates are stored. Even a sparse history spanning centuries
// uses at most 36 month groups, each containing its original meal timestamps.
export function trendData(entries,end,range,key){
  const all=daysWithEntries(entries,key)
  if(range===0&&!all.length)return {days:0,recorded:[],known:[],items:[],unit:'day'}
  const start=range===0?all[0].date:windowStart(end,range)
  if(range===0)end=all.at(-1).date
  const days=span(start,end)
  const recorded=all.filter(d=>d.date>=start&&d.date<=end)
  const known=recorded.filter(d=>d.value!=null)
  const monthIndex=date=>Number(date.slice(0,4))*12+Number(date.slice(5,7))
  const months=monthIndex(end)-monthIndex(start)+1
  const width=Math.ceil(months/36)
  const unit=days<=90?'day':days<=210?'week':width===1?'month':width+' months'
  const items=[]
  let cursor=0,from=start
  while(from<=end){
    let to
    if(unit==='day')to=from
    else if(unit==='week')to=span(from,end)<=7?end:addDays(from,6)
    else {
      const date=new Date(from)
      date.setUTCMonth(date.getUTCMonth()+width,0)
      to=date>=new Date(end)?end:date.toISOString().slice(0,10)
    }
    const chunk=[]
    while(cursor<recorded.length&&recorded[cursor].date<=to)chunk.push(recorded[cursor++])
    items.push(bucket(from,to,chunk))
    if(to===end)break
    from=addDays(to,1)
  }
  return {start,end,days,recorded,known,items,unit}
}

export function periodDetail(entries,start,end,key){
  const metric=metricFor(key)
  const days=daysWithEntries(entries,key).filter(d=>d.date>=start&&d.date<=end)
  if(!days.length)return '<p>No meals logged for this period.</p>'
  const basis=key==='count'?'':' Partial totals can increase when estimates or missing values are added.'
  return `<p>${metric.name} and meal times by local date.${basis}</p>`+
    days.map(({date,rows,value,complete})=>{
      const times=rows.map(row=>row.local.slice(11,16)).sort()
      return `<button class="entry" data-day="${date}">
        <span class="time">${short(date)}<small>${date.slice(0,4)}</small></span>
        <span class="detail"><b>${dayName(date)} · ${plural(times.length,'meal')}</b><small>${times.join(' · ')}</small></span>
        <span class="amount">${esc(recordedAmount(value,metric.unit))}${value==null?'':' <small>'+unitFor(metric,value)+(complete?'':' · Partial')+'</small>'}</span>${icon('ChevronRight',16)}</button>`
    }).join('')
}

// Energy and other two-sided or flexible amounts have no minimum or maximum.
function dailyGuides(key,value){
  if(value==null||!Object.hasOwn(N,key))return []
  const {limit,kind,group}=N[key]
  const lower=amount=>({amount,tone:'minimum',label:'At least'})
  const upper=amount=>({amount,tone:'maximum',label:'At most'})
  if(Array.isArray(value))return [lower(value[0]),upper(value[1])]
  if(limit)return [upper(value)]
  if(kind==='minimize')return [{amount:value,tone:'maximum',label:'Aim near'}]
  if(key==='protein'||key==='fiber'||group==='Minerals'||group==='Vitamins and choline')return [lower(value)]
  return [{amount:value,tone:'neutral',label:kind==='flexible'?'Flexible':'Aim for'}]
}

const guideNumber=value=>value.toLocaleString('en-US',{maximumSignificantDigits:15})

export function charts(entries,end,range,metric,goals={},trends={layout:['kcal'],conflicts:[]}){
  const {layout,conflicts,incompatible}=trends
  const quick=metric==='count'||Object.hasOwn(N,metric)
  const keys=quick?[metric,...(layout.length>1?layout.filter(k=>k!==metric):[])]:layout
  const data=trendData(entries,end,range,keys[0])
  const multi=keys.length>1
  const {unit}=data
  const hint=unit==='day'?'':'Each bar shows the daily average for '+(unit.endsWith('s')?unit:'one '+unit)+'. '
  // A meal logged in a time zone ahead of this device can already belong to tomorrow.
  const later=range&&end===today()?entries.filter(entry=>entry.local.slice(0,10)>end).length:0
  const message=incompatible?'Update Menumoir to edit your Trends layout.':
    conflicts.length?'Different charts were saved on your devices. Open Customize to choose a layout.':''
  return `${trendHeading(data,range)}
    ${message?`<p class="trend-warning" role="status">${message}</p>`:''}
    ${later?`<p>${plural(later,'meal')} dated after today ${later===1?'is':'are'} not shown. Choose All to include ${later===1?'it':'them'}.</p>`:''}
    <p class="trend-hint">${hint}${range?'Swipe or drag a chart to shift dates. ':''}Select a column for details.</p>
    <div class="trend-charts${multi?' multiple':''}">
      ${keys.map((key,i)=>chartCards(i?forMetric(data,key):data,range,key,goals,multi,i===keys.length-1)).join('')}
    </div>`
}

function nutrientReading(recorded,known,complete,metric){
  if(!recorded.length)return '<p class="coverage">Log a meal to see recorded amounts in this window.</p>'
  const partial=known.length-complete.length
  const coverage=`<p class="coverage">Average uses ${dayCountLabel(known.length)} with values. Logged days · ${loggedCoverage(recorded.length,known.length,complete.length)}. A day counts as complete when every logged meal has a value for this nutrient and no estimate is pending.${partial?' Striped bars include partial totals.':''}</p>`
  const latest=complete.at(-1)
  const prior=complete.at(-2)
  let change=''
  if(prior){
    const before=esc(recordedAmount(prior.value,metric.unit)),after=esc(recordedAmount(latest.value,metric.unit))
    const date=prior.date.slice(0,4)===latest.date.slice(0,4)?short:value=>value
    change=before===after?`Latest complete days · ${after} ${metric.unit} on both ${date(prior.date)} and ${date(latest.date)}.`:
      `Latest complete days · ${before} ${metric.unit} on ${date(prior.date)} → ${after} ${metric.unit} on ${date(latest.date)}.`
  }
  const gap=recorded.findLast(day=>!day.complete)
  const review=gap||latest
  const action=review?reviewDayLink(review.date,metric.name,!!gap):''
  return `<div class="nutrient-reading">${change?'<p class="nutrient-change">'+change+'</p>':''}${coverage}${action}</div>`
}

function reviewDayLink(date,nutrient,incomplete){
  const label=incomplete?'Review incomplete entries':'See logged meals'
  const day=monthDay(date)+', '+date.slice(0,4)
  return `<button type="button" class="link" data-day="${date}" aria-label="${label} on ${day} for ${nutrient}">${label} on ${day}${icon('ChevronRight',14)}</button>`
}

function chartCards(data,range,key,goals,multi,last){
  const {days,recorded,known,items}=data
  const complete=known.filter(day=>day.complete)
  const density=days>90
  const count=recorded.reduce((sum,i)=>sum+i.rows.length,0)
  const metric=metricFor(key)
  const average=mean(known),high=known.length?peak(known):null
  const guides=dailyGuides(key,goals[key]??metric.reference)
  const legend=guides.length?`<div class="daily-guide">
    <span>${goals[key]!=null?'Your target':'Reference'}</span>
    ${guides.map(({amount,tone,label})=>`<strong class="${tone}">${label} ${guideNumber(amount)} ${metric.unit}</strong>`).join('')}
  </div>`:''
  const top=Math.max(peak(items),...guides.map(g=>g.amount))
  const step=Math.pow(10,Math.floor(Math.log10(top||1)))
  const rounded=Math.ceil(top/step||1)*step
  const max=Number.isFinite(rounded)&&rounded>0?rounded:top
  const lines=guides.map(({amount,tone})=>
    `<i class="guide-line ${tone}" aria-hidden="true" style="bottom:${amount/max*100}%"></i>`).join('')
  // Reserve a label height plus padding above nearby lines in the 180px plot.
  function barLabel(value){
    if(days>7)return ''
    let bottom=value/max
    for(const {amount} of guides){
      const line=amount/max
      if(line>bottom&&(line-bottom)*180<24)bottom=line
    }
    const full=recordedAmount(value,metric.unit)
    const compact=(metric.unit==='kcal'?Math.round(value):value).toLocaleString('en-US',{maximumSignificantDigits:4,useGrouping:false})
    const label=full.length<=5?esc(full):`<span>${esc(full)}</span><span>${compact}</span>`
    return `<b style="bottom:${bottom*100}%">${label}</b>`
  }
  const labels=items.map(({from},i)=>{
    const text=days<=7?dayName(from)+'<br>'+short(from):days<=210?short(from):
      days>3650?from.slice(0,4):monthFormat.format(new Date(from)).replace(' ', ' ’')
    return `<span${days<=7?' style="justify-self:center"':''}>${days<=7||i%Math.ceil(items.length/6)===0?text:''}</span>`
  }).join('')
  const graph=(timing=false)=>{
    const ticks=timing?['00:00','06:00','12:00','18:00','24:00']:[max,max*.75,max*.5,max*.25,0].map(max<1?guideNumber:num)
    const columns=items.map(({from,to,chunk,value,filled})=>{
      const single=from===to
      const target=single?`data-day="${from}"`:`data-period="${from},${to}"`
      const title=single?from:from+' – '+to
      const rows=timing?chunk.flatMap(d=>d.rows):[]
      const partial=chunk.some(day=>day.value!=null&&!day.complete)
      const missing=chunk.length?'Unknown · no recorded '+metric.name.toLowerCase():'No data · no meals logged'
      let caption=title+' · '+(value==null?missing:recordedAmount(value,metric.unit)+' '+unitFor(metric,value)+(single?'':' per day over '+plural(filled,'day')))
      if(partial)caption+=' · includes partial totals'
      if(timing)caption=title+' · '+(!rows.length?'No meals logged':single&&!density?rows.map(e=>e.local.slice(11,16)+' '+e.name).join(', '):plural(chunk.length,'day')+' · '+plural(rows.length,'meal'))
      let marks=''
      if(timing&&density){
        const bins=Array(24).fill(0)
        for(const entry of rows)bins[Number(entry.local.slice(11,13))]++
        const largest=Math.max(...bins)
        marks=bins.map((count,hour)=>count?`<i class="dot-density" style="top:${(hour+.5)*100/24}%;opacity:${.16+.84*count/largest}" title="${String(hour).padStart(2,'0')}:00 · ${plural(count,'meal')}"></i>`:'').join('')
      }else if(timing){
        marks=rows.map(e=>{
          const mins=+e.local.slice(11,13)*60+Number(e.local.slice(14,16))
          const x=single?50:100*(span(from,e.local.slice(0,10))-.5)/span(from,to)
          return `<i class="dot" style="top:${mins/14.4}%;left:${x}%;transform:translate(-50%,-50%)" title="${esc(e.local.replace('T',' ').slice(0,16)+' '+e.name)}"></i>`
        }).join('')
      }else if(value!=null){
        marks=`<i class="column${partial?' partial':''}" style="height:${value/max*100}%"></i>${barLabel(value)}`
      }
      return `<button ${target} title="${esc(caption)}" aria-label="${esc(caption)}">${marks}</button>`
    }).join('')
    return `<div class="plot${range?' pannable':''}" style="--days:${items.length||1}"><div class="scale">${ticks.map(t=>'<span>'+t+'</span>').join('')}</div>
      <div class="columns">${columns}${timing?'':lines}</div><div class="ticks">${labels}</div>
      ${range?'<output class="trend-preview" hidden></output>':''}
      ${!(timing?recorded:known).length?'<span class="noData">' + (timing?'No meals logged':'No data for this metric') + '</span>':''}</div>`
  }
  const picker=multi?'':`<select id="metric" aria-label="Metric"><option value="count" ${key==='count'?'selected':''}>Meal count</option>${groupOptions(key)}</select>`
  const title=multi||key==='count'?metric.name:'Daily intake'
  const partial=complete.length<known.length
  const highComplete=complete.some(day=>day.value===high)
  const stat=(label,value,note)=>`<div>${label}<b>${esc(recordedAmount(value,metric.unit))} ${value==null?'':'<small>'+unitFor(metric,value)+'</small>'}</b>${note?'<small>'+note+'</small>':''}</div>`
  const card=`<section class="card chart" aria-label="${metric.name}" data-chart="${key}">
    <div class="caption"><h2>${icon('ChartColumn')}${title}</h2>${picker}${multi?legend:''}</div>
    <div class="stats">${stat('Daily average',average,partial?'Includes partial totals':'')}${stat('Daily high',high,partial?(highComplete?'Complete logged total':'Partial total'):'')}<div>Days logged<b>${recorded.length} <small>/ ${num(days)}</small></b></div></div>
    <div class="chart-notes">
      ${key==='count'?'<p class="coverage">Average uses logged days.</p>':nutrientReading(recorded,known,complete,metric)}
      ${multi?'':legend}
    </div>
    ${graph()}</section>`
  if(!last)return card
  return card+`<section class="card chart timing" data-chart="${multi?'count':key}"><div class="caption"><h2>${icon('Clock3')}Meal timing</h2><span>${plural(recorded.length,'day')} · ${plural(count,'meal')}</span></div>
    <p>${density?'Darker marks indicate more meals in the same local hour within each period.':'Each dot marks a meal in local time.'}${count?' Average of '+plural(count/recorded.length,'meal')+' per logged day.':''}</p>
    ${graph(true)}</section>`
}
