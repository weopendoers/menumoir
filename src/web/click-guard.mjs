// A double-click must act once. When the first click changes what is under the
// pointer, such as a form closing over the page, the second one is dropped.
// Keyboard and scripted clicks have no detail and always pass.
const interval=500,distance=30

export function clickGuard(doc){
  let version=0,last
  function check(event){
    if(!event.detail)return
    const {timeStamp:at,clientX:x,clientY:y}=event
    const layer=event.target.closest('dialog')
    if(last&&at-last.at<interval&&Math.hypot(x-last.x,y-last.y)<distance&&(layer!==last.layer||version!==last.version)){
      event.preventDefault()
      event.stopImmediatePropagation()
    }else if(event.type==='click')last={at,x,y,layer,version}
  }
  // A press alone can open a native picker or move focus.
  doc.addEventListener('mousedown',check,true)
  doc.addEventListener('click',check,true)
  // Call when a dialog swaps its contents or a button changes its meaning in place.
  return ()=>{version++}
}
