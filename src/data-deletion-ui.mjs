const titles={data:'Delete all personal data',account:'Delete account'}
const stages={local:'This browser',drive:'Google Drive',vip:'OpenDoers service'}
const states={pending:'Waiting',working:'Deleting…',done:'Deleted',failed:'Needs attention',offline:'Waiting for a connection'}

function scopeText({kind,drive,vip}){
  const copies=drive?'this browser and your Menumoir files in Google Drive':'this browser'
  const records='This permanently deletes your saved journal, chats, photos, settings, API keys and saved access from '+copies+'. Usage counts turn off for all journals in this browser. Earlier totals remain for up to 90 days.'
  if(kind==='data'){
    const membership=scopeRecovery(vip,drive)?' This also removes online Password recovery for this journal.':
      vip?' Your personal data on the OpenDoers service is also deleted. Your Menumoir account and any VIP membership stay active.':
      drive?' Your Menumoir account stays active.':' You can start a new journal here anytime.'
    return records+membership
  }
  if(vip)return records+' It also removes your Menumoir account and ends any VIP access tied to it. Your Google account stays active.'
  if(drive)return records+' It also removes your Menumoir account. Your Google account stays active.'
  return records+' This browser-only journal has no online Menumoir account.'
}
const scopeRecovery=(vip,drive)=>vip&&!drive

export function deletionStatus({scope,steps={},busy=false}){
  const entries=Object.entries(stages)
    .filter(([key])=>key==='local'||scope[key])
    .map(([key,title])=>({title,state:steps[key]??'pending'}))
  const complete=entries.every(entry=>entry.state==='done')
  const offline=entries.some(entry=>entry.state==='offline')
  const partial=entries.some(entry=>entry.state==='done')
  const text=complete?'Deletion complete.':busy?'Deletion in progress.':offline
    ?(partial?'Some steps are complete. Reconnect to finish deletion.':'Reconnect to continue deletion.')
    :partial?'Some steps are complete. Retry to finish deletion.':'Deletion has steps left to complete.'
  return {entries,complete,text}
}

// Scope: {kind:'data'|'account', drive, vip, online, label?}.
// vip describes whether the OpenDoers service has a required deletion step.
// Progress: {scope, steps:{local,drive?,vip?}, busy?, message?, retry?}.
// Each step is 'pending', 'working', 'done', 'offline' or 'failed'.
// A retry value of true displays "Retry deletion". A string labels that action.
export function dataDeletionUI({onRequest,onRetry,document=globalThis.document}){
  const $=id=>document.getElementById(id)
  const dialog=$('dataDeletion'),close=$('deletionClose'),proceed=$('deletionProceed')
  const stepsList=$('deletionSteps'),status=$('deletionStatus')
  const verification=$('deletionVerification'),password=$('deletionPassword')
  let confirmation,action,busy=false,pending

  function fillScope(scope){
    $('deletionTitle').textContent=titles[scope.kind]
    $('deletionDescription').textContent=scopeText(scope)
    const label=$('deletionAccountLabel')
    label.hidden=!scope.label
    label.textContent=scope.label||''
  }
  function open(){
    if(dialog.open)return
    dialog.showModal()
    close.focus()
  }
  function finishConfirmation(confirmed){
    if(!confirmation)return
    const resolve=confirmation
    confirmation=null
    resolve(confirmed)
  }
  function confirm(scope){
    if(dialog.open||confirmation)return Promise.resolve(false)
    fillScope(scope)
    const network=$('deletionNetwork')
    network.hidden=scope.online!==false||!(scope.drive||scope.vip)
    network.textContent=network.hidden?'':'You’re offline. Remote steps require an internet connection and may need you to sign in again.'
    stepsList.hidden=true
    status.textContent=''
    close.textContent='Cancel'
    close.disabled=false
    proceed.textContent=titles[scope.kind]
    proceed.hidden=false
    proceed.className='outline danger'
    verification.hidden=!scope.localRecovery
    password.value=''
    proceed.disabled=!!scope.localRecovery
    busy=false
    action=()=>{
      finishConfirmation(scope.localRecovery?{passphrase:password.value}:true)
      dialog.close()
    }
    return new Promise(resolve=>{
      confirmation=resolve
      open()
    })
  }
  function showStatus(view,{openDialog=true}={}){
    finishConfirmation(false)
    const progress=deletionStatus(view)
    fillScope(view.scope)
    $('deletionNetwork').hidden=true
    stepsList.hidden=false
    stepsList.replaceChildren(...progress.entries.map(({title,state})=>{
      const row=document.createElement('div')
      const term=document.createElement('dt'),description=document.createElement('dd')
      term.textContent=title
      description.textContent=states[state]
      row.append(term,description)
      return row
    }))
    status.textContent=[progress.text,view.message].filter(Boolean).join(' ')
    busy=!!view.busy
    close.textContent=progress.complete?'Done':'Close'
    close.disabled=false
    proceed.hidden=!view.retry||busy||progress.complete
    proceed.disabled=false
    verification.hidden=true
    password.value=''
    proceed.textContent=typeof view.retry==='string'?view.retry:'Retry deletion'
    proceed.className='outline'
    action=()=>onRetry(view.scope)
    if(proceed.hidden&&document.activeElement===proceed)close.focus()
    if(openDialog)open()
  }
  function setPending(view){
    pending=view
    $('deletionPending').hidden=!view
    $('deletionPendingMessage').textContent=view?deletionStatus(view).text:''
  }

  dialog.addEventListener('cancel',()=>finishConfirmation(false))
  dialog.addEventListener('close',()=>{if(!dialog.open){password.value='';finishConfirmation(false)}})
  password.oninput=()=>{proceed.disabled=!password.value}
  close.onclick=()=>{
    finishConfirmation(false)
    dialog.close()
  }
  proceed.onclick=()=>{if(dialog.open&&!proceed.hidden&&!proceed.disabled&&!busy)action()}
  $('deletePersonalData').onclick=()=>onRequest('data')
  $('deleteAccount').onclick=()=>onRequest('account')
  $('deletionResume').onclick=()=>{if(pending)showStatus(pending)}
  return {confirm,showStatus,setPending}
}
