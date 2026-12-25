// The primary callback and the relay for saved builds share fixed destinations.
// Only the initiating tab knows the PKCE verifier.
const gateway='https://menumoir-pwa-preview.pages.dev'
const app='https://menumoir.weopendoers.org'
export function onRequest({request,next}){
  const url=new URL(request.url)
  const state=url.searchParams.get('state')||''
  if(request.method!=='GET'||url.pathname!=='/oauth-return'||![app,gateway].includes(url.origin))return next()
  // Older installations on the preview host use the static same-tab callback.
  if(!/^mm3[vr][0-9a-f]{64}$/.test(state))return next()
  const destination=new URL(state.startsWith('mm3v')?'/vip/':'/',app)
  const code=url.searchParams.get('code')||''
  destination.hash=new URLSearchParams({mmreturn:state,code:!url.searchParams.has('error')&&code.length<4096?code:''}).toString()
  return new Response(null,{status:303,headers:{Location:destination.href,
    'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}})
}
