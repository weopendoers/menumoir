import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Server} from 'node:http'
import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {personalFile} from '../scripts/pinned-build.mjs'
import {documentPolicy,startPinned} from '../scripts/pinned-host.mjs'
import {reviewStatic} from '../scripts/independent-release.mjs'
import {verifyAttestation} from '../scripts/verify-static.mjs'

const commit='a'.repeat(40)
const {payload,digest}=personalFile(commit)
const {files,port,worker}=JSON.parse(payload)
const text=name=>Buffer.from(files[name],'base64').toString()
const host='127.0.0.1:'+port
const origin='http://'+host

test('personal copy uses a closed module graph, local attribution and manual entry',()=>{
  const page=text('index.html')
  assert(page.includes('href="./style.css"'))
  assert.ok(page.includes(documentPolicy))
  assert.match(documentPolicy,/connect-src 'none'/)
  assert.match(page,/id="dataRoutes"[\s\S]*?Hosted service descriptions below apply to the standard edition\./)
  assert.match(page,/id="maximumScope"[^>]*>Pause new photo caching and Chat history/)
  assert.ok(page.includes(commit))
  assert.doesNotMatch(page,/value="(?:drive|openai|gemini)"|id="appUpdates"|CURRENT_SOURCE/)
  assert.deepEqual(Object.keys(files).filter(name=>name==='demo.html'||name.startsWith('sample')),[])
  assert.equal(text('client.mjs'),'export const clientId=""\n')
  assert.doesNotMatch(text('app.mjs'),/\[value=drive\]|transferAction\('portableSwitch'/)
  if(files['portable.mjs']){
    assert.match(page,/Move between local journals/)
    assert.match(text('app.mjs'),/transferAction\('portableSource'/)
    assert.match(text('app.mjs'),/transferAction\('portableTarget'/)
  }
  assert.match(text('license.txt'),/OpenDoers/)
  assert.match(text('notices.txt'),/Lucide/i)
  assert.equal(text('open-'+commit+'.html'),page)
  for(const name of Object.keys(files).filter(path=>/\.(mjs|html)$/.test(path))){
    const source=text(name)
    assert.doesNotMatch(source,/href=["'](?:https?:|\/\/)|location\.assign\(|window\.open\(/i,name)
    for(const [,relative] of source.matchAll(/from ['"](\.\.?\/[^'"]+)['"]/g)){
      const path=new URL(relative,origin+'/'+name).pathname.slice(1)
      assert.ok(Object.hasOwn(files,path),name+' imports '+path)
    }
  }
})

test('personal settings keep AI manual and preserve privacy changes without an update service',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'personal-privacy-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  mkdirSync(join(dir,'web'))
  for(const name of ['ai-privacy.mjs','maximum-privacy.mjs','photo-cache.mjs','web/photo-limits.mjs']){
    if(files[name])writeFileSync(join(dir,name),text(name))
  }
  const {readAIPrivacy,checkAIPrivacy}=await import(join(dir,'ai-privacy.mjs'))
  const slot='fictional',values=new Map([[slot+':ai-privacy',JSON.stringify({
    manual:false,background:true,personal:false,repair:true,explicit:true
  })]])
  const storage={get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,
    setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
  const read=()=>readAIPrivacy(storage,slot)
  const before=read()
  assert.deepEqual(before,{manual:true,personal:true,background:false,repair:false})
  assert.equal(files['updates.mjs'],undefined)
  if(!files['maximum-privacy.mjs'])return
  const page=text('index.html')
  for(const id of ['maximumPrivacy','maximumResume','maximumPhotos','updateResult'])assert.ok(page.includes('id="'+id+'"'))
  assert.match(page,/<select hidden disabled id="updateMode"[^>]*><option value="manual" selected>/)
  assert.doesNotMatch(page,/id="maximumKeys"|add a personal key for this tab/)
  const {changeMaximum,maximumState,manualUpdates,protectUpdates}=await import(join(dir,'maximum-privacy.mjs'))
  const {photoCache}=await import(join(dir,'photo-cache.mjs'))
  const select={disabled:true,value:'manual',options:[{value:'manual'}],addEventListener(){}}
  globalThis.document={getElementById:id=>{assert.equal(id,'updateMode');return select}}
  globalThis.window={addEventListener(){}}
  t.after(()=>{delete globalThis.document;delete globalThis.window})
  const guard=protectUpdates(storage,slot,select,undefined)
  await guard.verify()
  const change=action=>changeMaximum({storage,slot,action,previous:maximumState(storage,slot),
    manualOnly:manualUpdates,makeLocal(){},check(){}})
  const active=await change('enable')
  await guard.verify()
  assert.ok(active.enabled&&active.paused&&active.photosPaused)
  assert.equal(read().epoch,active.epoch)
  checkAIPrivacy(storage,slot,read())
  assert.throws(()=>checkAIPrivacy(storage,slot,before),/another tab/)
  const photos=photoCache(slot,{},()=>assert.fail('unexpected write'),Date.now,()=>{},active.photosPaused)
  assert.equal(await photos.put('meal','owner','example',[]),false)
  const disabled=await change('disable')
  assert.ok(!disabled.enabled&&disabled.paused&&disabled.photosPaused)
  assert.equal((await change('paused')).photosPaused,true)
  assert.equal((await change('photosPaused')).photosPaused,false)
  assert.equal(read().manual,true)
  select.disabled=false
  await assert.rejects(change('enable'),/Check the personal copy/)
})

test('host verifies its payload and only serves fixed resources on the exact loopback address',t=>{
  let handle
  t.mock.method(Server.prototype,'listen',function(number,address){
    assert.equal(number,port)
    assert.equal(address,'127.0.0.1')
    handle=this.listeners('request')[0]
  })
  assert.throws(()=>startPinned(payload+' ',digest),/Damaged/)
  startPinned(payload,digest)
  function request(url,method='GET',headers={host}){
    const response={writeHead(status,headers){this.status=status;this.headers=headers;return this},end(data){this.body=data}}
    handle({headers,method,url},response)
    return response
  }
  assert.equal(request('/').body.toString(),text('index.html'))
  assert.ok(request('/').headers['Content-Security-Policy'].startsWith(documentPolicy))
  assert.match(request('/'+worker).headers['Content-Security-Policy'],/connect-src 'self'/)
  assert.equal(request('/','HEAD').body,undefined)
  for(const path of ['/vip/','/oauth/session','/oauth-return','/connect.html','/sw.js','/release.txt','/../LICENSE','/app.mjs?data','/constructor']){
    assert.equal(request(path).status,404)
  }
  assert.equal(request('/','POST').status,404)
  assert.equal(request('/','GET',{host:'localhost:'+port}).status,404)
  assert.equal(request('/','GET',{host,origin:'https://example.invalid'}).status,404)
})

test('personal worker pins every offline response and blocks unknown destinations',async()=>{
  const listeners={},saved=new Map()
  const cache={
    async addAll(requests){
      for(const req of requests){
        assert.equal(req.mode,'same-origin')
        assert.equal(req.credentials,'omit')
        assert.equal(req.redirect,'error')
        const url=new URL(req.url)
        assert.equal(url.origin,origin)
        const bytes=Buffer.from(files[url.pathname.slice(1)],'base64')
        assert.equal(req.integrity,'sha256-'+createHash('sha256').update(bytes).digest('base64'))
        saved.set(req.url,new Response(bytes))
      }
    },
    match:url=>saved.get(url)
  }
  runInNewContext(text(worker),{URL,Request,Response,caches:{open:async()=>cache},
    self:{registration:{scope:origin+'/'},location:{origin},addEventListener:(name,fn)=>listeners[name]=fn}})
  await new Promise(resolve=>listeners.install({waitUntil:resolve}))
  assert.equal(saved.size,Object.keys(files).length-1)
  const read=url=>new Promise(resolve=>listeners.fetch({request:new Request(url),respondWith:resolve}))
  assert.equal(await (await read(origin+'/')).text(),text('index.html'))
  assert.equal(await (await read(origin+'/app.mjs')).text(),text('app.mjs'))
  for(const url of [origin+'/release.txt',origin+'/app.mjs?extra',origin+'/vip/','https://example.invalid/app.mjs']){
    assert.equal((await read(url)).type,'error')
  }
})

test('only explicit signed checks run gh, bound to the rebuilt public manifest and exact workflow',async()=>{
  const checksums=Buffer.from('synthetic\n')
  const verification={verifyAttestation,localReader:()=>null,verifyStatic:async()=>({release:JSON.stringify({commit}),checksums})}
  let checked=false
  const run=(program,args)=>{
    if(program==='git')return args[1]==='HEAD'?commit:''
    assert.equal(program,'gh')
    assert.deepEqual(readFileSync(args[2]),checksums)
    assert.deepEqual(args.slice(3),['--repo','weopendoers/menumoir','--signer-workflow','weopendoers/menumoir/.github/workflows/verify.yml',
      '--source-ref','refs/heads/main','--source-digest',commit,'--deny-self-hosted-runners'])
    checked=true
  }
  const verified=await reviewStatic(verification,commit,'unused',true,run)
  assert.equal(checked,true)
  assert.match(verified.attestation,/verified$/)
  await assert.rejects(reviewStatic(verification,commit,'unused',true,(name,args)=>{
    if(name==='gh')throw Error('invalid signature')
    return run(name,args)
  }),/invalid signature/)
})

test('fresh Git rebuilds ignore local settings, bind both artifacts and reject changed evidence',t=>{
  const dir=mkdtempSync(join(tmpdir(),'personal-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cwd=join(dir,'reviewed')
  mkdirSync(cwd)
  const env={PATH:process.env.PATH,TMPDIR:dir,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:'file',
    GOOGLE_CLIENT_ID:'123-synthetic.apps.googleusercontent.com'}
  const run=(program,...args)=>execFileSync(program,args,{cwd,env,encoding:'utf8',stdio:'pipe'})
  const git=(...args)=>run('git',...args)
  const cli=(...args)=>run(process.execPath,'scripts/independent-release.mjs',...args)
  const tracked=execFileSync('git',['ls-files','--','src','assets','build.mjs','LICENSE','.gitignore'],{encoding:'utf8'}).trim().split('\n')
  for(const path of [...tracked,'scripts/independent-release.mjs','scripts/verify-static.mjs','scripts/pinned-build.mjs',
    'scripts/pinned-install.mjs','scripts/pinned-host.mjs','scripts/pinned-worker.js']){
    mkdirSync(dirname(join(cwd,path)),{recursive:true})
    copyFileSync(path,join(cwd,path))
  }
  git('init','-q','--template=')
  git('add','.')
  git('-c','user.name=Example','-c','user.email=example@example.invalid','commit','-qm','Synthetic release')
  const file=join(dir,'copy.mjs'),report=join(dir,'evidence.json')
  run(process.execPath,'build.mjs')
  writeFileSync(join(cwd,'src/ignored.local.mjs'),'throw Error("untracked")')
  const preload=join(dir,'loopback.mjs')
  writeFileSync(preload,`import {Server} from 'node:http'
    Server.prototype.listen=function(port,host,ready){
      if(host!=='127.0.0.1'||port<20000||port>=44000)throw Error('Unexpected address')
      ready()
    }`)
  const start=run(process.execPath,'--import',preload,'scripts/independent-release.mjs')
  assert.match(start,/http:\/\/127\.0\.0\.1:\d+\/open-[a-f0-9]{40}\.html/)
  cli('build',file)
  const standalone=run(process.execPath,'--import',preload,file)
  assert.ok(start.endsWith(standalone))
  assert.throws(()=>cli('build',file),/already exists/)
  const local=cli('witness',file)
  assert.equal(JSON.parse(local).upstream,null)
  const result=cli('witness',file,'--static','dist')
  assert.doesNotMatch(result,/synthetic|@|\/tmp|clientId/i)
  const witness=JSON.parse(result)
  assert.equal(witness.commit,git('rev-parse','HEAD').trim())
  assert.equal(witness.upstream.attestation,'not-checked')
  assert.equal(witness.personal.sha256,createHash('sha256').update(readFileSync(file)).digest('hex'))
  writeFileSync(report,result)
  assert.match(cli('check',file,report,'--static','dist'),/matches/)
  writeFileSync(report,result.replace('not-checked','verified'))
  assert.throws(()=>cli('check',file,report,'--static','dist'),/Witness differs/)
  writeFileSync(join(cwd,'dist/client.mjs'),'throw Error("do not execute")')
  assert.throws(()=>cli('witness',file,'--static','dist'),/Invalid client/)
  writeFileSync(file,'throw Error("do not execute")')
  assert.throws(()=>cli('witness',file),/Personal file differs/)
  writeFileSync(join(cwd,'LICENSE'),'dirty')
  assert.throws(()=>cli('witness',file),/clean, reviewed/)
})

test('offline status reflects cache availability and guard preserves local downloads',async()=>{
  const nodes={install:{},installLink:{},installStatus:{}},events={}
  const context={
    URL,location:new URL(origin),setTimeout,clearTimeout,
    localStorage:{getItem:()=>null,setItem:()=>{}},
    document:{getElementById:id=>nodes[id],addEventListener:(name,fn)=>events[name]=fn},
    navigator:{serviceWorker:{
      register:async path=>{assert.equal(path,'/'+worker);return {scope:origin+'/'}},
      ready:Promise.resolve({active:{scriptURL:origin+'/'+worker}})
    }},
    caches:{open:async()=>({keys:async()=>Object.keys(files).filter(path=>path!==worker)})}
  }
  runInNewContext(text('install.mjs').replace('export function','function'),context)
  assert.equal(await new Promise(resolve=>context.setupInstall(resolve)),'Saved offline')
  context.caches.open=async()=>({keys:async()=>[]})
  assert.equal(await new Promise(resolve=>context.setupInstall(resolve)),'Keep server running')
  await assert.rejects(context.fetch('https://example.invalid'),/local journaling/)
  for(const href of ['https://example.invalid','blob:'+origin+'/example',origin+'/privacy.html']){
    let blocked=false
    events.click({target:{closest:()=>({href})},preventDefault:()=>{blocked=true}})
    assert.equal(blocked,href.startsWith('https:'))
  }
})
