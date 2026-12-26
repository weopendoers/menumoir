// Only the verified one-click navigation or a refresh of the same tab can
// receive the open journal key.
// No journal material goes into the URL, history, storage or a network request.
function exchange(worker,request,type='reload-access-v1'){
  return new Promise(resolve=>{
    const {port1,port2}=new MessageChannel()
    function finish(value){
      clearTimeout(timer)
      port1.close()
      resolve(value)
    }
    const timer=setTimeout(finish,1200)
    port1.onmessage=event=>finish(event.data)
    port1.onmessageerror=()=>finish()
    try{worker.postMessage({type,...request},[port2])}catch{finish()}
  })
}

function matches(a,b){
  return a&&b&&a.revision&&a.revision===b.revision&&a.lock===b.lock&&a.salt===b.salt&&a.slot===b.slot
}

export async function offerAccess(worker,token,current){
  const access=current()
  if(!access)return
  const {key,salt,revision,lock,slot}=access
  if(key?.extractable!==false||!revision)return
  await exchange(worker,{action:'offer',token,access:{key,salt,revision,lock,slot}})
  const cancel=()=>exchange(worker,{action:'cancel',token})
  try{
    const latest=current()
    if(!matches(access,latest)||latest.key!==key)throw Error('This session changed. Unlock and try again.')
    return cancel
  }catch(error){
    await cancel()
    throw error
  }
}

export function receiveAccess(service){
  const worker=service?.controller
  const token=new URL(window.location.href).searchParams.get('mm-reload')
  if(!worker||!token||document.hidden)return
  const build=document.querySelector('meta[name=app-build]').content
  let active=true
  const cancel=()=>{active=false}
  document.addEventListener('visibilitychange',cancel,{once:true})
  window.addEventListener('pagehide',cancel,{once:true})
  return async expected=>{
    if(!active||worker!==service.controller)return
    const access=await exchange(worker,{action:'claim',token,build})
    const accepted=active&&worker===service.controller&&!document.hidden&&document.hasFocus()&&
      matches(access,expected)&&access.key?.extractable===false
    cancel()
    if(accepted)return {key:access.key,salt:access.salt}
  }
}

// A refresh hands the key to the local service worker's memory as the page
// closes. The tab keeps a random token, which only its own refresh can use.
const refreshType='refresh-access-v1',refreshKey='menumoir-refresh-v1'
export function keepForRefresh(service,current,storage=window.sessionStorage){
  window.addEventListener('pagehide',()=>{
    try{
      storage.removeItem(refreshKey)
      const worker=service?.controller,access=worker&&current()
      if(!access||access.key?.extractable!==false)return
      const {key,salt,revision,lock,slot,until}=access,token=crypto.randomUUID()
      storage.setItem(refreshKey,token)
      // The page can be gone before a reply arrives, so none is requested.
      worker.postMessage({type:refreshType,action:'keep',token,until,access:{key,salt,revision,lock,slot}})
    }catch{}
  })
}
export function receiveRefresh(service,storage=window.sessionStorage){
  let token
  try{
    token=storage.getItem(refreshKey)
    storage.removeItem(refreshKey)
  }catch{}
  const worker=service?.controller
  // Reopening a closed tab can restore its token. That is not a refresh.
  if(!worker||!token||performance.getEntriesByType('navigation')[0]?.type!=='reload')return
  return async expected=>{
    const access=await exchange(worker,{action:'claim',token},refreshType)
    token=null
    if(!document.hidden&&access?.key?.extractable===false&&['revision','lock','salt','slot'].every(name=>access[name]===expected[name]))
      return {key:access.key,salt:access.salt}
  }
}
