const $=id=>document.getElementById(id)
const hints={
  ask:'Check and save verified updates when online. You choose which version to use.',
  manual:'Only check for app releases when you ask. Your browser still manages the service worker.',
  automatic:'Check and prepare compatible updates when online. Switch after you close all Menumoir windows and reopen.'
}
export function requestChoice(worker,action,state,extra={}){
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
    port1.onmessage=e=>finish(e.data)
    try{worker.postMessage({type:'app-choice-v1',action,revision:state?.revision,...extra},[port2])}
    catch{finish({error:'Update controls unavailable. Save your work and reopen.'})}
  })
}
export function changes(current,pending){
  const from=current.history.at(-1).version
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
  add(box,'strong','Release '+item.version+' · '+item.title)
  add(box,'p',item.changes)
  add(box,'p','Privacy · '+item.privacy)
  add(box,'p','Cost · '+item.cost)
}

export function setupUpdates(report,show){
  let service
  try{service=navigator.serviceWorker}catch{}
  const view=$('appUpdates'),mode=$('updateMode')
  const banner=$('updateBanner'),result=$('updateResult'),root=$('updateDetails')
  const build=document.querySelector('meta[name=app-build]').content
  let state,busy=false,refresh=false
  if(!service||!window.isSecureContext){
    report('Unavailable','Use HTTPS and a supported browser for offline access and version choices.')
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
    // The installation panel also lives inside the journal preferences form.
    // Locking resets that form, so its default must match the saved choice.
    for(const option of mode.options)option.defaultSelected=option.value===state.mode
    mode.value=state.mode
    $('modeHint').textContent=hints[state.mode]
    banner.hidden=!(planned||offer||warning)
    banner.querySelector('span').textContent=warning||(planned?'Version change scheduled for next launch.':'A verified app update is available.')
    report(planned?'Scheduled':offer?'Review':warning?'Check':'Ready','Current build '+current.build+' · Ready offline')
    root.replaceChildren()
    if(warning)add(root,'p',warning)
    if(checked)add(root,'p','Last checked '+new Date(checked).toLocaleString())
    if(planned){
      add(root,'strong','Next launch · '+state[planned].build)
      add(root,'p','Save edits and finish pending work. Close every Menumoir tab and app window, then reopen. Your journal stays in place. Session keys are not transferred.')
      button(root,'Cancel version change','cancel')
    }
    if(pending){
      const compatible=pending.compatibility===current.compatibility
      add(root,'h3',skip?'Skipped update':defer?'Reminder set for '+new Date(later).toLocaleString():'Changes since your version')
      if((state.highest&&pending.hash!==state.highest.hash)||pending.history.at(-1).version<=current.history.at(-1).version)
        add(root,'p','This release number was already seen with different files, or an earlier version is being offered. Review it before switching.')
      else if(!pending.history.some(item=>item.version===current.history.at(-1).version))
        add(root,'p','The available release history may be incomplete.')
      for(const item of changes(current,pending))note(root,item)
      details(root,'Verified download',pending)
      if(!compatible)add(root,'p','Different data format. Switching is blocked. Keep an encrypted backup and review migration instructions.')
      if(!planned){
        const row=add(root,'div','','update-actions')
        if(compatible)button(row,'Use on next launch','accept',pending.hash,'primary')
        if(!skip&&!defer)button(row,'Remind tomorrow','later',pending.hash)
        if(!skip)button(row,'Skip this version','skip',pending.hash,'link')
      }
    }
    const installed=details(root,'Current version',current)
    note(installed,current.history.at(-1))
    if(previous){
      const backup=details(root,'Previous version',previous)
      add(backup,'p','Switching back changes only the app. It cannot undo journal edits or server changes. Back up first. Automatic checks will stop.')
      if(!planned&&previous.compatibility===current.compatibility)button(backup,'Use previous version on next launch','rollback',previous.hash)
    }
  }
  async function run(action,extra){
    if(busy){refresh=true;return}
    busy=true
    const focus=view.contains(document.activeElement)?document.activeElement:null
    const disable=value=>view.querySelectorAll('button,select').forEach(control=>control.disabled=value)
    disable(true)
    result.className=''
    result.textContent=action==='check'?'Checking release and verifying files…':action==='verify'?'Verifying saved files…':''
    try{
      const next=await requestChoice(service.controller,action,state,extra)
      if(next.current.build!==build){
        view.hidden=true
        report('Reopen','The saved app differs from this tab. Save edits, close all windows and reopen.')
        return
      }
      state=next
      render()
      result.textContent=action==='verify'?'All saved app files passed SHA-256 verification.':
        action==='check'&&!state.pending?'You have the latest build.':action==='mode'?'Preference saved.':''
    }catch(e){
      if(!state)report('Unavailable',e.message)
      else{
        mode.value=state.mode
        result.className='error'
        result.textContent=e.message
        if(action!=='status'){
          try{state=await requestChoice(service.controller,'status');render()}catch{}
        }
      }
    }finally{
      disable(false)
      $('checkUpdate').disabled=!!state?.planned
      if(focus&&view.contains(focus)&&document.activeElement===document.body)focus.focus()
      else if(focus&&!focus.isConnected&&document.activeElement===document.body)root.querySelector('button,summary')?.focus()
      busy=false
      if(refresh){refresh=false;void run('status')}
    }
  }
  mode.onchange=()=>run('mode',{mode:mode.value})
  $('checkUpdate').onclick=()=>run('check')
  $('verifyUpdate').onclick=()=>run('verify')
  async function sync(){
    await run('status')
    if(state&&!view.hidden&&navigator.onLine&&!state.planned&&state.mode!=='manual')await run('poll')
  }
  service.addEventListener('message',e=>{
    if(e.source===service.controller&&e.data?.type==='app-choice-changed')void run('status')
  })
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&service.controller)void sync()})
  window.addEventListener('online',()=>{if(service.controller)void sync()})
  service.addEventListener('controllerchange',()=>{if(service.controller)void sync()})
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
    }).catch(()=>report('Unavailable','Offline access unavailable. Enable site storage and reload.'))
  }
}
