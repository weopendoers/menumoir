// Use a separate, short-lived window for Google Identity Services.
// The window hands the short-lived grant to the journal over a one-use channel.
export function connect(clientId){
  if(!clientId)throw Error('The site operator has not configured Google Drive yet.')
  if(!navigator.onLine)throw Error('Reconnect to the internet to link Google Drive.')
  if(!window.BroadcastChannel)throw Error('This browser cannot connect Drive. Try a current browser.')
  const nonce=crypto.randomUUID()
  const channel=new BroadcastChannel('menumoir-connect-'+nonce)
  const auth=new URL('./connect.html',document.baseURI)
  auth.hash=nonce
  return new Promise((resolve,reject)=>{
    let timer
    function finish(message){
      clearTimeout(timer)
      channel.close()
      if(message.token)resolve(message)
      else reject(Error(message.error||'Drive authorization canceled.'))
    }
    channel.onmessage=({data})=>{
      if(data?.ready)channel.postMessage({clientId})
      else if(data?.token||data?.error)finish(data)
    }
    timer=setTimeout(()=>finish({error:'Sign-in timed out. Allow pop-ups and reconnect Google Drive.'}),120000)
    window.open(auth,'_blank','noopener,noreferrer,popup,width=500,height=630')
  })
}
