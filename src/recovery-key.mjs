// Use the exact displayed text as a v1 passphrase, including the separators.
export function generateRecoveryKey(){
  const bytes=crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('').match(/.{8}/g).join('-')
}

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

// The pending key lives only in this dialog until verification or cancellation.
export function recoverySetup($,save){
  const dialog=$('protect'),form=$('protection'),error=form.querySelector('.error')
  let pending
  $('selectKey').onclick=()=>{
    const key=$('generatedKey'),doc=key.ownerDocument
    const range=doc.createRange()
    range.selectNodeContents(key)
    const selection=doc.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  }
  function reset(){
    pending=null
    $('generatedKey').textContent=''
    form.reset()
    error.textContent=''
  }
  function cancel(){
    reset()
    dialog.close()
  }
  dialog.onclose=()=>{if(!dialog.open)reset()}
  function start({create=false,recovered=false,legacy=false,requireCurrent=true,info}){
    reset()
    pending={create,recovered,key:generateRecoveryKey()}
    $('protectionTitle').textContent=create?'Save your recovery key':'Replace your journal key'
    $('protectionInfo').textContent=info
    $('rotationNote').hidden=create
    $('legacyNote').hidden=!legacy
    $('generatedKey').textContent=pending.key
    $('saveCopy').hidden=false
    $('offlineCopy').required=true
    $('checkCopy').hidden=true
    $('currentBox').hidden=create||!requireCurrent
    $('currentPass').required=$('repeatPass').required=false
    $('protectNext').textContent='Hide key and verify'
    dialog.showModal()
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    const job=pending
    if(!job||!dialog.open||job.busy)return
    error.textContent=''
    if(!$('offlineCopy').checked){
      error.textContent='Save a separate offline copy first.'
      return
    }
    if(!job.hidden){
      job.hidden=true
      $('generatedKey').textContent=''
      $('saveCopy').hidden=true
      $('checkCopy').hidden=false
      $('currentPass').required=!$('currentBox').hidden
      $('repeatPass').required=true
      $('repeatPass').value=''
      $('protectNext').textContent=job.create?'Verify and create journal':'Verify and replace key'
      $('repeatPass').focus()
      return
    }
    const entered=$('repeatPass').value
    $('repeatPass').value=''
    if(entered!==job.key){
      error.textContent='The copy does not match. Check all groups and hyphens, or cancel and start again.'
      $('repeatPass').focus()
      return
    }
    const currentPass=$('currentPass').value
    $('currentPass').value=''
    job.busy=true
    try{await save({create:job.create,recovered:job.recovered,currentPass,newPass:entered})}
    finally{job.busy=false}
  }
  function leave(){
    $('password').value=''
    if(pending&&!pending.busy)cancel()
  }
  return {start,cancel,leave}
}
