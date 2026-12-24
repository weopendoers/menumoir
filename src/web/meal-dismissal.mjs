// Keep the active meal view mounted so retaining a draft never replays an AI request.
export function mealDismissal(dialog){
  let changed,waiting,prompt,decision
  const beforeUnload=event=>{
    if(dialog.open&&changed?.()){
      event.preventDefault()
      event.returnValue=true
    }
  }
  function track(check,busy){
    if(check&&!changed)window.addEventListener('beforeunload',beforeUnload)
    if(!check&&changed)window.removeEventListener('beforeunload',beforeUnload)
    changed=check
    waiting=busy
  }
  function removePrompt(){
    if(!prompt)return
    prompt.close()
    prompt.remove()
    prompt=decision=null
  }
  function clear(){
    track(null)
    removePrompt()
  }
  function leave(action,{check=changed,keep}={}){
    if(!dialog.open)return action()
    if(waiting?.())return keep?.()
    if(!prompt&&!check?.())return action()
    decision={action,keep}
    if(prompt)return
    const focused=document.activeElement
    prompt=document.createElement('dialog')
    prompt.setAttribute('role','alertdialog')
    prompt.setAttribute('aria-labelledby','meal-discard-title')
    prompt.setAttribute('aria-describedby','meal-discard-detail')
    prompt.innerHTML=`<h2 id="meal-discard-title">Discard unsaved changes?</h2>
      <p id="meal-discard-detail">Your unsaved meal changes will be lost.</p>
      <div class="actions">
        <button type="button" class="primary" autofocus>Keep editing</button>
        <button type="button" class="outline danger" data-discard>Discard changes</button>
      </div>`
    const retain=()=>{
      const {keep}=decision
      removePrompt()
      keep?.()
      const field=dialog.contains(focused)?focused:
        dialog.querySelector('[name=name], [name=description]')||dialog.querySelector('[data-do=close]')
      field?.focus({preventScroll:true})
    }
    prompt.querySelector('[autofocus]').onclick=retain
    prompt.querySelector('[data-discard]').onclick=()=>{
      const {action}=decision
      removePrompt()
      action()
    }
    prompt.addEventListener('cancel',event=>{event.preventDefault();retain()})
    document.body.append(prompt)
    prompt.showModal()
  }
  return {track,clear,leave,active:()=>!!changed}
}
