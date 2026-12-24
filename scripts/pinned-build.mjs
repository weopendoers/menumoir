import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {bundle,policy} from '../build.mjs'
import {documentPolicy} from './pinned-host.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const hash=(bytes,format='hex')=>createHash('sha256').update(bytes).digest(format)
const title='Menumoir · Personal copy'
const scope='Local only. Manual logging, no Drive, AI, VIP or automatic app updates.'
function replace(text,pattern,value){
  const result=text.replace(pattern,()=>value)
  if(result===text)throw Error('Review the personal build against the changed source: '+pattern)
  return result
}

function customize(files,commit){
  for(const name of ['connect.html','connect.js','oauth-return.html','oauth-return.js','update.html','update.js','updates.mjs'])delete files[name]
  files['authorize.mjs']="export function connect(){throw Error('Drive is disabled in this copy.')}\n"
  files['offline-auth.mjs']="export {connect as begin,connect as exchange} from './authorize.mjs'\nexport const returning=()=>undefined,sameTab=()=>false\n"
  files['install.mjs']=replace(read('pinned-install.mjs'),'__PINNED_COMMIT__',commit)
  files['ai-privacy.mjs']=replace(files['ai-privacy.mjs'],/export function readAIPrivacy\([^)]*\)\{[\s\S]+?\n\}/,
    'export function readAIPrivacy(){return {manual:true,personal:true,background:false,repair:false}}')
  files['app.mjs']=replace(files['app.mjs'],/^\$\('sample'\)\.onclick=.*$/m,"$('sample').hidden=true")
  files['web/food-guide.mjs']=replace(files['web/food-guide.mjs'],/const link=\(url,title\)=>.+/,'const link=(_url,title)=>title')
  files['chat-answer.mjs']=replace(files['chat-answer.mjs'],/function link\(token\)\{[\s\S]+?\n\}/,
    'function link(token){return tokens(token.tokens)}')
  for(const name of ['web/app.mjs','web/nutrient-guide.mjs','index.html']){
    files[name]=files[name].replace(/<a\b[^>]*href="https?:[^>]*>/g,'<a>')
      .replaceAll('<a>\n    <img src="./opendoers.svg"','<a class="credit" aria-label="by OpenDoers">\n    <img src="./opendoers.svg"')
  }
  files['web/app.mjs']=files['web/app.mjs'].replace("document.title='Menumoir · '","document.title='Menumoir · Local · '")
  const source='<p style="overflow-wrap:anywhere">Personal copy of Menumoir by OpenDoers. Source at github.com/weopendoers/menumoir, commit <code>'+commit+'</code>.</p>'
  const info='<p>'+scope+'</p>'+source+'<p>Keep an encrypted backup and your recovery key separately. Clearing site data can erase this journal. Your local software, browser and extensions must be trusted.</p>'
  let page=replace(files['index.html'],policy,documentPolicy)
  page=replace(page,/<meta name="description"[\s\S]+?(?=<meta name="theme-color")/,'<meta name="description" content="'+scope+'">\n')
  page=replace(page,/<div id="installContent">[\s\S]+?<\/dialog>/,
    '<div id="installContent"><p role="status" id="installStatus">Saving app files for offline use…</p>'+info+'</div></dialog>')
  page=replace(page,/<select id="provider">.*?<\/select>/,
    '<select id="provider" disabled><option value="none">Manual only</option></select><p class="hint">'+scope+'</p>')
  files['index.html']=page.replace('<title>Menumoir</title>','<title>'+title+'</title>')
    .replaceAll('<option value="drive">Google Drive</option>','')
    .replace('id="syncKey" value="drive"','id="syncKey" disabled')
    .replace('A lifetime of meals, one day at a time.',scope)
    .replaceAll('<!--CURRENT_SOURCE-->','<span>Personal copy · '+commit.slice(0,12)+'</span>')
    .replaceAll('Privacy history, signatures &amp; limits ↗','About this personal copy ↗')
    .replaceAll('Install Menumoir','Personal copy &amp; offline')
    .replace('App updates &amp; offline','Personal copy &amp; offline')
    .replace('<a>Meet Menumoir</a>','')
    .replace('<h3>Privacy Center</h3>','<h3>Privacy Center</h3><p>'+scope+' Hosted service descriptions below apply to the standard edition.</p>')
  if(/<option value="(?:drive|openai|gemini)"|href="(?:https?:|\/\/)/i.test(files['index.html']))throw Error('Unexpected online option.')
  files['style.css']+='\n#sample,#keyBox,#checkBox,#memberChoice,[aria-controls="processingSettings"],[aria-controls="repairSettings"],[aria-controls="featureSettings"],[aria-controls="guidanceSettings"]{display:none!important}\n'
  files['manifest.webmanifest']=JSON.stringify({...JSON.parse(files['manifest.webmanifest']),name:title,short_name:'Menumoir local',description:scope})
  files['license.txt']=read('../LICENSE')
  files['privacy.html']='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+title+'</title><main style="font:1.1rem/1.55 system-ui;max-width:36em;margin:2em auto;padding:1em"><h1>'+title+'</h1>'+info+
    '<p>Downloads leave the browser. Readable exports are unencrypted. This app cannot remove copies you already shared or stored elsewhere.</p>'+
    '<p><a href="./license.txt">License</a> · <a href="./notices.txt">Third-party notices</a> · <a href="./">Journal</a></p></main></html>'
}

export function personalFile(commit){
  if(!/^[a-f0-9]{40}$/.test(commit))throw Error('Expected the full reviewed commit.')
  const files=bundle('',assets=>customize(assets,commit))
  // The upstream manifest and updater describe a different release. Build a
  // closed inventory for the personal worker after all substitutions.
  for(const name of ['_headers','release.txt','sw.js','vip/index.html','checksums.txt'])delete files[name]
  for(const name of ['index.html','privacy.html']){
    if(/CURRENT_SOURCE|(?:href|src)="(?:https?:|\/\/)/i.test(files[name]))throw Error('Unexpected external link after packaging.')
  }
  const worker='fixed-'+commit+'.js'
  files['open-'+commit+'.html']=files['index.html']
  files['install.mjs']=replace(files['install.mjs'],'__PINNED_COUNT__',String(Object.keys(files).length))
  const resources=Object.fromEntries(Object.entries(files).map(([name,data])=>[name,'sha256-'+hash(data,'base64')]))
  files[worker]=read('pinned-worker.js').replace('__PINNED_RESOURCES__',JSON.stringify(resources)).replace('__PINNED_COMMIT__',JSON.stringify(commit))
  const port=20000+parseInt(commit.slice(0,8),16)%24000
  const encoded=Object.fromEntries(Object.entries(files).map(([name,data])=>[name,Buffer.from(data).toString('base64')]))
  const payload=JSON.stringify({commit,port,worker,files:encoded})
  const bytes=Buffer.from('// Personal copy of Menumoir by OpenDoers · https://github.com/weopendoers/menumoir/tree/'+commit+'\n'+
    read('pinned-host.mjs')+'\nif(import.meta.main)startPinned('+JSON.stringify(payload)+',"'+hash(payload)+'")\n')
  return {bytes,payload,digest:hash(payload)}
}
