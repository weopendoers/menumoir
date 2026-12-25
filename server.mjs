import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {extname} from 'node:path'
import {bundle} from './build.mjs'

const types={'.txt':'text/plain','.webmanifest':'application/manifest+json','.html':'text/html','.js':'text/javascript',
  '.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}
const offline=process.argv.includes('--offline')
const port=Number(process.env.PORT||(offline?47932:47931))
const rehearsal=!offline&&process.env.MENUMOIR_QA==='1'
const files=offline?bundle(''):bundle()
const qa={...files}
let preview,sandboxOrigin
const sandboxPolicy="connect-src 'none'; worker-src 'none'"
if(rehearsal){
  const folder=files['drive-folder.mjs'].replaceAll('Menumoir PWA','Menumoir PWA QA')
  if(folder===files['drive-folder.mjs'])throw Error('QA isolation failed.')
  qa['drive-folder.mjs']=folder
  preview=bundle('',output=>{
    // Install the stub before any client captures fetch, even an explicit openAI(fetch).
    output['sandbox-fetch.mjs']=readFileSync(new URL('test/sandbox-fetch.mjs',import.meta.url),'utf8')
    output['app.mjs']="import './sandbox-fetch.mjs'\n"+output['app.mjs']
    output['index.html']=output['index.html']
      .replace('<body>', '<body><b>Simulated API · Test data only</b>')
      .replace(/connect-src [^;]+;/,"connect-src 'none';")
      .replace("worker-src 'self'","worker-src 'none'")
    output['drive-folder.mjs']=folder
    for(const path of ['connect.html','connect.js','oauth-return.html','oauth-return.js'])delete output[path]
  },{basePath:'/sandbox/'})
  qa['recovery-drive.mjs']=files['drive.mjs'].replace("'./drive-folder.mjs'","'./recovery-drive-folder.mjs'")
  qa['recovery-drive-folder.mjs']=folder.replaceAll('Menumoir PWA QA','Menumoir PWA QA recovery')
  qa['index.html']=readFileSync(new URL('test/live.html',import.meta.url))
  qa['live.mjs']=readFileSync(new URL('test/live.mjs',import.meta.url))
}
function serve(req,res,simulate=false){
  const host=req.headers.host
  const allowed=simulate?'http://'+host===sandboxOrigin:['localhost:'+port,'127.0.0.1:'+port].includes(host)
  if(!allowed)return res.writeHead(403).end()
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end()
  const pathname=req.url.split('?')[0]
  if(simulate){
    if(!pathname.startsWith('/sandbox/')||pathname==='/sandbox/sw.js')return res.writeHead(404).end()
    res.setHeader('Content-Security-Policy',sandboxPolicy)
  }else if(sandboxOrigin&&/^\/sandbox\/(?:(?:vip\/)?(?:index\.html)?|demo(?:\.html)?|privacy\.html|update\.html)$/.test(pathname)){
    res.setHeader('Location',sandboxOrigin+pathname)
    return res.writeHead(302,{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).end()
  }
  const testing=rehearsal&&pathname.startsWith('/qa/')
  const output=testing?qa:simulate?preview:files
  const route=pathname.slice(testing?4:simulate?9:1)
  const path=route==='vip/'?'vip/index.html':route==='demo'?'demo.html':route||'index.html'
  if(!Object.hasOwn(output,path)||!types[extname(path)])return res.writeHead(404).end()
  // Keep bundle bytes reproducible. The additional policy also travels
  // with responses stored in the offline cache on this dedicated origin.
  if(offline)res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'none'; form-action 'none'")
  res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-cache','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'})
  res.end(output[path])
}

// A root worker on the preview origin can intercept even newly added module URLs.
// A separate loopback listener also isolates storage, deletion jobs and Web Locks.
createServer((req,res)=>serve(req,res)).listen(port,'127.0.0.1',()=>{
  console.log((offline?'Offline Menumoir':'Static Menumoir preview')+' at http://127.0.0.1:'+port+'/')
  if(!rehearsal)return
  const sandbox=createServer((req,res)=>serve(req,res,true))
  sandbox.listen(0,'127.0.0.1',()=>{
    sandboxOrigin='http://127.0.0.1:'+sandbox.address().port
    console.log('Isolated sandbox at '+sandboxOrigin+'/sandbox/ and '+sandboxOrigin+'/sandbox/vip/')
  })
})
