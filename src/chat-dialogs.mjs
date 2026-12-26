import {drawerControls} from './chat-model.mjs'
import {esc,icon} from './web/ui.mjs'
import {defaults,noContext,periods,includesToday,sharedJournal,priorTurns} from './chat-context.mjs'
import {retain} from './chat-merge.mjs'
import {textSearch} from './text-search.mjs'
import {maxContext} from './chat-limits.mjs'

const rangeDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'})

const chatDays=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'})
const chatYears=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric'})
const chatTimes=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'})
// The day of the latest message. Chats from before times were kept only have an order number.
export function chatDate(chat,now=new Date()){
  const at=chat.turns?.at(-1)?.at
  if(!(at>1e12))return ''
  const date=new Date(at),yesterday=new Date(now)
  yesterday.setDate(now.getDate()-1)
  if(date.toDateString()===now.toDateString())return 'Today, '+chatTimes.format(date)
  if(date.toDateString()===yesterday.toDateString())return 'Yesterday, '+chatTimes.format(date)
  return (date.getFullYear()===now.getFullYear()?chatDays:chatYears).format(date)
}
// The same day as local text, which the search reads.
function chatStamp(chat){
  const at=chat.turns?.at(-1)?.at
  if(!(at>1e12))return ''
  const date=new Date(at),two=n=>String(n).padStart(2,'0')
  return `${date.getFullYear()}-${two(date.getMonth()+1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`
}
function dateLine(chat){
  const date=chatDate(chat)
  return date&&`<small>${esc(date)}</small>`
}

function open(dialog,title,html){
  dialog.classList.toggle('chat-drawer',title==='Chat history')
  dialog.setAttribute('aria-label',title)
  dialog.innerHTML=`<div class="caption"><h2>${title}</h2>
    <button type="button" class="ib" aria-label="Close">${icon('X')}</button></div>${html}`
  dialog.querySelector('.ib').onclick=()=>dialog.close()
  if(!dialog.open)dialog.showModal()
  return s=>dialog.querySelector(s)
}
export function sharingDialog(dialog,{reason,label,context,labels,prior,photos,viewContext,send}){
  const find=open(dialog,'Review chat sharing',`<p>${esc(reason)}</p>
    <p>${esc(label)} will receive your message and ${photos} new ${photos===1?'photo':'photos'}. Charges may apply.</p>
    <p>${esc(labels.join(' · ')||'No journal data')} · ${prior?`${prior} earlier ${prior===1?'question':'questions'} with replies and available photos`:'No earlier messages'}.</p>
    ${context?`<details><summary>Preview journal data</summary><pre>${esc(JSON.stringify(JSON.parse(context),null,2))}</pre></details>`:''}
    <div class="chat-row chat-sharing-actions">
      <button type="button" class="link review-context">View Context</button>
      <button type="button" class="outline review-cancel" autofocus>Cancel</button>
      <button type="button" class="primary review-send">Send now</button>
    </div>`)
  find('.review-context').onclick=()=>{dialog.close();viewContext()}
  find('.review-cancel').onclick=()=>dialog.close()
  find('.review-send').onclick=()=>{dialog.close();return send()}
}
// The conversation limit deletes chats permanently. Name them before the first removal.
export function keepDialog(dialog,{chats,limit,synced,sending,keepAll,remove}){
  const count=chats.length,one=count===1
  const find=open(dialog,one?'Keep your older chat?':'Keep your older chats?',`<p>${limit?`Menumoir saves only your latest ${limit===1?'chat':limit+' chats'}.`:'Saving chats is turned off on another device.'}
      ${sending?'Sending this message starts a new chat and permanently deletes the oldest one':`Syncing permanently deletes ${one?'this chat':'these '+count+' chats'}`}${synced?' on all your devices':''}:</p>
    <ul class="chat-removals">${chats.map(c=>`<li>${esc(c.title)} ${dateLine(c)}</li>`).join('')}</ul>
    <p>This applies to later chats too. Change it anytime in Chat history.</p>
    <p role="alert" class="chat-error"></p>
    <div class="chat-keep-actions">
      <button type="button" class="primary keep-all">${sending?'Keep all and send':'Keep all chats'}</button>
      <button type="button" class="outline keep-latest">${sending?'Delete oldest and send':one?'Delete this chat':'Delete '+count+' chats'}</button>
      <button type="button" class="link keep-cancel" autofocus>${sending?'Cancel':'Decide later'}</button>
    </div>`)
  find('.keep-cancel').onclick=()=>dialog.close()
  find('.keep-all').onclick=()=>{dialog.close();return keepAll()}
  find('.keep-latest').onclick=()=>{dialog.close();return remove()}
}
export function photoDialog(dialog,files,camera){
  const find=open(dialog,'Photo options',`<div class="photo-actions">
    <button type="button" class="outline">${icon('ImagePlus')}Add photos</button>
    <button type="button" class="outline">${icon('Camera')}Take a photo</button>
  </div>`)
  find('.photo-actions button').onclick=()=>{dialog.close();files.click()}
  find('.photo-actions button:last-child').onclick=()=>{dialog.close();camera.click()}
}
export function contextDialog(dialog,chat,read,apply,canRemember){
  const choice=chat.choice
  const find=open(dialog,'Context',`<form>
    <p>Each send shares your selections with the chosen AI provider. Charges may apply.</p>
    <label><input type="checkbox" name="goal"> Nutrition goal</label>
    <label><input type="checkbox" name="targets"> Daily targets</label>
    <label>Food log <select name="period">${Object.entries(periods).map(([key,title])=>`<option value="${key}">${title}</option>`).join('')}</select></label>
    <div class="pair"><label>From<span class="native-field"><input type="date" name="from"></span></label>
      <label>To<span class="native-field"><input type="date" name="to"></span></label></div>
    <small class="log-coverage"></small>
    <div class="today-option" hidden>
      <label><input type="checkbox" name="includeToday" aria-describedby="today-help"> Include today separately</label>
      <small id="today-help">Today’s intake won’t affect daily averages.</small>
    </div>
    <div class="meal-choices"></div>
    <label class="granularity">Include <select name="detail"><option value="true">Meal details and notes</option><option value="false">Nutrient summary only</option></select></label>
    <label>Earlier questions and replies to include<input type="number" name="prior" min="0" max="40" step="1" required></label>
    <p>Choose 0 to 40 from this chat. Available photos are sent again, up to 8 total. Choose 0 to skip earlier messages and photos.</p>
    <details><summary>Preview journal data</summary><pre></pre></details>
    <div class="context-defaults" ${canRemember?'':'hidden'}>
      <label><input type="checkbox" name="remember"> Save for new chats here</label>
      <button class="link" type="button" name="restore">Reset defaults</button>
    </div>
    <small class="default-note" role="status"></small>
    <p class="chat-error" role="alert"></p>
    <div class="chat-row"><button type="button" class="link" name="none">No context</button>
      <button class="primary">Apply</button></div>
  </form>`)
  const form=find('form'),fields=form.elements
  const entries=read().entries
  const selected=new Set(choice.ids)
  let populated=false,reset=false,saving=false
  function set(v){
    fields.includeToday.checked=includesToday(v)
    fields.goal.checked=v.goal
    fields.targets.checked=v.targets
    fields.prior.value=priorTurns(v)
    for(const k of ['period','from','to','detail'])fields[k].value=String(v[k])
    update()
  }
  function get(){
    return {goal:fields.goal.checked,targets:fields.targets.checked,period:fields.period.value,
      includeToday:fields.includeToday.checked,from:fields.from.value,to:fields.to.value,detail:fields.detail.value==='true',
      prior:fields.prior.valueAsNumber,ids:fields.period.value==='selected'?[...selected]:[]}
  }
  function update(){
    const v=get(),list=find('.meal-choices')
    find('.default-note').textContent=fields.remember.checked?'Apply to use these choices for new chats in this browser.':
      reset?'Apply to restore the original defaults for new chats too.':''
    list.hidden=v.period!=='selected'
    if(!list.hidden&&!populated){
      populated=true
      list.innerHTML=entries.map(e=>`<label><input type="checkbox" value="${esc(e.id)}" ${selected.has(e.id)?'checked':''}>
        ${esc(e.local.slice(0,16).replace('T',' '))} · ${esc(e.name)}</label>`).join('')||'<p>No saved meals yet.</p>'
      list.onchange=e=>e.target.checked?selected.add(e.target.value):selected.delete(e.target.value)
    }
    find('.pair').hidden=v.period!=='custom'
    find('.granularity').hidden=v.period==='none'
    const preview=find('pre'),error=find('.chat-error')
    const option=find('.today-option'),summary=find('.log-coverage')
    let showToday=false
    summary.textContent=preview.textContent=error.textContent=''
    try{
      const {context,separateToday,coverage}=sharedJournal(read(),v)
      showToday=separateToday
      if(coverage){
        const {from,to,recordedDays,calendarDays}=coverage
        const dates=rangeDate.formatRange(new Date(from),new Date(to))
        summary.textContent=dates+' · '+recordedDays+' of '+calendarDays+(calendarDays===1?' day':' days')+' logged'
      }
      if(context.length>maxContext)throw Error('Choose fewer meals or switch to a nutrient summary.')
      preview.textContent=context?JSON.stringify(JSON.parse(context),null,2):'No journal data.'
    }catch(e){error.textContent=e.message}
    option.hidden=!showToday
    find('.primary').disabled=!!error.textContent
  }
  function clearSelection(){
    selected.clear()
    for(const el of find('.meal-choices').querySelectorAll('input'))el.checked=false
  }
  fields.none.onclick=()=>{
    clearSelection()
    reset=false
    set(noContext())
  }
  fields.restore.onclick=()=>{
    clearSelection()
    fields.remember.checked=false
    reset=true
    set(defaults())
  }
  form.onchange=e=>{
    if(e.target===fields.period){
      const period=fields.period.value
      fields.detail.value=String(!['week','month','custom'].includes(period))
      fields.includeToday.checked=includesToday({period})
    }
    update()
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(saving||find('.primary').disabled)return
    const choice=get()
    saving=true
    const controls=dialog.querySelectorAll('button,input,select')
    for(const el of controls)el.disabled=true
    dialog.oncancel=event=>event.preventDefault()
    try{
      await apply(choice,fields.remember.checked?choice:reset?null:undefined)
      dialog.close()
    }catch(error){
      find('.chat-error').textContent=error.message
      for(const el of controls)el.disabled=false
    }finally{saving=false;dialog.oncancel=null}
  }
  set(choice)
}

export function historyDialog(dialog,history,save,select,{drive,local,status,opened}){
  const {chats,limit}=history
  const find=open(dialog,'Chat history',`${drawerControls}<p class="history-state" role="status">${esc(status)}</p>
    <form>
    ${drive?`<label><input type="checkbox" name="sync" ${local?'':'checked'}> Sync encrypted chats with Google Drive</label>
      <p>Sync merges saved chats and applies deletions and the limit across devices. Pausing leaves existing Drive copies in place.</p>`:''}
    <div class="chat-row">
      <label>Save conversations<select name="policy"><option value="last">Keep latest</option><option value="all">Keep all</option><option value="off">Don’t save</option></select></label>
      <label>Count<input type="number" name="count" min="0" step="1" required></label>
      <button class="outline">Save</button></div>
    <p class="chat-limit-note">Chats over the limit are deleted, oldest first.</p></form>
    <p role="alert" class="chat-error"></p>
    ${select&&chats.length>5?`<label class="search">${icon('Search')}<input type="search" placeholder="Search chats" aria-label="Search chats"></label>
    <p class="chat-none" role="status"></p>`:''}
    <div class="chat-list">${!select?'':chats.map((c,i)=>`<div class="chat-row">
      <button class="chat-title" data-index="${i}"><span>${esc(c.title)}${dateLine(c)}</span></button>
      <button class="ib" data-rename="${i}" aria-label="Rename ${esc(c.title)}">${icon('Pencil',16)}</button>
      <button class="ib" data-remove="${i}" aria-label="Delete ${esc(c.title)}">${icon('Trash2',16)}</button></div>`).join('')||'<p>No saved chats.</p>'}</div>
    ${select&&chats.length?'<button class="link clear-history">Clear all conversations</button>':''}`)
  const form=find('form'),{policy,count}=form.elements
  form.oninput=()=>{form.dataset.edited='true'}
  if(drive)form.elements.sync.onchange=()=>{
    // Save storage changes explicitly before any rename or deletion.
    for(const b of dialog.querySelectorAll('.chat-list button,.clear-history'))b.disabled=form.elements.sync.checked===local
  }
  policy.value=limit==='all'?'all':limit?'last':'off'
  count.value=Number.isInteger(limit)&&limit?limit:5
  policy.onchange=()=>{count.disabled=count.parentElement.hidden=find('.chat-limit-note').hidden=policy.value!=='last'}
  policy.onchange()
  const report=e=>find('.chat-error').textContent=e.message
  async function commit(next){
    dialog.querySelectorAll('button').forEach(b=>b.disabled=true)
    try{await save(next,drive?!form.elements.sync.checked:local);dialog.close()}
    catch(e){report(e);dialog.querySelectorAll('button').forEach(b=>b.disabled=false)}
  }
  form.onsubmit=e=>{
    e.preventDefault()
    try{
      const n=policy.value==='last'?count.valueAsNumber:policy.value==='all'?'all':0
      const keep=retain(chats,n)
      if(keep.length<chats.length&&!confirm('Delete '+(chats.length-keep.length)+' saved conversation(s) from history?'))return
      void commit({limit:n,chats:keep})
    }catch(e){report(e)}
  }
  if(!select)return
  if(chats.length>5)find('.search input').oninput=e=>{
    const matches=textSearch(e.target.value)
    const found=chats.map(c=>!matches||matches([c.title,...c.turns.flatMap(t=>[t.text,t.answer])].join('\n'),chatStamp(c)))
    dialog.querySelectorAll('.chat-list .chat-row').forEach((row,i)=>{row.hidden=!found[i]})
    find('.chat-none').textContent=found.some(Boolean)?'':'No chats match.'
  }
  find('.chat-list').onclick=e=>{
    const b=e.target.closest('button')
    if(!b||b.disabled)return
    const {index,rename,remove}=b.dataset
    if(index!=null){
      if(!select(chats[index]))return
      dialog.close() // This gives the focus back to the list button first.
      opened?.()
    }
    if(rename!=null){
      const title=prompt('Conversation name',chats[rename].title)?.trim().slice(0,100)
      if(title)void commit({limit,chats:chats.map(c=>c===chats[rename]?{...c,title}:c)})
    }
    if(remove!=null&&confirm('Delete “'+chats[remove].title+'”?'))void commit({limit,chats:chats.filter(c=>c!==chats[remove])})
  }
  if(chats.length)find('.clear-history').onclick=()=>{
    if(confirm('Delete all saved conversations for this journal?'))void commit({limit,chats:[]})
  }
}
