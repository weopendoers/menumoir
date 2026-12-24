const messages={
  denied:'Access could not be verified. Use the Password or Face ID for this journal.',
  expired:'Google verification expired. Sign in again.',
  unavailable:'Online recovery is unavailable. Please try again when connected.',
  changed:'Recovery settings changed. Close this screen and open Password recovery again.',
  questions:'Enter a distinct question and answer for each new or edited question.',
  answer:'That answer didn’t match. Try again or choose a different question.',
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

export function recoveryPanel($,{choose,verify,answer,save,cancel}){
  const dialog=$('passwordRecovery'),form=$('recoveryForm'),error=$('recoveryError')
  const list=$('recoveryFields'),choices=$('recoveryChoices'),submit=$('recoveryNext')
  let step
  function show(name,title,info,label){
    step=name
    form.reset()
    error.textContent=''
    list.replaceChildren()
    choices.hidden=name!=='choose'
    $('recoveryVerify').hidden=name!=='verify'
    $('recoveryPassword').required=name==='verify'
    $('recoveryFaceVerify').hidden=true
    $('recoveryQuestion').hidden=name!=='answer'
    $('recoveryAnswer').required=name==='answer'
    $('addQuestion').hidden=name!=='edit'
    submit.hidden=!label
    submit.textContent=label||''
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
  $('recoveryFace').onclick=()=>choose('face')
  $('recoveryGoogle').onclick=()=>choose('google')
  $('recoveryFaceVerify').onclick=()=>verify()
  $('recoveryAnswer').oninput=()=>$('recoveryError').textContent=''
  form.onsubmit=e=>{
    e.preventDefault()
    if(step==='verify')return verify($('recoveryPassword').value)
    if(step==='answer')return answer($('recoverySelect').value,$('recoveryAnswer').value)
    if(step==='edit')return save([...list.children].map(group=>{
      const [question,answer]=group.querySelectorAll('input')
      return {id:group.dataset.id,question:question.value,answer:answer.value||undefined}
    }))
  }
  return {
    close,
    choices({face,google,drive}){
      show('choose','Reset password',drive?
        'Use Face ID on this device or sign in to Google and answer a security question. For synced journals, connect the original Google Drive account.':
        'Use Face ID on an enrolled device that still holds your journal key, or sign in to the linked Google account and answer a security question. If neither is set up, you’ll need your Password.')
      $('recoveryFace').hidden=!face
      $('recoveryGoogle').hidden=!google
      if(!face&&!google)error.textContent='No Password reset method is available on this device.'
    },
    verify(face){
      show('verify','Password recovery','Verify that you can unlock this journal before viewing or changing its recovery settings.','Continue')
      $('recoveryFaceVerify').hidden=!face
      $('recoveryPassword').focus()
    },
    answer({questions,retryAt}){
      show('answer','Reset password','Choose one of the security questions you set for this journal.','Verify answer')
      $('recoverySelect').replaceChildren(...questions.map(({id,question})=>new Option(question,id)))
      if(retryAt)error.textContent='Too many attempts. Try again after '+retryTime(retryAt)+'.'
      $('recoveryAnswer').focus()
    },
    edit(questions,canLink){
      show('edit','Password recovery',canLink?
        'Add up to three questions. For an online reset, sign in with the linked Google account and answer any one. Use answers only you know. Menumoir stores salted answer verifiers and an encrypted journal key.':
        'Your journal has no online recovery questions. Link Google to add security questions, or set up Face ID in Privacy & Security.',
        canLink?'Save questions':'Link Google')
      $('addQuestion').hidden=!canLink
      for(const item of questions)row(item)
      updateAdd()
    },
    error(message){error.textContent=message},
    get open(){return dialog.open}
  }
}
