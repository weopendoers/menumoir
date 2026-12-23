import {reloadUpdate} from './update-session.mjs'

export function setupInstall(onStatus,currentSession){
  const dialog=document.getElementById('install')
  const action=document.getElementById('installAction')
  const status=document.getElementById('installStatus')
  function report(label,message){
    onStatus(label)
    status.textContent=message
  }
  let pendingPrompt
  const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone
  function update(){
    action.hidden=!pendingPrompt||standalone()
    document.getElementById('offlineTitle').textContent=document.getElementById('installTitle').textContent=standalone()?'Menumoir on this device':'Install Menumoir'
    document.getElementById('instructions').hidden=standalone()
    document.getElementById('installLink').textContent=standalone()?'Offline access':'Install Menumoir'
  }
  update()
  function show(container=dialog){
    update()
    container.append(document.getElementById('installContent'))
    if(container===dialog)dialog.showModal()
  }
  document.getElementById('installLink').onclick=()=>show()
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
        const reload=banner.querySelector('button')
        reload.onclick=async()=>{
          reload.disabled=true
          try{await reloadUpdate(currentSession)}finally{reload.disabled=false}
        }
        report('Update ready','An update is ready. Save edits before reloading.')
      }
      controlled=true
    })
    navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(async registration=>{
      const notify=()=>{report('Updating…','Updating Menumoir…')}
      if(registration.waiting)notify()
      registration.addEventListener('updatefound',()=>{
        const worker=registration.installing
        worker?.addEventListener('statechange',()=>{
          if(worker.state==='installed'&&navigator.serviceWorker.controller)notify()
          if(worker.state==='redundant')report('Failed','Offline update failed. Reopen when online.')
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
      if(!registration.waiting)report('Ready','Ready for offline use. Drive sync and AI need a connection.')
    }).catch(()=>{report('Unavailable','Offline access unavailable. Enable site storage and reload.')})
  }else report('Unavailable','Use HTTPS and a supported browser for offline access.')
  return show
}
