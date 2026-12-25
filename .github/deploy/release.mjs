import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {stripVTControlCharacters} from 'node:util'

const check=(ok,message)=>{if(!ok)throw Error(message)}
const site='https://menumoir.weopendoers.org'
const alertsName='menumoir-feedback-alerts'

export function workerConfig(name,settings,domain){
  const {bindings,compatibility_date,compatibility_flags}=settings
  const byName=new Map(bindings.map(binding=>[binding.name,binding]))
  check(byName.size===bindings.length,'Duplicate Worker binding')
  const db=byName.get('DB')
  const rate=byName.get('LIMIT')
  const id=db?.id??db?.database_id
  check(db?.type==='d1'&&id,'Missing or invalid DB binding')
  check(rate?.type==='ratelimit'&&rate.namespace_id&&rate.simple?.limit>0&&rate.simple.period>0,
    'Missing or invalid LIMIT binding')
  const requiredSecrets=['OPENAI_API_KEY','MEMBERSHIP_SECRET']
  for(const key of requiredSecrets)
    check(byName.get(key)?.type==='secret_text','Missing Worker secret '+key)
  // Wrangler retains encrypted secrets. Older installations can still have VIP_ACCESS.
  const known=new Set(['DB','LIMIT',...requiredSecrets])
  check(bindings.every(b=>known.has(b.name)||(b.name==='VIP_ACCESS'&&b.type==='secret_text')),
    'Unexpected Worker binding. Review production settings before publishing.')
  check(compatibility_date,'Missing Worker compatibility date')
  check(domain.enabled&&!domain.previews_enabled,'Expected workers.dev enabled and preview URLs disabled')
  return {name,compatibility_date,compatibility_flags,workers_dev:true,preview_urls:false,
    // VIP handles private content. Do not inherit logging or tracing from the last release.
    observability:{enabled:false},
    d1_databases:[{binding:'DB',database_id:id}],
    ratelimits:[{name:'LIMIT',namespace_id:String(rate.namespace_id),simple:rate.simple}]}
}

export function activeVersion({deployments}){
  const versions=deployments[0]?.versions
  check(versions?.length===1&&versions[0].percentage===100&&versions[0].version_id,
    'Expected one active Worker version with all traffic')
  return versions[0].version_id
}

export function checkRevision(sha,head,remote){
  check(/^[0-9a-f]{40}$/.test(sha)&&sha===head&&sha===remote,
    'The approved commit is no longer main. Review the latest run.')
}

export async function verifySite(preview,read,send=fetch){
  for(const [origin,path,file] of [
    [site,'/checksums.txt','checksums.txt'],[preview,'/checksums.txt','checksums.txt'],
    [site,'/privacy','privacy.html'],[site,'/','index.html'],[site,'/vip/','vip/index.html'],
    [site,'/sw.js','sw.js'],[site,'/offline-auth.mjs','offline-auth.mjs'],
    ...(read('checksums.txt').includes('  release.txt\n')?[[site,'/release.txt','release.txt']]:[])
  ]){
    const response=await send(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})
    check(response.ok&&await response.text()===read(file),'Live file differs at '+origin+path)
  }
  // A matching manifest on the hosting alias must never make it a second sign-in endpoint.
  for(const origin of [site,preview])for(const [prefix,path] of [['mm3r','/'],['mm3v','/vip/']]){
    const state=prefix+randomBytes(32).toString('hex')
    const response=await send(origin+'/oauth-return?state='+state+'&error=access_denied',
      {redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(10000)})
    const valid=origin===site?
      response.status===303&&response.headers.get('location')===site+path+'#mmreturn='+state+'&code=':
      response.status===404&&!response.headers.has('location')
    check(valid&&response.headers.get('cache-control')==='no-store'&&response.headers.get('referrer-policy')==='no-referrer',
      'Unexpected OAuth callback at '+origin+' for '+path)
  }
  const feedback=await send(site+'/api/feedback',{method:'POST',body:'{}',redirect:'error',
    headers:{Origin:site,'Content-Type':'application/json'},signal:AbortSignal.timeout(10000)})
  check(feedback.status===400,'Feedback endpoint did not reject an empty submission')
}

async function waitForUpdate(fn){
  for(let i=0;i<6;i++){
    try{return await fn()}catch(error){
      if(i===5)throw error
      await delay(5000*(i+1))
    }
  }
}

export async function release(env,send=fetch,exec=execFileSync){
  const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,CLOUDFLARE_PROJECT_NAME:project,
    VIP_WORKER_NAME:worker,FEEDBACK_ALERT_TO:recipient,GITHUB_SHA:sha,GITHUB_REF:ref,RUNNER_TEMP:temp}=env
  check(ref==='refs/heads/main'&&token&&/^[a-f0-9]{32}$/.test(account)&&
    [project,worker].every(s=>s&&/^[a-z0-9-]+$/.test(s)),'Check production environment settings')
  check(/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(recipient??''),'Configure the verified feedback alert recipient')
  const dir=join(temp,'menumoir')
  const read=file=>readFileSync(join(dir,'site',file),'utf8')
  check(!/  oauth-return\.(?:js|html)$/m.test(read('checksums.txt')),'Retired OAuth assets in release package')
  const wrangler=resolve('.github/deploy/node_modules/.bin/wrangler')
  const api=async path=>{
    const response=await send('https://api.cloudflare.com/client/v4/accounts/'+account+path,{
      headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)})
    check(response.ok,'Cloudflare read failed for '+path+' (HTTP '+response.status+')')
    const body=await response.json()
    check(body.success&&body.result,'Cloudflare returned no result for '+path)
    return body.result
  }
  const pages='/pages/projects/'+project
  const script='/workers/scripts/'+worker
  const preview='https://'+project+'.pages.dev'
  const current=await api(pages)
  const vars=current.deployment_configs.production.env_vars
  check(current.production_branch==='main'&&current.canonical_deployment?.id&&
    current.domains.includes(new URL(site).hostname)&&current.domains.includes(new URL(preview).hostname),
    'Wrong Pages project or production branch')
  check(vars.GOOGLE_CLIENT_ID?.value&&read('client.mjs').includes(JSON.stringify(vars.GOOGLE_CLIENT_ID.value))&&
    vars.MEMBERSHIP_SERVICE?.value?.startsWith('https://'+worker+'.')&&vars.GOOGLE_CLIENT_SECRET&&vars.MEMBERSHIP_SECRET,
    'Check production OAuth and membership settings')
  const config=workerConfig(worker,await api(script+'/settings'),await api(script+'/subdomain'))
  const databases=current.deployment_configs.production.d1_databases
  const feedbackId=databases?.FEEDBACK_DB?.id
  check(/^[a-f0-9-]{36}$/.test(feedbackId??'')&&
    feedbackId!==databases?.PASSWORD_RECOVERY_DB?.id&&feedbackId!==config.d1_databases[0].database_id,
    'Bind a separate production FEEDBACK_DB before publishing')
  const alertsConfig={
    name:alertsName,compatibility_date:'2026-12-01',workers_dev:false,preview_urls:false,
    observability:{enabled:false},triggers:{crons:['* * * * *']},
    d1_databases:[{binding:'FEEDBACK_DB',database_id:feedbackId}],
    send_email:[{name:'FEEDBACK_EMAIL',destination_address:recipient,allowed_sender_addresses:['feedback@weopendoers.org']}],
    vars:{FEEDBACK_ALERT_TO:recipient,
      FEEDBACK_DASHBOARD_URL:'https://dash.cloudflare.com/'+account+'/workers/d1/databases/'+feedbackId+'/console'}
  }
  const previous=activeVersion(await api(script+'/deployments'))
  const previousPages=current.canonical_deployment.id
  // Keep private identifiers in Cloudflare version metadata and out of public Actions logs.
  const message=sha.slice(0,12)+' prior Pages '+previousPages+' Worker '+previous
  const configPath=join(dir,'vip.json')
  const alertsPath=join(dir,'feedback-alerts.json')
  function run(label,args,cwd){
    console.log(label)
    try{
      return exec(wrangler,args,{cwd,encoding:'utf8',stdio:'pipe',timeout:180000})
    }catch(error){
      // Wrangler output can contain private settings. Only report numeric API errors.
      const code=stripVTControlCharacters(String(error.stdout)+' '+String(error.stderr)).match(/\[code: (\d+)\]/i)?.[1]
      throw Error(label+' failed'+(code?' (Cloudflare code '+code+')':'')+'. Inspect Cloudflare deployment histories before retrying.')
    }
  }
  writeFileSync(configPath,JSON.stringify(config),{mode:0o600,flag:'wx'})
  try{
    writeFileSync(alertsPath,JSON.stringify(alertsConfig),{mode:0o600,flag:'wx'})
    const args=['deploy','vip/worker.mjs','--config',configPath,'--keep-vars']
    const alertsArgs=['deploy','feedback/worker.mjs','--config',alertsPath]
    run('Check Worker package',[...args,'--dry-run'])
    run('Check feedback alert Worker package',[...alertsArgs,'--dry-run'])
    const git=(...args)=>exec('git',args,{encoding:'utf8',timeout:20000}).trim()
    checkRevision(sha,git('rev-parse','HEAD'),git('ls-remote','origin','refs/heads/main').split(/\s/)[0])
    const alertOutput=run('Publish feedback alert Worker',[...alertsArgs,'--message',sha])
    const alertVersion=stripVTControlCharacters(alertOutput).match(/Current Version ID:\s*([0-9a-f-]{36})/i)?.[1]
    check(alertVersion,'Check the feedback alert Worker version in Cloudflare before continuing')
    await waitForUpdate(async()=>check(
      activeVersion(await api('/workers/scripts/'+alertsName+'/deployments'))===alertVersion,
      'Feedback alert Worker version not active'
    ))
    const output=run('Publish Worker',[...args,'--message',message])
    const version=stripVTControlCharacters(output).match(/Current Version ID:\s*([0-9a-f-]{36})/i)?.[1]
    check(version&&version!==previous,'Check the Worker version in Cloudflare before continuing')
    await waitForUpdate(async()=>check(activeVersion(await api(script+'/deployments'))===version,'Worker version not active'))
    run('Publish Pages and Functions',['pages','deploy','site','--no-bundle','--project-name',project,
      '--branch','main','--commit-hash',sha,'--commit-message',message],dir)
    await waitForUpdate(async()=>{
      const live=(await api(pages)).canonical_deployment
      check(live.id!==previousPages&&live.deployment_trigger.metadata.commit_hash===sha,'Pages revision mismatch')
      await verifySite(preview,read,send)
    })
    console.log('Verified Workers, Pages, both entry routes, offline worker, sign-in client, official callback and preview rejection for '+sha)
  }finally{
    rmSync(configPath,{force:true})
    rmSync(alertsPath,{force:true})
  }
}

if(import.meta.main)await release(process.env)
