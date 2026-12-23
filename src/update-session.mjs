// Only the update banner can request a handoff. The history entry carries
// a single-use random reference, never a journal key or a passphrase.
function exchange(worker,message){
  return new Promise(resolve=>{
    const {port1,port2}=new MessageChannel()
    function finish(value){
      clearTimeout(timer)
      port1.close()
      resolve(value)
    }
    const timer=setTimeout(finish,1000)
    port1.onmessage=event=>finish(event.data)
    port1.onmessageerror=()=>finish()
    try{worker.postMessage(message,[port2])}catch{finish()}
  })
}

export async function reloadUpdate(current){
  try{
    const session=current()
    const worker=navigator.serviceWorker.controller
    if(session&&worker){
      const id=crypto.randomUUID()
      const saved=await exchange(worker,{type:'prepare-update',id,...session})
      const latest=current()
      if(!latest||latest.revision!==session.revision||latest.lock!==session.lock)return
      if(saved===true&&worker===navigator.serviceWorker.controller){
        history.replaceState({...history.state,menumoirUpdate:id},'')
      }
    }
  }catch{} // A browser without key cloning can still install the update.
  location.reload()
}

export function updateReference(){
  try{
    if(!history.state?.menumoirUpdate)return
    const {menumoirUpdate,...state}=history.state
    history.replaceState(state,'')
    if(!document.hidden&&performance.getEntriesByType('navigation')[0]?.type==='reload')return menumoirUpdate
  }catch{}
}

export async function takeUpdate(id,revision,lock){
  const worker=navigator.serviceWorker?.controller
  if(!id||!worker||document.hidden)return
  try{return await exchange(worker,{type:'take-update',id,revision,lock})}catch{}
}
