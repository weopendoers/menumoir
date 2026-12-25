import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {release,activeVersion,workerConfig,verifySite} from '../.github/deploy/release.mjs'
import {onRequest} from '../functions/oauth-return.js'

const sha='a'.repeat(40)
const version='00000000-0000-4000-8000-000000000001'
const feedbackId='00000000-0000-4000-8000-000000000002'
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

test('stale release metadata and sign-in code fail live checks',async()=>{
  await assert.rejects(verifySite('https://example.org',()=>'',async()=>new Response('old')),/Live file/)
  const read=name=>name==='checksums.txt'?'digest  release.txt\n':name
  for(const stale of ['release.txt','offline-auth.mjs']){
    await assert.rejects(verifySite('https://example.org',read,async url=>{
      const path=new URL(url).pathname
      const name={'/':'index.html','/vip/':'vip/index.html','/privacy':'privacy.html'}[path]||path.slice(1)
      return new Response(name===stale?'old':read(name))
    }),{message:'Live file differs at https://menumoir.weopendoers.org/'+stale})
  }
})

test('only the official callback can redirect to the original app route',async()=>{
  const site='https://menumoir.weopendoers.org',preview='https://menumoir-pwa-preview.pages.dev'
  for(const [target,prefix,path,breakResponse] of [
    [site,'mm3r','/',response=>new Response(null,{status:302,headers:response.headers})],
    [site,'mm3v','/vip/',response=>{
      response.headers.set('location',response.headers.get('location').replace('/vip/','/'))
    }],
    [site,'mm3r','/',response=>{response.headers.delete('cache-control')}],
    [site,'mm3v','/vip/',response=>{response.headers.delete('referrer-policy')}],
    [preview,'mm3r','/',response=>new Response(null,{status:303,headers:response.headers})],
    [preview,'mm3v','/vip/',response=>{response.headers.set('location',site+'/vip/')}],
    [preview,'mm3r','/',response=>{response.headers.delete('cache-control')}],
    [preview,'mm3v','/vip/',response=>{response.headers.delete('referrer-policy')}]
  ]){
    await assert.rejects(verifySite(preview,()=>'',async(url,options)=>{
      const {origin,pathname,searchParams}=new URL(url)
      if(pathname!=='/oauth-return')return new Response('')
      assert.equal(options.redirect,'manual')
      assert.equal(searchParams.get('error'),'access_denied')
      const response=onRequest({request:new Request(url)})
      if(origin===target&&searchParams.get('state').startsWith(prefix))return breakResponse(response)??response
      return response
    }),{message:'Unexpected OAuth callback at '+target+' for '+path})
  }
})

for(const mode of ['success','oauth-return.html','oauth-return.js','missing feedback DB','shared feedback DB','missing recipient','stale main',
  'alerts failure','worker failure','pages failure']){
  test('approved release with synthetic services: '+mode,async t=>{
    const temp=mkdtempSync(join(tmpdir(),'release-'))
    t.after(()=>rmSync(temp,{recursive:true,force:true}))
    const dir=join(temp,'menumoir'),site=join(dir,'site')
    mkdirSync(join(site,'vip'),{recursive:true})
    const files={'client.mjs':'"example"','privacy.html':'privacy','index.html':'main',
      'checksums.txt':'manifest','vip/index.html':'vip','sw.js':'offline','offline-auth.mjs':'sign-in'}
    const retired=mode.startsWith('oauth-return.')
    if(retired)files['checksums.txt']='0'.repeat(64)+'  '+mode+'\n'
    for(const [key,value] of Object.entries(files))writeFileSync(join(site,key),value)
    const env={GITHUB_REF:'refs/heads/main',GITHUB_SHA:sha,RUNNER_TEMP:temp,CLOUDFLARE_ACCOUNT_ID:'0'.repeat(32),
      CLOUDFLARE_PROJECT_NAME:'menumoir-pwa-preview',VIP_WORKER_NAME:'sample',CLOUDFLARE_API_TOKEN:'mock',
      FEEDBACK_ALERT_TO:mode==='missing recipient'?undefined:'maintainer@example.org'}
    const steps=[]
    const exec=(cmd,args)=>{
      if(cmd==='git')return args[0]==='ls-remote'&&mode==='stale main'?'b'.repeat(40):sha
      const step=args[1]==='feedback/worker.mjs'?'alerts':args[0]==='deploy'?'worker':'pages'
      const dry=args.includes('--dry-run')
      if(step==='alerts'&&dry){
        const config=JSON.parse(readFileSync(join(dir,'feedback-alerts.json')))
        assert.equal(config.d1_databases[0].database_id,feedbackId)
        assert.equal(config.send_email[0].destination_address,env.FEEDBACK_ALERT_TO)
        assert.deepEqual(config.triggers.crons,['* * * * *'])
        assert.equal(config.workers_dev,false)
        assert.equal(config.preview_urls,false)
        return ''
      }
      if(dry){
        steps.push('dry')
        const config=JSON.parse(readFileSync(join(dir,'vip.json')))
        assert.equal(config.d1_databases[0].database_id,'existing-db')
        assert.equal(config.ratelimits[0].namespace_id,'7')
        assert.ok(args.includes('--keep-vars'))
      }else{
        steps.push(step)
        if(step==='alerts')assert.equal(args.at(-1),sha)
        else assert.match(args.at(-1),/old-pages.*old-worker/)
        assert.ok(args.at(-1).length<=120)
        if(mode===step+' failure')throw Object.assign(Error('private diagnostics'),{stderr:'private [code: 10000]'})
      }
      return 'Current Version ID: \x1b[32m'+version+'\x1b[0m'
    }
    const send=async(url,options)=>{
      const {hostname,pathname}=new URL(url)
      if(hostname!=='api.cloudflare.com'){
        if(pathname==='/api/feedback'){
          assert.equal(options.method,'POST')
          assert.equal(options.headers.Origin,'https://menumoir.weopendoers.org')
          assert.equal(options.body,'{}')
          return new Response(null,{status:400})
        }
        assert.equal(options.headers,undefined)
        if(pathname==='/oauth-return')return onRequest({request:new Request(url)})
        return new Response(files[{'/':'index.html','/vip/':'vip/index.html','/privacy':'privacy.html'}[pathname]||pathname.slice(1)])
      }
      assert.equal(options.headers.Authorization,'Bearer mock')
      const data={
        'menumoir-pwa-preview':{production_branch:'main',domains:['menumoir.weopendoers.org','menumoir-pwa-preview.pages.dev'],
          canonical_deployment:{id:steps.includes('pages')?'new-pages':'old-pages',deployment_trigger:{metadata:{commit_hash:sha}}},
          deployment_configs:{production:{env_vars:{GOOGLE_CLIENT_ID:{value:'example'},GOOGLE_CLIENT_SECRET:{},
            MEMBERSHIP_SERVICE:{value:'https://sample.example.org'},MEMBERSHIP_SECRET:{}},
            d1_databases:{FEEDBACK_DB:mode==='missing feedback DB'?undefined:{
              id:feedbackId
            },PASSWORD_RECOVERY_DB:mode==='shared feedback DB'?{id:feedbackId}:undefined
            }}}},
        settings:withLegacySecret,subdomain:{enabled:true,previews_enabled:false},
        deployments:{deployments:[{versions:[{percentage:100,version_id:
          steps.includes(pathname.includes('menumoir-feedback-alerts')?'alerts':'worker')?version:'old-worker'}]}]}
      }
      return Response.json({success:true,result:data[pathname.split('/').at(-1)]})
    }
    const run=release(env,send,exec)
    if(mode==='success')await run
    else if(retired)await assert.rejects(run,/Retired OAuth assets/)
    else if(mode==='missing recipient')await assert.rejects(run,/verified feedback alert recipient/)
    else if(mode.endsWith('feedback DB'))await assert.rejects(run,/separate production FEEDBACK_DB/)
    else await assert.rejects(run,mode==='stale main'?/no longer main/:error=>{
      assert.match(error.message,/Cloudflare code 10000.*Inspect Cloudflare deployment histories/)
      assert.doesNotMatch(error.message,/private/)
      return true
    })
    assert.deepEqual(steps,retired||mode.endsWith('feedback DB')||mode==='missing recipient'?[]:mode==='stale main'?['dry']:
      mode==='alerts failure'?['dry','alerts']:mode==='worker failure'?['dry','alerts','worker']:['dry','alerts','worker','pages'])
    assert.ok(!existsSync(join(dir,'vip.json')))
    assert.ok(!existsSync(join(dir,'feedback-alerts.json')))
  })
}
