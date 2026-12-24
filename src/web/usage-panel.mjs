import {modelNames,geminiNames} from '../api.mjs'
import {esc,icon,today,num,monthDay} from './ui.mjs'

const models={...modelNames,...geminiNames}
const features={food:'Food logging',followUp:'Meal follow-ups',chat:'Chat',targets:'Target suggestions',test:'API test',
  daily:'Daily Yummary',weekly:'Weekly Yummary',monthly:'Monthly Yummary',quarterly:'Quarterly Yummary',annual:'Annual Yummary'}
const categories={feature:'Feature',model:'Model',provider:'Provider',effort:'Reasoning effort',day:'Day'}
const names={...features,...models,openai:'OpenAI',gemini:'Google Gemini',low:'Low',medium:'Medium',high:'High'}
const tokens={input:'Input',output:'Output',reasoning:'Reasoning',cached:'Cached input',write:'Cache writes',total:'Total'}
const label=key=>esc(Object.hasOwn(names,key)?names[key]:key)
const months=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'})
const valid=n=>Number.isFinite(n)&&n>=0
const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
const precise=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6})
const money=(n,detail=false)=>!valid(n)?'—':n>0&&n<.000001?'&lt;$0.000001':
  (detail||n<.01?precise:dollars).format(n)

function monthDate(month,shift=0,day=1){
  const [y,m]=month.split('-').map(Number)
  return new Date(Date.UTC(y,m-1+shift,day))
}
export function shiftUsageMonth(month,shift){
  return monthDate(month,shift).toISOString().slice(0,7)
}

// Each field can have different coverage. Only priced requests belong in the denominator.
export function usageStats(rows){
  const totals={},partial=new Set()
  let priced=0
  for(const k of ['cost',...Object.keys(tokens)]){
    const known=rows.filter(r=>valid(r[k]))
    if(k==='cost')priced=known.length
    if(known.length)totals[k]=known.reduce((s,r)=>s+r[k],0)
    if(known.length&&known.length<rows.length)partial.add(k)
  }
  return {...totals,count:rows.length,priced,partial,average:priced?totals.cost/priced:undefined}
}
function metric(stats,key){
  const n=stats[key]
  const value=key==='cost'?money(n,n<1):valid(n)?num(n):'—'
  return value+(stats.partial.has(key)?'*':'')
}
function tokenDetails(stats){
  return `<dl class="usage-grid">${Object.entries(tokens).map(([k,title])=>
    `<div><dt>${title}</dt><dd>${metric(stats,k)}</dd></div>`).join('')}</dl>`
}
const countText=n=>num(n)+' request'+(n===1?'':'s')
const bar=(n,max)=>`<div class="bar" aria-hidden="true"><i style="width:${max&&valid(n)?Math.min(100,100*n/max):0}%"></i></div>`
export function spendingView(rows,month,{limit},now=today()){
  const personal=usageStats(rows.filter(r=>!r.vip)),vip=usageStats(rows.filter(r=>r.vip))
  const current=month===now.slice(0,7)
  const estimate=personal.count?metric(personal,'cost'):money(0)
  const ratio=current&&limit>0&&personal.priced?personal.cost/limit:0
  const projection=current&&personal.priced===personal.count&&personal.count?
    personal.cost*monthDate(month,1,0).getUTCDate()/Number(now.slice(-2)):undefined
  return `<div class="usage-spend">
    <div class="usage-line"><span>Personal API cost</span><span>${countText(personal.count)}</span></div>
    <strong>${estimate}</strong>
    ${current&&limit>0?`<div class="usage-line"><span>Budget · ${money(limit)}</span>
      <b>${personal.count&&!personal.priced?'—':num(ratio*100)+'%'+(personal.partial.has('cost')?'*':'')}</b></div>
      ${bar(personal.cost,limit)}`:''}
    ${valid(projection)?`<div class="usage-line"><span>Projected this month</span><b>${money(projection)}</b></div>`:''}
    ${vip.count?`<div class="usage-line usage-vip"><span>VIP value · ${countText(vip.count)}</span><b>${metric(vip,'cost')}</b></div>`:''}
  </div>
  ${rows.length?'':'<p class="hint">No AI requests recorded this month.</p>'}
  <p class="hint">Estimated USD for this journal. Provider bills may differ. VIP usage is covered separately.</p>
  ${personal.priced+vip.priced<rows.length?'<p class="usage-note">Some costs are unavailable. These requests may still be billed.</p>':''}`
}

export function breakdownView(rows,key){
  const by=new Map()
  for(const row of rows){
    if(!by.has(row[key]))by.set(row[key],[])
    by.get(row[key]).push(row)
  }
  const groups=Array.from(by,([id,group])=>({id,stats:usageStats(group)}))
  groups.sort((a,b)=>key==='day'?a.id.localeCompare(b.id):(b.stats.cost??-1)-(a.stats.cost??-1))
  const largest=Math.max(0,...groups.map(group=>group.stats.cost||0))
  return groups.map(({id,stats})=>`<details data-usage-key="${esc(key+'-'+id)}"><summary>
    <span><b>${key==='day'?monthDay(id):label(id)}</b> <small>· ${countText(stats.count)}</small>
    ${valid(stats.cost)&&largest?bar(stats.cost,largest):''}</span>
    <b>${metric(stats,'cost')}</b>${icon('ChevronDown',15)}</summary>
    <p>Average per priced request · ${money(stats.average,true)} (${num(stats.priced)} of ${num(stats.count)} priced)</p>
    ${tokenDetails(stats)}</details>`).join('')
}

export function requestView(row){
  const stats=usageStats([row])
  const phase=row.phase==='reformat'?' · Reformat':row.phase==='retry'?' · Retry':''
  const when=new Date(row.at).toISOString()
  const rates=Object.keys(tokens).filter(k=>valid(row.rates?.[k]))
  return `<details data-usage-key="request-${esc(row.id)}">
    <summary><span><b>${label(row.feature)}${phase}</b> · ${esc(row.status)}
    <small>${monthDay(row.day)} · ${label(row.model)}</small></span>
    <b>${money(row.cost,true)}</b>${icon('ChevronDown',15)}</summary>
    <p>${esc(when.slice(0,10))} · ${esc(when.slice(11,19))} UTC<br>${label(row.provider)} · ${label(row.effort)} · ${row.automatic?'Automatic':'On demand'}</p>
    ${row.status==='pending'?'<p>Ongoing or interrupted. Final usage unavailable.</p>':!valid(row.input)&&!valid(row.output)?'<p>Usage unavailable</p>':''}
    ${tokenDetails(stats)}
    <p>${rates.length?'Rates per 1M tokens · '+rates.map(k=>tokens[k]+' '+money(row.rates[k],true)).join(' · '):'Rates unavailable'}</p>
  </details>`
}

export function budgetValue(text,alerts,action){
  const amount=text.trim()
  if(!Number.isFinite(Number(amount))||amount&&!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(amount))
    throw Error('Enter a positive USD amount with up to two decimal places, or 0 to turn off the budget.')
  return {limit:Number(amount),alerts,action}
}

function controls(){
  return `<div class="usage-calendar">
    <button type="button" class="ib" aria-label="Previous month">${icon('ChevronLeft')}</button>
    <strong role="status"></strong>
    <button type="button" class="ib" aria-label="Next month">${icon('ChevronRight')}</button>
  </div>
  <div data-spending></div>
  <p data-conflict role="alert" hidden>Conflicting budgets. Personal requests are paused. Review and save a new budget to resume.</p>
  <details class="usage-budget">
    <summary>Budget &amp; alerts${icon('ChevronDown',17)}</summary>
    <label>Monthly budget (USD)<input inputmode="decimal" placeholder="No budget" autocomplete="off"></label>
    <p class="hint">Leave blank or enter 0 to turn off the budget.</p>
    <fieldset><legend>Notify me at</legend>
      ${[50,80,100].map(n=>`<label class="trust"><input type="checkbox" value="${n}"> ${n}%</label>`).join('')}
    </fieldset>
    <label>At the budget limit<select>
      <option value="notify">Notify me only</option>
      <option value="automatic">Pause automatic AI</option>
      <option value="all">Pause all personal requests</option>
    </select></label>
    <p class="hint">Applies to personal requests in this journal. Pending requests, missing costs and sync delays can cause overspending.</p>
    <div class="usage-line"><button type="button" class="primary">Save budget</button><span role="status"></span></div>
    <p role="alert"></p>
  </details>
  <details class="usage-guide">
    <summary>How estimates work${icon('ChevronDown',17)}</summary>
    <p>Tracking starts with this version. Costs use each request’s recorded token counts and standard paid rates. Missing cache details use the regular input rate. Credits, free tiers and taxes are excluded.</p>
    <p>Monthly totals use each request’s local date. Projections use the daily average so far. Request times show UTC.</p>
    <p>The encrypted journal stores usage metadata for temporary chats too. Usage records exclude messages and photos.</p>
  </details>
  <div data-analysis>
    <div class="usage-scope">
      <button type="button">Personal</button><button type="button">VIP</button>
    </div>
    <div data-tokens></div>
    <p class="hint">Output includes reasoning. A dash means unavailable. An asterisk marks a partial total.</p>
    <div class="usage-line"><h3>Breakdown</h3><select aria-label="Group usage by">
      ${Object.entries(categories).map(([key,name])=>`<option value="${key}">By ${name.toLowerCase()}</option>`).join('')}
    </select></div>
    <div data-breakdown></div>
    <h3>Request history</h3>
    <div data-requests></div>
    <button type="button" class="link" data-more>Show older requests</button>
  </div>`
}

export function usagePanel(panel,{records,budget,saveBudget}){
  panel.innerHTML=controls()
  const find=selector=>panel.querySelector(selector)
  const [back,next]=panel.querySelectorAll('.usage-calendar button')
  const [personal,vip]=panel.querySelectorAll('.usage-scope button')
  const group=find('[data-analysis] select'),more=find('[data-more]')
  const amount=find('.usage-budget input'),action=find('.usage-budget select')
  const alerts=Array.from(panel.querySelectorAll('input[type=checkbox]'))
  const save=find('.usage-budget button'),status=find('.usage-budget [role=status]'),error=find('.usage-budget [role=alert]')
  const budgetFields=[amount,action,...alerts,save]
  let month=today().slice(0,7),scope=false,shown=10,previous,dirty=false
  function resetBudget(){
    previous=budget()
    amount.value=previous.limit||''
    for(const box of alerts)box.checked=previous.alerts.includes(+box.value)
    action.value=previous.action
    dirty=false
  }
  function refresh(){
    if(!panel.contains(back))return
    if(!dirty)resetBudget()
    find('[data-conflict]').hidden=!budget().conflict
    const all=records()
    const rows=all.filter(r=>r.day.slice(0,7)===month).sort((a,b)=>b.at.localeCompare(a.at))
    const hasVIP=rows.some(r=>r.vip),hasPersonal=rows.some(r=>!r.vip)
    if(!hasVIP||!hasPersonal)scope=hasVIP
    const active=rows.filter(r=>!!r.vip===scope)
    const focused=find('details[data-usage-key] > summary:focus')?.parentElement.dataset.usageKey
    const opened=new Set(Array.from(panel.querySelectorAll('details[open][data-usage-key]'),el=>el.dataset.usageKey))
    find('.usage-calendar strong').textContent=months.format(monthDate(month))
    back.disabled=!all.some(r=>r.day.slice(0,7)<month)
    next.disabled=month>=today().slice(0,7)&&!all.some(r=>r.day.slice(0,7)>month)
    find('[data-spending]').innerHTML=spendingView(rows,month,budget())
    find('[data-analysis]').hidden=!rows.length
    find('.usage-scope').hidden=!hasVIP||!hasPersonal
    personal.setAttribute('aria-pressed',String(!scope))
    vip.setAttribute('aria-pressed',String(scope))
    find('[data-tokens]').innerHTML=`<h3>${scope?'VIP':'Personal'} tokens</h3>`+tokenDetails(usageStats(active))
    find('[data-breakdown]').innerHTML=breakdownView(active,group.value)
    find('[data-requests]').innerHTML=active.slice(0,shown).map(requestView).join('')
    more.hidden=shown>=active.length
    for(const detail of panel.querySelectorAll('details[data-usage-key]')){
      detail.open=opened.has(detail.dataset.usageKey)
      if(focused===detail.dataset.usageKey)detail.querySelector('summary').focus({preventScroll:true})
    }
  }
  function changeMonth(offset){
    month=shiftUsageMonth(month,offset)
    shown=10
    refresh()
    if(back.disabled&&offset<0)next.focus()
    if(next.disabled&&offset>0)back.focus()
  }
  back.onclick=()=>changeMonth(-1)
  next.onclick=()=>changeMonth(1)
  personal.onclick=()=>{scope=false;shown=10;refresh()}
  vip.onclick=()=>{scope=true;shown=10;refresh()}
  group.onchange=refresh
  more.onclick=()=>{
    const first=shown
    shown+=10
    refresh()
    panel.querySelectorAll('[data-requests] summary')[first]?.focus()
  }
  find('.usage-budget').oninput=()=>{dirty=true;status.textContent=error.textContent=''}
  amount.onkeydown=event=>{
    if(event.key==='Enter'){event.preventDefault();save.click()}
  }
  save.onclick=async()=>{
    if(save.disabled)return
    status.textContent=error.textContent=''
    try{
      const value=budgetValue(amount.value,alerts.filter(box=>box.checked).map(box=>+box.value),action.value)
      for(const control of budgetFields)control.disabled=true
      status.textContent='Saving…'
      await saveBudget(value,previous)
      if(!panel.contains(save))return
      dirty=false
      refresh()
      status.textContent='Budget saved.'
      status.scrollIntoView({block:'nearest'})
    }catch(err){
      status.textContent=''
      error.textContent=err.message
      error.scrollIntoView({block:'nearest'})
    }finally{for(const control of budgetFields)control.disabled=false}
  }
  refresh()
  refresh.canLeave=()=>!save.disabled&&(!dirty||confirm('Discard unsaved budget changes?'))
  return refresh
}
