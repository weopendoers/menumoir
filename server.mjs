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
const preview={...files}
if(rehearsal){
  preview['openai.mjs']=files['openai.mjs'].replace('request=fetch',`request=async(url,options)=>{
    if(options.headers.Authorization!=='Bearer sk-'+'x'.repeat(32))throw Error('Use only a placeholder.')
    const body=JSON.parse(options.body)
    if(body.text.format.name!=='daily_targets')throw Error('This preview only mocks targets.')
    const result={note:'Synthetic review only.',targets:[{key:'fiber',value:28,reason:'Test fiber.'},{key:'protein',value:50,reason:'Test protein.'}]}
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]})
  }`)

  const folder=files['drive-folder.mjs'].replaceAll('Menumoir PWA','Menumoir PWA QA')
  if(folder===files['drive-folder.mjs'])throw Error('QA isolation failed.')
  preview['drive-folder.mjs']=qa['drive-folder.mjs']=folder
  Object.assign(preview,bundle(undefined,output=>{
    output['index.html']=output['index.html'].replace('<body>', '<body><b>Simulated API · Test data only</b>')
    for(const path of ['drive-folder.mjs','openai.mjs'])output[path]=preview[path]
  }))
  qa['recovery-drive.mjs']=files['drive.mjs'].replace("'./drive-folder.mjs'","'./recovery-drive-folder.mjs'")
  qa['recovery-drive-folder.mjs']=folder.replaceAll('Menumoir PWA QA','Menumoir PWA QA recovery')
  qa['index.html']=readFileSync(new URL('test/live.html',import.meta.url))
  qa['live.mjs']=readFileSync(new URL('test/live.mjs',import.meta.url))
}
createServer((req,res)=>{
  if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host))return res.writeHead(403).end()
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end()
  const testing=rehearsal&&req.url.startsWith('/qa/')
  const simulate=rehearsal&&req.url.startsWith('/sandbox/')
  const output=testing?qa:simulate?preview:files
  const route=req.url.split('?')[0].slice(testing?4:simulate?9:1)
  const path=route==='vip/'?'vip/index.html':route==='demo'?'demo.html':route||'index.html'
  if(!Object.hasOwn(output,path)||!types[extname(path)])return res.writeHead(404).end()
  // Keep bundle bytes reproducible. The additional policy also travels
  // with responses stored in the offline cache on this dedicated origin.
  if(offline)res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'none'; form-action 'none'")
  res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-cache','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'})
  res.end(output[path])
}).listen(port,'127.0.0.1',()=>console.log((offline?'Offline Menumoir':'Static Menumoir preview')+' at http://127.0.0.1:'+port+'/'))
