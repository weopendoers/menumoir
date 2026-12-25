const app='https://menumoir.weopendoers.org'
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}

export function onRequest({request}){
  const url=new URL(request.url)
  if(request.method!=='GET'||url.origin!==app||url.pathname!=='/oauth-return')
    return new Response(null,{status:404,headers})
  const state=url.searchParams.get('state')||''
  if(url.searchParams.getAll('state').length===1&&/^mm-folder-[a-f0-9]{64}$/.test(state))return folderReturn()
  if(!/^mm3[vr][0-9a-f]{64}$/.test(state))return new Response(null,{status:400,headers})
  // Only the initiating tab has the matching state and PKCE verifier.
  const destination=new URL(state.startsWith('mm3v')?'/vip/':'/',app)
  const code=url.searchParams.get('code')||''
  destination.hash=new URLSearchParams({mmreturn:state,code:!url.searchParams.has('error')&&code.length<4096?code:''}).toString()
  return new Response(null,{status:303,headers:{...headers,Location:destination.href}})
}

// The picker is a separate tab. Keep the code out of storage and never
// interpolate callback parameters into HTML. Only the caller has the verifier.
function folderReturn() {
  const nonce = crypto.randomUUID()
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Drive folder</title></head>
<body><p>Return to Menumoir to finish choosing your Drive folder. You can close this tab.</p>
<script nonce="${nonce}">
const q = new URLSearchParams(location.search)
history.replaceState(null, '', '/oauth-return')
const state = q.get('state')
const channel = new BroadcastChannel(state)
const ok = !q.has('error') && q.getAll('code').length === 1 && q.getAll('picked_file_ids').length === 1
channel.postMessage({ state, code: ok ? q.get('code') : '', id: ok ? q.get('picked_file_ids') : '' })
channel.close()
window.close()
</script></body></html>`, { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; script-src 'nonce-" + nonce + "'"
  } })
}
