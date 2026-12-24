import {mealKey} from '../meal-search.mjs'
import {esc,icon,num,today} from './ui.mjs'
import {nutrients} from './nutrients.mjs'
import {maxReferences} from '../meal-references.mjs'

const dateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
function summary(entry){
  const day=entry.local.slice(0,10)
  const now=today()
  const date=day===now?'Today':day.slice(0,4)===now.slice(0,4)?dateFormat.format(new Date(day)):day
  const kcal=entry.nutrients.kcal
  return `<span class="pick-text"><b>${esc(entry.name)}</b><br>
    <small><span>${date} · ${esc(entry.local.slice(11,16))}</span>
      ${kcal==null?'':'<span>'+num(kcal)+' kcal</span>'}</small></span>`
}

export function mealDetails(entry){
  const amounts=Object.entries(nutrients).filter(([key])=>entry.nutrients[key]!=null)
  return `<div class="pick-info"><b>${esc(entry.name)}</b>${entry.notes?'<p>'+esc(entry.notes)+'</p>':''}
    ${amounts.map(([key,n])=>`<div><span>${n.name}</span><b>${num(entry.nutrients[key])} ${n.unit}</b></div>`).join('')}</div>`
}

function row(entry,index,multi){
  return `<div class="pick-row">
    <button type="button" data-pick="${index}">${multi?'<span class="pick-check"></span>':icon('Copy',17)}${summary(entry)}</button>
    <button type="button" data-expand="${index}" aria-label="Details for ${esc(entry.name)}" aria-expanded="false">${icon('ChevronDown',17)}</button>
  </div>`
}

const searchView=`<label class="search">${icon('Search',18)}<input type="search" placeholder="Search past meals" aria-label="Search past meals"></label>
  <div class="pick-selected"></div>
  <p class="pick-status" role="status"></p>
  <div class="pick-list"></div>
  <button class="link pick-more" type="button" hidden>Show more ${icon('ChevronDown',15)}</button>`

// Each picker has independent pagination and selections. Discard slow replies
// after the query changes, the journal locks or the user returns to the meal.
function bindSearch(root,api,{exclude='',selected,choose}){
  const find=s=>root.querySelector(s)
  const input=find('input'),list=find('.pick-list'),more=find('.pick-more'),status=find('.pick-status')
  let rows=[],timer,seq=0,retry=false
  const selectedIndex=entry=>selected.findIndex(e=>e.id===entry.id||mealKey(e)===mealKey(entry))
  function sync(){
    if(!selected)return
    const full=selected.length===maxReferences
    find('.pick-count').textContent=selected.length+' of '+maxReferences+' selected'
    find('.pick-selected').innerHTML=selected.map((entry,i)=>`<button type="button" data-drop="${i}" aria-label="Remove #${i+1} ${esc(entry.name)}">#${i+1} <span>${esc(entry.name)}</span>${icon('X',14)}</button>`).join('')
    for(const button of list.querySelectorAll('[data-pick]')){
      const on=selectedIndex(rows[button.dataset.pick])>=0
      // A checkmark always means selected, even before styles apply.
      if(button.getAttribute('aria-pressed')!==String(on)){
        button.setAttribute('aria-pressed',String(on))
        button.querySelector('.pick-check').innerHTML=on?icon('Check',15):''
      }
      button.disabled=full&&!on
    }
  }
  async function load(append=false){
    const request=++seq,q=input.value.trim(),offset=append?rows.length:0
    more.disabled=true
    status.textContent='Searching…'
    try{
      const data=await api('meal-search?'+new URLSearchParams({q,offset,exclude}))
      if(request!==seq||!root.isConnected)return
      rows=append?[...rows,...data.entries]:data.entries
      if(!append)list.replaceChildren()
      list.insertAdjacentHTML('beforeend',data.entries.map((e,i)=>row(e,i+offset,!!selected)).join(''))
      status.textContent=rows.length?(q?'Search results':'Recent meals'):
        q?'No matches. Try another food or ingredient.':'No saved meals available yet.'
      retry=false
      more.hidden=!data.more
      more.innerHTML='Show more '+icon('ChevronDown',15)
      sync()
      if(append)find('[data-pick="'+offset+'"]:enabled, [data-expand="'+offset+'"]')?.focus()
    }catch{
      if(request!==seq||!root.isConnected)return
      if(!append)list.replaceChildren()
      status.textContent='Could not load meals.'
      retry=true
      more.textContent='Try again'
      more.hidden=false
    }finally{
      if(request===seq){
        list.inert=false
        more.disabled=false
      }
    }
  }
  input.oninput=()=>{
    clearTimeout(timer)
    ++seq
    list.inert=true
    more.hidden=true
    status.textContent='Searching…'
    timer=setTimeout(()=>{if(root.isConnected)void load()},200)
  }
  more.onclick=()=>load(!retry)
  root.addEventListener('click',event=>{
    const button=event.target.closest('button')
    if(!button||button.disabled)return
    const {drop,pick,expand}=button.dataset
    if(expand!==undefined){
      const parent=button.parentElement,info=parent.querySelector('.pick-info')
      if(info)info.remove()
      else parent.insertAdjacentHTML('beforeend',mealDetails(rows[expand]))
      button.setAttribute('aria-expanded',String(!info))
    }else if(drop!==undefined){
      selected.splice(Number(drop),1)
      sync()
      const next=find('[data-drop="'+drop+'"]')||input
      next.focus()
    }else if(pick!==undefined){
      const entry=rows[pick]
      if(!selected)return choose(entry)
      const index=selectedIndex(entry)
      if(index>=0)selected.splice(index,1)
      else if(selected.length<maxReferences)selected.push(entry)
      sync()
    }
  })
  sync()
  void load()
}

export function logAgain(root,api,choose){
  root.innerHTML='<h3>Log again</h3>'+searchView
  bindSearch(root,api,{choose})
}

function pickReferences(dialog,api,exclude,references,apply){
  const selected=[...references],scroll=dialog.scrollTop
  const original=[...dialog.childNodes]
  const panel=document.createElement('section')
  panel.className='meal-picker'
  panel.innerHTML=`<div class="caption"><h2>Reference past meals</h2><button type="button" class="ib" aria-label="Cancel selection">${icon('X')}</button></div>
    ${searchView}
    <div class="footer"><span class="pick-count" role="status"></span><button type="button" class="primary">Done</button></div>`
  dialog.replaceChildren(panel)
  dialog.scrollTop=0
  const cancel=event=>{event.preventDefault();finish(false)}
  function cleanup(){
    dialog.removeEventListener('cancel',cancel)
    dialog.removeEventListener('close',cleanup)
  }
  function finish(save){
    cleanup()
    dialog.replaceChildren(...original)
    if(save)apply(selected)
    dialog.scrollTop=scroll
    const toggle=dialog.querySelector('.reference-open')
    toggle.focus({preventScroll:true})
    toggle.scrollIntoView({block:'nearest'})
  }
  panel.querySelector('.ib').onclick=()=>finish(false)
  panel.querySelector('.primary').onclick=()=>finish(true)
  dialog.addEventListener('cancel',cancel)
  dialog.addEventListener('close',cleanup)
  bindSearch(panel,api,{exclude,selected})
  panel.querySelector('.ib').focus({preventScroll:true})
}

export function referenceControl(root,{dialog,api,exclude,references,change}){
  function paint(){
    root.innerHTML=`<button class="reference-open" type="button">${icon('NotebookText',18)}Reference past meals <span>${references.length}/${maxReferences}</span>${icon('ChevronRight',16)}</button>
      ${references.map((entry,i)=>`<div class="reference-item"><strong>#${i+1}</strong>${summary(entry)}
        <button type="button" class="ib" aria-label="Remove #${i+1} ${esc(entry.name)}" data-remove-ref="${i}">${icon('X',16)}</button></div>`).join('')}
      ${references.length?'<p>Refer to meals by number, like “half of #1”. AI receives names, notes, nutrients and manual field markers. No reference photos.</p>':''}`
    root.querySelector('.reference-open').onclick=()=>pickReferences(dialog,api,exclude,references,update)
    for(const button of root.querySelectorAll('[data-remove-ref]'))button.onclick=()=>{
      update(references.filter((_,i)=>i!==Number(button.dataset.removeRef)))
      root.querySelector('.reference-open').focus()
    }
  }
  function update(next){
    references=next
    paint()
    change(next)
  }
  paint()
}
