import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {release,activeVersion,workerConfig,verifySite} from '../.github/deploy/release.mjs'
import {onRequest} from '../functions/oauth-return.js'

const sha='a'.repeat(40)
const version='00000000-0000-4000-8000-000000000001'
const settings={compatibility_date:'2026-01-15',bindings:[
  {name:'DB',type:'d1',id:'existing-db'},
  {name:'LIMIT',type:'ratelimit',namespace_id:'7',simple:{limit:10,period:60}},
  {name:'OPENAI_API_KEY',type:'secret_text'},
  {name:'MEMBERSHIP_SECRET',type:'secret_text'}
]}

const legacySecret={name:'VIP_ACCESS',type:'secret_text'}
const withLegacySecret={...settings,bindings:[legacySecret,...settings.bindings]}

test('the optional legacy Worker secret stays in Cloudflare and out of the release package',()=>{
  const config=s=>workerConfig('sample',s,{enabled:true,previews_enabled:false})
  assert.deepEqual(config(withLegacySecret),config(settings))
  assert.deepEqual(config({...settings,observability:{enabled:true,logs:{enabled:true},traces:{enabled:true}}}).observability,{enabled:false})
  assert.throws(()=>config({...withLegacySecret,compatibility_date:null}),/compatibility date/)
  for(const domain of [{enabled:false},{enabled:true,previews_enabled:true}]){
    assert.throws(()=>workerConfig('sample',withLegacySecret,domain),/workers.dev/)
  }
  for(const extra of [{...legacySecret,type:'plain_text'},{name:'UNKNOWN',type:'kv_namespace'},
    {name:'UNKNOWN',type:'secret_text'},settings.bindings[0]]){
    assert.throws(()=>config({...settings,bindings:[...settings.bindings,extra]}),/binding/)
  }
})

test('missing production bindings and split traffic block upgrades',()=>{
  for(const missing of settings.bindings){
    const bindings=withLegacySecret.bindings.filter(b=>b!==missing)
    assert.throws(()=>workerConfig('sample',{...settings,bindings},{enabled:true}),/Missing/)
  }
  assert.throws(()=>activeVersion({deployments:[{versions:[{percentage:50},{percentage:50}]}]}),/active Worker/)
})

test('stale content and broken relays fail live checks',async()=>{
  await assert.rejects(verifySite('https://example.org',()=>'',async()=>new Response('old')),/Live file/)
  await assert.rejects(verifySite('https://example.org',()=>'',async()=>new Response('')),/relay/)
  const read=name=>name==='checksums.txt'?'digest  release.txt\n':name
  await assert.rejects(verifySite('https://example.org',read,async url=>{
    const path=new URL(url).pathname
    const name={'/':'index.html','/vip/':'vip/index.html','/privacy':'privacy.html'}[path]||path.slice(1)
    return new Response(name==='release.txt'?'old':read(name))
  }),/Live file differs.*release\.txt/)
})

for(const mode of ['success','stale main','worker failure','pages failure']){
  test('approved release with synthetic services: '+mode,async t=>{
    const temp=mkdtempSync(join(tmpdir(),'release-'))
    t.after(()=>rmSync(temp,{recursive:true,force:true}))
    const dir=join(temp,'menumoir'),site=join(dir,'site')
    mkdirSync(join(site,'vip'),{recursive:true})
    const files={'client.mjs':'"example"','privacy.html':'privacy','index.html':'main',
      'checksums.txt':'manifest','vip/index.html':'vip','sw.js':'offline'}
    for(const [key,value] of Object.entries(files))writeFileSync(join(site,key),value)
    const env={GITHUB_REF:'refs/heads/main',GITHUB_SHA:sha,RUNNER_TEMP:temp,CLOUDFLARE_ACCOUNT_ID:'0'.repeat(32),
      CLOUDFLARE_PROJECT_NAME:'menumoir-pwa-preview',VIP_WORKER_NAME:'sample',CLOUDFLARE_API_TOKEN:'mock'}
    const steps=[]
    const exec=(cmd,args)=>{
      if(cmd==='git')return args[0]==='ls-remote'&&mode==='stale main'?'b'.repeat(40):sha
      const step=args.includes('--dry-run')?'dry':args[0]==='deploy'?'worker':'pages'
      steps.push(step)
      if(step==='dry'){
        const config=JSON.parse(readFileSync(join(dir,'vip.json')))
        assert.equal(config.d1_databases[0].database_id,'existing-db')
        assert.equal(config.ratelimits[0].namespace_id,'7')
        assert.ok(args.includes('--keep-vars'))
      }else{
        assert.match(args.at(-1),/old-pages.*old-worker/)
        assert.ok(args.at(-1).length<=120)
        if(mode===step+' failure')throw Object.assign(Error('private diagnostics'),{stderr:'private [code: 10000]'})
      }
      return 'Current Version ID: \x1b[32m'+version+'\x1b[0m'
    }
    const send=async(url,options)=>{
      const {hostname,pathname}=new URL(url)
      if(hostname!=='api.cloudflare.com'){
        assert.equal(options.headers,undefined)
        if(pathname==='/oauth-return')return onRequest({request:new Request(url)})
        return new Response(files[{'/':'index.html','/vip/':'vip/index.html','/privacy':'privacy.html'}[pathname]||pathname.slice(1)])
      }
      assert.equal(options.headers.Authorization,'Bearer mock')
      const data={
        'menumoir-pwa-preview':{production_branch:'main',domains:['menumoir.weopendoers.org','menumoir-pwa-preview.pages.dev'],
          canonical_deployment:{id:steps.includes('pages')?'new-pages':'old-pages',deployment_trigger:{metadata:{commit_hash:sha}}},
          deployment_configs:{production:{env_vars:{GOOGLE_CLIENT_ID:{value:'example'},GOOGLE_CLIENT_SECRET:{},
            MEMBERSHIP_SERVICE:{value:'https://sample.example.org'},MEMBERSHIP_SECRET:{}}}}},
        settings:withLegacySecret,subdomain:{enabled:true,previews_enabled:false},
        deployments:{deployments:[{versions:[{percentage:100,version_id:steps.includes('worker')?version:'old-worker'}]}]}
      }
      return Response.json({success:true,result:data[pathname.split('/').at(-1)]})
    }
    const run=release(env,send,exec)
    if(mode==='success')await run
    else await assert.rejects(run,mode==='stale main'?/no longer main/:error=>{
      assert.match(error.message,/Cloudflare code 10000.*Inspect both Cloudflare histories/)
      assert.doesNotMatch(error.message,/private/)
      return true
    })
    assert.deepEqual(steps,mode==='stale main'?['dry']:mode==='worker failure'?['dry','worker']:['dry','worker','pages'])
    assert.ok(!existsSync(join(dir,'vip.json')))
  })
}
