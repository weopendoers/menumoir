// Keep the active meal view mounted so retaining a draft never replays an AI request.
// Leaving may not stop a charge, so say so while an AI request is running.
export const sentRequest=lost=>({title:'Leave while AI is working?',keep:'Keep waiting',discard:'Leave anyway',
  detail:'A request that was already sent may still cost money. If you leave now, you lose '+lost+'.'})
export function mealDismissal(dialog){
  let changed,waiting,notice,prompt,decision
  const beforeUnload=event=>{
    if(dialog.open&&changed?.()){
      event.preventDefault()
      event.returnValue=true
    }
  }
  function track(check,busy,{detail='Your unsaved meal changes will be lost.',field,back,
    title='Discard unsaved changes?',keep='Keep editing',discard='Discard changes'}={}){
    if(check&&!changed)window.addEventListener('beforeunload',beforeUnload)
    if(!check&&changed)window.removeEventListener('beforeunload',beforeUnload)
    changed=check
    waiting=busy
    notice={detail,field,back,title,keep,discard}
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
  function leave(action,{check=changed,detail=notice?.detail}={}){
    if(!dialog.open)return action()
    if(waiting?.())return
    if(!prompt&&!check?.())return action()
    decision=action
    if(prompt){
      prompt.querySelector('#meal-discard-detail').textContent=detail
      return
    }
    const focused=document.activeElement
    prompt=document.createElement('dialog')
    prompt.setAttribute('role','alertdialog')
    prompt.setAttribute('aria-labelledby','meal-discard-title')
    prompt.setAttribute('aria-describedby','meal-discard-detail')
    prompt.innerHTML=`<h2 id="meal-discard-title">${notice.title}</h2>
      <p id="meal-discard-detail">${detail}</p>
      <div class="actions">
        <button type="button" class="primary" autofocus>${notice.keep}</button>
        <button type="button" class="outline danger" data-discard>${notice.discard}</button>
      </div>`
    const retain=()=>{
      removePrompt()
      const field=notice.field?.()||(dialog.contains(focused)?focused:
        dialog.querySelector('[name=name], [name=description]')||dialog.querySelector('[data-do=close]'))
      field?.focus({preventScroll:true})
    }
    prompt.querySelector('[autofocus]').onclick=retain
    prompt.querySelector('[data-discard]').onclick=()=>{
      const action=decision
      removePrompt()
      action()
    }
    prompt.addEventListener('cancel',event=>{event.preventDefault();retain()})
    document.body.append(prompt)
    prompt.showModal()
  }
  // Back and Escape return one step where the view has one. Close leaves the meal.
  const back=close=>notice.back?notice.back():leave(close)
  return {track,clear,leave,back,dismissPrompt:removePrompt,active:()=>!!changed}
}
