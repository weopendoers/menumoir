import {setupUpdates} from './updates.mjs'

export function setupInstall(onStatus,reloadBlocker,manualRequired,updateAccess){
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
    document.getElementById('installTitle').textContent='App updates & offline'
    document.getElementById('instructions').hidden=standalone()
    document.getElementById('installLink').textContent=standalone()?'App updates & offline':'Install & updates'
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
  show.onManual=setupUpdates(report,()=>show(),reloadBlocker,manualRequired,updateAccess)
  return show
}
