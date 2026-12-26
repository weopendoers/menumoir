// The browser owns the worker lifecycle. A newer bootstrap must keep serving
// the selected application, even after the last client closes. It takes over
// early only for a page that already runs the same release.
const bootstrap=__BOOTSTRAP__
const scope=self.registration.scope
const absolute=path=>new URL(path,scope).href
const prefix='menumoir-pwa:'+scope+':'
const catalog=prefix+'choices-v1'
const pointer=absolute('.app-choice')
const cacheName=release=>prefix+'app-'+release.hash
const version=release=>release.history.at(-1).version
const entries=['index.html','vip/index.html']
const required=[...entries,'app.mjs','client.mjs','install.mjs','updates.mjs','style.css','privacy.html','update.html','update.js']
const modes=['ask','manual','automatic']
const failures={
  invalid:'Unsupported or damaged release information. Keep this version and try again later.',
  integrity:'File verification failed. No new version was activated. Check your connection and retry.',
  network:'Could not reach the update service. Reconnect and try again.',
  storage:'Could not access offline storage. Check free space and site storage permissions.',
  stale:'The version or choice changed in another window. Review the latest details.',
  windows:'Save your work and close other Menumoir tabs and app windows, including VIP, then try again.',
  entry:'Open App updates from the main or VIP journal window and try again.',
  expired:'This reload request expired or no longer matches this window. Review the update and try again.',
  rollback:'Cancel the scheduled rollback before choosing an update.',
  pending:'This download is no longer available. Check for updates and review the new build.',
  incompatible:'This version has a different storage format. Back up your journal and review the release instructions.'
}
function fail(code){throw Error(code)}
function validate(manifest){
  const {schema,build,commit,compatibility,history,resources}=manifest
  if(schema!==1||typeof build!=='string'||!/^[a-f0-9]{20}$/.test(build)||
    commit!==null&&(typeof commit!=='string'||!/^[a-f0-9]{40}$/.test(commit))||
    !Number.isSafeInteger(compatibility)||compatibility<1||!Array.isArray(history)||!history.length||
    history.length>256||!resources||required.some(key=>!Object.hasOwn(resources,key)))fail('invalid')
  let last=0
  for(const note of history){
    if(!Number.isSafeInteger(note.version)||note.version<=last||['title','changes','privacy','cost'].some(key=>
      typeof note[key]!=='string'||!note[key].trim()||note[key].length>1000))fail('invalid')
    last=note.version
  }
  let size=0
  const files=Object.entries(resources)
  if(files.length>256)fail('invalid')
  for(const [path,item] of files){
    if(!/^(?:web\/[\w-]+\.mjs|[\w-]+\.mjs|(?:vip\/)?index\.html|(?:privacy|update)\.html|update\.js|style\.css|manifest\.webmanifest|[\w-]+\.(?:svg|png))$/.test(path)||
      !Number.isSafeInteger(item.bytes)||item.bytes<1||item.bytes>4194304||
      typeof item.sha256!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(item.sha256))fail('invalid')
    size+=item.bytes
  }
  if(size>16777216)fail('invalid')
}
async function describe(manifest){
  validate(manifest)
  const bytes=new TextEncoder().encode(JSON.stringify(manifest))
  if(bytes.length>262144||Object.hasOwn(manifest,'hash'))fail('invalid')
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return {...manifest,hash:Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')}
}
// Keep one high-water mark even if the host withdraws a skipped download.
// Two distinct manifests under one number require review until a newer release.
function remember(state,release){
  if(!release)return
  const number=version(release)
  if(!state.highest||number>state.highest.number)state.highest={number,hash:release.hash}
  else if(number===state.highest.number&&state.highest.hash!==release.hash)state.highest.hash=null
}
async function read(){
  const response=await (await caches.open(catalog)).match(pointer)
  if(!response)return null
  const state=await response.json()
  if(!modes.includes(state.mode)||!state.current||!Array.isArray(state.skipped))fail('storage')
  // Derive the marker from surviving releases for older installations.
  if(!state.highest)for(const release of [state.current,state.previous,state.pending])remember(state,release)
  return state
}
async function save(state){
  const revision=state.revision+1
  await (await caches.open(catalog)).put(pointer,Response.json({...state,revision}))
  state.revision=revision
}
async function collect(state){
  const keep=[state.current,state.previous,state.pending].filter(Boolean).map(cacheName)
  for(const key of await caches.keys()){
    if(key.startsWith(prefix)&&key!==catalog&&!keep.includes(key))await caches.delete(key)
  }
}
// Only one active worker changes the pointer. Installing workers never write
// an existing installation. Keep a failed transaction from blocking the queue.
let tail=Promise.resolve()
function serialize(work){
  const result=tail.then(work)
  tail=result.catch(()=>{})
  return result
}

async function download(url,integrity,signal=AbortSignal.timeout(15000)){
  try{
    const response=await fetch(url,{cache:'no-store',credentials:'omit',mode:'same-origin',
      referrerPolicy:'no-referrer',integrity,signal})
    if(response.status===200)return response
  }catch{}
  fail(integrity?'integrity':'network')
}
async function limited(response,limit){
  if(!response?.body||!response.headers.has('content-encoding')&&Number(response.headers.get('content-length'))>limit)fail('integrity')
  const reader=response.body.getReader(),bytes=new Uint8Array(limit)
  let length=0
  for(;;){
    const {done,value}=await reader.read()
    if(done)return bytes.subarray(0,length)
    if(length+value.length>limit){await reader.cancel();fail('integrity')}
    bytes.set(value,length)
    length+=value.length
  }
}
async function latest(){
  const bytes=await limited(await download(absolute('release.txt')),262144)
  try{
    const text=new TextDecoder().decode(bytes),manifest=JSON.parse(text)
    if(JSON.stringify(manifest)!==text)fail('invalid')
    return await describe(manifest)
  }catch{fail('invalid')}
}
async function checkFile(response,item){
  const bytes=await limited(response,item.bytes)
  if(bytes.length!==item.bytes)fail('integrity')
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  if(btoa(String.fromCharCode(...new Uint8Array(digest)))!==item.sha256)fail('integrity')
  return bytes
}
// Only callers that opted in receive intermediate messages. Count completed
// files, not started requests, even with several concurrent downloads.
function counter(progress,phase,total){
  let done=0
  progress?.(phase,done,total)
  return ()=>progress?.(phase,++done,total)
}
async function verify(release,install=false,progress,completed){
  const {hash,...manifest}=release
  if((await describe(manifest)).hash!==hash)fail('integrity')
  const cache=await caches.open(cacheName(release))
  const files=Object.entries(release.resources),signal=install&&AbortSignal.timeout(60000)
  const tick=completed||counter(progress,install?'downloading':'verifying',files.length)
  // Limit concurrent downloads and finish outstanding writes before cleanup.
  let error
  async function run(){
    while(files.length&&!error){
      const [name,item]=files.pop(),url=absolute(name)
      try{
        const integrity='sha256-'+item.sha256
        const response=install?await download(url+'?asset='+encodeURIComponent(integrity),integrity,signal):await cache.match(url)
        const bytes=await checkFile(response,item)
        if(entries.includes(name)&&!new TextDecoder().decode(bytes).includes('<meta name="app-build" content="'+release.build+'">'))fail('integrity')
        if(!install){tick();continue}
        // Store a non-redirected response, including for canonical HTML routes.
        const headers=new Headers(response.headers)
        for(const key of ['content-encoding','content-length','vary'])headers.delete(key)
        await cache.put(url,new Response(bytes,{headers}))
        tick()
      }catch(e){error=e}
    }
  }
  await Promise.all(Array.from({length:6},run))
  if(error)throw error
}
async function install(){
  if(await read())return
  const current=await describe(bootstrap)
  try{
    await verify(current,true)
    await save({current,mode:'ask',revision:0,skipped:[]})
  }catch(e){await caches.delete(cacheName(current));throw e}
}
self.addEventListener('install',event=>event.waitUntil(install()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const state=await read()
  if(!state)fail('storage')
  await collect(state)
  await self.clients.claim()
})()))

function entry(url){
  const path=url.pathname.slice(new URL(scope).pathname.length)
  return ({'':'index.html','vip/':'vip/index.html',privacy:'privacy.html',update:'update.html'})[path]||path
}
function inScope(url){return url.origin===self.location.origin&&url.href.startsWith(scope)}
// A reload never grants ongoing permission to switch on a later launch.
// One in-memory ticket per worker is enough because only one journal window
// may reload. A new request supersedes an earlier unused ticket.
let ticket,reloadFailure,navigations=0,reloads=0
// Keep the key separate from all serializable release state. The deadline
// starts when the original window receives its verified reload ticket.
let access
function exchangeAccess(source,url,data){
  if(!source.id||!entries.includes(entry(url)))return
  if(data.action==='cancel'&&ticket?.id===source.id&&ticket.token===data.token){
    access=ticket=null
    return
  }
  if(source.visibilityState!=='visible')return
  if(data.action==='offer'){
    const item=ticket,value=data.access
    if(!item||item.id!==source.id||item.path!==url.pathname||item.token!==data.token||
      !fresh(item)||access||!value?.revision||!(value.key instanceof CryptoKey)||
      value.key.extractable||value.key.algorithm.name!=='AES-GCM'||value.key.type!=='secret')return
    const {key,salt,revision,lock,slot}=value
    access={token:item.token,created:item.created,path:item.path,value:{key,salt,revision,lock,slot}}
    expireAccess(item.token)
    return true
  }
  if(data.action!=='claim'||!access?.recipient||access.recipient!==source.id)return
  const saved=access
  access=null
  if(fresh(saved)&&saved.path===url.pathname&&data.token===saved.token&&data.build===saved.build)
    return saved.value
}
// A refresh of an open journal leaves its key here for a moment. Only the
// random token kept by the same tab returns it, once and before the deadline.
const kept=new Map(),keptLimit=60000
function exchangeRefresh(source,data){
  const {action,token}=data,now=Date.now()
  if(typeof token!=='string'||token.length!==36)return
  for(const [id,item] of kept)if(now>=item.until||now<item.created)kept.delete(id)
  if(action==='keep'){
    const {key,salt,revision,lock,slot}=data.access||{}
    if(!(key instanceof CryptoKey)||key.extractable||key.type!=='secret'||key.algorithm.name!=='AES-GCM')return
    const until=Math.min(Number(data.until),now+keptLimit)
    if(!(until>now))return
    if(kept.size>=8)kept.delete(kept.keys().next().value)
    kept.set(token,{created:now,until,value:{key,salt,revision,lock,slot}})
    setTimeout(()=>kept.delete(token),until-now)
    return
  }
  if(action!=='claim'||source?.type!=='window'||source.frameType!=='top-level'||source.visibilityState!=='visible')return
  const url=new URL(source.url),item=kept.get(token)
  if(!item||!inScope(url)||!entries.includes(entry(url)))return
  kept.delete(token)
  return item.value
}
function expireAccess(token){
  setTimeout(()=>{if(access?.token===token)access=null},15000)
}
function fresh(item){
  const age=Date.now()-item.created
  return age>=0&&age<15000
}
async function alone(event,owner){
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  let found=false
  for(const client of windows){
    if(event?.resultingClientId&&client.id===event.resultingClientId)continue
    const url=new URL(client.url)
    if(!inScope(url)||!entries.includes(entry(url)))continue
    if(!owner||client.id!==owner.id||url.pathname!==owner.path)return false
    found=true
  }
  if(owner&&event){
    // Navigation clientId is often empty. If the browser supplies no
    // replacement ID, require the original window to still be the sole app.
    const from=event.replacesClientId||event.clientId
    if(from?from!==owner.id:!found)fail('expired')
  }
  return true
}
async function prepareReload(state,source,hash,progress){
  const url=new URL(source.url)
  if(!source.id||!entries.includes(entry(url)))fail('entry')
  if(state.planned==='previous')fail('rollback')
  if(!state.pending||state.pending.hash!==hash)fail('pending')
  if(state.pending.compatibility!==state.current.compatibility)fail('incompatible')
  const owner={id:source.id,path:url.pathname}
  if(navigations||!await alone(null,owner))fail('windows')
  await verify(state.pending,false,progress)
  if(!await alone(null,owner)||navigations)fail('windows')
  access=null
  ticket={...owner,revision:state.revision,hash,token:crypto.randomUUID(),created:Date.now()}
  return {...state,reloadTicket:ticket.token}
}
async function activateSelection(state,next,rollback){
  const previous=state.current
  if(rollback){
    state.mode='manual'
    state.skipped=[...new Set([...state.skipped,previous.hash])]
  }
  Object.assign(state,{current:next,previous,pending:null,planned:null,approved:null,warning:'',later:0})
  await save(state)
  ticket=null
  await collect(state).catch(()=>{})
}
async function reload(event,url,path){
  const state=await read(),current=state.current
  try{
    const tokens=url.searchParams.getAll('mm-reload'),item=ticket
    if(!item||tokens.length!==1||tokens[0]!==item.token)fail('expired')
    ticket=null
    if(!fresh(item)||url.pathname!==item.path||
      (event.request.destination&&event.request.destination!=='document'))fail('expired')
    const next=state.pending
    if(state.revision!==item.revision||next?.hash!==item.hash||state.planned==='previous')fail('stale')
    if(!await alone(event,item)||navigations!==1)fail('windows')
    if(next.compatibility!==current.compatibility)fail('incompatible')
    await verify(next)
    // Prepare the exact response before committing. No post-commit cache
    // lookup can fail and leave the old document using the new modules.
    const response=await cachedResponse(next,path)
    if(!await alone(event,item)||navigations!==1)fail('windows')
    if(!fresh(item))fail('expired')
    state.skipped=state.skipped.filter(hash=>hash!==item.hash)
    await activateSelection(state,next,false)
    if(access&&access.token===item.token&&fresh(access)&&event.resultingClientId&&
      event.resultingClientId!==item.id&&event.request.destination==='document'&&
      next.resources['reload-access.mjs']){
      access.recipient=event.resultingClientId
      access.build=next.build
    }else access=null
    return response
  }catch(e){
    access=null
    if(event.resultingClientId)reloadFailure={id:event.resultingClientId,revision:state.revision,message:failures[e.message]||failures.storage}
    return cachedResponse(current,path)
  }
}
async function launch(event){
  const state=await read()
  if(!state.planned||!await alone(event))return state.current
  const next=state[state.planned]
  // A legacy queue alone is not consent. Bind a deliberate choice to the
  // exact manifest and recheck automatic eligibility at the point of use.
  const eligible=state.planned==='pending'&&automatic(state)
  if(!next||(!eligible&&state.approved!==next.hash)){
    state.warning='Review this version again before switching.'
    state.planned=state.approved=null
    await save(state).catch(()=>{})
    return state.current
  }
  try{
    if(next.compatibility!==state.current.compatibility)fail('incompatible')
    await verify(next)
  }catch{
    state.warning='The selected version failed verification. Kept your current app.'
    state.planned=state.approved=null
    await save(state).catch(()=>{})
    return state.current
  }
  const previous=state.current
  // A failed pointer write leaves both caches intact for a later retry.
  try{await activateSelection(state,next,state.planned==='previous')}catch{return previous}
  return next
}
async function cachedResponse(app,path){
  const item=app.resources[path]
  if(!item)fail('integrity')
  const cached=await (await caches.open(cacheName(app))).match(absolute(path))
  const bytes=await checkFile(cached,item)
  return new Response(bytes,{headers:cached.headers})
}
async function serve(event,url,path){
  if(!entries.includes(path)||event.request.mode!=='navigate')
    return cachedResponse((await read()).current,path)
  const requested=url.searchParams.has('mm-reload')
  if(!requested||access?.recipient)access=null
  const concurrent=reloads>0||(ticket&&fresh(ticket))
  navigations++
  if(requested)reloads++
  try{
    // Even an empty, expired or lost ticket must bypass normal scheduled
    // activation. Serialize document selection with all version mutations.
    if(requested)return await serialize(()=>reload(event,url,path))
    // Keep an ordinary open responsive during a slow background download.
    // A window racing a reload must not independently trigger a queued switch.
    const state=await read()
    const defer=concurrent||reloads>0
    if(!state.planned&&!defer)return await cachedResponse(state.current,path)
    return await serialize(async()=>{
      const app=defer||reloads?(await read()).current:await launch(event)
      return cachedResponse(app,path)
    })
  }finally{
    navigations--
    if(requested)reloads--
  }
}
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url)
  if(request.method!=='GET'||request.headers.has('Authorization')||!inScope(url))return
  const path=entry(url)
  // Always use the pinned shell for app routes, even with query parameters.
  // OAuth, API, and session requests are never stored or intercepted.
  if(!Object.hasOwn(bootstrap.resources,path)&&!/\.(?:mjs|svg|png)$/.test(path))return
  event.respondWith(serve(event,url,path).catch(()=>new Response(
    'Saved app unavailable. Keep site data intact. Open '+absolute('update.html')+' to check the previous version.',
    {status:503,headers:{'Content-Type':'text/plain'}})))
})

function automatic(state){
  const {current,pending,previous,skipped,later,mode}=state
  return mode==='automatic'&&pending&&!skipped.includes(pending.hash)&&!(later>Date.now())&&
    pending.compatibility===current.compatibility&&version(pending)>version(current)&&
    pending.hash===state.highest.hash&&pending.hash!==previous?.hash
}
async function check(state,explicit,progress){
  if(state.planned||!explicit&&state.mode==='manual')return
  const checked=counter(progress,'checking',1)
  const candidate=await latest()
  checked()
  if(candidate.hash===state.current.hash)state.pending=null
  else{
    if(candidate.build===state.current.build)fail('invalid')
    if(candidate.hash!==state.pending?.hash)state.later=0
    if(state.previous?.hash===candidate.hash)await verify(candidate,false,progress)
    else{
      let saved=false
      if(state.pending?.hash===candidate.hash){
        try{await verify(candidate,false,progress);saved=true}catch{}
      }
      if(!saved){
        await verify(candidate,true,progress)
        await verify(candidate,false,progress)
      }
    }
    remember(state,candidate)
    state.pending=candidate
    // Never silently downgrade or cross a data format boundary.
    if(automatic(state))state.planned='pending'
  }
  state.checked=Date.now()
  state.warning=''
}
async function command(data,source,progress){
  const state=await read()
  if(!state)fail('storage')
  const {action,revision,mode,hash}=data
  if(action==='status')return state
  if(action==='verify'){
    const releases=[state.current,state.pending,state.previous].filter(Boolean)
    const total=releases.reduce((sum,item)=>sum+Object.keys(item.resources).length,0)
    const tick=counter(progress,'verifying',total)
    for(const release of releases)await verify(release,false,null,tick)
    return state
  }
  if(revision!==state.revision)fail('stale')
  if(action==='attest'){
    if(hash!==state.current.hash)fail('stale')
    await verify(state.current,false,progress)
    return {...state,verifiedHash:hash}
  }
  if(action==='reload')return prepareReload(state,source,hash,progress)
  try{
    if(action==='mode'&&modes.includes(mode)){
      state.mode=mode
      if(state.planned==='pending'&&mode!=='automatic')state.planned=state.approved=null
      if(!state.planned&&automatic(state)){await verify(state.pending,false,progress);state.planned='pending'}
    }else if(action==='cancel'){
      state.planned=state.approved=null
      if(state.mode==='automatic')state.mode='ask'
    }else if(state.planned)fail('stale')
    else if(action==='check'||action==='poll'){
      if(action==='poll'&&(state.mode==='manual'||Date.now()-state.checked<300000))return state
      await check(state,action==='check',progress)
    }else if(action==='rollback'&&state.previous&&state.previous.hash===hash){
      if(state.previous.compatibility!==state.current.compatibility)fail('incompatible')
      await verify(state.previous,false,progress)
      state.approved=hash
      state.planned='previous'
    }else if(state.pending&&hash===state.pending.hash){
      if(action==='later')state.later=Date.now()+86400000
      else if(action==='skip')state.skipped=[...new Set([...state.skipped,hash])]
      else if(action==='accept'){
        if(state.pending.compatibility!==state.current.compatibility)fail('incompatible')
        await verify(state.pending,false,progress)
        state.approved=hash
        state.planned='pending'
        state.skipped=state.skipped.filter(value=>value!==hash)
      }else fail('invalid')
    }else fail('stale')
    await save(state)
  }catch(e){await collect(await read()).catch(()=>{});throw e}
  await collect(state).catch(()=>{})
  return state
}
self.addEventListener('message',event=>{
  const {source,data,ports}=event,reply=ports?.[0]
  if(data?.type==='match-worker-v1'){
    if(data.build===bootstrap.build)event.waitUntil(self.skipWaiting())
    return
  }
  if(data?.type==='refresh-access-v1'){
    // The closing page may already be gone, so its message can lack a source.
    let value
    try{value=exchangeRefresh(source,data)}catch{}
    reply?.postMessage(value)
    return
  }
  if(!reply||source?.type!=='window'||source.frameType!=='top-level')return
  const url=new URL(source.url)
  if(!inScope(url)||![...entries,'update.html'].includes(entry(url)))return
  if(data?.type==='reload-access-v1'){
    try{reply.postMessage(exchangeAccess(source,url,data))}catch{reply.postMessage(null)}
    return
  }
  if(data?.type!=='app-choice-v1')return
  const respond=async()=>{
    let state
    try{
      const progress=data.progress===true?(phase,done,total)=>reply.postMessage({progress:{phase,done,total}}):null
      state=await command(data,source,progress)
    }catch(e){
      reply.postMessage({error:failures[e.message]||failures.storage})
      return
    }
    if(reloadFailure&&reloadFailure.id===source.id&&reloadFailure.revision===state.revision)
      state.warning=reloadFailure.message
    reply.postMessage({state})
    // A closed peer must not turn a committed change into a second reply.
    if(state.revision!==data.revision&&!['status','verify','reload'].includes(data.action)){
      for(const client of await self.clients.matchAll({type:'window'}).catch(()=>[])){
        if(client.id!==source.id)try{client.postMessage({type:'app-choice-changed'})}catch{}
      }
    }
  }
  // Reads can immediately show the last committed state during a download.
  event.waitUntil(data.action==='status'?respond():serialize(respond))
})
