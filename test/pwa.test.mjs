import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import vm from 'node:vm'
import {bundle} from '../build.mjs'
const site=bundle()
const scope='https://example.org/preview/'
test('portable manifest, icons, imports, standalone mode and no sensitive files in the release',()=>{
  const manifest=JSON.parse(site['manifest.webmanifest'])
  assert.equal(manifest.scope,'./')
  assert.equal(manifest.start_url,'./')
  assert.equal(manifest.display,'standalone')
  for(const size of [180,192,512]){
    const image=site['icon-'+size+'.png']
    assert.deepEqual([image.readUInt32BE(16),image.readUInt32BE(20)],[size,size])
  }
  assert.match(site['index.html'],/rel="manifest"/)
  for(const [path,data] of Object.entries(site)){
    assert(!/test\/|\.enc$|\.gs$|server\.mjs|live\.mjs|\.key$|\.env|\.git/.test(path))
    if(typeof data!=='string')continue
    assert(!/sk-[a-zA-Z0-9_-]{20,}|\/Users\/|\/Volumes\/|@gmail\.com|google\.script\.run|localhost|127\.0\.0\.1|\/rpc\b|https?:\/\/script\.google\.com/.test(data),path)
    for(const [,dep] of data.matchAll(/^import .* from '(.+)'/gm)){
      const resolved=new URL(dep,scope+path).href
      assert(resolved.startsWith(scope)&&Object.hasOwn(site,resolved.slice(scope.length)),dep)
    }
  }
  assert.throws(()=>bundle('not-a-client-id'))
})
test('offline worker precaches all local dependencies, never handles API or credential traffic and isolates old caches',async()=>{
  const listeners={},seen=new Set(),removed=[]
  const cache={
    put:async url=>seen.add(url),
    match:async url=>seen.has(url)?{cached:url}:null
  }
  let activated=false
  const env={URL,Request,Response,self:{skipWaiting:async()=>{activated=true},registration:{scope},location:new URL(scope),clients:{claim:async()=>{}},addEventListener:(name,cb)=>listeners[name]=cb},
    caches:{open:async()=>cache,keys:async()=>['another-site','menumoir-pwa:'+scope+':old'],delete:async key=>removed.push(key)}}
  env.fetch=async(url,options)=>{
    const path=url.split('?')[0].slice(scope.length)
    assert(url.startsWith(scope)&&Object.hasOwn(site,path))
    assert.equal(options.integrity,'sha256-'+createHash('sha256').update(site[path]).digest('base64'))
    assert.equal(options.cache,'no-store')
    return new Response(site[path])
  }
  vm.runInNewContext(site['sw.js'],env)
  for(const step of ['install','activate']){
    let promise
    listeners[step]({waitUntil:p=>promise=p})
    await promise
  }
  assert(activated)
  assert.deepEqual(removed,['menumoir-pwa:'+scope+':old'])
  for(const name of Object.keys(site).filter(k=>k.endsWith('.mjs')))assert(seen.has(scope+name),name)
  const serve=async(url,options)=>{
    let result
    listeners.fetch({request:new Request(url,options),respondWith:p=>result=p})
    return result
  }
  assert.equal((await serve(scope)).cached,scope+'index.html')
  assert.equal((await serve(scope+'#daily'))?.cached,scope+'index.html')
  assert.equal((await serve(scope+'vip/#daily'))?.cached,scope+'vip/index.html')
  assert.equal((await serve(scope+'privacy')).cached,scope+'privacy.html')
  assert.equal(await serve(scope+'app.mjs',{headers:{Authorization:'Bearer test'}}),undefined)
  assert.equal(await serve('https://api.openai.com/v1/responses',{method:'POST'}),undefined)
  assert.equal(await serve('https://www.googleapis.com/drive/v3/files'),undefined)
  assert.equal(await serve(scope+'?secret=example'),undefined)
  assert.equal(await serve(scope+'?secret=example#daily'),undefined)
  assert.equal(await serve(scope+'oauth-return.html#code'),undefined)
  assert.equal(await serve(scope+'connect.html'),undefined)
  activated=false
  env.fetch=async()=>{throw Error('Integrity mismatch')}
  let failure
  listeners.install({waitUntil:p=>failure=p})
  await assert.rejects(failure,/Integrity mismatch/)
  assert(!activated)
  assert.notEqual(site['sw.js'],bundle('123-example.apps.googleusercontent.com')['sw.js'])
})

test('public entry links, share metadata and privacy disclosure describe the live app',()=>{
  for(const path of ['index.html','vip/index.html']){
    const html=site[path]
    assert(html.includes('rel="canonical" href="https://menumoir.weopendoers.org/"'))
    assert(html.includes('property="og:image" content="https://weopendoers.org/share/everyday-ai--meet-menumoir.png"'))
    assert(html.includes('href="https://weopendoers.org/everyday-ai/meet-menumoir/"'))
    assert(html.includes('href="./privacy.html"'))
  }
  assert(!/PWA test edition|Preview · Client build|Use fictional records during testing/.test(site['privacy.html']))
  assert(site['privacy.html'].includes('menumoir-pwa-preview.pages.dev/oauth-return'))
  assert(site['privacy.html'].includes('https://weopendoers.org/contact/'))
  // Cloudflare rewrites email addresses in HTML, breaking the offline integrity check.
  for(const [name,body] of Object.entries(site))if(name.endsWith('.html'))
    assert.doesNotMatch(body,/mailto:|[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,name)
})

test('both routes expose data controls, scoped sign-in and verified folder links',()=>{
  for(const route of ['index.html','vip/index.html']){
    const html=site[route]
    for(const id of ['yourData','driveAccount','driveLocation','driveProof','driveFile','driveBackup','migrationNote','driveFolder','exportCsv','exportJson','readable','verifyDrive','download','import']){
      assert.equal(html.split('id="'+id+'"').length,2,route+' '+id)
    }
    assert.match(html,/<a id="driveFolder" target="_blank" rel="noopener noreferrer" hidden>Open in Google Drive/)
    assert.match(html,/These files are unencrypted/)
  }
  for(const name of ['offline-auth.mjs','connect.js']){
    assert.match(site[name],/auth\/drive\.appdata https:\/\/www.googleapis.com\/auth\/drive\.file'/)
    assert.doesNotMatch(site[name],/auth\/drive['" ]/)
  }
  assert.match(site['privacy.html'],/My Drive \/ Menumoir/)
  assert.match(site['web/app.mjs'],/preferences\('yourData'\)/)
  assert.match(site['sw.js'],/drive-folder.mjs/)
  assert.match(site['sw.js'],/exports.mjs/)
})
