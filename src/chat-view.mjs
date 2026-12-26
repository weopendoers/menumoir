import {chatPhotos,dataURL} from './chat-photos.mjs'
import {renderAnswer,copyCode} from './chat-answer.mjs'
import {chatSelection,quickControls,showModels} from './chat-model.mjs'
import {icon,esc} from './web/ui.mjs'
import {maxPhotos} from './web/photo-limits.mjs'
import {defaults,noContext,sameSharing,sharedJournal,recentMessages,priorWithPhotos,priorTurns,sharingSummary,mealsOn} from './chat-context.mjs'
import {maxContext,maxMessage} from './chat-limits.mjs'
import {exportChats,readChats,planChats} from './chat-backup.mjs'
import {mergeChats,revise,updated,browserOnly} from './chat-merge.mjs'
import {contextDialog,historyDialog,keepDialog,photoDialog,sharingDialog} from './chat-dialogs.mjs'
import {historySwipe} from './chat-swipe.mjs'

const hasHistory=history=>!!(history.chats.length||history.deleted?.length||history.changed||history.limit!==5)

const connectProblems=['Choose a connected model before sending.','Choose Connect AI and enable a provider first.']
export function chatView({profile,provider,read,check,drive=()=>false,driveAnchor=()=>false,syncHistory,historyStore,pausedNotice,onWaiting}){
  let session,encode
  const firstLocal=()=>!drive()&&!driveAnchor()
  const current=(autoSync=true)=>session??=createChat(profile(),{provider,read,check,photoJpeg:file=>encode(file),
    drive,firstLocal,syncHistory,autoSync,historyStore,pausedNotice,onWaiting})
  return {
    show(main,photoJpeg){
      encode=photoJpeg
      const view=current()
      const entered=!main.contains(view.root)
      if(entered)main.replaceChildren(view.root)
      view.show()
      if(entered)view.typeNow()
    },
    sync(){if(drive())current().sync()},
    refreshPhotos(items){session?.refreshPhotos(items)},
    model:()=>session?.model(),
    reloadState:()=>session?.reloadState(),
    async privacy(){
      if(session)return session.privacy()
      const {slot,keys,paused}=profile()
      if(paused)return {limit:0,local:true}
      const {initial}=await historyStore(slot,keys)
      return {limit:initial.limit,local:browserOnly(initial)||firstLocal()&&hasHistory(initial)}
    },
    migrationCount:()=>current(false).migrationCount(),
    async migrateToDrive(count,migrate){
      const history=await current(false).stageMigration(count)
      await migrate()
      // A key change can reopen the session. The parked history remains local
      // across that transition, even when journal sync immediately starts Chat.
      if(history)await current(false).approveMigration(history)
    },
    backup:options=>current(false).backup(options),
    async review(file,pass,options){
      if(profile().paused)throw Error('Resume Chat history in Privacy & Security before importing chats.')
      return current(false).review(file,pass,options)
    },
    manageHistory:(visible,changed)=>current().manageHistory(visible,changed),
    reset(){session?.dispose();session=encode=null}
  }
}
function createChat({slot,keys,cache,paused=false,sendNotice},{provider,read,check,photoJpeg,drive,firstLocal,syncHistory,autoSync,historyStore,pausedNotice,onWaiting}){
  const gallery=chatPhotos(cache)
  const selection=chatSelection(provider)
  const root=document.createElement('section')
  root.className='chat'
  const find=s=>root.querySelector(s)
  root.setAttribute('aria-label','Chat')
  root.innerHTML=`<div class="chat-head chat-row">
    <button class="ib history" aria-label="Chat history" title="Chat history" aria-haspopup="dialog">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="M9 4v16"/>
      </svg>
    </button>
    <h1>Chat</h1>
    <button class="outline new-chat" aria-label="New chat" title="New chat">${icon('Plus',18)}<span>New chat</span></button>
    </div>
    <div class="chat-feed" aria-label="Conversation" tabindex="0"></div>
    <div class="chat-compose card">
      <div class="chat-attachments"></div>
      <textarea maxlength="${maxMessage}" rows="2" placeholder="Ask anything…" aria-label="Message" autocomplete="off"></textarea>
      <div class="chat-row chat-controls">
        <button class="link context" aria-label="Context" title="Context" aria-haspopup="dialog">${icon('ListFilter',20)}<span>Context</span></button>
        <button class="ib photo-menu" aria-label="Photo options" title="Photo options" aria-haspopup="dialog">${icon('ImagePlus',21)}</button>
        <button class="ib attach" title="Add photos" aria-label="Add photos">${icon('ImagePlus',22)}</button>
        <input type="file" accept="image/*" multiple hidden>
        <button class="ib camera" title="Take a photo" aria-label="Take a photo">${icon('Camera',21)}</button>
        <input type="file" accept="image/*" capture="environment" hidden>
        ${quickControls}
        <button class="ib temporary" aria-label="Temporary chat">
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2 12h20M5 12l2.6-7.5Q8 3 9.5 3.5l2.5.8 2.5-.8q1.5-.5 1.9 1L19 12M10 17.5q2-2 4 0"/>
            <circle cx="6.5" cy="17.5" r="3.3"/><circle cx="17.5" cy="17.5" r="3.3"/>
          </svg>
        </button>
        <button class="primary send" aria-label="Send" title="Send to AI · Charges may apply" aria-describedby="chat-sharing"><span>Send</span>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7" stroke-width="2.4"/></svg>
        </button>
        <button class="outline stop" aria-label="Stop" hidden><span>Stop</span>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>
        </button>
      </div>
    </div>
    <button class="chat-sharing" id="chat-sharing" aria-haspopup="dialog" title="Change context"></button>
    <button class="link share-today" hidden></button>
    <p class="chat-scope-change" role="status" hidden></p>
    <p class="chat-held" role="status" hidden>Chat sync is waiting so no chats are lost. <button class="link">Choose what to keep</button></p>
    <p class="chat-status" role="status"></p>
    <p class="chat-error" role="alert"></p>
    <dialog class="chat-dialog" aria-label="Chat options"></dialog>`
  const feed=find('.chat-feed'),input=find('textarea'),files=find('[multiple]'),camera=find('[capture]')
  const status=find('.chat-status'),error=find('.chat-error'),dialog=find('dialog')
  let history,store,request,disposed=false,shown=false,loading=true,saving=false,converting=false
  const fresh=temporary=>({id:crypto.randomUUID(),title:'',temporary,turns:[],
    choice:paused||!store?noContext():structuredClone(store.newChatContext??defaults())})
  let chat=fresh(false),images=[],scopeChange=''
  const busy=()=>loading||saving||converting||!!request
  const temporary=()=>paused||chat.temporary||!history?.limit
  const atEnd=()=>feed.scrollHeight-feed.clientHeight-feed.scrollTop<64
  const bottom=()=>feed.scrollTop=feed.scrollHeight
  function refresh(){
    if(disposed)return
    const connection=selection.current()
    if(connection.ready&&connectProblems.includes(error.textContent))error.textContent=''
    showModels(root,selection,connection,busy(),refresh)
    const note=find('.temporary-note')
    if(note)note.hidden=loading||!temporary()
    find('.temporary').setAttribute('aria-pressed',String(!loading&&temporary()))
    find('.history').disabled=paused||busy()||!store
    find('.send').hidden=!!request
    find('.stop').hidden=!request
    for(const el of root.querySelectorAll('.temporary,.context,.chat-sharing,.photo-menu,.attach,.camera,.send,.chat-attachments button'))el.disabled=busy()
    // During a reply New chat stays pressable, so it can say why it waits.
    find('.new-chat').disabled=busy()&&!request
    find('.new-chat').setAttribute('aria-disabled',String(!!request))
    // Saving and syncing keep the message box usable, so typed words are never dropped.
    input.disabled=!!request
    if(paused)find('.temporary').disabled=true
    find('.send').disabled=busy()||!input.value.trim()&&!images.length
    find('.temporary').title=paused?pausedNotice:!history?.limit?'Saving disabled in Chat history':temporary()?'Leave temporary chat':'Start temporary chat'
    const attention=drive()&&(local||syncFailed)
    find('.history').classList.toggle('attention',attention)
    find('.history').title=paused?pausedNotice:attention?'Chat history · Check Drive sync':'Chat history'
    const waiting=!!held&&drive()&&!local
    find('.chat-held').hidden=!waiting
    onWaiting?.(waiting)
    find('.chat-held button').disabled=busy()
    // Imports and sync also use this session. Read the journal only for display.
    if(shown)showSharing()
    const scope=find('.chat-scope-change')
    scope.hidden=!scopeChange
    scope.textContent=scopeChange?scopeChange+' Review what will be shared before sending.':''
  }
  function showSharing(){
    const journal=read(),line=find('.chat-sharing'),add=find('.share-today')
    const {sent,meals}=sharingSummary(journal,chat.choice,recentMessages(chat.turns,priorTurns(chat.choice)).length)
    line.innerHTML=`${sent?`Your AI provider gets ${esc(sent)}. `:''}<strong>Meals: ${esc(meals)}.</strong> <span>Change</span>`
    const count=mealsOn(journal)
    add.hidden=chat.choice.period!=='none'||!count
    add.textContent='Include today’s meals ('+count+')'
    add.disabled=busy()
  }
  feed.onclick=event=>{
    const button=event.target.closest('.chat-copy')
    if(button)void copyCode(button)
  }
  async function preview(button,id,index){
    const list=await gallery.read(chat.id,id,temporary())
    if(!button.isConnected||dialog.open)return
    if(!list[index]){
      const box=button.closest('.chat-photos')
      box.textContent=box.dataset.missing
      return
    }
    dialog.classList.remove('chat-drawer')
    dialog.innerHTML='<div class="caption"><h2>Photo '+(index+1)+'</h2><button class="outline">Close</button></div><img class="chat-zoom" alt="Attached photo">'
    const url=URL.createObjectURL(list[index])
    dialog.querySelector('img').src=url
    dialog.querySelector('img').dataset.id=id
    dialog.querySelector('button').onclick=()=>dialog.close()
    dialog.addEventListener('close',()=>{
      URL.revokeObjectURL(url)
      if(!dialog.open)dialog.replaceChildren()
    },{once:true})
    dialog.showModal()
  }
  function refreshPhotos(items){
    if(disposed)return
    const keep=new Set(items?.filter(row=>row.owner===chat.id).map(row=>row.id))
    const zoom=dialog.querySelector('.chat-zoom')
    if(zoom&&!temporary()&&!keep.has(zoom.dataset.id))dialog.close()
    for(const box of feed.querySelectorAll('.chat-photos')){
      if(!box.dataset.id)continue
      if(temporary()?gallery.has(box.dataset.id):keep.has(box.dataset.id))continue
      box.textContent=box.dataset.missing
    }
  }
  async function showPhotos(box,turn){
    box.dataset.id=turn.id
    box.dataset.missing=turn.photos+' photo'+(turn.photos===1?'':'s')+' · unavailable on this device'
    const thumbs=await gallery.read(chat.id,turn.id,temporary(),true)
    const urls=await Promise.all(thumbs.map(dataURL))
    if(disposed||!feed.contains(box)||box.textContent===box.dataset.missing)return
    const follow=atEnd()
    box.replaceChildren()
    if(!urls.length)box.textContent=box.dataset.missing
    urls.forEach((url,i)=>{
      const button=document.createElement('button')
      button.innerHTML='<img alt="View photo '+(i+1)+'">'
      button.querySelector('img').src=url
      button.onclick=()=>preview(button,turn.id,i)
      box.append(button)
    })
    if(follow)bottom()
  }
  function bubble(turn,live=false){
    const row=document.createElement('div')
    row.className='chat-turn'
    row.innerHTML=`<div class="chat-question">${esc(turn.text)}${turn.photos?`<small class="chat-photos"></small>`:''}</div>
      <div class="chat-answer">${icon('Sparkles',19)}<div><div class="chat-body" dir="auto"></div>${turn.stopped?'<small>Stopped</small>':''}</div></div>`
    const body=row.querySelector('.chat-body')
    if(turn.answer)renderAnswer(body,turn.answer)
    feed.append(row)
    if(turn.photos){
      const box=row.querySelector('.chat-photos')
      if(live)box.textContent=turn.photos+' photo'+(turn.photos===1?'':'s')
      else void showPhotos(box,turn)
    }
    return body
  }
  function render(){
    feed.replaceChildren()
    if(!chat.turns.length){
      feed.innerHTML=`<div class="chat-welcome"><img src="/harvest.svg" alt="">
        <h2>${chat.temporary?'Temporary chat':'What’s on your mind?'}</h2>
        <p class="temporary-note" hidden>This conversation stays out of your history. Usage &amp; cost records only that you sent a request, with its date, model and cost.</p></div>`
    }
    for(const turn of chat.turns)bubble(turn)
    bottom()
    refresh()
  }
  function pick(next){
    if(busy())return false
    if((input.value||images.length||temporary()&&chat.turns.length)&&!confirm('Leave this chat and discard unsaved messages and photos?'))return false
    gallery.reset()
    chat=structuredClone(next)
    scopeChange=''
    input.value=status.textContent=error.textContent=''
    images=[]
    thumbnails()
    render()
    return true
  }
  // With a mouse, typing can start at once. On phones this would open the keyboard.
  const typeNow=()=>{if(matchMedia('(pointer:fine)').matches&&!document.querySelector('dialog[open]'))input.focus({preventScroll:true})}
  find('.new-chat').onclick=()=>{
    if(request)status.textContent='Wait for this reply or choose Stop. Then start a new chat.'
    else if(pick(fresh(false)))typeNow()
  }
  find('.temporary').onclick=()=>{
    if(!history?.limit){find('.history').click();return}
    if(!chat.turns.length){chat.temporary=!chat.temporary;render()}
    else pick(fresh(!chat.temporary))
  }
  async function share(choice,preference){
    const saved=!temporary()&&history.chats.some(c=>c.id===chat.id)
    if(saved){
      const chats=history.chats.map(c=>c.id===chat.id?{...c,choice}:c)
      await persist({...history,chats},local,preference)
    }else if(preference!==undefined)await persist(history,local,preference)
    if(disposed)return
    chat.choice=choice
    status.textContent=''
    refresh()
  }
  const openContext=()=>contextDialog(dialog,chat,read,async(choice,preference)=>{
    await share(choice,preference)
    if(disposed)return
    scopeChange=''
    refresh()
  },!!store&&!paused)
  // A deliberate tap changes this chat only. New chats keep the private default,
  // and a synced sharing change still needs its own review.
  find('.share-today').onclick=async()=>{
    if(busy()||dialog.open)return
    error.textContent=''
    try{await share({...chat.choice,period:'today',detail:true,ids:[]})}
    catch(e){error.textContent=e.message}
    if(!disposed)find('.chat-sharing').focus()
  }
  find('.chat-sharing').onclick=find('.context').onclick=openContext
  let local=false,syncing=false,pending=false,syncFailed=false,syncState=''
  const location=()=>!drive()?store?.location??'Encrypted in this browser.':local?'Encrypted in this browser. Enable sync to merge these chats with Drive.':
    syncState||'Waiting for Google Drive.'
  function state(message){
    syncState=message
    const label=find('.history-state')
    if(label)label.textContent=location()
  }
  async function purgeDeleted(value){
    if(disposed||!value.deleted.length)return
    try{await cache.remove('chat',new Set(value.deleted))}
    catch{if(!disposed)error.textContent='Photo cleanup pending. Check browser storage.'}
  }
  async function persist(next,deviceOnly=local||firstLocal()&&hasHistory(next),preference){
    saving=true
    refresh()
    try{
      check()
      const value=next===history?history:revise(history,next)
      await store.save({...value,deviceOnly},preference)
      local=deviceOnly
      if(next===history)return
      history=value
      await purgeDeleted(value)
      state('')
    }finally{saving=false;refresh()}
    void sync()
  }
  // Never replace a thread during a send or while its settings are being edited.
  let policy
  // Hold a sync that would delete chats nobody agreed to lose. A limit counts as
  // agreed once this device has synced it. A choice made here or elsewhere since
  // then named other chats, or none, so it cannot cover the ones in this merge.
  let held,allowed=new Set()
  function approveRemoval(chats,{limit,changed,settled}){
    held=null
    if(!chats.length||settled||chats.every(c=>allowed.has(c.id)))return
    held={chats,limit,changed}
    throw Error('Choose what to keep first.')
  }
  async function decide(limit,decided){
    error.textContent=''
    try{await persist({...history,limit,decided});return true}
    catch(e){error.textContent=e.message}
  }
  find('.chat-held button').onclick=()=>{
    if(!held||busy()||dialog.open)return
    const {chats,limit,changed}=held
    keepDialog(dialog,{chats,limit,synced:true,keepAll:()=>decide('all',changed),remove(){
      allowed=new Set(chats.map(c=>c.id))
      if(!changed)return decide(limit,changed)
      void sync()
    }})
  }
  function editing(){
    return policy?.open||dialog.open&&(!dialog.classList.contains('chat-drawer')||dialog.querySelector('form')?.dataset.edited)
  }
  async function sync(){
    if(paused||disposed||!store||local||!drive())return
    if(syncing||busy()||editing()){pending=true;return}
    pending=false
    syncing=true
    const before=history
    const guard=()=>{
      check()
      if(disposed||before!==history||local||!drive())throw Error('Chat changed. Sync again.')
    }
    state('Syncing encrypted chats…')
    try{
      const merged=await syncHistory(before,guard,approveRemoval)
      guard()
      if(JSON.stringify(merged)!==JSON.stringify(before)){
        if(busy()||editing()){pending=true;state('New chats available. Close to refresh.');return}
        if(dialog.open)for(const el of dialog.querySelectorAll('button,input,select'))el.disabled=true
        saving=true
        refresh()
        try{
          await store.save({...merged,deviceOnly:false})
          guard()
          history=merged
          await purgeDeleted(merged)
          if(disposed)return
          refreshConversation(before,merged)
        }finally{
          saving=false
          if(!disposed&&dialog.open)showHistory()
        }
      }
      syncFailed=false
      state('Encrypted and synced with Google Drive.')
    }catch(e){
      if(!disposed&&before===history){
        syncFailed=true
        state('Chat sync pending. '+e.message)
      }
    }finally{
      syncing=false
      refresh()
      resume()
    }
  }
  function refreshConversation(before,merged){
    const current=merged.chats.find(c=>c.id===chat.id)
    if(current||before.chats.some(c=>c.id===chat.id)){
      if(!current){
        scopeChange='This conversation was removed. Your draft is in a new chat.'
        // Keep the draft's sharing choices after a deletion, including No context.
        chat={...fresh(false),choice:chat.choice}
      }else{
        if(!sameSharing(current.choice,chat.choice))scopeChange='The sharing settings for this chat changed.'
        chat=structuredClone(current)
      }
      render()
    }
  }
  function resume(){if(pending&&!syncing&&!busy()&&!dialog.open)void sync()}
  dialog.onclose=resume
  const saveHistory=async (next,deviceOnly)=>{
    const wasSaved=history.chats.some(c=>c.id===chat.id)
    await persist(next,deviceOnly)
    const current=history.chats.find(c=>c.id===chat.id)
    if(current)chat.title=current.title
    else if(wasSaved){chat=fresh(false);scopeChange='';render()}
    else if(chat.turns.length)chat.temporary=true
    refresh()
  }
  function showHistory(){
    historyDialog(dialog,history,saveHistory,next=>{
      if(!pick(next))return false
      // The list closes next and gives the focus back to its button.
      setTimeout(typeNow)
      return true
    },{drive:drive(),local,status:location()})
    refresh()
  }
  const historyButton=find('.history')
  const syncOnOpen=()=>{if(!syncing)void sync()}
  historyButton.onclick=()=>{showHistory();syncOnOpen()}
  historySwipe(root,dialog,historyButton,showHistory,syncOnOpen)
  function thumbnails(){
    const box=find('.chat-attachments')
    box.replaceChildren()
    images.forEach(({src},i)=>{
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
        const blob=await photoJpeg(file),src=await dataURL(blob)
        if(disposed)return
        images.push({src,blob})
        thumbnails()
      }
    }catch{error.textContent='Unable to prepare a photo. Try a smaller JPEG.'}
    finally{converting=false;refresh();resume()}
  }
  find('.photo-menu').onclick=()=>photoDialog(dialog,files,camera)
  find('.attach').onclick=()=>files.click()
  find('.camera').onclick=()=>camera.click()
  for(const el of [files,camera])el.onchange=()=>{void attach([...el.files]);el.value=''}
  input.onpaste=e=>{
    const list=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'))
    if(list.length){e.preventDefault();void attach(list)}
  }
  input.oninput=()=>{find('.send').disabled=busy()||!input.value.trim()&&!images.length}
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.repeat&&!e.isComposing&&!e.shiftKey&&(e.ctrlKey||e.metaKey||matchMedia('(pointer:fine)').matches)){
      e.preventDefault()
      void send()
    }
  }
  find('.stop').onclick=()=>request?.abort()
  find('.send').onclick=()=>send()
  async function send(approval){
    const draft=input.value,text=draft.trim(),photos=images
    if(busy()||dialog.open||(!text&&!images.length))return
    status.textContent=error.textContent=''
    if(sendNotice){error.textContent=sendNotice;return}
    const {ready,label,client,model,effort,names}=selection.current()
    if(!ready){
      refresh()
      error.textContent=connectProblems[Object.keys(names).length?0:1]
      return
    }
    if(!navigator.onLine){error.textContent='Reconnect to send. Your message is still here.';return}
    // A background sync can change the active model. Require another Send
    // after updating the displayed destination if that happened.
    const shown=find('.chat-controls').dataset
    if(shown.label!==label||shown.effort!==effort){
      refresh()
      error.textContent='The model or thinking level changed. Review it before sending.'
      return
    }
    const turn={id:crypto.randomUUID(),at:Math.max(Date.now(),(chat.turns.at(-1)?.at||0)+1),text,photos:images.length,answer:''}
    let out,timer
    function paint(){
      timer=null
      if(disposed)return
      const follow=atEnd()
      renderAnswer(out,turn.answer)
      if(follow)bottom()
    }
    try{
      check()
      const {context,labels}=sharedJournal(read(),chat.choice)
      if(context.length>maxContext)throw Error('Choose fewer meals or switch to a nutrient summary.')
      const {chats,limit,changed}=history??{}
      if(!temporary()&&!changed&&limit!=='all'&&chats.length>=limit&&!chats.some(c=>c.id===chat.id)){
        const next=async choice=>{if(await decide(choice,changed))await send(approval)}
        keepDialog(dialog,{chats:chats.slice(limit-1),limit,synced:drive()&&!local,sending:true,
          keepAll:()=>next('all'),remove:()=>next(limit)})
        return
      }
      if(scopeChange&&(!approval||approval.context!==context||approval.model!==model||approval.effort!==effort||approval.label!==label)){
        const prior=recentMessages(chat.turns,priorTurns(chat.choice)).length/2
        sharingDialog(dialog,{reason:scopeChange,label,context,labels,prior,photos:photos.length,
          viewContext:openContext,send:()=>send({context,model,effort,label})})
        return
      }
      // A later change to the shared retention policy must never save an
      // exchange started while saving was disabled.
      if(temporary())chat.temporary=true
      request=new AbortController()
      const {signal}=request
      input.value=''
      images=[]
      thumbnails()
      refresh()
      if(!chat.turns.length)feed.replaceChildren()
      out=bubble(turn,true)
      bottom()
      status.textContent='Waiting for '+label+'…'
      const prior=await priorWithPhotos(chat.turns,priorTurns(chat.choice),maxPhotos-photos.length,async id=>{
        signal.throwIfAborted()
        const files=await gallery.read(chat.id,id,temporary())
        return Promise.all(files.map(dataURL))
      })
      signal.throwIfAborted()
      check()
      await client.chat({model,effort,text,images:photos.map(p=>p.src),context,history:prior},{signal,temporary:temporary(),validate(){
        const next=selection.current()
        if(disposed||next.model!==model||next.label!==label||next.effort!==effort||sharedJournal(read(),chat.choice).context!==context)
          throw Error('Chat changed. Review the context and model again.')
      },append:delta=>{
        if(disposed||signal.aborted)return
        if(!turn.answer)status.textContent='Replying…'
        turn.answer+=delta
        // Batch small deltas. Always flush the last fragment on completion or Stop.
        timer??=setTimeout(paint,80)
      }})
      signal.throwIfAborted()
      // The reply itself is not a live region, so say once that it is complete.
      status.textContent='Reply ready.'
    }catch(e){
      if(disposed)return
      status.textContent=''
      if(e.name==='ReviewCanceled')status.textContent=e.message
      else if(request?.signal.aborted)status.textContent='Stopped. Usage may still be billed.'
      else error.textContent=e.message
      if(!turn.answer){
        request=null
        input.value=draft
        images=photos
        thumbnails()
        render()
        if(e.name==='ReviewCanceled'&&!document.hidden)input.focus()
        resume()
        return
      }
      turn.stopped=true
    }finally{
      clearTimeout(timer)
      if(!disposed&&turn.answer){
        if(turn.stopped)out.insertAdjacentHTML('afterend','<small>Stopped</small>')
        paint()
      }
    }
    if(disposed)return
    request=null
    scopeChange=''
    chat.turns.push(turn)
    chat.title||=text.slice(0,70)||'Photo question'
    let saved=false
    if(!temporary()){
      try{await persist(updated(history,chat));saved=true}
      catch(e){error.textContent='This reply was not saved. '+e.message}
    }
    if(disposed)return
    if(photos.length){
      saving=true
      refresh()
      try{
        if(saved||temporary())await gallery.save(chat.id,turn.id,photos.map(p=>p.blob),temporary())
        if(disposed)return
        refreshPhotos(temporary()?[]:(await cache.inspect()).items)
        if(!disposed)await showPhotos(out.closest('.chat-turn').querySelector('.chat-photos'),turn)
      }catch{error.textContent='Photos could not be cached. Check browser storage.'}
      finally{saving=false}
    }
    refresh()
    resume()
  }
  render()
  function maySave(){
    check()
    if(paused||disposed)throw Error(pausedNotice)
  }
  const loaded=historyStore(slot,keys,undefined,maySave).then(value=>{
    if(disposed)return
    store=value
    chat=fresh(false)
    const old=value.initial
    local=browserOnly(old)||firstLocal()&&hasHistory(old)
    history=mergeChats(old)
    void purgeDeleted(history)
  }).catch(()=>{error.textContent='History unavailable. Chats are temporary until you reopen the journal.'})
    .finally(()=>{loading=false;refresh();if(autoSync)void sync()})
  function ready(){
    check()
    if(disposed||!history||!store||busy()||editing())throw Error('Chat is busy or unavailable. Try again shortly.')
  }
  async function migrationCount(){
    await loaded
    check()
    if(disposed||!history)throw Error('Chat history is unavailable. Reopen the journal and try again.')
    return paused?0:history.chats.length
  }
  async function stageMigration(count){
    await loaded
    ready()
    if(!firstLocal()||count&&(paused||count!==history.chats.length))
      throw Error('Chat history changed. Review the storage choice and try again.')
    if(!hasHistory(history))return
    if(paused){
      // Park this history without resuming it or changing its saved settings.
      const parking=await historyStore(slot,keys,undefined,()=>{
        check()
        if(disposed||!firstLocal())throw Error('Journal changed. Review the storage choice again.')
      })
      await parking.save({...parking.initial,deviceOnly:true})
      local=true
    }else await persist(history,true)
    if(count)return history
  }
  async function approveMigration(expected){
    await loaded
    ready()
    if(paused||!drive()||!local||JSON.stringify(history)!==JSON.stringify(expected))
      throw Error('Journal merged. Your saved chats stayed in this browser. Review sync in Chat history.')
    await persist(history,false)
    void sync()
  }
  async function backup({allowEmpty=false}={}){
    await loaded
    ready()
    if(!allowEmpty&&!history.chats.length&&!history.deleted.length)throw Error('No saved chats or deletions to export.')
    const before=history
    const file=await exportChats(before,keys)
    if(!await store.current())throw Error('History changed in another tab. Reload before exporting.')
    ready()
    if(before!==history)throw Error('Chats changed. Export again.')
    return file
  }
  async function review(file,pass,{verify=false}={}){
    maySave()
    const imported=await readChats(file,pass)
    await loaded
    ready()
    const before=history,upload=drive()&&!local
    const {next,changed,message}=planChats(before,imported)
    if(!changed&&!verify)return {message}
    const size=(await exportChats(next,keys)).length
    if(changed&&upload&&size>3500000)throw Error('Merged chats exceed the Drive limit. Pause chat sync first.')
    function guard(){
      ready()
      if(syncing||before!==history||upload!==(drive()&&!local))
        throw Error('Chat sync or history changed. Cancel and review the backup again.')
      const active=before.chats.find(c=>c.id===chat.id)
      if(active&&(input.value||images.length||active.turns.length!==chat.turns.length))
        throw Error('Finish or save your open chat draft before restoring chats.')
    }
    guard()
    const ids=new Set(before.chats.map(c=>c.id))
    const overlaps=imported.chats.filter(c=>ids.has(c.id)).length
    const counts='Saved chats: '+imported.chats.length+' · matching IDs: '+overlaps+' · deletion markers: '+imported.deleted.length+'.\n'
    const route=upload?'These changes and deletions will sync with Google Drive.':'Changes stay in this browser.'
    async function checkHistory(){
      guard()
      if(!await store.current())throw Error('Chats changed. Reopen the journal before importing.')
      guard()
    }
    async function verifyHistory(){
      const {initial}=await historyStore(slot,keys)
      const matches=changed?JSON.stringify(initial)===JSON.stringify({...next,deviceOnly:!upload}):
        !planChats(mergeChats(initial),imported).changed
      if(!matches||disposed||!await store.current())throw Error('Could not verify saved chats.')
    }
    return {
      changed,check:checkHistory,
      message:(verify?counts:'')+message+(changed?'\n'+route:''),
      async commit(){
        guard()
        if(!changed)return verifyHistory()
        saving=true
        refresh()
        try{
          // Preserve stamps and tombstones exactly. revise() is for local edits.
          await store.save({...next,deviceOnly:!upload})
          if(disposed)throw Error('Reopen the journal and verify saved chats.')
          history=next
          local=!upload
          state('')
          refreshConversation(before,next)
          if(verify)await verifyHistory()
          await purgeDeleted(next)
        }finally{saving=false;refresh()}
        void sync()
      }
    }
  }
  return {root,typeNow,show(){shown=true;refresh()},refreshPhotos,sync,migrationCount,stageMigration,approveMigration,backup,review,
    // The chat root can be detached while another tab in the app is visible.
    reloadState(){
      const saved=history?.chats.find(c=>c.id===chat.id)
      return {
        busy:busy()||syncing||dialog.open||!!policy?.open,
        draft:!!input.value||images.length>0,
        temporary:temporary()&&chat.turns.length>0,
        unsaved:chat.turns.length>0&&(saved?.turns.at(-1)?.id!==chat.turns.at(-1).id||
          JSON.stringify(saved.choice)!==JSON.stringify(chat.choice))
      }
    },
    model:()=>selection.current().model,
    async privacy(){
      await loaded
      return paused?{limit:0,local:true}:history&&{limit:history.limit,local}
    },
    async manageHistory(visible,changed){
      if(paused)throw Error(pausedNotice)
      await loaded
      if(disposed||!visible()||policy)return
      if(!store||!history||busy())throw Error('Chat is busy or unavailable. Try again shortly.')
      policy=document.createElement('dialog')
      policy.className='chat-dialog chat-policy'
      policy.setAttribute('aria-label','Chat history settings')
      document.body.append(policy)
      policy.onclose=()=>{policy.remove();policy=null;resume();changed()}
      historyDialog(policy,history,saveHistory,null,{drive:drive(),local,status:location()})
    },
    dispose(){
      policy?.close()
      gallery.reset()
      disposed=true
      onWaiting?.(false)
      request?.abort()
      dialog.close()
      images=[]
      history=store=chat=null
      root.replaceChildren()
      root.remove()
    }
  }
}
