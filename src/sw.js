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

// A new worker claims the old page before it shows the update banner.
// Hold only its non-exportable key in memory until the replacement loads.
const updates=new Map()
self.addEventListener('message',event=>{
  const {source,data,ports}=event
  const reply=ports?.[0]
  if(!reply||source?.type!=='window'||source.frameType!=='top-level'||!data?.id)return
  const url=new URL(source.url)
  if(url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return
  const {type,id,revision,lock,keys}=data
  if(type==='prepare-update'){
    if(!revision||keys?.key?.extractable!==false||updates.has(id))return
    const created=Date.now()
    const timer=setTimeout(()=>updates.delete(id),10000)
    updates.set(id,{revision,lock,keys,created,timer,path:url.pathname,from:source.id})
    reply.postMessage(true)
  }else if(type==='take-update'){
    const item=updates.get(id)
    if(!item)return reply.postMessage(null)
    updates.delete(id)
    clearTimeout(item.timer)
    const age=Date.now()-item.created
    const valid=age>=0&&age<10000&&source.id!==item.from&&url.pathname===item.path&&
      revision===item.revision&&lock===item.lock
    reply.postMessage(valid?item.keys:null)
  }
})
