// Loopback-only release rehearsal. Switch versions in this terminal with 1, 2,
// 3 or offline. No account configuration, real data, or external requests.
import {createServer} from 'node:http'
import {extname} from 'node:path'
import {bundle} from '../build.mjs'
import {nextVersion} from './next-version.mjs'
import notes from '../src/release-notes.json' with {type:'json'}
const {history}=notes
const port=Number(process.env.PORT||48519)
const host='127.0.0.1:'+port
const types={'.txt':'text/plain','.webmanifest':'application/manifest+json','.html':'text/html','.js':'text/javascript',
  '.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}
function build(n){
  const start=history.length
  for(let i=2;i<=n;i++)history.push({...nextVersion(history.at(-1)),title:'Rehearsal '+i,
    changes:'Fictional change '+i+'.',privacy:'Local test only.',cost:'No charge.'})
  const output=bundle('',files=>{
    files['index.html']=files['index.html'].replace(/connect-src [^;]+;/,"connect-src 'self';").replace('<title>Menumoir','<title>Test '+n+' · Menumoir')
  })
  history.length=start
  return output
}
const builds=[null,build(1),build(2),build(3)]
let site=builds[1]
process.stdin.on('data',chunk=>{
  const key=String(chunk).trim()
  if(['1','2','3','offline'].includes(key))site=builds[key]
  console.log('Serving',site?builds.indexOf(site):'offline')
})
createServer((req,res)=>{
  if(req.headers.host!==host)return res.writeHead(403).end()
  if(!site)return res.writeHead(503).end()
  const route=req.url.split('?')[0].slice(1)
  const file=route==='vip/'?'vip/index.html':route||'index.html'
  if(!Object.hasOwn(site,file)||!types[extname(file)])return res.writeHead(404).end()
  res.writeHead(200,{'Content-Type':types[extname(file)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  res.end(site[file])
}).listen(port,'127.0.0.1',()=>console.log('Synthetic releases at http://'+host+'/'))
