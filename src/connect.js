const nonce=location.hash.slice(1)
history.replaceState(null,'',location.pathname)
const statusText=document.getElementById('result')
const next=document.getElementById('continue')
const scope='https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file'
if(!/^[0-9a-f-]{36}$/.test(nonce)){
  statusText.textContent='Choose Connect Google Drive from Menumoir.'
}else{
  const channel=new BroadcastChannel('menumoir-connect-'+nonce)
  let sent=false
  function finish(data){
    if(sent)return
    sent=true
    next.disabled=true
    channel.postMessage(data)
    channel.close()
    statusText.textContent=data.error||'Connected. Return to Menumoir.'
    window.close()
  }
  document.getElementById('cancel').onclick=()=>finish({error:'Google sign-in canceled.'})
  window.addEventListener('pagehide',()=>{if(!sent)channel.postMessage({error:'Connection window closed.'})})
  channel.onmessage=({data})=>{
    if(!data.clientId)return
    channel.onmessage=null
    const script=document.createElement('script')
    script.src='https://accounts.google.com/gsi/client'
    script.onerror=()=>finish({error:'Google sign-in could not load. Check your connection.'})
    script.onload=()=>{
      const googleAuth=window.google.accounts.oauth2
      const client=googleAuth.initTokenClient({
        client_id:data.clientId,scope,include_granted_scopes:false,
        callback:response=>{
          if(response.error||!googleAuth.hasGrantedAllScopes(response,...scope.split(' ')))
            return finish({error:'Google Drive access was not granted.'})
          finish({token:response.access_token,seconds:response.expires_in})
        },
        error_callback:()=>finish({error:'Sign-in canceled or blocked. Allow pop-ups and try again.'})
      })
      next.onclick=()=>client.requestAccessToken({prompt:'select_account'})
      next.disabled=false
      statusText.textContent='Choose the same Google account on every device.'
    }
    document.head.append(script)
  }
  channel.postMessage({ready:true})
}
