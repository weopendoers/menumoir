export function setupFeedback(){
  const dialog=document.getElementById('feedback')
  const form=document.getElementById('feedbackForm')
  const {category,message,email}=form.elements
  const fields=form.querySelector('fieldset')
  const send=form.querySelector('button')
  const status=dialog.querySelector('[role=status]')
  const error=dialog.querySelector('[role=alert]')
  const done=document.getElementById('feedbackDone')
  const bugHint=document.getElementById('feedbackBugHint')
  const build=document.querySelector('meta[name=app-build]').content
  let attempt

  for(const button of document.querySelectorAll('[data-open-feedback]'))
    button.addEventListener('click',()=>dialog.showModal())
  category.onchange=()=>{bugHint.hidden=category.value!=='bug'}
  message.oninput=()=>message.setCustomValidity('')
  function reset(){
    form.reset()
    message.setCustomValidity('')
    bugHint.hidden=done.hidden=true
    form.hidden=false
    status.textContent=error.textContent=''
    attempt=null
  }
  dialog.addEventListener('close',()=>{if(!dialog.open&&!fields.disabled)reset()})

  form.onsubmit=async event=>{
    event.preventDefault()
    if(fields.disabled)return
    const text=message.value.trim()
    message.setCustomValidity(text?'':'Enter a message before sending.')
    if(!form.reportValidity())return

    const body={category:category.value,message:text,email:email.value.trim(),build}
    const draft=JSON.stringify(body)
    if(attempt?.draft!==draft)attempt={draft,id:crypto.randomUUID()}
    fields.disabled=true
    error.textContent=''
    status.textContent='Sending feedback…'
    let sent=false
    try{
      const response=await fetch('/api/feedback',{
        method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',
        signal:AbortSignal.timeout(15000),body:JSON.stringify({...body,id:attempt.id})
      })
      if(response.status===429){
        error.textContent='Too many submissions right now. Wait a minute and try again.'
      }else if(response.status===201&&(await response.json()).received===true){
        sent=true
      }
    }catch{
      // The draft and submission ID stay available for a manual retry.
    }finally{
      fields.disabled=false
      status.textContent=''
      if(!dialog.open)reset()
      else if(sent){
        form.hidden=true
        done.hidden=false
        status.textContent='Thanks. Your feedback was sent to OpenDoers.'
        done.focus()
      }else{
        if(!error.textContent)error.textContent=navigator.onLine
          ?'Couldn’t send feedback. Your message is still here. Try again.'
          :'You’re offline. Reconnect and try again.'
        send.focus()
      }
    }
  }
}
