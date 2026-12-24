const commit='__PINNED_COMMIT__'
const $=id=>document.getElementById(id)
try{
  const previous=localStorage.getItem('menumoir-personal-commit')
  if(previous&&previous!==commit)throw Error()
  localStorage.setItem('menumoir-personal-commit',commit)
}catch{
  const message=document.createElement('p')
  message.setAttribute('role','alert')
  message.textContent='This address already holds another version or storage is blocked. Use a separate browser profile with site storage enabled.'
  document.body.replaceChildren(message)
  throw Error(message.textContent)
}
// The app has no runtime API. CSP independently denies document connections.
globalThis.fetch=async()=>{throw Error('Only manual, local journaling is available in this copy.')}
function localLink(event){
  const link=event.target.closest?.('a[href]')
  if(link&&new URL(link.href,location.href).origin!==location.origin)event.preventDefault()
}
for(const name of ['click','auxclick'])document.addEventListener(name,localLink,true)

export function setupInstall(onStatus){
  const dialog=$('install')
  const show=(container=dialog)=>{
    container.append($('installContent'))
    if(container===dialog)dialog.showModal()
  }
  $('installLink').onclick=()=>show()
  const status=(title,text)=>{
    onStatus(title)
    $('installStatus').textContent=text
  }
  async function prepare(){
    let timer
    try{
      const worker='/fixed-'+commit+'.js'
      const registration=await navigator.serviceWorker.register(worker)
      const ready=await Promise.race([navigator.serviceWorker.ready,
        new Promise((_,reject)=>{timer=setTimeout(reject,30000)})])
      if(ready.active?.scriptURL!==location.origin+worker||registration.scope!==location.origin+'/')throw Error()
      const cache=await caches.open('menumoir-personal-'+commit)
      if((await cache.keys()).length!==__PINNED_COUNT__)throw Error()
      status('Saved offline','App files saved. Reopen this address even with the local server stopped. Restart your file if the browser clears its cache.')
    }catch{
      status('Keep server running','Offline cache unavailable. Keep the local server running to reopen without internet. Check storage and reload to retry.')
    }finally{clearTimeout(timer)}
  }
  void prepare()
  return show
}
