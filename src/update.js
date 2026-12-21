async function upgrade(){
  const sw=navigator.serviceWorker
  const reg=await sw.register('./sw.js',{scope:'./',updateViaCache:'none'})
  await reg.update()
  const worker=reg.installing||reg.waiting||reg.active
  if(!worker)throw Error()
  await new Promise((resolve,reject)=>{
    const check=()=>{
      if(worker.state==='activated')resolve()
      if(worker.state==='redundant')reject(Error())
    }
    worker.addEventListener('statechange',check)
    check()
  })
  location.replace('./')
}
upgrade().catch(()=>{document.querySelector('[role=status]').textContent='Could not update. Reconnect and try again. Your saved journals are unchanged.'})
