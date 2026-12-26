import {deviceName} from './device-name.mjs'

const messages={
  denied:'Access could not be verified. Use the Password or '+deviceName+' for this journal.',
  expired:'Google verification expired. Sign in again.',
  unavailable:'Online recovery is unavailable. Please try again when connected.',
  changed:'Recovery settings changed. Close this screen and open Password recovery again.',
  questions:'Enter a distinct question and answer for each new or edited question.',
  answer:'That answer didn’t match. Try it the way you first typed it, or choose a different question.',
  cooldown:'Too many attempts. Wait before trying another security question.'
}

export async function recoveryRequest(action,details,send=fetch){
  const response=await send('/oauth/recovery',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
    cache:'no-store',redirect:'error',body:JSON.stringify({action,...details}),signal:AbortSignal.timeout(25000)})
    .catch(()=>{throw Error(messages.unavailable)})
  const result=await response.json().catch(()=>null)
  if(!response.ok||!result){
    let message=messages[result?.error]??messages.unavailable
    if(result?.retryAt)message+=' Try again after '+retryTime(result.retryAt)+'.'
    throw Error(message)
  }
  return result
}
const retryTime=value=>new Date(value*1000).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})

export function recoveryPanel($,{choose,verify,answer,save,cancel,download,checkBackup,startOver,deleteSynced}){
  const dialog=$('passwordRecovery'),form=$('recoveryForm'),error=$('recoveryError')
  const list=$('recoveryFields'),choices=$('recoveryChoices'),submit=$('recoveryNext')
  let step,restoring,synced
  function show(name,title,info,label){
    step=name
    form.reset()
    error.textContent=''
    list.replaceChildren()
    choices.hidden=name!=='choose'
    $('recoveryErase').hidden=name!=='erase'
    $('recoveryConsent').required=name==='erase'
    $('recoveryDownload').hidden=name!=='erase'
    $('recoveryUnanswered').hidden=true
    $('recoveryBackup').hidden=name!=='backup'
    $('recoveryBackupFile').required=$('recoveryBackupPass').required=name==='backup'
    $('recoveryVerify').hidden=name!=='verify'
    $('recoveryPassword').required=name==='verify'
    $('recoveryFaceVerify').hidden=true
    $('recoveryQuestion').hidden=name!=='answer'
    $('recoveryAnswer').required=name==='answer'
    $('addQuestion').hidden=name!=='edit'
    submit.hidden=!label
    submit.textContent=label||''
    submit.className='primary wide'
    $('recoveryTitle').textContent=title
    $('recoveryIntro').textContent=info
    if(!dialog.open)dialog.showModal()
  }
  function close(){
    if(dialog.open)dialog.close()
  }
  dialog.onclose=()=>{
    if(dialog.open)return
    step=undefined
    form.reset()
    error.textContent=''
    list.replaceChildren()
    cancel()
  }
  function row(item={}){
    const group=document.createElement('fieldset')
    group.dataset.id=item.id||''
    const question=document.createElement('input')
    question.required=true
    question.maxLength=160
    question.value=item.question||''
    const answer=document.createElement('input')
    answer.type='password'
    answer.autocomplete='off'
    answer.maxLength=400
    answer.required=!item.id
    const label=(text,input)=>{
      const el=document.createElement('label')
      el.textContent=text
      el.append(input)
      return el
    }
    const legend=document.createElement('legend')
    legend.textContent='Security question'
    const remove=document.createElement('button')
    remove.type='button'
    remove.className='outline'
    remove.textContent='Remove question'
    remove.onclick=()=>{
      group.remove()
      updateAdd()
      $('addQuestion').focus()
    }
    question.oninput=()=>{answer.required=!item.id||question.value.trim()!==item.question}
    group.append(legend,label('Question',question),label(item.id?'New answer (optional unless the question changes)':'Answer',answer),remove)
    list.append(group)
    updateAdd()
    return question
  }
  function updateAdd(){
    $('addQuestion').disabled=list.children.length>=3
  }
  $('addQuestion').onclick=()=>{if(list.children.length<3)row().focus()}
  // Offered only after Google confirmed the account of this locked journal.
  function lost(details,forgotten=false){
    synced=details
    show('lost',forgotten?'Start again without this journal':'This Password cannot be reset',
      (forgotten?'Without the right answer or the Password, nobody can open this journal, including OpenDoers. ':
        details.label+' has no security questions for this journal. Without the Password, nobody can open it, including OpenDoers. ')+
      'First look for another device or browser where it still opens. You can keep using it there. '+
      'If there is none, you can delete the journal and start a new one. To keep everything as it is, choose Cancel.','Delete and start again')
    submit.className='outline wide'
  }
  $('recoveryUnanswered').onclick=()=>lost(synced,true)
  function eraseSynced(){
    show('erase','Delete the locked journal','This deletes the journal of '+synced.label+' for good, also from your other devices when they next connect. '+
      'Meals that are only on one device are lost too. '+(synced.copy?'Download an encrypted copy first. If you remember its Password, you can import that copy later. ':'')+
      'Google asks you to sign in once more before the files in Google Drive are deleted.','Delete journal')
    $('recoveryDownloaded').textContent=''
    $('recoveryDownload').hidden=!synced.copy
    submit.className='outline danger wide'
    $('recoveryConsentText').textContent='Delete this journal with its chats and photos from Google Drive and this browser'
    $('recoveryConsent').focus()
  }
  function erase(restore,checked=''){
    restoring=restore
    synced=null
    $('recoveryDownloaded').textContent=''
    show('erase',restore?'Restore a backup':'Start a new journal',checked+'Download an encrypted copy of the locked journal first. If you remember its Password, you can import that copy later. '+
      'Next, set a Password for the '+(restore?'restored':'new')+' journal. Nothing is erased until then.','Continue')
    $('recoveryConsentText').textContent='Erase the locked journal and its saved chats and photos from this browser'
    $('recoveryDownload').focus()
  }
  $('recoveryRestore').onclick=()=>{
    show('backup','Restore a backup','You need the backup file (.enc) and the Password it had when it was made. Menumoir checks both first. The locked journal stays as it is.','Check backup')
    $('recoveryBackupFile').focus()
  }
  $('recoveryBackupPass').oninput=()=>{error.textContent=''}
  $('recoveryBackupFile').onchange=async({target})=>{
    error.textContent=''
    if(!target.files.length)return
    await checkBackup(target.files[0])
    if(dialog.open)target.focus()
  }
  $('recoveryFresh').onclick=()=>erase(false)
  $('recoveryDownload').onclick=async()=>{
    error.textContent=''
    try{
      await download()
      $('recoveryDownloaded').textContent='Check your downloads for the .enc file before you continue.'
    }catch(e){error.textContent=e.message}
  }
  $('recoveryFace').onclick=()=>choose('face')
  $('recoveryGoogle').onclick=()=>choose('google')
  $('recoveryFaceVerify').onclick=()=>verify()
  $('recoveryAnswer').oninput=()=>$('recoveryError').textContent=''
  form.onsubmit=e=>{
    e.preventDefault()
    if(step==='lost')return eraseSynced()
    if(step==='verify')return verify($('recoveryPassword').value)
    if(step==='backup')return checkBackup($('recoveryBackupFile').files[0],$('recoveryBackupPass').value)
      .then(()=>{if(dialog.open)$(step==='erase'?'recoveryDownload':'recoveryBackupPass').focus()})
    if(step==='erase'){
      if($('recoveryConsent').checked)return synced?deleteSynced():startOver(restoring)
      error.textContent='Select the checkbox to confirm.'
      return
    }
    if(step==='answer')return answer($('recoverySelect').value,$('recoveryAnswer').value)
    if(step==='edit')return save([...list.children].map(group=>{
      const [question,answer]=group.querySelectorAll('input')
      return {id:group.dataset.id,question:question.value,answer:answer.value||undefined}
    }))
  }
  return {
    close,
    choices({face,google,drive,linked,fresh,blocked}){
      const reset=face||google&&(drive||linked)
      show('choose',reset?'Reset password':'Forgot your Password?',!reset?'':drive?
        (face?'Use '+deviceName+' on this device, or sign in with the Google account of this journal. ':'Sign in with the Google account of this journal. ')+
          'Google can reset the Password only if you set up security questions earlier. If there are none, Menumoir tells you and offers a new start. Nothing is deleted by signing in.':
        'Use '+deviceName+' on an enrolled device that still holds your journal key, or sign in to the linked Google account and answer a security question.')
      $('recoveryFace').hidden=!face
      $('recoveryGoogle').hidden=!google
      // An older browser may have failed to save that Google was linked.
      $('recoveryGoogle').textContent=drive||linked?'Continue with Google':'I set up security questions with Google'
      $('recoveryLost').textContent='Without the Password'+(reset?' or a reset':'')+
        ', nobody can read the entries in this journal, including OpenDoers. '+(reset?'':'No reset method is set up on this device. ')+
        (fresh?'You can restore a backup if you know the Password it had when it was made, or start a new journal.':blocked)
      $('recoveryRestore').hidden=$('recoveryFresh').hidden=!fresh
    },
    checked:summary=>erase(true,summary+' '),
    verify(face){
      show('verify','Password recovery','Verify that you can unlock this journal before viewing or changing its recovery settings.','Continue')
      $('recoveryFaceVerify').hidden=!face
      $('recoveryPassword').focus()
    },
    lost,
    answer({questions,retryAt},details){
      synced=details
      show('answer','Reset password','Choose one of the security questions you set for this journal.','Verify answer')
      $('recoverySelect').replaceChildren(...questions.map(({id,question})=>new Option(question,id)))
      $('recoveryUnanswered').hidden=!details
      if(retryAt)error.textContent='Too many attempts. Try again after '+retryTime(retryAt)+'.'
      $('recoveryAnswer').focus()
    },
    edit(questions,canLink){
      show('edit','Password recovery',canLink?
        'Add up to three questions. For an online reset, sign in with the linked Google account and answer any one. Use answers only you know. Capitals and extra spaces don’t matter. Menumoir stores salted answer verifiers and an encrypted journal key.':
        'Your journal has no online recovery questions. Link Google to add security questions, or set up '+deviceName+' in Privacy & Security.',
        canLink?'Save questions':'Link Google')
      $('addQuestion').hidden=!canLink
      for(const item of questions)row(item)
      updateAdd()
    },
    error(message){error.textContent=message},
    get open(){return dialog.open}
  }
}
