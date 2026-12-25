const app='https://menumoir.weopendoers.org'
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}

export function onRequest({request}){
  const url=new URL(request.url)
  if(request.method!=='GET'||url.origin!==app||url.pathname!=='/oauth-return')
    return new Response(null,{status:404,headers})
  const state=url.searchParams.get('state')||''
  if(!/^mm3[vr][0-9a-f]{64}$/.test(state))return new Response(null,{status:400,headers})
  // Only the initiating tab has the matching state and PKCE verifier.
  const destination=new URL(state.startsWith('mm3v')?'/vip/':'/',app)
  const code=url.searchParams.get('code')||''
  destination.hash=new URLSearchParams({mmreturn:state,code:!url.searchParams.has('error')&&code.length<4096?code:''}).toString()
  return new Response(null,{status:303,headers:{...headers,Location:destination.href}})
}
