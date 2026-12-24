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
  const entry=$('repeatPass'),count=$('groupCount')
  let pending
  function showProgress(){
    const value=entry.value
    const validFormat=/^(?:[0-9a-f]{8}-){0,7}[0-9a-f]{0,8}$/.test(value)
    const complete=value.split('-').filter(group=>group.length===8).length
    const progress=validFormat?complete+' of 8 groups entered':
      'Use eight groups of eight characters (0–9 or lowercase a–f), separated by hyphens.'
    if(count.textContent!==progress)count.textContent=progress
  }
  entry.oninput=event=>{
    // Insert a separator during sequential typing only. Pasted text is checked verbatim.
    if(!event.isComposing&&event.inputType==='insertText'&&entry.selectionStart===entry.value.length&&
      /^(?:[0-9a-f]{8}-){0,6}[0-9a-f]{9}$/.test(entry.value))
      entry.value=entry.value.slice(0,-1)+'-'+entry.value.slice(-1)
    error.textContent=''
    showProgress()
  }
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
    count.textContent=''
    error.textContent=''
  }
  function cancel(){
    reset()
    dialog.close()
  }
  dialog.onclose=()=>{if(!dialog.open)reset()}
  function start({create=false,restore=false,recovered=false,legacy=false,requireCurrent=true,info}){
    pending={create,restore,recovered,key:generateRecoveryKey()}
    $('protectionTitle').textContent=create?'Save your recovery key':'Replace your journal key'
    $('protectionInfo').textContent=info
    $('rotationNote').hidden=create
    $('legacyNote').hidden=!legacy
    $('currentBox').hidden=create||!requireCurrent
    showKey()
    dialog.showModal()
  }
  function showKey(){
    pending.hidden=false
    form.reset()
    error.textContent=''
    count.textContent=''
    $('generatedKey').textContent=pending.key
    $('saveCopy').hidden=false
    $('offlineCopy').required=true
    $('checkCopy').hidden=true
    $('currentPass').required=entry.required=false
    $('protectNext').textContent='Hide key and verify'
  }
  $('recheckKey').onclick=()=>{
    if(!pending||pending.busy)return
    showKey()
    $('selectKey').focus()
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
      entry.required=true
      entry.value=''
      showProgress()
      $('protectNext').textContent=job.create?'Verify and create journal':'Verify and replace key'
      entry.focus()
      return
    }
    const entered=entry.value
    if(entered!==job.key){
      error.textContent='The copy does not match. Edit your entry, paste it again or choose Show key again to check your saved copy.'
      entry.focus()
      return
    }
    entry.value=''
    showProgress()
    const currentPass=$('currentPass').value
    $('currentPass').value=''
    job.busy=true
    try{await save({create:job.create,restore:job.restore,recovered:job.recovered,currentPass,newPass:entered})}
    finally{job.busy=false}
  }
  function leave(){
    $('password').value=''
    if(pending&&!pending.busy)cancel()
  }
  return {start,cancel,leave}
}
