// Escape without a click since the last one: the browser asks in vain, closes
// the dialogs and reports it later. The page's capture listeners run first.
export function forceClose(document,...dialogs){
  const send=(dialog,type)=>{
    const event=new Event(type)
    let stopped=false
    event.stopImmediatePropagation=()=>{stopped=true}
    Object.defineProperty(event,'target',{value:dialog,configurable:true})
    document.dispatchEvent(event)
    if(!stopped)dialog.dispatchEvent(new Event(type))
  }
  for(const dialog of dialogs){
    send(dialog,'cancel')
    dialog.closeSilently()
  }
  for(const dialog of dialogs)send(dialog,'close')
}

// Same-document history with asynchronous traversal, plus a MutationObserver
// that reports the open attribute of fictional dialogs.
export function fakeBrowser(window,start='#daily'){
  const entries=[{hash:start,state:null}]
  let index=0,skip=0,observer,pending=[],scheduled=false
  const hashOf=url=>new URL(url,'https://example.test/').hash
  const now=()=>entries[index]
  function land(before,event){
    window.onpopstate?.(event)
    if(now().hash!==before||event.hash)setImmediate(()=>window.onhashchange?.())
  }
  function go(hash,replace){
    const before=now().hash
    if(hash===before&&!replace)return
    if(!replace)entries.splice(++index,Infinity,null)
    entries[index]={hash,state:null}
    land(before,{hash:hash!==before})
  }
  const history={
    get state(){return now().state},
    get length(){return entries.length},
    pushState(state,_title,url){
      entries.splice(index+1,Infinity,{hash:url===undefined?now().hash:hashOf(url),state})
      index++
    },
    replaceState(state,_title,url){entries[index]={hash:url===undefined?now().hash:hashOf(url),state}},
    forward(){
      setImmediate(()=>{
        if(index===entries.length-1)return
        const before=now().hash
        index++
        land(before,{})
      })
    },
    back(){
      setImmediate(()=>{
        const before=now().hash,next=index-1-skip
        skip=0
        if(next<0){history.left=true;return}
        index=next
        land(before,{})
      })
    }
  }
  const location={pathname:'/demo',search:'',
    get hash(){return now().hash},set hash(value){go(value)},
    get href(){return 'https://example.test/demo'+now().hash},
    replace:url=>go(hashOf(url),true)}
  function flush(){
    scheduled=false
    if(pending.length)observer?.(pending.splice(0))
  }
  class MutationObserver{
    constructor(callback){observer=callback}
    observe(){}
    takeRecords(){return pending.splice(0)}
  }
  return {history,location,MutationObserver,entries,index:()=>index,
    // Build earlier entries before the page starts.
    visit(hash){entries.splice(++index,Infinity,{hash,state:null})},
    // Browsers can pass over an entry added without a click.
    skipNext(){skip=1},
    changed(target){
      pending.push({target})
      if(!scheduled){scheduled=true;queueMicrotask(flush)}
    }}
}
