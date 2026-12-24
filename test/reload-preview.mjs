// Use a fresh loopback port for each scenario. No account or journal is needed.
// PORT=48529 node test/reload-preview.mjs                         current -> next
// PORT=48530 node test/reload-preview.mjs --release2 /trusted/dir old -> current -> next
// In the terminal, enter a stage name, offline, online, slow, fast or quit.
// Add --self-test to exercise the handler and generated worker without a listener.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {createServer} from 'node:http'
import {extname,join} from 'node:path'
import {createInterface} from 'node:readline'
import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'
import {bundle} from '../build.mjs'
import {displayVersion} from '../src/versions.mjs'
import {nextVersion} from './next-version.mjs'
import notes from '../src/release-notes.json' with {type:'json'}

const {values:options}=parseArgs({options:{release2:{type:'string'},'self-test':{type:'boolean'}}})
const legacy=options.release2!==undefined
const port=Number(process.env.PORT||(legacy?48530:48529))
assert(Number.isInteger(port)&&port>=1024&&port<=65535,'Choose a port from 1024 through 65535.')
const host='127.0.0.1:'+port
const types={'.txt':'text/plain','.webmanifest':'application/manifest+json','.html':'text/html','.js':'text/javascript',
  '.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}
const policy="default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-src 'none'; form-action 'none'"

async function release2(directory){
  // Verify before importing executable code. This must be a trusted local checkout.
  const cwd=realpathSync(directory)
  const git=(...args)=>execFileSync('git',['--no-optional-locks',...args],{cwd,encoding:'utf8',
    env:{PATH:process.env.PATH,TMPDIR:process.env.TMPDIR,GIT_ALLOW_PROTOCOL:'file',GIT_NO_LAZY_FETCH:'1'}}).trim()
  assert.equal(git('rev-parse','--show-toplevel'),cwd,'Pass the Release 2 repository root.')
  assert.equal(git('rev-parse','HEAD'),'b22a200ee945a0b969975203a10bef491adc045f','Wrong Release 2 commit.')
  assert.equal(git('status','--porcelain','--ignored','--','build.mjs','src','assets'),'','Release 2 inputs must be clean.')
  const old=await import(pathToFileURL(join(cwd,'build.mjs')))
  const files=preview(old.bundle,'Legacy')
  assert.equal(manifest(files).history.at(-1).version,2)
  return files
}

const manifest=files=>JSON.parse(files['release.txt'])
function preview(build,label){
  // Apply rehearsal branding and link restrictions before computing integrity.
  // Both entry routes use the original client modules and service worker logic.
  return build('',files=>{
    files['index.html']=files['index.html'].replace('<title>Menumoir','<title>'+label+' · Test Menumoir')
    for(const name of ['index.html','privacy.html'])
      files[name]=files[name].replace(/ href="https?:[^"]*"/g,'')
    files['style.css']+='\n#sample,a[href^="https:"],a[href^="http:"]{display:none!important}\n'
  })
}
function syntheticNext(){
  const {history}=notes
  history.push({...nextVersion(history.at(-1)),title:'Rehearsal',changes:'Fictional update for reload testing.',
    privacy:'Test data stays in this browser.',cost:'No charge.'})
  try{return preview(bundle,'Next')}finally{history.pop()}
}

const stages=new Map()
if(legacy)stages.set('old',await release2(options.release2))
stages.set('current',preview(bundle,'Current'))
stages.set('next',syntheticNext())
let stage=legacy?'old':'current',offline=false,slow=false
const commands=[...stages.keys(),'offline','online','slow','fast','quit']
function select(command){
  if(stages.has(command)){stage=command;offline=false}
  else if(command==='offline'||command==='online')offline=command==='offline'
  else if(command==='slow'||command==='fast')slow=command==='slow'
  else return false
  return true
}
function serve(req,res){
  const send=(status,body,headers={})=>{
    res.writeHead(status,{'Cache-Control':'no-store','Content-Security-Policy':policy,
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...headers})
    res.end(req.method==='HEAD'?undefined:body)
  }
  if(req.headers.host!==host)return send(403)
  if(!['GET','HEAD'].includes(req.method))return send(405)
  if(offline)return send(503)
  const [route,query]=req.url.split('?')
  const file=route==='/vip/'?'vip/index.html':route==='/'?'index.html':route.slice(1)
  const site=stages.get(stage),type=types[extname(file)]
  if(!type||!Object.hasOwn(site,file)||/^(connect|oauth-return)\./.test(file))return send(404)
  // Delay only integrity downloads, never a navigation or the worker script.
  const deliver=()=>offline?send(503):send(200,site[file],{'Content-Type':type})
  if(slow&&query?.startsWith('asset='))setTimeout(deliver,250)
  else deliver()
}

async function selfTest(){
  const {installation}=await import('./update-worker.mjs')
  function request(url,method='GET',authority=host){
    const response={writeHead(code,headers){this.code=code;this.headers=headers},end(body){this.body=body}}
    serve({url,method,headers:{host:authority}},response)
    return response
  }
  assert.equal(request('/','POST').code,405)
  assert.equal(request('/','GET','example.org').code,403)
  for(const path of ['/connect.html','/oauth/session','/test/reload-preview.mjs','/../build.mjs'])assert.equal(request(path).code,404)
  const app=installation(stages.get(stage))
  await app.cycle()
  let state=await app.send()
  for(const [name,site] of stages){
    assert(select(name))
    const release=manifest(site)
    assert.equal(request('/?mm-reload=fictional').body,site['index.html'])
    assert.equal(request('/vip/?mm-reload=fictional').body,site['vip/index.html'])
    assert.equal(request('/','HEAD').body,undefined)
    assert.match(request('/').headers['Content-Security-Policy'],/connect-src 'self';/)
    assert.equal(site['client.mjs'].trim(),'export const clientId=""')
    for(const [file,{sha256}] of Object.entries(release.resources)){
      const {body}=request('/'+file+'?asset=fixture')
      assert.equal(createHash('sha256').update(body).digest('base64'),sha256,file)
    }
    if(name===stages.keys().next().value){
      assert.equal(state.current.build,release.build)
      continue
    }
    assert.notEqual(state.current.build,release.build)
    app.release(site)
    state=await app.send('check',state)
    assert.equal(state.pending.build,release.build)
    if(legacy&&name==='current'){
      // A new page can momentarily be served by the Release 2 worker.
      await assert.rejects(app.send('reload',state,{progress:true,hash:state.pending.hash}),/Unsupported/)
      assert.deepEqual(await app.send(),state)
    }
    state=await app.send('accept',state,{hash:state.pending.hash})
    app.windows.push('vip/')
    assert((await (await app.serve('')).text()).includes(state.current.build))
    app.windows.length=0
    app.online(false)
    assert((await (await app.serve('vip/')).text()).includes(release.build))
    app.online(true)
    app.boot(site)
    await app.cycle()
    state=await app.send('verify')
    assert.equal(state.current.build,release.build)
    assert(!state.planned)
    assert((await (await app.serve('')).text()).includes(release.build))
    assert.equal((await app.send()).revision,state.revision)
  }
  select('slow')
  const interrupted=new Promise(resolve=>serve({method:'GET',url:'/index.html?asset=test',headers:{host}},
    {writeHead(code){this.code=code},end(){resolve(this.code)}}))
  select('offline')
  assert.equal(await interrupted,503)
  assert.equal(request('/release.txt').code,503)
  select('online')
  assert.equal(request('/release.txt').code,200)
  console.log('PASS: loopback restrictions, both routes, hashes, scheduled switch, window deferral and offline reopen.')
}

for(const [name,site] of stages){
  const {history,build}=manifest(site)
  console.log(name,'· Version',displayVersion(history.at(-1)),'·',build)
}
if(options['self-test'])await selfTest()
else{
  const server=createServer(serve)
  server.listen(port,'127.0.0.1',()=>{
    console.log('Fictional data only. Open http://'+host+'/ or /vip/ · serving',stage)
    console.log('Commands:',commands.join(', '))
  })
  const cli=createInterface({input:process.stdin})
  cli.on('line',line=>{
    const command=line.trim()
    if(command==='quit'){cli.close();server.close();return}
    if(!select(command))console.log('Commands:',commands.join(', '))
    else console.log('Serving',stage,offline?'offline':'online',slow?'slow':'fast')
  })
}
