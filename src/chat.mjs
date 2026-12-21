import {icon,esc} from './web/ui.mjs'
import {maxPhotos} from './web/photo-limits.mjs'
import {defaults,sharedJournal,recentMessages} from './chat-context.mjs'
import {maxContext,maxMessage} from './chat-stream.mjs'
import {historyStore,updated} from './chat-history.mjs'
import {contextDialog,historyDialog} from './chat-dialogs.mjs'

const fresh=temporary=>({id:crypto.randomUUID(),title:'',temporary,turns:[],choice:defaults()})
const dataURL=blob=>new Promise((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(reader.result)
  reader.onerror=()=>reject(Error('Cannot read photo.'))
  reader.readAsDataURL(blob)
})

export function chatView({profile,provider,read,check}){
  let session
  return {
    show(main,photoJpeg){
      session??=createChat(profile(),provider,read,check,photoJpeg)
      if(!main.contains(session.root))main.replaceChildren(session.root)
      session.refresh()
    },
    reset(){session?.dispose();session=null}
  }
}
function createChat({slot,keys},provider,read,check,photoJpeg){
  const root=document.createElement('section')
  root.className='chat'
  const find=s=>root.querySelector(s)
  root.innerHTML=`<div class="chat-head chat-row"><h1>Chat</h1>
    <button class="link temporary">${icon('Timer',17)}Temporary<span> chat</span></button>
    <button class="link history">${icon('Clock3',17)}History</button>
    <button class="outline new-chat">${icon('Plus',17)}New chat</button></div>
    <div class="chat-feed" aria-label="Conversation" tabindex="0"></div>
    <div class="chat-compose card">
      <div class="chat-row chat-scope"><button class="link context">${icon('ListFilter',17)}Context</button>
        <span></span></div>
      <div class="chat-attachments"></div>
      <textarea maxlength="${maxMessage}" rows="2" placeholder="Ask about a meal, a label or your day…" aria-label="Message" autocomplete="off"></textarea>
      <div class="chat-row chat-controls">
        <button class="ib attach" title="Add photos" aria-label="Add photos">${icon('ImagePlus',22)}</button>
        <input type="file" accept="image/*" multiple hidden>
        <button class="ib camera" title="Take a photo" aria-label="Take a photo">${icon('Camera',21)}</button>
        <input type="file" accept="image/*" capture="environment" hidden>
        <button class="link chat-model" data-do="providers"></button>
        <button class="primary send">Send ${icon('ArrowRight',17)}</button>
        <button class="outline stop" hidden>Stop</button>
      </div>
    </div>
    <p class="chat-status" role="status"></p>
    <p class="chat-error" role="alert"></p>
    <p class="chat-note"></p>
    <dialog class="chat-dialog" aria-label="Chat options"></dialog>`
  const feed=find('.chat-feed'),input=find('textarea'),files=find('[multiple]'),camera=find('[capture]')
  const note=find('.chat-note'),status=find('.chat-status'),error=find('.chat-error'),dialog=find('dialog')
  let chat=fresh(false),images=[],history,store,request,disposed=false,loading=true,saving=false,converting=false
  const busy=()=>loading||saving||converting||!!request
  const temporary=()=>chat.temporary||!history?.limit
  const atEnd=()=>feed.scrollHeight-feed.clientHeight-feed.scrollTop<64
  const bottom=()=>feed.scrollTop=feed.scrollHeight
  function refresh(){
    if(disposed)return
    const {label,ready,managed}=provider()
    find('.chat-model').textContent=ready?label:'Connect AI'
    find('.chat-model').title='Storage and AI'
    find('.temporary').setAttribute('aria-pressed',String(!!chat.temporary))
    find('.history').disabled=busy()||!store
    find('.chat-model').disabled=!!request
    find('.send').hidden=!!request
    find('.stop').hidden=!request
    for(const el of root.querySelectorAll('.new-chat,.temporary,.context,.attach,.camera,.send,.chat-attachments button,textarea'))el.disabled=busy()
    find('.send').disabled=busy()||!input.value.trim()&&!images.length
    const retention=loading?'Opening history…':temporary()?'Temporary · Not saved':
      history.limit==='all'?'All chats saved in this browser':'Last '+history.limit+' chats saved in this browser'
    const cost=ready?(managed?'Send uses VIP quota.':'Send uses paid API credits.'):'Connect a provider in Storage and AI to send.'
    note.textContent=retention+' · '+cost+' Photos are sent once and never saved here.'
    let scope
    try{
      const {labels}=sharedJournal(read(),chat.choice)
      const previous=chat.choice.previous!==false?recentMessages(chat.turns).length/2:0
      if(previous)labels.push(previous+' prior '+(previous===1?'turn':'turns'))
      scope=labels.join('  ·  ')||'No context'
    }catch{scope='Review selection'}
    find('.chat-scope span').textContent=scope
  }
  function bubble(turn){
    const row=document.createElement('div')
    row.className='chat-turn'
    row.innerHTML=`<div class="chat-question">${esc(turn.text)}${turn.photos?`<small>${turn.photos} photo(s) · not saved</small>`:''}</div>
      <div class="chat-answer">${icon('Sparkles',19)}<div><div dir="auto">${esc(turn.answer)}</div>${turn.stopped?'<small>Stopped</small>':''}</div></div>`
    feed.append(row)
    return row.querySelector('[dir]')
  }
  function render(){
    feed.replaceChildren()
    if(!chat.turns.length){
      feed.innerHTML=`<div class="chat-welcome"><img src="/harvest.svg" alt="">
        <h2>${chat.temporary?'Temporary chat':'What’s on your mind?'}</h2>
        <p>${chat.temporary?'This conversation stays out of your history.':'Ask about your food log or compare photos of two labels.'}</p>
        <p>Review what you share in Context before sending.</p></div>`
    }
    for(const turn of chat.turns)bubble(turn)
    bottom()
    refresh()
  }
  function pick(next){
    if(busy())return false
    if((input.value||images.length||temporary()&&chat.turns.length)&&!confirm('Leave this chat and discard unsaved messages and photos?'))return false
    chat=structuredClone(next)
    input.value=status.textContent=error.textContent=''
    images=[]
    thumbnails()
    render()
    return true
  }
  find('.new-chat').onclick=()=>pick(fresh(false))
  find('.temporary').onclick=()=>pick(fresh(true))
  find('.context').onclick=()=>contextDialog(dialog,chat,read,choice=>{chat.choice=choice;refresh()})
  async function persist(next){
    saving=true
    try{
      check()
      await store.save(next)
      history=next
    }finally{saving=false;refresh()}
  }
  find('.history').onclick=()=>historyDialog(dialog,history,async next=>{
    const wasSaved=history.chats.some(c=>c.id===chat.id)
    await persist(next)
    const current=next.chats.find(c=>c.id===chat.id)
    if(current)chat.title=current.title
    else if(wasSaved){chat=fresh(false);render()}
    else if(chat.turns.length)chat.temporary=true
    refresh()
  },pick)
  function thumbnails(){
    const box=find('.chat-attachments')
    box.replaceChildren()
    images.forEach((src,i)=>{
      const remove=document.createElement('button')
      remove.setAttribute('aria-label','Remove photo '+(i+1))
      remove.innerHTML=`<img alt="">${icon('X',15)}`
      remove.querySelector('img').src=src
      remove.onclick=()=>{images.splice(i,1);thumbnails();refresh()}
      box.append(remove)
    })
  }
  async function attach(list){
    if(busy()||!list.length)return
    if(images.length+list.length>maxPhotos||list.some(f=>f.size>25*1024*1024||!f.type.startsWith('image/'))){
      error.textContent='Choose up to eight images under 25 MB each.'
      return
    }
    error.textContent=''
    converting=true
    refresh()
    try{
      for(const file of list){
        const src=await dataURL(await photoJpeg(file))
        if(disposed)return
        images.push(src)
        thumbnails()
      }
    }catch{error.textContent='Unable to prepare a photo. Try a smaller JPEG.'}
    finally{converting=false;refresh()}
  }
  find('.attach').onclick=()=>files.click()
  find('.camera').onclick=()=>camera.click()
  for(const el of [files,camera])el.onchange=()=>{void attach([...el.files]);el.value=''}
  input.onpaste=e=>{
    const list=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'))
    if(list.length){e.preventDefault();void attach(list)}
  }
  input.oninput=()=>{find('.send').disabled=busy()||!input.value.trim()&&!images.length}
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&(e.ctrlKey||e.metaKey||matchMedia('(pointer:fine)').matches)){
      e.preventDefault()
      void send()
    }
  }
  find('.stop').onclick=()=>request?.abort()
  find('.send').onclick=send
  async function send(){
    const text=input.value.trim()
    if(busy()||(!text&&!images.length))return
    status.textContent=error.textContent=''
    const {ready,label,client,model,effort}=provider()
    if(!ready){error.textContent='Choose Connect AI and enable a provider first.';return}
    if(!navigator.onLine){error.textContent='Reconnect to send. Your message is still here.';return}
    // A background sync can change the active model. Require another Send
    // after updating the displayed destination if that happened.
    if(find('.chat-model').textContent!==label){
      refresh()
      error.textContent='The connected model changed. Review it before sending.'
      return
    }
    const turn={text,photos:images.length,answer:''}
    let out
    try{
      check()
      const {context}=sharedJournal(read(),chat.choice)
      if(context.length>maxContext)throw Error('Choose fewer meals or switch to a nutrient summary.')
      const prior=chat.choice.previous===false?[]:recentMessages(chat.turns)
      request=new AbortController()
      const {signal}=request
      refresh()
      if(!chat.turns.length)feed.replaceChildren()
      out=bubble(turn)
      bottom()
      status.textContent='Waiting for '+label+'…'
      await client.chat({model,effort,text,images,context,history:prior},{signal,append:delta=>{
        if(disposed||signal.aborted)return
        const follow=atEnd()
        status.textContent='Replying…'
        turn.answer+=delta
        out.append(delta)
        if(follow)bottom()
      }})
      signal.throwIfAborted()
      status.textContent='Reply complete.'
    }catch(e){
      if(disposed)return
      status.textContent=''
      if(request?.signal.aborted)status.textContent='Stopped. Usage may still be billed.'
      else error.textContent=e.message
      if(!turn.answer){request=null;render();return}
      turn.stopped=true
    }
    if(disposed)return
    request=null
    input.value=''
    images=[]
    thumbnails()
    chat.turns.push(turn)
    chat.title||=text.slice(0,70)||'Photo question'
    if(turn.stopped)out.insertAdjacentHTML('afterend','<small>Stopped</small>')
    if(!temporary()){
      try{await persist(updated(history,chat))}
      catch(e){error.textContent='This reply was not saved. '+e.message}
    }
    refresh()
  }
  render()
  historyStore(slot,keys).then(value=>{
    if(!disposed){store=value;history=value.initial}
  }).catch(()=>{error.textContent='History unavailable. Chats are temporary until you reopen the journal.'})
    .finally(()=>{loading=false;refresh()})
  return {root,refresh,dispose(){
    disposed=true
    request?.abort()
    dialog.close()
    images=[]
    history=store=chat=null
    root.replaceChildren()
    root.remove()
  }}
}
