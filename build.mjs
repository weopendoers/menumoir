import {readFileSync,writeFileSync,mkdirSync,readdirSync,lstatSync,unlinkSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname,posix,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import notes from './src/release-notes.json' with {type:'json'}
const {compatibility,history}=notes

function sourceCommit(){
  const git=(...args)=>execFileSync('git',args,{cwd:new URL('.',import.meta.url),encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
  try{
    if(git('rev-parse','--show-prefix')||git('status','--porcelain','--','assets','build.mjs','src'))return null
    const sha=git('rev-parse','HEAD')
    if(/^[a-f0-9]{40}$/.test(sha))return sha
  }catch{} // Source archives and customized previews have no verified checkout.
  return null
}
const commit=sourceCommit()

// Embed the same revision as release.txt, even for offline and script-free pages.
export function sourceLinks(sha){
  const link=(ref,label)=>'<a href="https://github.com/weopendoers/menumoir/tree/'+ref+
    '" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+label+'</a>'
  const current=typeof sha==='string'&&/^[a-f0-9]{40}$/.test(sha)?
    link(sha,'Current source · '+sha.slice(0,8)):'<span>Current source unavailable</span>'
  return current+link('main','Latest source on GitHub')
}

const file=name=>readFileSync(new URL(name,import.meta.url),'utf8')
export const policy="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' https://www.googleapis.com https://api.openai.com https://generativelanguage.googleapis.com; manifest-src 'self'; worker-src 'self'"
const adjust=s=>s.replaceAll('/icons.svg#','#').replaceAll('/opendoers.svg','./opendoers.svg').replaceAll('/harvest.svg','./harvest.svg')
export function page(name='index.html'){
  const icons=file('assets/icons.svg').replace('<svg ','<svg style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" ')
  return adjust(file('src/'+name).replace('<!--icons-->',()=>icons).replace('SECURITY_POLICY',policy))
}
// Reuse the actual settings controls without loading account or storage code.
function samplePage(index){
  const [settings]=index.match(/<dialog id="options"[\s\S]*?<\/dialog>/)
  const [,install]=index.match(/(<div id="installContent">[\s\S]*?)<\/dialog>/)
  const preview=settings.replace(/<section id="offlineSettings"[^>]*>/,match=>match+install)
    .replaceAll('autocomplete="current-password"','autocomplete="off"')
    .replace(/type="(password|file)"/g,'$& disabled')
  return page('demo.html').replace('<!--sample-settings-->',()=>preview)
}
function addSampleAssets(files){
  const svg=name=>'data:image/svg+xml;base64,'+Buffer.from(files[name]).toString('base64')
  // Older workers intercept every .mjs, .svg and .png request in their scope.
  // Give the hosted sample a separate set of URLs those workers leave alone.
  function copy(path){
    const alias='sample-assets/'+path.replace(/\.mjs$/,'.js')
    if(Object.hasOwn(files,alias))return
    files[alias]=''
    files[alias]=files[path].replace(/(\b(?:from\s+|import\s*(?:\(\s*)?)['"])(\.{1,2}\/[\w./-]+)\.mjs(?=['"])/g,
      (_match,prefix,dependency)=>{
        copy(posix.join(posix.dirname(path),dependency+'.mjs'))
        return prefix+dependency+'.js'
      }).replace(/"\.\/(opendoers\.svg|harvest\.svg)"/g,(_match,name)=>'"'+svg(name)+'"')
  }
  copy('sample.mjs')
  for(const name of Object.keys(files))if(/^sample(?:-[\w-]+)?\.mjs$/.test(name))delete files[name]
  files['sample-assets/style.css']=files['style.css']
  files['demo.html']=files['demo.html'].replace('SAMPLE_FAVICON',svg('brand.svg'))
}
export function bundle(clientId=process.env.GOOGLE_CLIENT_ID||'',customize,{basePath='/'}={}){
  if(basePath!=='/'&&(!customize||!/^\/(?:[\w-]+\/)+$/.test(basePath)))throw Error('Invalid preview base path.')
  if(clientId&&!/^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId))throw Error('Expected a public Google web client ID.')
  const index=page()
  const files={
    'index.html':index,
    'demo.html':samplePage(index),
    'style.css':['web/style','ui','chat','web/food-guide','web/yummary','web/ai-features','web/usage-panel',
      'web/nutrient-progress','web/meal-flow','web/interaction'].map(name=>file('src/'+name+'.css')).join('\n'),
    'client.mjs':'export const clientId='+JSON.stringify(clientId)+'\n'
  }
  for(const key of ['privacy.html','update.html','update.js','connect.html','connect.js','manifest.webmanifest'])files[key]=file('src/'+key)
  for(const dir of ['','web/']){
    for(const f of readdirSync(new URL('src/'+dir,import.meta.url)).filter(f=>f.endsWith('.mjs')).sort())
      files[dir+f]=adjust(file('src/'+dir+f))
  }
  for(const f of ['icon-180.png','icon-192.png','icon-512.png','opendoers.svg','brand.svg','harvest.svg'])
    files[f]=readFileSync(new URL('assets/'+f,import.meta.url))
  files['notices.txt']=[file('assets/lucide-license.txt'),file('assets/DM-Sans-LICENSE.txt'),file('assets/marked-license.txt')].join('\n')
  if(customize)customize(files)
  if(Object.hasOwn(files,'demo.html'))addSampleAssets(files)
  const source=customize?null:commit
  for(const name of ['index.html','demo.html','privacy.html'])
    if(Object.hasOwn(files,name))files[name]=files[name].replaceAll('<!--CURRENT_SOURCE-->',sourceLinks(source))
  files['vip/index.html']=files['index.html'].replace('<head>','<head><base href="'+basePath+'">').replace("base-uri 'none'","base-uri 'self'")
  const worker=file('src/sw.js')
  const hash=createHash('sha256').update(worker).update(source||'').update(JSON.stringify(notes))
  for(const [key,data] of Object.entries(files))hash.update(key).update(data)
  const version=hash.digest('hex').slice(0,20)
  // Give the browser a fresh stylesheet URL on an app switch. The offline
  // worker still verifies style.css by pathname in the selected release.
  for(const path of Object.keys(files).filter(name=>name.endsWith('.html')))files[path]=files[path].replaceAll('BUILD_ID',version)
  // The hosted sample uses the deployed build independently of the offline journal.
  const shell=Object.keys(files).filter(name=>!name.startsWith('sample-assets/')&&
    !['demo.html','notices.txt','connect.html','connect.js'].includes(name))
  const resources=Object.fromEntries(shell.sort().map(name=>[name,{
    bytes:Buffer.byteLength(files[name]),sha256:createHash('sha256').update(files[name]).digest('base64')
  }]))
  files['release.txt']=JSON.stringify({schema:1,build:version,commit:source,compatibility,history,resources})
  files['sw.js']=worker.replace('__BOOTSTRAP__',()=>files['release.txt'])
  if(!customize)files['_routes.json']=JSON.stringify({version:1,include:['/oauth/session','/oauth/recovery','/oauth/member','/oauth/delete','/oauth-return','/api/feedback'],exclude:[]})
  // Only the two entry pages move. Keep authentication and asset requests separate.
  if(!customize)files['_redirects']=['/','/vip/'].map(path=>
    'https://menumoir-pwa-preview.pages.dev'+path+' https://menumoir.weopendoers.org'+path+' 302\n').join('')
  files['_headers']='/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin\n  X-Frame-Options: DENY\n  Cache-Control: no-cache\n  Permissions-Policy: microphone=(), geolocation=()\n'
  files['checksums.txt']=Object.keys(files).sort().filter(path=>!path.startsWith('_')).map(path=>
    createHash('sha256').update(files[path]).digest('hex')+'  '+path+'\n').join('')
  return files
}
// Retire only unchanged outputs from the previous build. Never follow a
// manifest entry outside dist or remove a file the developer has edited.
function retireOutputs(files){
  const stat=path=>lstatSync(path,{throwIfNoEntry:false})
  if(!stat('dist')?.isDirectory()||!stat('dist/checksums.txt')?.isFile())return
  for(const line of readFileSync('dist/checksums.txt','utf8').split('\n')){
    const match=/^([a-f0-9]{64})  ((?:[\w-]+\/)*[\w-]+\.[\w-]+)$/.exec(line)
    if(!match)continue
    const [,digest,name]=match
    if(Object.hasOwn(files,name))continue
    let path='dist'
    const parts=name.split('/')
    const leaf=parts.pop()
    if(!parts.every(dir=>stat(path+='/'+dir)?.isDirectory()))continue
    const target=path+'/'+leaf
    if(stat(target)?.isFile()&&createHash('sha256').update(readFileSync(target)).digest('hex')===digest)
      unlinkSync(target)
  }
}
if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  const files=bundle()
  retireOutputs(files)
  for(const [path,data] of Object.entries(files)){
    const target='dist/'+path
    mkdirSync(dirname(target),{recursive:true})
    writeFileSync(target,data)
  }
}
