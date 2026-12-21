export function setupInstall(){
  const dialog=document.getElementById('install')
  const action=document.getElementById('installAction')
  const status=document.getElementById('installStatus')
  let pendingPrompt
  const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone
  function update(){
    action.hidden=!pendingPrompt||standalone()
    document.getElementById('installTitle').textContent=standalone()?'Menumoir on this device':'Install Menumoir'
    document.getElementById('instructions').hidden=standalone()
    document.getElementById('installLink').textContent=standalone()?'Offline access':'Install Menumoir'
  }
  update()
  document.getElementById('installLink').onclick=()=>dialog.showModal()
  action.onclick=async()=>{
    if(!pendingPrompt)return
    await pendingPrompt.prompt()
    pendingPrompt=null
    update()
  }
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();pendingPrompt=event;update()})
  window.addEventListener('appinstalled',()=>{pendingPrompt=null;update()})
  if('serviceWorker' in navigator&&window.isSecureContext){
    let controlled=!!navigator.serviceWorker.controller
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(controlled){
        const banner=document.getElementById('updateBanner')
        banner.hidden=false
        banner.querySelector('button').onclick=()=>location.reload()
        status.textContent='An update is ready. Save edits before reloading.'
      }
      controlled=true
    })
    navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(async registration=>{
      const notify=()=>{status.textContent='Updating Menumoir…'}
      if(registration.waiting)notify()
      registration.addEventListener('updatefound',()=>{
        const worker=registration.installing
        worker?.addEventListener('statechange',()=>{
          if(worker.state==='installed'&&navigator.serviceWorker.controller)notify()
          if(worker.state==='redundant')status.textContent='Offline update failed. Reopen when online.'
        })
      })
      let checked=Date.now()
      document.addEventListener('visibilitychange',()=>{
        if(!document.hidden&&navigator.onLine&&Date.now()-checked>300000){
          checked=Date.now()
          registration.update().catch(()=>{})
        }
      })
      await navigator.serviceWorker.ready
      if(!registration.waiting)status.textContent='Ready for offline use. Drive sync and AI need a connection.'
    }).catch(()=>{status.textContent='Offline access unavailable. Enable site storage and reload.'})
  }else status.textContent='Use HTTPS and a supported browser for offline access.'
  return ()=>{update();dialog.showModal()}
}
