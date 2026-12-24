// The builder supplies the complete, same-origin file list and integrity values.
const resources=__PINNED_RESOURCES__
const cacheName='menumoir-personal-'+__PINNED_COMMIT__
const url=name=>new URL(name,self.registration.scope).href

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(
    Object.entries(resources).map(([name,integrity])=>new Request(url(name),{
      integrity,mode:'same-origin',credentials:'omit',redirect:'error',cache:'no-store'
    }))
  )))
})

self.addEventListener('fetch',event=>{
  const request=event.request
  const target=new URL(request.url)
  const name=target.pathname==='/'?'index.html':target.pathname.slice(1)
  if(request.method!=='GET'||target.origin!==self.location.origin||target.search||!Object.hasOwn(resources,name)){
    event.respondWith(Response.error())
    return
  }
  event.respondWith(caches.open(cacheName).then(async cache=>
    await cache.match(url(name))||fetch(url(name),{
      integrity:resources[name],mode:'same-origin',credentials:'omit',redirect:'error',cache:'no-store'
    })
  ))
})
