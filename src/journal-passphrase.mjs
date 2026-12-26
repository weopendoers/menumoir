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
  const next=$('newPass'),repeat=$('repeatPass'),current=$('currentPass'),currentError=$('currentError')
  let pending
  for(const input of [next,repeat,current])input.oninput=clear
  function clear(){error.textContent=currentError.textContent=''}
  function reset(){
    pending=null
    form.reset()
    clear()
  }
  function cancel(){
    reset()
    dialog.close()
  }
  dialog.onclose=()=>{if(!dialog.open)reset()}
  function start({create=false,restore=false,recovered=false,requireCurrent=true,replace=false,offerCounts=false,info}){
    reset()
    pending={create,restore,recovered}
    const action=create?'Set a journal Password':recovered?'Reset password':'Change password'
    $('protectionTitle').textContent=action
    $('protectionInfo').textContent=info
    $('rotationNote').hidden=create
    $('countsSetup').hidden=!create||restore||replace||!offerCounts
    $('currentBox').hidden=create||!requireCurrent
    current.required=!$('currentBox').hidden
    $('protectNext').classList.toggle('danger',replace)
    $('protectNext').textContent=replace?'Erase and '+(restore?'restore':'start new'):create?'Create journal':recovered?'Reset password':'Save password'
    dialog.showModal()
    const first=current.required?current:next
    first.focus()
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    const job=pending
    if(!job||!dialog.open||job.busy)return
    clear()
    const newPass=next.value
    if(Array.from(newPass.trim()).length<6){
      error.textContent='Use at least 6 characters for your new Password.'
      next.focus()
      return
    }
    if(newPass!==repeat.value){
      error.textContent='The passwords don’t match.'
      repeat.focus()
      return
    }
    const currentPass=current.required?current.value:''
    job.busy=true
    const {create,restore,recovered}=job
    const skip=$('skipCounts')
    const setup=$('countsSetup').hidden?{}:{skipCounts:skip.checked}
    skip.disabled=true
    try{
      const {wrongCurrent}=await save({create,restore,recovered,currentPass,newPass,...setup})||{}
      if(wrongCurrent&&job===pending&&dialog.open){
        currentError.textContent=wrongCurrent
        current.focus()
        current.select()
      }
    }finally{job.busy=false;skip.disabled=false}
  }
  function leave(){
    $('password').value=''
    if(pending?.busy)form.reset()
    else if(pending)cancel()
  }
  return {start,cancel,leave}
}
