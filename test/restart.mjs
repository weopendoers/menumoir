import {insert,listing} from './drive-fixture.mjs'
// Disposable, loopback-only browser rehearsal. All accounts, tokens and files are synthetic.
import {createServer} from 'node:http'
import {extname} from 'node:path'
import {fixtureDB} from './memory-db.mjs'
import {handle} from '../vip/worker.mjs'
import {bundle} from '../build.mjs'

const types={'.txt':'text/plain','.webmanifest':'application/manifest+json','.html':'text/html',
  '.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}
const port=Number(process.env.PORT||47945)
const host='127.0.0.1:'+port
const origin='http://'+host
const files=bundle('123-test.apps.googleusercontent.com',output=>{
  output['index.html']=output['index.html'].replace('<body>', '<body><strong>Offline rehearsal · Invented data only</strong>')
    .replace(/connect-src [^;]+;/,"connect-src 'self';")
  output['offline-auth.mjs']=output['offline-auth.mjs']
    .replace('https://menumoir-pwa-preview.pages.dev',origin)
    .replace('https://accounts.google.com/o/oauth2/v2/auth?',origin+'/fake?')
  output['drive.mjs']=output['drive.mjs'].replaceAll('https://www.googleapis.com',origin)
})
const profiles=['admin','guest','second']
const stores=new Map(profiles.map(p=>[p,new Map()]))
const env={DB:fixtureDB(),MEMBERSHIP_SECRET:'0'.repeat(64)}

let renewals=0
createServer(async(req,res)=>{
  if(req.headers.host!==host)return res.writeHead(403).end()
  const u=new URL(req.url,origin),path=u.pathname==='/vip/'?'vip/index.html':u.pathname==='/oauth-return'?'oauth-return.html':u.pathname.slice(1)||'index.html'
  const json=data=>res.writeHead(res.statusCode,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data))
  if(Object.hasOwn(files,path)&&types[extname(path)])
    return res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-cache'}).end(files[path])
  if(path==='fake'){
    const state=u.searchParams.get('state')
    if(!/^[a-f0-9]{64}$/.test(state))return res.writeHead(400).end()
    return res.writeHead(200,{'Content-Type':'text/html'}).end('<h2>Choose a simulated account</h2>'+profiles.map(p=>'<p><a href="/oauth-return?code='+p+'&amp;state='+state+'">'+p+'</a></p>').join(''))
  }
  const parts=[]
  for await(const part of req)parts.push(part)
  const body=Buffer.concat(parts).toString()
  if(path==='oauth/member'){
    const {action,input,ticket}=JSON.parse(body)
    const id=profiles.find(p=>ticket==='mock-'+p)
    if(!id)return res.writeHead(401).end()
    const result=await handle(new Request(origin+'/api/'+action,{method:'POST',headers:{
      'X-Admin':id==='admin'?'1':'0','X-Member':String(profiles.indexOf(id)+1).repeat(64),'Content-Type':'application/json',Authorization:'Bearer '+env.MEMBERSHIP_SECRET
    },body:JSON.stringify(input)}),env)
    res.statusCode=result.status
    return json(await result.json())
  }
  if(path==='oauth/session'){
    const grant=JSON.parse(body)
    const id=profiles.find(p=>grant.code===p||grant.ticket==='mock-'+p)
    if(!id)return res.writeHead(401).end()
    if(grant.ticket)console.log('Renewed fixture',++renewals)
    return json({token:'test-only-'+id,seconds:3600,ticket:'mock-'+id,recovery:grant.recovery?btoa('x'.repeat(32)):undefined})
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
