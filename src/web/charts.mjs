import {nutrients as N} from './nutrients.mjs'
import {icon,num,addDays,short,esc,total,completeNutrient,groupOptions,groupByDay,dayName} from './ui.mjs'

const ranges=[[7,'7D'],[30,'30D'],[90,'90D'],[180,'6M'],[365,'1Y'],[0,'All']]
const span=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000+1
const metricFor=key=>N[key]||{unit:'meals',name:'Meal count'}
const plural=(n,label)=>num(n)+' '+label+(n===1?'':'s')
const unitFor=(metric,value)=>metric.unit==='meals'&&value===1?'meal':metric.unit
const dateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
const monthFormat=new Intl.DateTimeFormat('en-US',{month:'short',year:'2-digit',timeZone:'UTC'})
const mean=days=>days.length?days.reduce((sum,d)=>sum+d.value,0)/days.length:null
const peak=days=>days.reduce((max,d)=>Math.max(max,d.value??0),0)

// Preserve month ends, otherwise exclude the same day N months ago (clamped).
function firstDay(end,range){
  if(range<=90)return addDays(end,1-range)
  const date=new Date(end),day=date.getUTCDate()
  const monthEnd=addDays(end,1).endsWith('-01')
  date.setUTCMonth(date.getUTCMonth()-(range===180?6:12)+1,0)
  date.setUTCDate((monthEnd?date.getUTCDate():Math.min(day,date.getUTCDate()))+1)
  return date.toISOString().slice(0,10)
}

function daysWithEntries(entries,key){
  return Object.entries(groupByDay(entries)).sort(([a],[b])=>a.localeCompare(b))
    .map(([date,rows])=>({date,rows,value:total(rows,key),complete:key==='count'||completeNutrient(rows,key)}))
}

// Only occupied dates are stored. Even a sparse history spanning centuries
// uses at most 36 month groups, each containing its original meal timestamps.
export function trendData(entries,end,range,key){
  const all=daysWithEntries(entries,key)
  if(range===0&&!all.length)return {days:0,recorded:[],known:[],items:[],unit:'day'}
  const start=range===0?all[0].date:firstDay(end,range)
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
    const filled=chunk.filter(d=>d.value!=null)
    items.push({from,to,chunk,value:mean(filled),filled:filled.length})
    if(to===end)break
    from=addDays(to,1)
  }
  return {start,end,days,recorded,known,items,unit}
}

export function periodDetail(entries,start,end,key){
  const metric=metricFor(key)
  const days=daysWithEntries(entries,key).filter(d=>d.date>=start&&d.date<=end)
  if(!days.length)return '<p>No meals logged for this period.</p>'
  return `<p>${metric.name} and meal times by local date. Totals include only recorded values.</p>`+
    days.map(({date,rows,value,complete})=>{
      const times=rows.map(row=>row.local.slice(11,16)).sort()
      return `<button class="entry" data-day="${date}">
        <span class="time">${short(date)}<small>${date.slice(0,4)}</small></span>
        <span class="detail"><b>${dayName(date)} · ${plural(times.length,'meal')}</b><small>${times.join(' · ')}</small></span>
        <span class="amount">${num(value)} <small>${unitFor(metric,value)}${value!=null&&!complete?' · Partial':''}</small></span>${icon('ChevronRight',16)}</button>`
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

export function charts(entries,end,range,key,goals={}){
  const data=trendData(entries,end,range,key)
  const {days,recorded,known,items,unit}=data
  const complete=known.filter(day=>day.complete).length
  const density=range>=180||(range===0&&days>90)
  const count=recorded.reduce((sum,i)=>sum+i.rows.length,0)
  const metric=metricFor(key)
  const average=mean(known),high=known.length?peak(known):null
  const guides=dailyGuides(key,goals[key]??metric.reference)
  const legend=guides.length?`<div class="daily-guide">
    <span>${goals[key]!=null?'Current target':'Daily reference'}</span>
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
    const full=num(value)
    const compact=value.toLocaleString('en-US',{maximumSignificantDigits:4,useGrouping:false})
    const label=full.length<=5?full:`<span>${full}</span><span>${compact}</span>`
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
      let caption=title+' · '+(value==null?'No data':num(value)+' '+unitFor(metric,value)+(single?'':' per day over '+plural(filled,'day')))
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
    return `<div class="plot" style="--days:${items.length||1}"><div class="scale">${ticks.map(t=>'<span>'+t+'</span>').join('')}</div>
      <div class="columns">${columns}${timing?'':lines}</div><div class="ticks">${labels}</div>
      ${!(timing?recorded:known).length?'<span class="noData">' + (timing?'No meals logged':'No data for this metric') + '</span>':''}</div>`
  }
  return `<div class="heading"><div><h1>Trends</h1><small>${days?dateFormat.formatRange(new Date(data.start),new Date(data.end)):'No history yet'}</small></div>
    <div class="seg">${ranges.map(([n,text])=>`<button data-range="${n}" class="${range===n?'active':''}">${text}</button>`).join('')}</div></div>
    <section class="card chart"><div class="caption"><h2>${icon('ChartColumn')}${key==='count'?'Meal count':'Daily intake'}</h2>
    <select id="metric" aria-label="Metric"><option value="count" ${key==='count'?'selected':''}>Meal count</option>${groupOptions(key)}</select></div>
    <div class="stats"><div>Daily average<b>${num(average)} <small>${unitFor(metric,average)}</small></b></div><div>Daily high<b>${num(high)} <small>${unitFor(metric,high)}</small></b></div><div>Days logged<b>${recorded.length} <small>/ ${num(days)}</small></b></div></div>
    <div class="chart-notes">
      ${key==='count'?'<p class="coverage">Average uses logged days.</p>':`<p class="coverage">Average uses ${plural(known.length,'day')} with values · ${complete} complete with no pending estimates. ${complete<known.length?'Striped bars include partial totals.':''}</p>`}
      ${legend}
    </div>
    ${graph()}<p>${unit==='day'?'':'Each bar shows the daily average for '+(unit.endsWith('s')?unit:'one '+unit)+'. '}Select a column for details.</p></section>
    <section class="card chart"><div class="caption"><h2>${icon('Clock3')}Meal timing</h2><span>${plural(recorded.length,'day')} · ${plural(count,'meal')}</span></div>
    <p>${density?'Darker marks indicate more meals in the same local hour within each period.':'Each dot marks a meal in local time.'}${count?' Average of '+plural(count/recorded.length,'meal')+' per logged day.':''}</p>
    ${graph(true)}</section>`
}
