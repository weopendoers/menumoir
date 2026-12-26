import {addDays,icon,today} from './ui.mjs'

const presets=[[7,'7D'],[30,'30D'],[90,'90D'],[180,'6M'],[365,'1Y'],[0,'All']]
const format=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
const dates=(start,end)=>format.formatRange(new Date(start),new Date(end))
const first='0001-01-01'
const available=end=>(Date.parse(end)-Date.parse(first))/86400000+1

// The old 180 and 365 presets count calendar months. A custom 180D or
// 365D instead counts exactly that many local dates, including the end.
export function trendRange(value){
  if(presets.some(([n])=>String(n)===value))return Number(value)
  if(/^\d+D?$/.test(value)){
    const days=parseInt(value,10)
    // A custom window that matches a fixed preset selects that preset.
    if([7,30,90].includes(days))return days
    if(days>0&&days<=available(today()))return days+'D'
  }
  throw Error('Choose a valid number of days.')
}

export function windowStart(end,range){
  if(range!==180&&range!==365){
    const days=Number(String(range).replace(/D$/,''))
    if(!Number.isSafeInteger(days)||days<1||days>available(end))throw Error('Choose a shorter window.')
    return addDays(end,1-days)
  }
  const date=new Date(end),day=date.getUTCDate()
  const monthEnd=addDays(end,1).endsWith('-01')
  date.setUTCMonth(date.getUTCMonth()-(range===180?6:12)+1,0)
  date.setUTCDate((monthEnd?date.getUTCDate():Math.min(day,date.getUTCDate()))+1)
  return date.toISOString().slice(0,10)
}

export function shiftEnd(end,range,offset,latest=today()){
  if(!range)return end
  const earliest=range===180?'0001-06-30':range===365?'0001-12-31':addDays(first,parseInt(range,10)-1)
  const shifted=Date.parse(end)+offset*86400000
  return new Date(Math.max(Date.parse(earliest),Math.min(Date.parse(latest),shifted))).toISOString().slice(0,10)
}

export function trendHeading({start,end,days},range){
  const custom=!presets.some(([n])=>range===n)
  const label=days?dates(start,end):'No history yet'
  const arrow=(step,name,svg)=>`<button data-shift="${step}" aria-label="${name}" title="${name}"
    ${shiftEnd(end,range,step)===end?'disabled':''}>${icon(svg,18)}</button>`
  return `<div class="heading trend-heading">
    <div class="trend-title"><h1>Trends</h1>
      <button class="link" data-do="customize-trends" aria-haspopup="dialog">${icon('Settings2',16)}Customize</button>
      ${range&&end!==today()?'<button class="link" data-shift="today">Today</button>':''}
    </div>
    <div class="trend-dates" data-days="${days}">
      ${arrow(-1,'One day earlier','ChevronLeft')}
      <button data-window aria-haspopup="dialog" title="Change time window">${icon('CalendarDays',16)}${label}</button>
      ${arrow(1,'One day later','ChevronRight')}
    </div>
    <div class="seg" role="group" aria-label="Time window">
      ${presets.map(([n,text])=>`<button data-range="${n}" aria-pressed="${range===n}" class="${range===n?'active':''}">${text}</button>`).join('')}
      <button data-window aria-haspopup="dialog" aria-pressed="${custom}" class="${custom?'active':''}">${custom?days+'D':'Custom'}</button>
    </div>
  </div>`
}

export function editWindow(modal,dialog,end,days,apply){
  modal('Time window',`<form class="trend-form">
    <div class="pair">
      <label>Number of days<input type="number" name="days" required min="1" step="1" inputmode="numeric" value="${days}"></label>
      <label>Ending on<span class="native-field"><input type="date" name="end" required min="${first}" max="${today()}" value="${end}"></span></label>
    </div>
    <output aria-live="polite"></output>
    <div class="footer"><button class="primary" type="submit">${icon('Check')}Apply window</button></div>
  </form>`)
  const form=dialog.querySelector('form')
  const {days:count,end:date}=form.elements
  function preview(){
    count.max=available(date.value||today())
    const valid=count.validity.valid&&date.validity.valid
    form.querySelector('output').textContent=valid?dates(windowStart(date.value,count.valueAsNumber+'D'),date.value):
      'Choose a whole number of days and an end date no later than today.'
  }
  form.oninput=preview
  preview()
  count.focus()
  count.select()
  form.onsubmit=event=>{
    event.preventDefault()
    dialog.close()
    apply(date.value,trendRange(count.valueAsNumber+'D'))
  }
}

// Use pointer capture on the original button so a tap keeps its normal click.
// The chart stays still until release, with the proposed dates shown on the plot.
export function bindTrendDrag(plot,end,range,days,apply){
  const preview=plot.querySelector('output')
  let drag,blockClick=false
  function cancel(){
    drag=null
    preview.hidden=true
  }
  plot.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return cancel()
    blockClick=false
    if(e.pointerType==='touch'&&(e.clientX<24||e.clientX>innerWidth-24))return
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,width:plot.querySelector('.columns').clientWidth}
    const target=e.target.closest('button')||plot
    target.setPointerCapture(e.pointerId)
  }
  plot.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return
    const dx=e.clientX-drag.x,dy=Math.abs(e.clientY-drag.y)
    if(!blockClick){
      if(Math.max(Math.abs(dx),dy)<12)return
      blockClick=true
      if(Math.abs(dx)<dy*1.5)return cancel()
    }
    const distance=Math.abs(dx)<12?0:Math.sign(dx)*Math.max(1,Math.round(Math.abs(dx)*days/drag.width))
    const next=shiftEnd(end,range,-distance)
    if(next===drag.next)return
    drag.next=next
    preview.hidden=false
    preview.textContent=dates(windowStart(next,range),next)
  }
  plot.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return
    plot.onpointermove(e)
    const next=drag?.next
    cancel()
    if(next&&next!==end)apply(next)
  }
  plot.onpointercancel=plot.onlostpointercapture=cancel
  plot.onclick=e=>{
    if(blockClick&&e.detail)e.stopPropagation()
    blockClick=false
  }
}
