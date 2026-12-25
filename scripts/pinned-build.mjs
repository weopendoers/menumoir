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

// Preserve the journal's privacy generation, paused caches and cross-tab checks.
// This worker has no update protocol, even when offline caching is unavailable.
function pinMaximum(files){
  let privacy=replace(files['maximum-privacy.mjs'],"import {requestChoice} from './updates.mjs'",'')
  privacy=replace(privacy,/export async function manualUpdates\([^)]*\)\{[\s\S]+?\n\}/,
    "export async function manualUpdates(){\n  const mode=document.getElementById('updateMode')\n"+
    "  if(!mode?.disabled||mode.value!=='manual'||mode.options.length!==1)throw Error('Check the personal copy before continuing.')\n}")
  files['maximum-privacy.mjs']=privacy.replace('Reopen online and check App updates.','Check the personal copy.')
  let app=replace(files['app.mjs'],"$('target').querySelector('[value=drive]').disabled=restricted","$('target').disabled=true")
  app=replace(app,",maximumKeys:'keysPaused'",'')
  files['app.mjs']=app.replace('Resume your previous Chat history settings? Eligible saved chats can sync when connected to Drive.',
    'Resume your previous local Chat history settings?')
  let page=replace(files['index.html'],'<div id="installContent">',
    '<div id="installContent"><select hidden disabled id="updateMode" aria-label="Fixed version"><option value="manual" selected>Fixed version</option></select><p role="alert" id="updateResult"></p>')
  page=replace(page,/<p id="maximumScope" class="hint">[\s\S]+?(?=<div id="maximumResumeBox")/,
    '<p id="maximumScope" class="hint">Pause new photo caching and Chat history. Existing files keep their usual retention. This copy always blocks Drive, AI and online updates.</p>')
  files['index.html']=replace(page,/<div><label [^>]*><input [^>]*id="maximumKeys"[^>]*>.*?<\/label><\/div>/,'')
    .replace('Choose what to resume. Each change disconnects active AI keys and clears automatic AI approval.','Choose which local settings to resume.')
}

function customize(files,commit){
  for(const name of ['demo.html','sample.mjs','sample-journal.mjs','sample-chat.mjs','sample-settings.mjs','connect.html','connect.js','update.html','update.js','updates.mjs'])delete files[name]
  files['authorize.mjs']="export function connect(){throw Error('Drive is disabled in this copy.')}\n"
  files['choose-parent.mjs']="export {connect as chooseParent} from './authorize.mjs'\n"
  files['offline-auth.mjs']="export {connect as begin,connect as exchange} from './authorize.mjs'\nexport const returning=()=>undefined,sameTab=()=>false\n"
  files['install.mjs']=replace(read('pinned-install.mjs'),'__PINNED_COMMIT__',commit)
  files['ai-privacy.mjs']=replace(files['ai-privacy.mjs'],'export function readAIPrivacy(',
    'export function readAIPrivacy(storage,slot){return {...savedPrivacy(storage,slot),manual:true,personal:true,background:false,repair:false}}\nfunction savedPrivacy(')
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
  const info='<p>'+scope+'</p>'+source+'<p>Keep an encrypted backup and your Password separately. Clearing site data can erase this journal. Your local software, browser and extensions must be trusted.</p>'
  let page=replace(files['index.html'],policy,documentPolicy)
  // The fixed local host and worker accept exact file paths without queries.
  page=replace(page,'./style.css?build=BUILD_ID','./style.css')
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
  files['index.html']=replace(files['index.html'],/<details id="dataRoutes">\s+<summary>[^<]+<i data-icon="ChevronDown"><\/i><\/summary>/,
    '<details id="dataRoutes"><summary>Where your data goes<i data-icon="ChevronDown"></i></summary><p>'+scope+' Hosted service descriptions below apply to the standard edition.</p>')
  if(files['maximum-privacy.mjs'])pinMaximum(files)
  if(files['portable.mjs']){
    files['index.html']=files['index.html'].replace('Move to another account','Move between local journals')
      .replace('1. Sync and close other devices.','1. Finish edits and close other tabs.')
      .replace('2. Switch Google account or open another journal.','2. Open the destination journal in a separate browser profile.')
      .replace('To go back, switch to the original account or lock and choose the previous saved journal.','To go back, reopen the original profile.')
    files['app.mjs']=replace(files['app.mjs'],/if\(clientId\)transferAction\('portableSwitch'.*\nelse \$\('portableSwitch'\)\.textContent=.*/,
      "$('portableSwitch').textContent='This copy only imports and exports local files.'")
  }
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
