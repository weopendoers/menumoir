// Touch events keep their original target when the modal opens during a drag.
export function historySwipe(root,dialog,button,show,onOpen){
  const view=root.ownerDocument.defaultView
  let start,settling=false
  const drawer=()=>dialog.open&&dialog.classList.contains('chat-drawer')
  const selected=()=>view.getSelection()?.isCollapsed===false
  const reveal=value=>dialog.style.setProperty('--reveal',value)
  function reset(){
    start=null
    settling=false
    dialog.removeAttribute('data-settling')
    dialog.style.removeProperty('--reveal')
  }
  function settle(open){
    settling=true
    dialog.setAttribute('data-settling','')
    reveal(open?1:0)
    // Reading animations flushes the transition. Reduced motion settles immediately.
    const slide=dialog.getAnimations().find(a=>a.transitionProperty==='transform')
    function finish(){
      if(!open&&drawer())dialog.close()
      reset()
    }
    if(slide)slide.finished.then(finish,reset)
    else finish()
  }
  function cancel(){
    if(start?.width&&drawer())settle(start.closing)
    start=null
  }
  dialog.addEventListener('close',reset)
  dialog.addEventListener('click',e=>{
    if(e.target===dialog&&drawer()&&!settling&&!button.disabled&&
      e.clientX>=dialog.getBoundingClientRect().right)settle(false)
  })
  root.addEventListener('touchstart',e=>{
    if(e.touches.length!==1)return cancel()
    if(settling||button.disabled||selected()||dialog.open&&!drawer())return
    if(e.target.closest('input,textarea,select,label,a,[contenteditable],.chat-compose,.chat-code,.chat-table,button:not(.chat-title)'))return
    const {clientX:x,clientY:y}=e.touches[0]
    // Leave system navigation at either edge alone.
    if(x<24||x>view.innerWidth-24)return
    start={x,y,time:e.timeStamp,closing:dialog.open}
  },{passive:true})
  root.addEventListener('touchmove',e=>{
    if(!start)return
    if(e.touches.length!==1||!e.cancelable||selected())return cancel()
    const {clientX,clientY}=e.touches[0]
    const dx=(clientX-start.x)*(start.closing?-1:1)
    if(!start.width){
      const dy=Math.abs(clientY-start.y)
      if(Math.max(Math.abs(dx),dy)<8)return
      if(dx<dy*1.5||dx<=0||e.timeStamp-start.time>350||button.disabled||
        dialog.open!==start.closing)return cancel()
      if(!start.closing)show()
      start.width=dialog.offsetWidth
    }
    e.preventDefault()
    start.distance=Math.max(0,Math.min(start.width,dx))
    const fraction=start.distance/start.width
    reveal(start.closing?1-fraction:fraction)
  },{passive:false})
  root.addEventListener('touchcancel',cancel)
  root.addEventListener('touchend',e=>{
    const drag=start
    start=null
    if(!drag?.width||!drawer())return
    const flick=drag.distance>=42&&e.timeStamp-drag.time<=200
    const commit=flick||drag.distance>=drag.width*.3
    const open=drag.closing?!commit:commit
    settle(open)
    if(open&&!drag.closing)onOpen()
  })
}
