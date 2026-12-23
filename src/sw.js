// Generated cache IDs change whenever any shipped resource changes.
const prefix='menumoir-pwa:'+self.registration.scope+':'
const cacheName=prefix+'__RELEASE__'
const absolute=path=>new URL(path,self.registration.scope).href
const integrity=__FILES__
const shell=Object.keys(integrity).map(absolute)
async function install(){
  const cache=await caches.open(cacheName)
  // A stale edge response must never activate a mixture of app releases.
  await Promise.all(Object.entries(integrity).map(async([name,digest])=>{
    const url=absolute(name)
    const response=await fetch(url+'?asset='+encodeURIComponent(digest),{
      cache:'no-store',integrity:digest,credentials:'omit',mode:'same-origin'
    })
    if(!response.ok)throw Error('Unavailable app file: '+name)
    await cache.put(url,response)
  }))
  await self.skipWaiting()
}
self.addEventListener('install',event=>{
  event.waitUntil(install())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const r=event.request
  if(r.method!=='GET'||r.headers.has('Authorization'))return
  const url=new URL(r.url)
  if(url.origin!==self.location.origin||url.search)return
  // Routes like #daily select a view within the same cached document.
  url.hash=''
  const path=url.href===self.registration.scope?absolute('index.html'):
    url.href===absolute('vip/')?absolute('vip/index.html'):
    url.href===absolute('privacy')?absolute('privacy.html'):url.href
  if(!shell.includes(path))return
  event.respondWith(caches.open(cacheName).then(async cache=>{
    const found=await cache.match(path)
    if(!found)return fetch(r)
    // Static hosts can canonicalize index.html and other HTML routes.
    if(found.redirected&&r.mode==='navigate')return new Response(found.body,{headers:found.headers,status:found.status})
    return found
  }))
})
