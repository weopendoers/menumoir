// Let Back and Escape close the top dialog, and only when it agrees. One history entry stands in front of the page
// while any dialog is open. Dialogs opened by every module are found by their
// open attribute, so new ones need no registration.
const mark='menumoirDialog'
const marked=()=>history.state?.[mark]===true

export function dialogBack(viewUrl){
  const open=[]
  const forced=new Map()
  let length=0,returning=false,restoring
  const observer=globalThis.MutationObserver&&new MutationObserver(update)
  observer?.observe(document,{subtree:true,attributes:true,attributeFilter:['open']})

  function track(records=[]){
    // Follow the opening order, including a dialog reopened above the others.
    for(const {target} of records){
      if(target.nodeName!=='DIALOG')continue
      const at=open.indexOf(target)
      if(at>=0)open.splice(at,1)
      if(target.open)open.push(target)
    }
    for(let i=open.length-1;i>=0;i--)if(!open[i].isConnected)open.splice(i,1)
  }
  function write(method){
    // Safari limits rapid history changes. The dialog itself still works.
    try{history[method]({[mark]:true},'',viewUrl())}catch{return}
    length=history.length
  }
  function update(records){
    track(records)
    if(returning||restoring||[...forced.values()].some(Boolean))return
    if(open.length&&!marked()){
      // Removing the entry later must not move the page behind the dialog.
      history.scrollRestoration='manual'
      write('pushState')
    }else if(!open.length&&marked()){
      returning=true
      history.back()
    }
  }
  // The entry just left is still ahead. Going back to it, instead of adding a
  // new one, keeps Back here when the person has not touched the page since.
  // Browsers pass over a page that adds an entry without a touch.
  function restore(){
    if(restoring)return
    restoring=setTimeout(restored,1000)
    history.forward()
  }
  function restored(){
    clearTimeout(restoring)
    restoring=null
    update()
  }
  // Ask the way Escape does, so each dialog keeps its own protection.
  function dismiss(dialog){
    if(dialog.dispatchEvent(new Event('cancel',{cancelable:true}))&&dialog.open)dialog.close()
    track(observer?.takeRecords())
    return !open.includes(dialog)
  }
  // Browsers let a page refuse Escape once per click, then close the dialog
  // anyway, sometimes with the ones below it. Put them back and ask the top one.
  document.addEventListener?.('cancel',event=>{
    const dialog=event.target
    // Also skips the cancel event of a closed file chooser.
    if(event.cancelable||dialog.nodeName!=='DIALOG')return
    event.stopImmediatePropagation()
    const scrolled=[dialog,...dialog.querySelectorAll('*')].filter(el=>el.scrollTop).map(el=>[el,el.scrollTop])
    forced.set(dialog,{focused:document.activeElement,scrolled})
  },true)
  document.addEventListener?.('close',event=>{
    const top=event.target
    if(!forced.has(top))return
    event.stopImmediatePropagation()
    if(forced.get(top)){
      for(const [dialog,view] of [...forced].reverse()){
        forced.set(dialog,null)
        if(!view||dialog.open||!dialog.isConnected)continue
        dialog.showModal()
        for(const [el,position] of view.scrolled)el.scrollTop=position
        view.focused?.focus({preventScroll:true})
      }
      if(top.open)dismiss(top)
      update()
    }
    forced.delete(top)
  },true)
  window.onpopstate=()=>{
    track(observer?.takeRecords())
    if(returning){
      returning=false
      return update()
    }
    if(marked())return restored()
    // A longer history means a new address, which the page handles itself.
    if(!open.length||history.length>length)return
    // Browsers can skip our entry and land on an earlier page.
    const url=new URL(viewUrl(),location.href).href
    const passed=location.href!==url
    if(passed)history.pushState(null,'',url)
    dismiss(open.at(-1))
    if(open.length&&!passed)restore()
    else update()
  }
  // An entry left by a reload has no dialog in front of it.
  if(globalThis.history?.state?.[mark])history.replaceState(null,'')
  return {
    // A new address was entered while a dialog was open. Stay on the current
    // page until every dialog agrees to close.
    hold(){
      track(observer?.takeRecords())
      if(!open.length)return false
      write('replaceState')
      return true
    },
    closeAll(){
      while(open.length)if(!dismiss(open.at(-1)))return false
      return true
    },
    visit(hash){
      if(globalThis.history&&marked())location.replace(hash)
      else location.hash=hash
    }
  }
}
