import {authorizedDrive,insert,listing} from './drive-fixture.mjs'
// Disposable, loopback-only browser rehearsal. All accounts, tokens and files are synthetic.
import {createServer} from 'node:http'
import {extname} from 'node:path'
import {passwordRecovery,recoveryIdentity} from '../functions/lib/password-recovery.js'
import {recoveryDB} from './recovery-db.mjs'
import {fixtureDB} from './memory-db.mjs'
import {handle} from '../vip/worker.mjs'
import {onRequest} from '../functions/oauth-return.js'
import {bundle} from '../build.mjs'

import {derive,seal,change} from '../src/core.mjs'
import {today,addDays,zone} from '../src/web/ui.mjs'
const rehearsal=process.env.YUMMARY_TEST==='1'
const types={'.txt':'text/plain','.webmanifest':'application/manifest+json','.html':'text/html',
  '.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}
const port=Number(process.env.PORT||47945)
const host='127.0.0.1:'+port
const origin='http://'+host
const primary='https://menumoir.weopendoers.org'
const files=bundle('123-test.apps.googleusercontent.com',output=>{
  output['index.html']=output['index.html'].replace('<body>', '<body><strong>Offline rehearsal · Invented data only</strong>')
    .replace(/connect-src [^;]+;/,"connect-src 'self';")
  output['offline-auth.mjs']=output['offline-auth.mjs']
    .replace(primary,origin)
    .replace('https://accounts.google.com/o/oauth2/v2/auth?',origin+'/fake?')
  if(rehearsal)output['api.mjs']=output['api.mjs'].replace('https://api.openai.com/v1/responses',origin+'/synthetic')
  output['drive.mjs']=output['drive.mjs'].replaceAll('https://www.googleapis.com',origin)
})
const profiles=['admin','guest','second']
const stores=new Map(profiles.map(p=>[p,authorizedDrive()]))
const env={DB:fixtureDB(),MEMBERSHIP_SECRET:'0'.repeat(64),PASSWORD_RECOVERY_DB:recoveryDB(),PASSWORD_RECOVERY_SECRET:'1'.repeat(64)}

if(rehearsal){
  env.OPENAI_API_KEY='sk-'+'v'.repeat(30)
  env.DB.prepare('INSERT INTO invitations VALUES (?,?,unixepoch())').bind('f'.repeat(64),'2'.repeat(64)).run()
  for(const profile of ['guest','second']){
    const keys=await derive('Test only journal')
    const sunday=addDays(today(),-((new Date(today()).getUTCDay()+6)%7+1))
    const events=[change([],crypto.randomUUID(),{source:'manual',local:sunday+'T12:00',zone:zone(),name:'Chocolate Protein',notes:'',amounts:{kcal:200}}),
      change([],crypto.randomUUID(),{source:'manual',local:addDays(sunday,-7)+'T12:00',zone:zone(),name:'Chocolate Protein',notes:'',amounts:{kcal:170}}),
      change([],'00000000-0000-4000-8000-000000000001',{type:'setting',kind:'goal',data:'Synthetic goal'}),
      change([],'00000000-0000-4000-8000-000000000003',{type:'setting',kind:'schedule',data:{time:'00:00',zone:zone()}})]
    const hidden=(id,name,contents)=>stores.get(profile).set(id,{id,version:'1',parents:['appDataFolder'],name,contents})
    hidden('journal','Menumoir PWA v1.enc',await seal(events,keys))
    if(profile==='second')hidden('keys','Menumoir PWA keys v1.enc',await seal({openai:'sk-'+'z'.repeat(30)},keys,'Menumoir:credentials:v1'))
  }
}
function synthetic(route,body){
  if(!rehearsal)throw Error('Provider disabled')
  const input=JSON.parse(body)
  if(input.text.format.name!=='summary'||!input.input.includes('Synthetic goal'))throw Error('Unexpected test request')
  const {kind,childSummaries,comparisons,dailyFoods,weeklyFoods}=JSON.parse(input.input.split('\nFacts: ')[1])
  if(kind==='daily'&&dailyFoods?.[0]?.name!=='Chocolate Protein')throw Error('Missing daily foods')
  if(kind==='weekly'){
    if(!input.text.format.schema.required.includes('foodProfile'))throw Error('Missing weekly profile schema')
    if(dailyFoods||weeklyFoods?.[0]?.name!=='Chocolate Protein'||!input.text.format.schema.required.includes('foodCards'))
      throw Error('Missing weekly evidence or card schema')
    const carried=childSummaries.some(c=>c.source==='AI'&&c.brief.highlights.includes('Synthetic '+route+' daily'))
    const compared=comparisons.some(c=>c.nutrient==='Calories'&&c.delta===30)
    if(!carried||!compared)throw Error('Daily brief or previous week missing from '+route)
  }
  const brief={highlights:['Synthetic '+route+' '+kind],concerns:[],patterns:['Example pattern'],actions:[]}
  const changes=kind==='weekly'?['Recorded energy was higher.']:[]
  console.log('Mock AI request',route,kind)
  const usage={input_tokens:1200,output_tokens:950,total_tokens:2150,
    input_tokens_details:{cached_tokens:400,cache_write_tokens:200},output_tokens_details:{reasoning_tokens:550}}
  return {status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({...(kind==='daily'?{}:{foodProfile:'Chocolate-flavored protein appeared on one logged day.',
    foodCards:[{name:'Chocolate-flavored protein',zh:'巧克力味蛋白',group:'Supplements',tip:'Compare protein per serving on the label.',tipZh:'按每份比较标签上的蛋白质含量。',refs:[0]}]}),brief,changes,overview:'Test '+route+' '+kind+'.',riskAction:'Review missing estimates before drawing conclusions.',patterns:['Sample pattern.'],riskAnalysis:['Example concern from fictional data.'],nextSteps:['Sample action.']})}]}]}
}
let renewals=0
createServer(async(req,res)=>{
  if(req.headers.host!==host)return res.writeHead(403).end()
  const u=new URL(req.url,origin),path=u.pathname==='/vip/'?'vip/index.html':u.pathname.slice(1)||'index.html'
  if(path==='oauth-return'){
    const response=onRequest({request:new Request(primary+u.pathname+u.search)})
    if(response.status!==303)return res.writeHead(response.status).end()
    const target=new URL(response.headers.get('location'))
    if(target.origin!==primary)return res.writeHead(400).end()
    return res.writeHead(response.status,{'Location':target.pathname+target.hash,'Cache-Control':'no-store'}).end()
  }
  const json=data=>res.writeHead(res.statusCode,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data))
  if(Object.hasOwn(files,path)&&types[extname(path)])
    return res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-cache'}).end(files[path])
  if(path==='fake'){
    const state=u.searchParams.get('state')
    if(u.searchParams.get('redirect_uri')!==origin+'/oauth-return'||!/^mm3[rv][a-f0-9]{64}$/.test(state))return res.writeHead(400).end()
    return res.writeHead(200,{'Content-Type':'text/html'}).end('<h2>Choose a simulated account</h2>'+profiles.map(p=>'<p><a href="/oauth-return?code='+p+'&amp;state='+state+'">'+p+'</a></p>').join('')+
      '<a href="/oauth-return?error=access_denied&amp;state='+state+'">Cancel</a>')
  }
  const parts=[]
  for await(const part of req)parts.push(part)
  const body=Buffer.concat(parts).toString()
  if(rehearsal&&path==='synthetic')return json(synthetic('personal',body))
  if(path==='oauth/member'){
    const {action,input,ticket}=JSON.parse(body)
    const id=profiles.find(p=>ticket==='mock-'+p)
    if(!id)return res.writeHead(401).end()
    const result=await handle(new Request(origin+'/api/'+action,{method:'POST',headers:{
      'X-Admin':id==='admin'?'1':'0','X-Member':String(profiles.indexOf(id)+1).repeat(64),'Content-Type':'application/json',Authorization:'Bearer '+env.MEMBERSHIP_SECRET
    },body:JSON.stringify(input)}),env,async(_,opts)=>Response.json(synthetic('VIP',opts.body)))
    res.statusCode=result.status
    return json(await result.json())
  }
  if(path==='oauth/session'){
    const grant=JSON.parse(body)
    const id=profiles.find(p=>grant.code===p||grant.ticket==='mock-'+p)
    if(!id)return res.writeHead(401).end()
    if(grant.ticket)console.log('Renewed fixture',++renewals)
    const recovery=grant.passwordRecovery&&grant.code?await recoveryIdentity(env.PASSWORD_RECOVERY_SECRET,origin,'fixture-'+id):{}
    return json({token:'test-only-'+id,seconds:3600,ticket:grant.recoveryOnly?undefined:'mock-'+id,...recovery})
  }
  if(path==='oauth/recovery'){
    const result=await passwordRecovery(new Request(origin+'/oauth/recovery',{method:'POST',headers:{
      Origin:origin,'Content-Type':'application/json'
    },body}),env,{origin})
    res.statusCode=result.status
    return json(await result.json())
  }
  const profile=profiles.find(p=>req.headers.authorization==='Bearer test-only-'+p)
  const entries=stores.get(profile)
  if(!entries)return res.writeHead(401).end()
  if(path==='drive/v3/about')return json({user:{permissionId:'fixture-'+profile,emailAddress:profile+'@example.org'}})
  if(path==='drive/v3/files')return json(req.method==='POST'?insert(entries,body,false):{files:listing(entries,u)})
  if(path==='upload/drive/v3/files')return json(insert(entries,body,true))
  const id=path.split('/').at(-1),record=entries.get(id)
  if(!record)return res.writeHead(404).end()
  if(req.method==='PATCH'){record.contents=body;record.version=String(+record.version+1);return json({id})}
  res.end(record.contents)
}).listen(port,'127.0.0.1',()=>console.log(origin))
