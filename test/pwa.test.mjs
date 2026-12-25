import test from 'node:test'
import assert from 'node:assert/strict'
import {installation,scope} from './update-worker.mjs'
import {bundle} from '../build.mjs'
const site=bundle()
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
  const app=installation(site),old='menumoir-pwa:'+scope+':old'
  app.stores.set('another-site',new Map())
  app.stores.set(old,new Map())
  await app.cycle()
  assert(app.claimed())
  assert(!app.stores.has(old))
  assert(app.stores.has('another-site'))
  app.verifyRequests()
  const {serve}=app
  for(const name of Object.keys(site).filter(k=>k.endsWith('.mjs')))assert.equal(await (await serve(name)).text(),site[name],name)
  for(const [path,file] of [['','index.html'],['#daily','index.html'],['vip/#daily','vip/index.html'],['privacy','privacy.html']])
    assert.equal(await (await serve(path)).text(),site[file])
  assert.equal(await serve('app.mjs',{headers:{Authorization:'Bearer test'}}),undefined)
  assert.equal(await serve('https://api.openai.com/v1/responses',{method:'POST'}),undefined)
  assert.equal(await serve('https://www.googleapis.com/drive/v3/files'),undefined)
  for(const path of ['oauth-return.html#code','oauth-return?code=example','oauth/session','connect.html','connect.js','oauth/member','api/feedback'])
    assert.equal(await serve(path),undefined)
  // Query strings cannot bypass the pin and never enter Cache Storage.
  for(const path of ['?secret=example','?secret=example#daily','vip/?secret=example']){
    assert.equal(await (await serve(path)).text(),site[path.startsWith('vip/')?'vip/index.html':'index.html'])
    for(const store of app.stores.values())assert([...store.keys()].every(key=>!key.includes('secret')))
  }
  const broken=installation({...site,'app.mjs':'wrong file'})
  await assert.rejects(broken.cycle(),/integrity/)
  assert(!broken.claimed())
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
  assert(site['privacy.html'].includes('menumoir.weopendoers.org/oauth-return'))
  assert.deepEqual(site['_redirects'].trim().split('\n'),[
    'https://menumoir-pwa-preview.pages.dev/ https://menumoir.weopendoers.org/ 302',
    'https://menumoir-pwa-preview.pages.dev/vip/ https://menumoir.weopendoers.org/vip/ 302'
  ])
  assert.doesNotMatch(site['privacy.html'],/pages\.dev\/oauth-return/)
  for(const name of ['oauth-return.html','oauth-return.js'])assert(!Object.hasOwn(site,name))
  for(const name of ['offline-auth.mjs','app.mjs'])assert.doesNotMatch(site[name],/\brelay\b|pages\.dev\/oauth-return/)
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
  assert.match(site['offline-auth.mjs'],/appDataScope='https:\/\/www.googleapis.com\/auth\/drive\.appdata'/)
  assert.match(site['offline-auth.mjs'],/recoveryOnly\?appDataScope:appDataScope\+' https:\/\/www.googleapis.com\/auth\/drive\.file'/)
  assert.match(site['connect.js'],/auth\/drive\.appdata https:\/\/www.googleapis.com\/auth\/drive\.file'/)
  for(const name of ['offline-auth.mjs','connect.js'])assert.doesNotMatch(site[name],/auth\/drive[' "]/)
  assert.match(site['privacy.html'],/My Drive \/ OpenDoers \/ Menumoir/)
  assert.match(site['web/app.mjs'],/preferences\('yourData'\)/)
  assert.match(site['sw.js'],/drive-folder.mjs/)
  assert.match(site['sw.js'],/exports.mjs/)
})
