import {defaultLayout,defaultTrends} from '../overview.mjs'
import {nutrients as N} from './nutrients.mjs'
import {bar,groupOptions,icon} from './ui.mjs'
import {nutrientProgress} from './nutrient-progress.mjs'

const icons={kcal:'Flame',protein:'Drumstick',carbs:'Wheat',fat:'Droplet',water:'Droplet',caffeine:'Coffee'}
// One color for every amount. Only a limit that was passed looks different.
function progressBar(progress,color='var(--metric-1)'){
  return progress.percent==null?'':bar(progress.percent,progress.over?'var(--high)':color,progress.partial)
}

function progressDetails({difference,coverage,over}){
  return (difference?'<small class="progress-difference'+(over?' over-limit">'+icon('CircleAlert',14):'">')+difference+'</small>':'')+
    (coverage?'<small class="progress-coverage">'+coverage+'</small>':'')
}

export function highlights(rows,goals,{primary,secondary}){
  function metric(k,main,color){
    const n=N[k],progress=nutrientProgress(rows,k,goals)
    const {caption,amount,percent}=progress
    const label=`<button type="button" class="nutrient-name${main?' label':''}" data-explain="${k}" aria-haspopup="dialog">
      <span style="color:${color}">${icon(icons[k]||'Leaf',main?21:17)}</span>${n.name}</button>`
    if(main)return `<div class="energy">${label}
      <div class="big${amount.length>6?' compact':''}">${amount} <span>${n.unit}</span></div>
      ${progressBar(progress)}<button data-do="goals" class="ref">${caption||'Set daily target'} ${icon('Settings2',14)}
      ${percent==null||percent>100?'':'<b>'+Math.round(percent)+'%'+(progress.partial?' recorded':'')+'</b>'}</button>${progressDetails(progress)}</div>`
    return `<div class="secondary-progress"><div class="macro${n.name.length>12||amount.length>6||n.kind?' long-metric':''}">${label}
      <span class="metric-amount"><strong>${amount}</strong> ${n.unit}</span></div>
      ${progressBar(progress)}${caption?'<small class="target-caption">'+caption+'</small>':''}${progressDetails(progress)}</div>`
  }
  return `<section class="hero">
    <button class="link customize" data-do="customize" aria-haspopup="dialog">${icon('Settings2',16)}Customize</button>
    ${metric(primary,true,'var(--metric-1)')}
    <div class="macros">${secondary.map((k,i)=>metric(k,false,`var(--metric-${i+2})`)).join('')}</div>
    <img src="/harvest.svg" alt="" class="dish"></section>`
}

export function nutrientList(rows,keys,scope,goals){
  return `<div class="nutrient-list">${keys.map(k=>{
    const n=N[k],progress=nutrientProgress(rows,k,goals)
    const id=`${scope}-explanation-${k}`
    return `<button type="button" class="nutrient-progress" data-explain="${k}" aria-expanded="false" aria-controls="${id}">
      <span class="nutrient-row-name">${icon('ChevronDown',14)}<span>${n.name}</span></span>
      <span class="progress-value">${progress.amount} <small>${n.unit}</small></span>
      ${progressBar(progress,'var(--column)')}
      <span class="progress-summary">${progress.caption?'<small class="target-caption">'+progress.caption+'</small>':''}${progressDetails(progress)}</span>
    </button><div hidden id="${id}" class="nutrient-explanation" data-nutrient="${k}"></div>`
  }).join('')}</div>`
}

export const ordered=layout=>[layout.primary,...layout.secondary,...layout.additional]
export function selectMetric(keys,index,key){
  const next=keys.slice(),existing=keys.indexOf(key)
  if(existing>=0)next[existing]=keys[index]
  next[index]=key
  return next
}

export function customize({overview,trends,sample,modal,dialog,api,refresh,toast,track}){
  const current=trends||overview,section=trends?'Trends':'Overview'
  const keysOf=layout=>trends?[...layout]:ordered(layout)
  const name=k=>k==='count'?'Meal count':N[k].name
  const first=trends?0:4
  let keys=keysOf(current.layout)
  const conflict=current.conflicts.length>0
  const names=layout=>trends?layout.map(name).join(', '):[N[layout.primary].name,layout.secondary.map(name).join(', '),
    layout.additional.map(name).join(', ')].filter(Boolean).join(' / ')
  const help=trends?'Add a chart for each metric and use the arrows to reorder them. Meal timing stays at the end. '+
    (sample?'Changes last until you reload.':'Your selection syncs with your journal when you use Google Drive.'):
    'Choose what to show. Selecting an item already on the list swaps its position. Your targets stay the same.'
  modal('Customize '+section,`<form class="layout-editor">
    ${conflict?`<p>Different layouts were saved. Choose one to edit and save across devices.</p>
      ${current.conflicts.map((layout,i)=>`<button type="button" class="outline" data-choice="${i}">${names(layout)}</button>`).join('')}`:''}
    <p>${help}</p>
    <div class="layout-slots"></div>
    <div class="footer"><button type="button" class="link" data-reset>Restore defaults</button>
      <button type="submit" class="primary">${icon('Check')}Save</button><p role="alert"></p></div></form>`)
  const form=dialog.querySelector('form'),slots=form.querySelector('.layout-slots')
  const save=form.querySelector('[type=submit]')
  save.disabled=conflict
  const initial=keys.join()
  track(()=>keys.join()!==initial||conflict&&!save.disabled,()=>form.inert,
    {detail:'Your unsaved layout changes will be lost.'})
  function paint(focus){
    const remaining=Object.keys(N).filter(k=>!keys.includes(k))
    const count=trends&&!keys.includes('count')
    const add=trends?'Add metric':'Add nutrient'
    const select=(i,label)=>`<select aria-label="${label}" data-slot="${i}">${groupOptions(keys[i])}</select>`
    const move=(i,dir)=>`<button type="button" data-move="${dir}" aria-label="Move ${name(keys[i])} ${dir<0?'up':'down'}"
      ${(dir<0?i===first:i===keys.length-1)?'disabled':''}>${icon('ChevronDown')}</button>`
    const top=trends?'<h3>Charts</h3>':`<h3>Primary</h3>${select(0,'Primary nutrient')}
      <h3>Secondary</h3>${keys.slice(1,4).map((_,i)=>select(i+1,'Secondary nutrient '+(i+1))).join('')}
      <h3>More nutrients</h3>`
    slots.innerHTML=top+keys.slice(first).map((k,i)=>`<div class="layout-row" data-index="${i+first}">
        <span>${name(k)}</span>${move(i+first,-1)}${move(i+first,1)}
        <button type="button" data-remove aria-label="Remove ${name(k)}" ${keys.length===1?'disabled':''}>${icon('X',17)}</button></div>`).join('')+
      (remaining.length||count?`<select aria-label="${add}" data-add><option value="">+ ${add}</option>
        ${count?'<option value="count">Meal count</option>':''}${groupOptions(null,remaining)}</select>`:'')
    if(focus)slots.querySelector(focus)?.focus()
  }
  paint()
  slots.onchange=({target})=>{
    if(target.hasAttribute('data-add')){
      if(!target.value)return
      keys.push(target.value)
      paint(keys.length===Object.keys(N).length+Number(!!trends)?'.layout-row:last-child [data-remove]':'[data-add]')
    }else{
      const index=Number(target.dataset.slot)
      keys=selectMetric(keys,index,target.value)
      paint('[data-slot="'+index+'"]')
    }
  }
  form.onclick=event=>{
    const b=event.target.closest('button')
    if(!b||b.disabled)return
    if(b.hasAttribute('data-reset')||b.hasAttribute('data-choice')){
      keys=keysOf(current.conflicts[b.dataset.choice]||(trends?defaultTrends:defaultLayout))
      form.querySelectorAll('[data-choice]').forEach(item=>item.setAttribute('aria-pressed',String(item===b)))
      save.disabled=false
      paint(trends?'[data-add]':'[data-slot="0"]')
      dialog.scrollTop=0
    }else if(b.closest('.layout-row')){
      const index=Number(b.closest('.layout-row').dataset.index)
      if(b.hasAttribute('data-remove')){
        keys.splice(index,1)
        paint(keys.length===first||keys.length===1?'[data-add]':'[data-index="'+Math.min(index,keys.length-1)+'"] [data-remove]')
      }else{
        const dest=index+Number(b.dataset.move)
        keys=selectMetric(keys,dest,keys[index])
        paint('[data-index="'+dest+'"] [data-move="'+(dest===first?1:dest===keys.length-1?-1:b.dataset.move)+'"]')
      }
    }
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(save.disabled)return
    save.disabled=true
    form.inert=true
    try{
      const layout=trends?keys:{primary:keys[0],secondary:keys.slice(1,4),additional:keys.slice(4)}
      await api(trends?'trends':'overview',{previous:current.revisions,layout})
      if(!form.isConnected||!dialog.open)return
      track(null)
      dialog.close()
      await refresh(true)
      document.querySelector(trends?'[data-do=customize-trends]':'[data-do=customize]')?.focus({preventScroll:true})
      toast(section+' saved.')
    }catch(error){
      form.inert=false
      save.disabled=false
      form.querySelector('[role=alert]').textContent=error.status===409?'Layout changed. Close and reopen Customize to review it.':error.message
      if(error.status===409)await refresh(true)
    }
  }
}
