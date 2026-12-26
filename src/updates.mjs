import {offerAccess} from './reload-access.mjs'
import {activityScope} from './activity-scope.mjs'
import {verifyRelease} from './attest.mjs'
import {appVersion,displayVersion} from './versions.mjs'

const $=id=>document.getElementById(id)
const hints={
  ask:'Check and save verified updates when online. You choose which version to use.',
  manual:'Only check for app releases when you ask. Your browser still manages the service worker.',
  automatic:'Check and prepare compatible updates when online. Switch after you close all Menumoir windows and reopen.'
}
export function requestChoice(worker,action,state,extra={},onProgress=()=>{}){
  return new Promise((resolve,reject)=>{
    const {port1,port2}=new MessageChannel()
    function finish({state,error}){
      clearTimeout(timer)
      port1.close()
      if(state)resolve(state)
      else reject(Error(error))
    }
    const timer=setTimeout(()=>finish({error:action==='status'?
      'Update controls unavailable. Save edits, close all Menumoir windows and reopen online.':
      'Still waiting for a response. Reopen app updates to check the result.'}),action==='status'?6000:90000)
    port1.onmessage=({data})=>data.progress?onProgress(data.progress):finish(data)
    try{worker.postMessage({type:'app-choice-v1',action,revision:state?.revision,...extra,progress:true},[port2])}
    catch{finish({error:'Update controls unavailable. Save your work and reopen.'})}
  })
}
export function changes(current,pending){
  const from=sequence(current)
  const notes=pending.history.filter(note=>note.version>from)
  return notes.length?notes:[pending.history.at(-1)]
}
function add(parent,tag,text,style){
  const child=document.createElement(tag)
  if(text)child.textContent=text
  if(style)child.className=style
  parent.append(child)
  return child
}
function details(root,label,app){
  const info=add(root,'details')
  add(info,'summary',label+' · '+app.build)
  add(info,'strong','Source commit')
  add(info,'code',app.commit||'Unavailable for this build')
  add(info,'strong','Release manifest · SHA-256')
  add(info,'code',app.hash)
  const files=Object.values(app.resources)
  add(info,'p',files.length+' files · '+Math.ceil(files.reduce((sum,item)=>sum+item.bytes,0)/1024)+' KiB · Data format '+app.compatibility)
  return info
}
function note(root,item){
  const box=add(root,'div','','release-note')
  add(box,'strong','Version '+displayVersion(item)+' · '+item.title)
  add(box,'p',item.changes)
  add(box,'p','Privacy · '+item.privacy)
  add(box,'p','Cost · '+item.cost)
}

const sequence=app=>app.history.at(-1).version
function updateName(app){
  const value=appVersion(app)
  return value==='unavailable'?'Update':'Version '+value
}
const targetKey='menumoir-reload-target-v1'
const ticketParam='mm-reload'
function takeTarget(){
  // Only the first status read after a ticket navigation can confirm a switch.
  const url=new URL(window.location.href)
  const ticket=url.searchParams.get(ticketParam)
  if(url.searchParams.has(ticketParam)){
    url.searchParams.delete(ticketParam)
    try{window.history.replaceState(window.history.state,'',url.href)}catch{}
  }
  try{
    const target=window.sessionStorage.getItem(targetKey)
    window.sessionStorage.removeItem(targetKey)
    if(ticket&&target)return JSON.parse(target)
  }catch{}
}
function showProgress({phase,done,total}){
  const label={preparing:'Preparing update',checking:'Checking for updates',downloading:'Downloading files',verifying:'Verifying files',reloading:'Reloading Menumoir'}[phase]
  if(!label)return
  const panel=$('updateProgress'),bar=panel.querySelector('progress')
  panel.hidden=false
  if($('updatePhase').textContent!==label)$('updatePhase').textContent=label
  if(Number.isSafeInteger(total)&&total>0&&Number.isSafeInteger(done)&&done>=0&&done<=total){
    bar.max=total
    bar.value=done
    $('updateCount').textContent=done+' of '+total+' files'
  }else{
    bar.removeAttribute('value')
    $('updateCount').textContent=''
  }
}

export function setupUpdates(report,show,reloadBlocker=()=>'',manualRequired=()=>false,updateAccess){
  let service
  try{service=navigator.serviceWorker}catch{}
  const view=$('appUpdates'),mode=$('updateMode')
  const banner=$('updateBanner'),result=$('updateResult'),root=$('updateDetails')
  const build=document.querySelector('meta[name=app-build]').content
  const notice=$('updateNotice')
  const proof=$('attestProof'),list=$('attestList')
  notice.querySelector('button').onclick=()=>{notice.hidden=true}
  let state,busy=false,refresh=false,navigating=false,registration
  let target=takeTarget()
  function confirmLaunch(current){
    if(!target)return
    const switched=current?.build===build&&build===target.build&&current.hash===target.hash&&sequence(current)===target.version
    target=null
    notice.className=switched?'':'error'
    notice.hidden=false
    notice.querySelector('span').textContent=switched?
      'Menumoir updated.'+(appVersion(current)==='unavailable'?'':' You’re now using Version '+appVersion(current)+'.'):
      'Could not confirm the update. Check the current version in Install & updates before trying again.'
  }
  if(!service||!window.isSecureContext){
    confirmLaunch()
    report('Unavailable','To get the latest version, reload while online. Offline access and version choices need HTTPS and a supported browser.',true)
    return
  }
  banner.querySelector('button').onclick=show
  function button(row,label,action,hash,style='outline'){
    const control=add(row,'button',label,style)
    control.type='button'
    control.onclick=()=>run(action,{hash})
  }
  function render(){
    const {current,pending,previous,planned,skipped,later,checked,warning}=state
    const skip=pending&&skipped.includes(pending.hash),defer=pending&&later>Date.now()
    const offer=pending&&!skip&&!defer&&(state.mode!=='manual'||later)
    view.hidden=false
    $('attestCommit').textContent=current.commit||'Source commit unavailable for this build'
    // The installation panel also lives inside the journal preferences form.
    // Locking resets that form, so its default must match the saved choice.
    const paused=state.mode!=='manual'&&manualRequired()
    const choice=paused?'manual':state.mode
    for(const option of mode.options)option.defaultSelected=option.value===choice
    mode.value=choice
    const retry=planned?
      'To stay on this release, choose Cancel version change first. Then choose Check for updates to retry saving manual mode.':
      'Choose Check for updates to retry saving manual mode.'
    $('modeHint').textContent=paused?
      'Automatic checks paused here. Manual mode is not saved yet. Free up storage if needed. '+retry:hints[state.mode]
    banner.hidden=!(planned||offer||warning)
    banner.querySelector('span').textContent=warning||(planned?updateName(state[planned])+' scheduled for next launch.':
      offer?updateName(pending)+' is ready to review.':'')
    report(planned?'Scheduled':offer?'Review':warning?'Check':'Ready','Current version '+appVersion(current)+
      (previous&&sequence(previous)!==sequence(current)?' · Previous version '+appVersion(previous):'')+' · Ready offline')
    root.replaceChildren()
    if(warning)add(root,'p',warning)
    if(checked)add(root,'p','Last checked '+new Date(checked).toLocaleString())
    if(planned){
      add(root,'strong','Next launch · Version '+appVersion(state[planned]))
      add(root,'p','Save edits and finish pending work. Close every Menumoir tab and app window, then reopen. Your journal stays in place. Session keys are not transferred.')
      button(root,'Cancel version change','cancel')
    }
    if(pending){
      const compatible=pending.compatibility===current.compatibility
      add(root,'h3',skip?'Skipped update':defer?'Reminder set for '+new Date(later).toLocaleString():'Changes since your version')
      if((state.highest&&pending.hash!==state.highest.hash)||sequence(pending)<=sequence(current))
        add(root,'p','This update has different files than before, or an earlier version is being offered. Review it before switching.')
      else if(!pending.history.some(item=>item.version===sequence(current)))
        add(root,'p','The available release history may be incomplete.')
      for(const item of changes(current,pending))note(root,item)
      details(root,'Verified download',pending)
      if(!compatible)add(root,'p','Different data format. Switching is blocked. Keep an encrypted backup and review migration instructions.')
      if(planned!=='previous'){
        if(compatible)add(root,'p','Save your work and close other Menumoir windows first. Update & Reload can keep this journal unlocked in this window. To require a fresh unlock, lock your journal first. Session API keys are cleared.')
        const row=add(root,'div','','update-actions')
        if(compatible)button(row,'Update & Reload','reload',pending.hash,'primary')
        if(!planned){
          if(compatible)button(row,'Use on next launch','accept',pending.hash)
          if(!skip&&!defer)button(row,'Remind tomorrow','later',pending.hash)
          if(!skip)button(row,'Skip this version','skip',pending.hash,'link')
        }
      }
    }
    const installed=details(root,'Current version '+appVersion(current),current)
    note(installed,current.history.at(-1))
    if(current.history.length>1){
      const history=add(root,'details')
      add(history,'summary','Version history')
      add(history,'p','Original notes use the old release numbers. Releases 1–9 are versions 0.1–0.9. Release 10 is version 1.')
      for(const item of current.history.slice(0,-1).reverse())note(history,item)
    }
    if(previous){
      const backup=details(root,'Previous version '+appVersion(previous),previous)
      add(backup,'p','Switching back changes only the app. It cannot undo journal edits or server changes. Back up first. Automatic checks will stop.')
      if(!planned&&previous.compatibility===current.compatibility)button(backup,'Use previous version on next launch','rollback',previous.hash)
    }
  }
  // After an update the earlier worker stays until every window closes. Let the
  // worker of this same release take over between update actions. It ignores
  // the request when it belongs to a version the person has not chosen.
  function matchWorker(){
    if(!busy&&!navigating)registration?.waiting?.postMessage({type:'match-worker-v1',build})
  }
  async function watchWorker(){
    registration=await service.getRegistration?.()
    registration?.addEventListener('updatefound',()=>{
      const worker=registration.installing
      worker?.addEventListener('statechange',()=>{if(worker.state==='installed')matchWorker()})
    })
    matchWorker()
  }
  function problem(message,focus=false){
    result.className='error'
    result.textContent=message
    if(focus)result.focus()
  }
  function blocked(){
    const reason=reloadBlocker()||(document.hidden||view.checkVisibility?.()===false?'Return to app updates and try again.':'')
    if(reason)problem(reason,true)
    return !!reason
  }
  function fallback(){
    const step=state.planned?'The change is scheduled.':'Choose “Use on next launch”.'
    problem('One-click reload is unavailable. '+step+' Save edits, close every Menumoir window and reopen.',true)
  }
  async function navigate(worker,next){
    const {pending}=state
    if(worker!==service.controller||refresh||next.pending?.hash!==pending.hash||next.current.hash!==state.current.hash)
      throw Error('The version or choice changed. Review the latest details and try again.')
    if(typeof next.reloadTicket!=='string'||!next.reloadTicket)return fallback()
    const url=new URL(window.location.href)
    url.searchParams.set(ticketParam,next.reloadTicket)
    if(blocked())return
    let cancel
    if(updateAccess&&pending.resources['reload-access.mjs']){
      cancel=await offerAccess(worker,next.reloadTicket,updateAccess)
      if(blocked())return cancel?.()
      if(worker!==service.controller||refresh){
        await cancel?.()
        throw Error('Update state changed. Review the latest version and retry.')
      }
    }
    try{
      window.sessionStorage.setItem(targetKey,JSON.stringify({build:pending.build,version:sequence(pending),hash:pending.hash}))
      window.location.replace(url.href)
    }catch{
      await cancel?.()
      try{window.sessionStorage.removeItem(targetKey)}catch{}
      return fallback()
    }
    navigating=true
    showProgress({phase:'reloading'})
  }
  async function run(action,extra){
    if(busy){if(action==='status')refresh=true;return}
    const log=activityScope()
    let checked=false,downloaded=false
    function progress(value){
      if(value.phase==='checking')checked=true
      if(value.phase==='downloading')downloaded=true
      showProgress(value)
    }
    const reload=action==='reload',background=action==='status'||action==='poll'
    if(reload&&blocked())return
    busy=true
    const focus=view.contains(document.activeElement)?document.activeElement:null
    const disable=value=>view.querySelectorAll('button,select,input').forEach(control=>control.disabled=value)
    function unlock(){
      $('updateProgress').hidden=true
      disable(false)
      $('checkUpdate').disabled=!!state?.planned
      if(focus&&view.contains(focus)&&document.activeElement===document.body)focus.focus()
      else if(focus&&!focus.isConnected&&document.activeElement===document.body)root.querySelector('button,summary')?.focus()
      busy=false
      if(refresh){refresh=false;return run('status')}
      matchWorker()
    }
    disable(true)
    if(!background){
      result.className=''
      result.textContent=''
      if(['check','verify','reload','accept','rollback'].includes(action)){
        showProgress({phase:action==='check'?'checking':reload?'preparing':'verifying'})
        $('updateProgress').scrollIntoView({block:'nearest'})
      }
    }
    try{
      const worker=service.controller
      if(action==='attest'){
        result.textContent='Checking release signature…'
        const bundle=proof.files[0],checksums=list.files[0]
        if(bundle&&checksums)proof.value=list.value=''
        await verifyRelease(bundle,checksums,state.current)
        showProgress({phase:'verifying'})
      }
      // A failed preference write can leave the worker in automatic mode.
      // A user check must not schedule an automatic switch under that policy.
      let current=state
      if(action==='check'&&manualRequired()&&current?.mode!=='manual'){
        current=await requestChoice(worker,'mode',state,{mode:'manual'})
        if(current.mode!=='manual'||service.controller!==worker||current.current.build!==build)
          throw Error('Manual mode could not be confirmed. Reopen and try again.')
      }
      const next=await requestChoice(worker,action,current,extra,progress)
      if(action==='attest'&&(worker!==service.controller||next.revision!==state.revision||
        next.verifiedHash!==state.current.hash||next.current.hash!==state.current.hash))
        throw Error('The saved release changed or verification is unavailable. Reopen and try again.')
      if(state&&state.current.hash!==next.current.hash)result.textContent=''
      if(downloaded)log('downloaded')
      else if(checked||action==='check')log('checked')
      if(action==='verify')log('verified')
      if(action==='attest')log('signed')
      if(next.planned&&state?.planned!==next.planned&&action!=='status')log('scheduled')
      if(action==='status')confirmLaunch(next.current)
      if(next.current.build!==build){
        view.hidden=true
        report('Reopen','The saved app differs from this tab. Save edits, close all windows and reopen.')
        return
      }
      if(reload){
        // Record intent, never a successful switch before the next page confirms it.
        await log('switching')
        await navigate(worker,next)
        return
      }
      state=next
      render()
      if(action==='attest'){
        result.textContent='Verified the GitHub Actions signature for weopendoers/menumoir on main, commit '+next.current.commit+
          ', and all '+Object.keys(next.current.resources).length+' current offline files.'
        result.focus()
      }else if(!background)result.textContent=action==='verify'?'All saved app files passed SHA-256 verification.':
        action==='check'&&!state.pending?'You have the latest build.':action==='mode'?'Preference saved.':''
    }catch(e){
      if(action==='status')confirmLaunch()
      else log(action==='attest'?'unsigned':'updateFailed')
      if(!state)report('Unavailable',e.message)
      else{
        mode.value=manualRequired()?'manual':state.mode
        if(!background||!result.textContent){
          // Older workers reject unknown actions as invalid or stale (when queued).
          const legacy=/^(Unsupported or damaged|Still waiting)/.test(e.message)||
            state.planned&&e.message.startsWith('The version or choice changed in another window.')
          if(reload&&legacy)fallback()
          else if(action==='attest'&&legacy)problem('The offline worker may be older than this screen. Save your work, close all Menumoir windows once, reopen and verify again.',true)
          else problem(e.message,reload||action==='attest')
        }
        if(!background)refresh=true
      }
    }finally{
      // If navigation was cancelled by the browser, let the user retry.
      if(navigating)setTimeout(()=>{
        navigating=false
        try{window.sessionStorage.removeItem(targetKey)}catch{}
        problem('Reload did not finish. Check the current version and try again.',true)
        unlock()
      },20000)
      else await unlock()
    }
  }
  mode.onchange=()=>run('mode',{mode:mode.value})
  $('checkUpdate').onclick=()=>run('check')
  $('verifyUpdate').onclick=()=>run('verify')
  proof.onchange=list.onchange=()=>{result.textContent=''}
  $('attestUpdate').onclick=()=>run('attest',{hash:state.current.hash})
  async function sync(){
    await run('status')
    // Respect the journal policy even when the service worker lost its preference.
    if(state&&!view.hidden&&navigator.onLine&&!state.planned&&state.mode!=='manual'&&!manualRequired())await run('poll')
  }
  service.addEventListener('message',e=>{
    if(e.source===service.controller&&e.data?.type==='app-choice-changed')void run('status')
  })
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&service.controller)void sync()})
  window.addEventListener('online',()=>{if(service.controller)void sync()})
  service.addEventListener('controllerchange',()=>{
    result.textContent=''
    if(service.controller)void sync()
  })
  void watchWorker().catch(()=>{})
  if(service.controller)void sync()
  else{
    service.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(registration=>{
      const worker=registration.installing
      function check(){
        if(!service.controller&&worker?.state==='redundant')report('Failed','Offline installation failed. Check storage and reconnect.')
      }
      worker?.addEventListener('statechange',check)
      check()
      if(registration.active&&!service.controller)report('Reopen','Save edits and reopen to use the installed version.')
    }).catch(()=>report('Unavailable','To get the latest version, reload while online. To use Menumoir offline, allow site storage in this browser.',true))
  }
  // The worker notifies other windows only. Adopt the confirmed revision here
  // without starting a poll. Queue a status refresh if another action is busy.
  return function onManual(next){
    if(!service.controller||next.mode!=='manual'||state&&next.revision<=state.revision)return
    if(busy||next.current.build!==build)return run('status')
    state=next
    render()
    $('checkUpdate').disabled=!!state.planned
  }
}
