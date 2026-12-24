export function loginSecret($,hidden){
  $('secretFields').hidden=hidden
  const password=$('password')
  password.required=!hidden
  if(hidden)password.value=''
}

// Keep the snapshot being authenticated fixed until the login task settles.
// Otherwise another tab can replace it while the old key is still deriving.
export function loginUpdates(refresh){
  let deferred
  return {
    changed(slot,busy){
      if(busy)deferred=slot
      else refresh()
    },
    settled(slot){
      const source=deferred
      deferred=undefined
      if(source===slot)refresh()
    }
  }
}

export function passphraseSetup($,save){
  const dialog=$('protect'),form=$('protection'),error=form.querySelector('.error')
  const next=$('newPass'),repeat=$('repeatPass'),current=$('currentPass')
  let pending
  for(const input of [next,repeat,current])input.oninput=()=>{error.textContent=''}
  function reset(){
    pending=null
    form.reset()
    error.textContent=''
  }
  function cancel(){
    reset()
    dialog.close()
  }
  dialog.onclose=()=>{if(!dialog.open)reset()}
  function start({create=false,restore=false,recovered=false,legacy=false,requireCurrent=true,info}){
    reset()
    pending={create,restore,recovered}
    $('protectionTitle').textContent=create?'Set a journal passphrase':'Change journal passphrase'
    $('protectionInfo').textContent=info
    $('rotationNote').hidden=create
    $('legacyNote').hidden=!legacy
    $('currentBox').hidden=create||!requireCurrent
    current.required=!$('currentBox').hidden
    $('protectNext').textContent=create?'Create journal':'Save passphrase'
    dialog.showModal()
    focus()
  }
  function focus(){
    if(!dialog.open)return
    const first=current.required?current:next
    first.focus()
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    const job=pending
    if(!job||!dialog.open||job.busy)return
    error.textContent=''
    const newPass=next.value
    if(Array.from(newPass.trim()).length<16){
      error.textContent='Use at least 16 characters for your new passphrase.'
      next.focus()
      return
    }
    if(newPass!==repeat.value){
      error.textContent='The passphrases don’t match.'
      repeat.focus()
      return
    }
    const currentPass=current.required?current.value:''
    job.busy=true
    try{await save({create:job.create,restore:job.restore,recovered:job.recovered,currentPass,newPass})}
    finally{job.busy=false}
  }
  function leave(){
    $('password').value=''
    if(pending?.busy)form.reset()
    else if(pending)cancel()
  }
  return {start,cancel,focus,leave}
}
