// Run with Node 24.13+ from the PWA checkout: node test/local-first-preview.mjs
// Use a fresh PORT for a separate desktop or mobile rehearsal. Open /fixture
// to install the fictional returning Drive journal, then unlock using Password.
// Add chats from another device on /fixture to rehearse a first chat sync that
// exceeds the conversation limit. The other buttons on /fixture replace the
// journal here and in the fictional Drive with one that needs a second device or
// a newer version. Close other tabs of the same port first.
// Some browser panes cancel every native yes/no box. The page answers them with
// Cancel, or with OK when chosen on /fixture, and shows each question.
// Google sign-in, folder choice and My Drive are practice pages under /fixture.
// /fixture also has buttons for Drive accidents, Google trouble and a second
// device, and shows the state of both fictional Drives. See practice-google.mjs.
// Reset on /fixture clears this browser, chats and everything fictional.
// Terminal commands: pause, resume, status. GET /fixture/status shows counters.
// Run with --self-test for an in-process check without opening a listener.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {createServer} from 'node:http'
import {extname} from 'node:path'
import {createInterface} from 'node:readline'
import {Readable} from 'node:stream'
import {bundle} from '../build.mjs'
import {keepGrant,takeGrant} from '../src/accounts.mjs'
import {defaultModel,endpoint} from '../src/api.mjs'
import {noContext} from '../src/chat-context.mjs'
import {chatPurpose,mergeChats} from '../src/chat-merge.mjs'
import {confirmFolder,folderRequest} from '../src/choose-parent.mjs'
import {change,choices,importMaterial,material,openJournalFile,seal} from '../src/core.mjs'
import {drive} from '../src/drive.mjs'
import {savedMeals,view} from '../src/journal.mjs'
import {openAI} from '../src/openai.mjs'
import {protectDevice,registerDevice} from '../src/passkey.mjs'
import {today,zone} from '../src/web/ui.mjs'
import {situations} from './conflict-fixture.mjs'
import {publisher} from './drive-fixture.mjs'
import {authenticator} from './passkey-fixture.mjs'
import {folderType,practiceGoogle,site} from './practice-google.mjs'

const port=Number(process.env.PORT||47967)
assert(Number.isInteger(port)&&port>=1024&&port<=65535,'Choose a port from 1024 through 65535.')
const host='127.0.0.1:'+port,origin='http://'+host
const password='Fictional local-first journal'
const personalKey='sk-fictional-local-first-preview-only'
const driveToken='fictional-drive-access',driveRefresh='fictional-drive-refresh'
const clientId='123-practice.apps.googleusercontent.com'
const google=practiceGoogle({clientId,slowness:process.argv.includes('--self-test')?20:6000})
const first=google.find('first'),driveFiles=first.files
const ticket=await google.ticket(first,driveRefresh)
const namespace='Menumoir PWA v1.enc',keyFile='Menumoir PWA keys v1.enc'
const types={'.txt':'text/plain','.webmanifest':'application/manifest+json','.html':'text/html',
  '.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}
const digest=value=>createHash('sha256').update(value).digest('hex')
const account=digest('Menumoir Drive '+first.permissionId)
const root='menumoir-pwa-v1:/',slot=root+':account:'+account
const writer='fictional-local-writer'
const value=await material(password),keys=await importMaterial(value)
const fixtureMeal=change([],'56f16087-a616-44c2-b2eb-756759a911ed',{
  name:'Fixture oats',notes:'Fictional breakfast',source:'manual',
  local:today()+'T08:00',zone:zone(),amounts:{kcal:185,protein:6}
})
const blob=await seal([fixtureMeal],keys)
const cases=situations(fixtureMeal,zone())
const clientStorage=new Map([
  [root+':active',slot],
  [slot,JSON.stringify({mode:'drive',blob,account,anchor:'fixture-journal',writer})],
  [slot+':recovery-offer','seen']
])
await keepGrant({setItem:(key,data)=>clientStorage.set(key,data)},slot,keys,{
  token:driveToken,ticket,until:Date.now()+3600000,visibleDrive:true,label:first.email
})
const fakeDevice=authenticator()
const device=await protectDevice(slot,await registerDevice(fakeDevice),value,fakeDevice)

const answerKey='fixture-answer',offlineKey='fixture-offline'
// Runs in the page before the app. A popover stays above open dialogs.
function answerBoxes(answerKey){
  let timer
  const answer=(question,ok,cancelled,shown)=>{
    const yes=localStorage.getItem(answerKey)==='ok'
    const note=document.querySelector('#fixtureAnswer')||document.createElement('p')
    note.id='fixtureAnswer'
    note.popover='manual'
    note.textContent='Test page answered '+(shown||(yes?'OK':'Cancel'))+' to: '+question
    Object.assign(note.style,{position:'fixed',inset:'0 0 auto',width:'100%',boxSizing:'border-box',margin:'0',padding:'8px',
      border:'0',background:'#222',color:'#fff',font:'14px/1.4 system-ui',pointerEvents:'none'})
    if(!note.isConnected)document.body.append(note)
    if(note.matches(':popover-open'))note.hidePopover()
    note.showPopover()
    clearTimeout(timer)
    timer=setTimeout(()=>note.hidePopover(),12000)
    return yes?ok:cancelled
  }
  window.confirm=question=>answer(question,true,false)
  window.prompt=(question,value='')=>answer(question,value+' (renamed)',null)
  window.alert=text=>{answer(text,undefined,undefined,'OK')}
}
// Runs in the page before the app. The server refuses the requests as well.
function noInternet(offlineKey){
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>localStorage.getItem(offlineKey)!=='yes'})
  window.addEventListener('storage',event=>{
    if(event.key===offlineKey||event.key===null)window.dispatchEvent(new Event(navigator.onLine?'online':'offline'))
  })
}
// Some browser panes open every new tab in place of the app, which ends a folder
// choice. Show practice pages in a layer over the app. The layer belongs to the
// open dialog, because everything outside a modal dialog ignores clicks.
function newTabs(origin){
  const show=url=>{
    document.querySelector('#practiceTab')?.remove()
    const layer=document.createElement('div'),bar=document.createElement('p'),close=document.createElement('button'),frame=document.createElement('iframe')
    layer.id='practiceTab'
    layer.popover='manual'
    // Drop every style of the app first.
    layer.style='all:initial;display:block;position:fixed;inset:0;width:100%;height:100%;background:#fff'
    bar.style='all:initial;display:block;box-sizing:border-box;height:60px;padding:8px;background:#222;color:#fff;font:14px/1.4 system-ui'
    close.style='all:initial;padding:8px 12px;margin-left:8px;background:#fff;color:#000;font:14px/1.4 system-ui;cursor:pointer'
    frame.style='all:initial;display:block;width:100%;height:calc(100% - 60px)'
    bar.textContent='Practice: this opened as a new tab. '
    close.type='button'
    close.textContent='Close this tab'
    close.onclick=()=>layer.remove()
    frame.title='New practice tab'
    frame.src=url
    // The return page closes its own tab.
    frame.onload=()=>{if(frame.contentWindow?.location.pathname==='/oauth-return')layer.remove()}
    bar.append(close)
    layer.append(bar,frame)
    ;([...document.querySelectorAll('dialog[open]')].at(-1)||document.body).append(layer)
    layer.showPopover()
  }
  window.open=url=>{show(url);return null}
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[target=_blank]')
    if(!link?.href.startsWith(origin+'/fixture/'))return
    event.preventDefault()
    show(link.href)
  },true)
}
// Fail loudly when the app no longer contains an address this page must replace.
function swap(output,name,...pairs){
  for(const [from,to] of pairs){
    assert(output[name].includes(from),name+' no longer contains '+from)
    output[name]=output[name].replaceAll(from,to)
  }
}
const googleSignIn='https://accounts.google.com/o/oauth2/v2/auth?',practiceSignIn=origin+'/fixture/google?'
const files=bundle(clientId,output=>{
  output['index.html']=output['index.html']
    .replace('<body>','<body><strong>Local-first rehearsal · Fictional data only</strong>')
    .replace(/connect-src [^;]+;/,"connect-src 'self'; frame-src 'self';")
  output['api.mjs']=output['api.mjs'].replace(endpoint,origin+'/mock-ai')
  swap(output,'drive.mjs',['https://www.googleapis.com',origin])
  swap(output,'offline-auth.mjs',[site,origin],[googleSignIn,practiceSignIn])
  swap(output,'choose-parent.mjs',[site,origin],[googleSignIn,practiceSignIn],
    ['https://www.googleapis.com/drive/',origin+'/drive/'],['https://drive.google.com/drive/my-drive',origin+'/fixture/my-drive'])
  swap(output,'drive-folder.mjs',['https://drive.google.com/drive/folders/',origin+'/fixture/my-drive?folder='])
  // Force the Password fallback without asking for a system passkey prompt.
  output['app.mjs']='('+answerBoxes+')('+JSON.stringify(answerKey)+");\n("+noInternet+')('+JSON.stringify(offlineKey)+');\n('+newTabs+')('+JSON.stringify(origin)+");\nif(navigator.credentials)Object.defineProperty(navigator.credentials,'get',{value:async()=>null});\n"+output['app.mjs']
})
const setupScript=`
  import {deviceKey} from '/device.mjs'
  import {importMaterial} from '/core.mjs'
  import {photoCache} from '/photo-cache.mjs'
  import {change} from '/core.mjs'
  import {saveLocal} from '/local-journal.mjs'
  const slot=${JSON.stringify(slot)},entries=${JSON.stringify([...clientStorage])},marker='fixture-situation'
  const answerKey=${JSON.stringify(answerKey)},offlineKey=${JSON.stringify(offlineKey)}
  const status=document.querySelector('p[role=status]')
  document.querySelector('#other').onclick=async()=>{
    const {ok}=await fetch('/fixture/other-device',{method:'POST'})
    status.textContent=ok?'Another device now has five saved chats in the fictional Drive.':'Could not add the fictional chats. The first account has no Menumoir folder.'
    await showState()
  }
  // Practice settings of this page survive everything except Reset.
  function clearBrowser(){
    const kept=[answerKey,offlineKey].map(key=>[key,localStorage.getItem(key)]).filter(([,value])=>value)
    localStorage.clear()
    for(const [key,value] of kept)localStorage.setItem(key,value)
  }
  async function eraseDatabases(){
    for(const {name} of await indexedDB.databases())await new Promise((resolve,reject)=>{
      const request=indexedDB.deleteDatabase(name)
      request.onsuccess=resolve
      request.onerror=request.onblocked=reject
    })
  }
  const accountChoice=document.querySelector('#account'),password=document.querySelector('#journalPassword')
  let shown=''
  async function showState(){
    const text=await (await fetch('/fixture/state')).text()
    if(text===shown)return
    shown=text
    const state=JSON.parse(text)
    const lines=(tag,items)=>items.map(item=>{
      const el=document.createElement(tag)
      el.textContent=item
      return el
    })
    document.querySelector('#now').replaceChildren(...lines('li',state.google))
    document.querySelector('#drives').replaceChildren(...state.accounts.flatMap(({email,lines:rows})=>{
      const list=document.createElement('ul')
      list.append(...lines('li',rows))
      return [...lines('h3',[email]),list]
    }))
    for(const input of document.querySelectorAll('[data-trouble]'))
      input.checked=input.dataset.trouble==='removed'?state.accounts.find(({id})=>id===accountChoice.value).removed:state.trouble[input.dataset.trouble]
    if(state.trouble.offline)localStorage.setItem(offlineKey,'yes')
    else localStorage.removeItem(offlineKey)
  }
  async function event(name,on){
    status.textContent='Working…'
    try{
      const response=await fetch('/fixture/event',{method:'POST',body:JSON.stringify({name,on,account:accountChoice.value,password:password.value})})
      if(!response.ok)throw Error()
      status.textContent=(await response.json()).text
    }catch{status.textContent='That did not work. Reset everything and try again.'}
    shown=''
    await showState()
  }
  for(const button of document.querySelectorAll('[data-event]'))button.onclick=()=>event(button.dataset.event)
  for(const input of document.querySelectorAll('[data-trouble]'))input.onchange=()=>event(input.dataset.trouble,input.checked)
  accountChoice.onchange=()=>{shown='';void showState()}
  document.querySelector('#continue').onclick=()=>location.assign(document.querySelector('select').value)
  document.querySelector('#newDevice').onclick=async()=>{
    status.textContent='Erasing this browser…'
    try{
      await eraseDatabases()
      clearBrowser()
      sessionStorage.clear()
      status.textContent='This browser is now a new device. The fictional Drives are unchanged. Choose Open Menumoir as it is now.'
    }catch{status.textContent='Could not erase this browser. Close other tabs of this port and try again.'}
  }
  void showState()
  setInterval(()=>{if(!document.hidden)void showState().catch(()=>{})},2000)
  const answers=document.querySelectorAll('[name=answer]')
  const showAnswer=()=>{for(const input of answers)input.checked=input.value===(localStorage.getItem(answerKey)||'cancel')}
  for(const input of answers)input.onchange=()=>localStorage.setItem(answerKey,input.value)
  showAnswer()
  document.querySelector('#reset').onclick=async()=>{
    status.textContent='Resetting…'
    try{
      if(!(await fetch('/fixture/reset',{method:'POST'})).ok)throw Error()
      await eraseDatabases()
      localStorage.clear()
      sessionStorage.clear()
      showAnswer()
      password.value=password.defaultValue
      shown=''
      await showState()
      status.textContent='Everything is reset: journal, chats, chat limit, photos, keys, counters, both fictional Drives and Google. Boxes are answered with Cancel.'
    }catch{status.textContent='Could not reset. Close other tabs of this port and try again.'}
  }
  function picture(size){
    const canvas=document.createElement('canvas'),draw=canvas.getContext('2d')
    canvas.width=canvas.height=size
    const circle=(color,x,y,radius)=>{
      draw.fillStyle=color
      draw.beginPath()
      draw.arc(x*size,y*size,radius*size,0,7)
      draw.fill()
    }
    draw.fillStyle='#d9c7a5'
    draw.fillRect(0,0,size,size)
    circle('#fff',.5,.5,.4)
    circle('#e8d3a0',.5,.5,.32)
    for(const [x,y] of [[.4,.4],[.58,.42],[.5,.6]])circle('#4b5a9b',x,y,.05)
    return new Promise(resolve=>canvas.toBlob(blob=>resolve(new File([blob],'photo.jpg',{type:'image/jpeg'})),'image/jpeg'))
  }
  async function install(name){
    const response=await fetch('/fixture/situation?name='+name,{method:'POST'})
    if(!response.ok)throw Error()
    const {pointer,photo}=await response.json()
    const saved=await deviceKey(slot,'get')
    await deviceKey(slot,'protect',${JSON.stringify(device)},saved?.revision)
    clearBrowser()
    for(const [key,value] of entries)localStorage.setItem(key,key===slot?pointer:value)
    localStorage.setItem(marker,name)
    const cache=photoCache(slot,await importMaterial(${JSON.stringify(value)}))
    await cache.clear()
    if(photo&&!await cache.put('meal',photo,photo,[await picture(640)],[await picture(160)]))throw Error()
  }
  // A browser-only journal kept in encrypted blocks, to forget its Password.
  document.querySelector('#large').onclick=async()=>{
    status.textContent='Preparing 5,000 fictional meals…'
    try{
      const root=${JSON.stringify(root)}
      const events=Array.from({length:5000},(_,i)=>change([],crypto.randomUUID(),{name:'Fictional meal '+(i+1),
        notes:'Fictional note. '.repeat(30),source:'manual',zone:'UTC',amounts:{kcal:185,protein:6},
        local:new Date(Date.now()-i*8*3600000).toISOString().slice(0,16)}))
      clearBrowser()
      await saveLocal({slot:root,snapshot:'',storage:localStorage,events,keys:await importMaterial(${JSON.stringify(value)}),metadata:{mode:'local',writer:'fictional-large-writer'}})
      localStorage.setItem(root+':recovery-offer','seen')
      location.assign(document.querySelector('select').value)
    }catch{status.textContent='Could not prepare the large journal. Reset everything and try again.'}
  }
  for(const button of document.querySelectorAll('[data-situation]'))button.onclick=async()=>{
    const name=button.dataset.situation
    try{
      // Return to the plain journal as it was left. Always prepare the others again.
      if(name!=='plain'||!localStorage.getItem(slot)||localStorage.getItem(marker)!==name)await install(name)
      location.assign(document.querySelector('select').value)
    }catch{status.textContent='Could not prepare the fictional journal. Close other tabs of this port or use a fresh one.'}
  }`
const accidentButtons={
  'trash-menumoir':'Menumoir folder is moved to Trash',
  'delete-menumoir':'Menumoir folder is deleted for good',
  'delete-journal':'Only the first journal file is deleted for good',
  'delete-opendoers':'OpenDoers folder is deleted for good',
  'trash-journal':'Only the journal file is moved to Trash',
  'trash-opendoers':'OpenDoers folder is moved to Trash',
  restore:'Everything is put back from Trash'
}
const troubleSwitches={full:'Google Drive is full',cut:'Every upload to Google Drive breaks off',silent:'Google does not answer',slow:'Google answers very slowly',
  offline:'This browser has no internet',removed:'Menumoir’s access is removed in the chosen Google account'}
const deviceButtons={'other-lunch':'Another device added a lunch','other-delete':'Another device deleted a meal',
  'other-return':'Another device with its own copy adds a lunch offline, then connects and agrees to repair Drive'}
// What the other device keeps in its own browser, per account.
const otherCopies=new Map()
const eventButtons=list=>Object.entries(list).map(([name,label])=>`<p><button type="button" data-event="${name}">${label}</button></p>`).join('\n')
const setupPage=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Menumoir local-first rehearsal</title><style>[role=status]{position:sticky;bottom:0;margin:0;padding:8px;background:#222;color:#fff}[role=status]:empty{display:none}</style><h1>Menumoir local-first rehearsal</h1>
<p>Fictional data only. Choose Use Password when the fixture asks to unlock.</p>
<p>Password: <code>${password}</code></p>
<p>OpenAI test key: <code>${personalKey}</code></p>
<label>App entry <select><option value="/">Standard</option><option value="/vip/">VIP entry</option></select></label>
<p><button type="button" id="continue">Open Menumoir as it is now</button></p>
<h2>Prepared journals</h2>
<p>These replace the journal in this browser and in the first account’s Drive. “Open fictional journal” does so only when this browser no longer has it.</p>
<p><button type="button" data-situation="plain">Open fictional journal</button></p>
${Object.entries(cases).map(([name,{label}])=>`<p><button type="button" data-situation="${name}">${label}</button></p>`).join('\n')}
<p><button type="button" id="large">Large browser-only journal, locked</button></p>
<h2>What happens around Menumoir</h2>
<p>Only “This browser becomes a new device” changes what this browser has saved.</p>
<p><label>Google account these events happen to <select id="account">${google.accounts.map(({id,email})=>`<option value="${id}">${email}</option>`).join('')}</select></label></p>
<fieldset><legend>In Google Drive</legend>
${eventButtons(accidentButtons)}
<p><a href="/fixture/my-drive">Look at the practice My Drive</a></p></fieldset>
<fieldset><legend>Trouble that stays until you switch it off</legend>
${Object.entries(troubleSwitches).map(([name,label])=>`<p><label><input type="checkbox" data-trouble="${name}"> ${label}</label></p>`).join('\n')}</fieldset>
<fieldset><legend>A second device</legend>
<p><button type="button" id="newDevice">This browser becomes a new device</button></p>
${eventButtons(deviceButtons)}
<p><label>Journal Password on the other device <input id="journalPassword" value="${password}" autocomplete="off"></label><br>Change it only if you set another Password for that journal.</p></fieldset>
<h2>Google and Drive right now</h2>
<ul id="now"></ul><div id="drives"></div>
<h2>This page</h2>
<fieldset><legend>Answer native yes/no boxes with</legend>
<label><input type="radio" name="answer" value="cancel" checked> Cancel</label>
<label><input type="radio" name="answer" value="ok"> OK</label>
<p>Your choice applies at once in every tab. The question appears at the top of the app when it is answered.</p></fieldset>
<p><button type="button" id="reset">Reset everything, including chats and the chat limit</button></p>
<button type="button" id="other">Add 5 chats from another device</button>
<p><a href="/fixture/status" target="_blank" rel="noopener">Request counters</a></p>
<p role="status"></p>
<script type="module" src="/fixture/setup.js"></script></html>`

const escape=text=>text.replace(/[&<>"]/g,char=>'&#'+char.charCodeAt(0)+';')
const practicePage=(title,body)=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Practice</title><style>body{font:17px/1.5 system-ui;max-width:32rem;margin:2rem auto;padding:0 1rem}a,button{display:inline-block;min-height:44px;line-height:44px;font:inherit}</style>
<p><strong>Practice page. This is not Google.</strong> Everything here is fictional. No password is needed.</p>
<h1>${title}</h1>${body}</html>`
// A page of Google itself cannot load while Google or the internet is away.
function pageTrouble(){
  const {trouble}=google.state()
  const reason=trouble.offline?'This browser has no internet.':trouble.silent?'Google does not answer.':''
  return reason&&practicePage('This page cannot open',`<p>${reason} A browser would show its own error here. Go back, or close this tab if it is new.</p>`)
}
function signInPage(query){
  const picker=query.get('trigger_onepick')==='true',state=query.get('state')||''
  if(query.get('client_id')!==clientId||query.get('redirect_uri')!==origin+'/oauth-return'||
    !(picker?/^mm-folder-[a-f0-9]{64}$/:/^mm3[rv][a-f0-9]{64}$/).test(state))return
  const next=extra=>escape('?'+new URLSearchParams({...Object.fromEntries(query),...extra}))
  const cancel=`<p><a href="${escape('/oauth-return?'+new URLSearchParams({error:'access_denied',state}))}">Cancel</a></p>`
  const chosen=picker&&google.find(query.get('account'))
  if(chosen)return practicePage('Choose a folder',`<p>My Drive of ${escape(chosen.email)}</p>`+google.folders(chosen).map(folder=>
    `<p><a href="/fixture/google/allow${next({account:chosen.id,folder:folder.id})}">${escape(folder.name)}</a></p>`).join('')+cancel)
  return practicePage('Choose a Google account',`<p>Menumoir asks ${picker?'to use one folder that you choose':
    query.get('scope').includes('drive.file')?'for its own files and private app data in your Google Drive':'for its private app data'}.</p>`+
    google.accounts.map(({id,email})=>`<p><a href="/fixture/google${picker?'':'/allow'}${next({account:id})}">${escape(email)}</a></p>`).join('')+cancel)
}
function myDrivePage(query){
  const account=google.find(query.get('account'))||google.accounts.find(({files})=>files.has(query.get('folder')))
  if(!account)return practicePage('My Drive','<p>Which fictional account?</p>'+
    google.accounts.map(({id,email})=>`<p><a href="?account=${id}">${escape(email)}</a></p>`).join(''))
  const rows=google.rows(account),known=new Set(rows.map(({id})=>id))
  const tree=(parent,bin)=>{
    const items=rows.filter(file=>file.trashed===bin&&(parent?file.parents[0]===parent:!known.has(file.parents[0])||bin&&!rows.find(({id})=>id===file.parents[0]).trashed))
    return items.length?'<ul>'+items.map(file=>`<li>${escape(file.name)}${tree(file.id,bin)}</li>`).join('')+'</ul>':parent?'':'<p>Empty</p>'
  }
  return practicePage('My Drive',`<p>${escape(account.email)}</p>${tree('',false)}
<form method="post" action="/fixture/my-drive?account=${account.id}"><button>Create a folder named OpenDoers</button></form>
<h2>Trash</h2>${tree('',true)}<p><a href="/fixture/my-drive">Other account</a></p>`)
}
function seed(id,name,role,parent,mimeType,contents='',properties={}){
  driveFiles.set(id,{id,name,version:'1',ownedByMe:true,shared:false,mimeType,parents:[parent],contents,
    appProperties:{menumoir:namespace,role,...properties}})
}
const sealed={plain:{local:blob,drive:blob}}
for(const [name,{local,drive:remote,photo}] of Object.entries(cases))
  sealed[name]={local:await seal(local,keys),drive:await seal(remote,keys),photo}
async function prepare(name){
  const {local,drive:contents,photo}=sealed[name]
  google.emptyDrive(first)
  driveFiles.set('publisher',publisher())
  seed('fixture-folder','Menumoir','root','publisher',folderType,'',{publisher:'publisher'})
  seed('fixture-backups','Backups','backups','fixture-folder',folderType)
  seed('fixture-guide','README.txt','guide','fixture-folder','text/plain')
  seed('fixture-journal','Journal.enc','journal','fixture-folder','application/json',contents,{writer})
  // The hidden note every finished sync leaves, so a lost file is noticed.
  seed('fixture-link',namespace+' links','reference','appDataFolder','application/json','',{journal:'fixture-journal'})
  // The prepared browser is already connected to the first account.
  google.issue(first,{refresh:driveRefresh,access:driveToken})
  await google.forgetServices(first)
  return {pointer:JSON.stringify({...JSON.parse(clientStorage.get(slot)),blob:local}),photo}
}
await prepare('plain')
async function addOtherDevice(){
  const folder=google.root(first)
  if(!folder)return false
  const at=Date.now()-86400000
  const chats=['Breakfast ideas','Reading a label','More fiber','Lunch near work','Evening snacks'].map((title,i)=>({
    id:crypto.randomUUID(),at:at-i,title:title+' (other device)',choice:noContext(),turns:[{
      id:crypto.randomUUID(),at:at-i,text:title+' (other device)',answer:'Fictional earlier reply.'}]}))
  const contents=await seal(mergeChats({limit:5,chats}),keys,chatPurpose)
  seed('fixture-other-chats','Chats-other.enc','chat',folder.id,'application/json',contents,{writer:'fictional-other-device'})
  return true
}
// The other device runs the app's own Drive client, so the merge is real.
async function onOtherDevice(name,account,pass){
  const connection=google.otherDevice(account)
  if(!connection)return 'Nothing changed. The other device lost its access too.'
  const cloud=drive(connection.fetch)
  cloud.authorize(connection.access,3600)
  if(name==='other-return')return otherReturns(cloud,account)
  try{
    if(!(await cloud.account()).count)return 'Nothing changed. This Google account has no journal yet.'
    const {events,keys}=await cloud.inspect(pass),shown=view(events).entries
    let edit,text
    if(name==='other-lunch'){
      const lunch=shown.filter(({name})=>/^Lunch from another device/.test(name)).length+1
      const title='Lunch from another device '+lunch
      edit=change(events,crypto.randomUUID(),{name:title,notes:'Fictional lunch',source:'manual',
        local:today()+'T12:'+String(lunch%60).padStart(2,'0'),zone:zone(),amounts:{kcal:420,protein:18}})
      text='The other device added “'+title+'”, 420 kcal, today.'
    }else{
      const meal=shown.toSorted((a,b)=>a.local<b.local?1:-1)[0]
      if(!meal)return 'Nothing changed. This journal has no meals.'
      edit=change(events,meal.id,null)
      text='The other device deleted “'+meal.name+'” of '+meal.local.replace('T',', ')+'.'
    }
    const saved=await cloud.sync({events:[...events,edit],keys,pass,writer:'fictional-other-device',check:()=>{},interactive:false})
    otherCopies.set(account.id,{events:saved.events,keys,anchor:saved.anchor})
    return text
  }catch(error){return 'The other device could not do that. It says: '+error.message}
}
async function otherReturns(cloud,account){
  const copy=otherCopies.get(account.id)
  if(!copy)return 'Nothing changed. The other device has no copy yet. Let it add a lunch first.'
  const title='Offline lunch from another device '+(copy.events.length+1)
  copy.events=[...copy.events,change(copy.events,crypto.randomUUID(),{name:title,notes:'Fictional lunch',source:'manual',
    local:today()+'T13:00',zone:zone(),amounts:{kcal:380,protein:15}})]
  const sync=async()=>cloud.sync({...copy,account:(await cloud.identity()).id,writer:'fictional-other-device',check:()=>{},interactive:false})
  let answer=' and it is in Drive.'
  try{
    const saved=await sync().catch(error=>{
      if(!error.gone)throw error
      cloud.acceptGone(error.gone.ids)
      answer='. It agreed to repair the Drive copy, and it is in Drive.'
      return sync()
    })
    Object.assign(copy,{events:saved.events,anchor:saved.anchor})
    return 'The other device added “'+title+'”'+answer
  }catch(error){return 'The other device added “'+title+'” only in its own browser. It says: '+error.message}
}
async function fixtureEvent({name,on,account:id,password:pass}){
  const account=google.find(id)
  if(!account)return
  if(Object.hasOwn(accidentButtons,name))return google.accidents[name](account)
  if(Object.hasOwn(deviceButtons,name))return onOtherDevice(name,account,pass)
  if(!Object.hasOwn(troubleSwitches,name))return
  google.setTrouble(name,on===true,account)
  return troubleSwitches[name]+': '+(on===true?'on.':'off.')
}
const zero={journalRequests:0,journalStalls:0,journalReads:0,journalWrites:0,
  credentialReads:0,credentialWrites:0,plaintextKeyInDrive:0,estimates:0,chats:0,aiWhileDriveHeld:0,rejectedAI:0}
const totals={...zero}
const held=new Map()
let paused=false
const status=()=>({paused,held:held.size,...totals})
function setPaused(value){
  paused=value
  if(paused)return
  for(const [res,deliver] of held){
    held.delete(res)
    deliver()
  }
}
const usage={input_tokens:40,output_tokens:20,total_tokens:60}
const result={mode:'estimate',food:true,name:'Fixture apple and yogurt',notes:'Fictional estimate for one serving.',
  change:'',amounts:{kcal:240,protein:12},assumptions:['One serving'],questions:[]}
const reply='Fixture chat reply. The mock provider is available during Drive sync.'
const message=text=>({type:'message',content:[{type:'output_text',text}]})
const sse=event=>'data: '+JSON.stringify(event)+'\n\n'

async function serve(req,res){
  const send=(code,data,type='text/plain')=>res.writeHead(code,{
    'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"connect-src 'self'; frame-ancestors 'none'"
  }).end(data)
  const json=(code,data)=>send(code,JSON.stringify(data),'application/json')
  if(req.headers.host!==host)return send(403)
  const url=new URL(req.url,origin),path=url.pathname
  const file=path==='/'?'index.html':path==='/vip/'?'vip/index.html':path.slice(1)
  if(req.method==='GET'){
    if(path==='/fixture')return res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"}).end(setupPage)
    if(path==='/fixture/setup.js')return send(200,setupScript,'text/javascript')
    if(path==='/fixture/status')return json(200,status())
    if(path==='/fixture/state')return json(200,google.state())
    const page=(content,code=200)=>res.writeHead(code,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'self'"}).end(content)
    if(path==='/fixture/my-drive')return page(pageTrouble()||myDrivePage(url.searchParams))
    if(path==='/fixture/google'||path==='/fixture/google/allow'){
      const content=signInPage(url.searchParams)
      if(!content)return page(practicePage('Sign-in cannot start','<p>Return to Menumoir and try again.</p>'),400)
      if(pageTrouble()||path==='/fixture/google')return page(pageTrouble()||content)
      const answer=google.allow(url.searchParams.get('account'),url.searchParams,url.searchParams.get('folder'))
      return answer?res.writeHead(303,{Location:'/oauth-return?'+answer,'Cache-Control':'no-store'}).end():send(400)
    }
    if(path==='/oauth-return'){
      const answer=google.returned(url.search),to=answer.headers.get('Location'),policy=answer.headers.get('Content-Security-Policy')
      if(policy)answer.headers.set('Content-Security-Policy',policy.replace("frame-ancestors 'none'","frame-ancestors 'self'"))
      return res.writeHead(answer.status,{...Object.fromEntries(answer.headers),...(to?{location:to.replace(site,'')}:{})}).end(await answer.text())
    }
    if(Object.hasOwn(files,file)&&types[extname(file)]&&!/^connect\./.test(file))
      return send(200,files[file],types[extname(file)])
  }
  const body=await readBody(req)
  if(path==='/fixture/other-device'&&req.method==='POST')
    return await addOtherDevice()?json(200,{added:5}):json(409,{added:0})
  if(path==='/fixture/event'&&req.method==='POST'){
    const text=await fixtureEvent(JSON.parse(body))
    return text?json(200,{text}):send(404)
  }
  if(path==='/fixture/my-drive'&&req.method==='POST'){
    const account=google.find(url.searchParams.get('account'))
    if(!account)return send(404)
    google.newFolder(account)
    return res.writeHead(303,{Location:'/fixture/my-drive?account='+account.id}).end()
  }
  if(path==='/fixture/reset'&&req.method==='POST'){
    setPaused(false)
    google.reset()
    otherCopies.clear()
    await prepare('plain')
    Object.assign(totals,zero)
    return json(200,status())
  }
  if(path==='/fixture/situation'&&req.method==='POST'){
    const name=url.searchParams.get('name')
    return Object.hasOwn(sealed,name)?json(200,await prepare(name)):send(404)
  }
  // No internet: the connection breaks, only the saved app keeps opening.
  if(google.state().trouble.offline)return res.destroy()
  if(path==='/mock-ai'&&req.method==='POST'){
    const input=JSON.parse(body)
    const auth=req.headers.authorization==='Bearer '+personalKey
    const chat=input.stream===true
    const supported=chat?typeof input.input?.at(-1)?.content?.[0]?.text==='string':input.text?.format?.name==='meal'
    if(!auth||!supported||input.store!==false){
      totals.rejectedAI++
      return json(auth?400:401,{error:'Use the fictional key and request a meal estimate or Chat reply.'})
    }
    totals[chat?'chats':'estimates']++
    if(held.size)totals.aiWhileDriveHeld++
    if(chat)return send(200,sse({type:'response.output_text.delta',delta:reply})+
      sse({type:'response.completed',response:{usage}}),'text/event-stream')
    return json(200,{status:'completed',usage,output:[message(JSON.stringify(result))]})
  }
  const deliver=async answer=>{
    if(!res.destroyed)res.writeHead(answer.status,{'cache-control':'no-store',...Object.fromEntries(answer.headers)}).end(Buffer.from(await answer.arrayBuffer()))
  }
  const action=/^\/oauth\/(session|member|delete|recovery)$/.exec(path)?.[1]
  if(action&&req.method==='POST')return deliver(await google.run(action,body))
  if(!/^\/(?:upload\/)?drive\/v3\/(?:about|files)(?:\/|$)/.test(path))return send(404)
  if(body.includes(personalKey)||req.url.includes(personalKey)||req.headers.authorization==='Bearer '+personalKey)
    totals.plaintextKeyInDrive++
  const record=google.accounts.map(({files})=>files.get(path.split('/').at(-1))).find(Boolean)
  const credentials=record?.name===keyFile||url.searchParams.get('q')?.includes(keyFile)||body.includes(keyFile)
  const read=req.method==='GET',identity=path==='/drive/v3/about'
  if(credentials)totals[read?'credentialReads':'credentialWrites']++
  else if(!identity)totals.journalRequests++
  async function respond(){
    if(res.destroyed)return
    const gone=new AbortController()
    res.once('close',()=>gone.abort())
    try{
      const answer=await google.google('https://www.googleapis.com'+req.url,
        {method:req.method,headers:req.headers,body,signal:gone.signal})
      if(answer.ok&&!credentials){
        if(path.startsWith('/upload/')&&!answer.headers.has('Location'))totals.journalWrites++
        if(read&&url.searchParams.get('alt')==='media'&&record.appProperties?.role?.startsWith('journal'))totals.journalReads++
      }
      const upload=answer.headers.get('Location')
      if(upload)answer.headers.set('Location',upload.replace('https://www.googleapis.com',origin))
      await deliver(answer)
    }catch(error){
      // The connection ended without an answer. Report only faults of this page.
      if(!gone.signal.aborted&&error?.message!=='Connection lost')console.error(error)
      res.destroy()
    }
  }
  if(!paused||credentials||identity)return respond()
  totals.journalStalls++
  held.set(res,respond)
  res.once('close',()=>held.delete(res))
}

async function readBody(req){
  const parts=[]
  let bytes=0
  for await(const part of req){
    bytes+=part.length
    if(bytes>(req.method==='PUT'?100:4)*1024*1024)throw Error('Fixture request exceeds limit')
    parts.push(part)
  }
  return Buffer.concat(parts).toString()
}
function handler(req,res){
  return serve(req,res).catch(()=>{
    if(!res.headersSent)res.writeHead(400)
    res.end()
  })
}

// Open each prepared journal as the app does, then sync it with its Drive copy.
async function testSituations(fetchFixture){
  const page=await (await fetchFixture('/fixture')).text()
  const open=async name=>{
    assert(page.includes('data-situation="'+name+'"'),name)
    const response=await fetchFixture('/fixture/situation?name='+name,{method:'POST'})
    assert.equal(response.status,200)
    const {pointer,photo}=await response.json(),{blob:saved,anchor}=JSON.parse(pointer)
    return {photo,saved,async sync(){
      const cloud=drive(fetchFixture)
      cloud.authorize(driveToken,3600,ticket)
      const {events}=await openJournalFile(saved,password)
      assert.equal(view(events).conflicts.size,0)
      return (await cloud.sync({events,keys,writer,anchor,check:()=>{}})).events
    }}
  }
  const versions=(events,kind)=>choices(events).filter(({value})=>value?.kind===kind).map(({value})=>value.data)
  const meal=await open('meal'),meals=await meal.sync()
  assert.equal(meal.photo,fixtureMeal.id)
  assert.deepEqual([...view(meals).conflicts],[fixtureMeal.id])
  assert(savedMeals(meals).has(meal.photo))
  assert.deepEqual(choices(meals).map(({value})=>value.amounts.kcal).sort((a,b)=>a-b),[95,240])

  const settings=await (await open('settings')).sync()
  assert.equal(view(settings).conflicts.size,2)
  assert.deepEqual(versions(settings,'goals').map(({kcal})=>kcal).sort(),[1800,2200])
  assert.deepEqual(versions(settings,'schedule').map(({time})=>time).sort(),['07:00','21:30'])

  const newer=await open('newer')
  await assert.rejects(openJournalFile(newer.saved,password),/Update Menumoir/)
  await assert.rejects(openJournalFile(newer.saved,password+' wrong'),/That Password is not correct/)

  assert.equal((await fetchFixture('/fixture/situation?name=unknown',{method:'POST'})).status,404)
  const plain=await open('plain')
  assert.equal(plain.photo,undefined)
  assert.equal(view(await plain.sync()).conflicts.size,0)
}

function testAnswers(){
  const note={style:{},matches:()=>false,showPopover(){},isConnected:true},saved=new Map(),page={}
  Function('window','document','localStorage','setTimeout','clearTimeout','('+answerBoxes+')('+JSON.stringify(answerKey)+')')(
    page,{querySelector:()=>note},{getItem:key=>saved.get(key)??null},()=>{},()=>{})
  assert.equal(page.confirm('Fictional question?'),false)
  assert.equal(note.textContent,'Test page answered Cancel to: Fictional question?')
  assert.equal(page.prompt('Name','Oats'),null)
  saved.set(answerKey,'ok')
  assert.equal(page.confirm('Fictional question?'),true)
  assert.match(note.textContent,/answered OK/)
  assert.equal(page.prompt('Name','Oats'),'Oats (renamed)')
}

// Follow the practice pages as a browser does, then use the app's own clients.
async function testEvents(fetchFixture){
  const event=async(name,options={})=>{
    const response=await fetchFixture('/fixture/event',{method:'POST',body:JSON.stringify({name,account:'first',password,...options})})
    assert.equal(response.status,200,name)
    return (await response.json()).text
  }
  const state=async id=>(await (await fetchFixture('/fixture/state')).json()).accounts.find(account=>account.id===id).lines.join(' ')
  const service=(name,data)=>fetchFixture('/oauth/'+name,{method:'POST',body:JSON.stringify(data)})
  const setup=await (await fetchFixture('/fixture')).text()
  for(const name of [...Object.keys(accidentButtons),...Object.keys(deviceButtons)])assert(setup.includes('data-event="'+name+'"'),name)
  for(const name of Object.keys(troubleSwitches))assert(setup.includes('data-trouble="'+name+'"'),name)
  assert.equal((await fetchFixture('/fixture/event',{method:'POST',body:JSON.stringify({name:'unknown',account:'first'})})).status,404)
  for(const name of ['app.mjs','offline-auth.mjs','choose-parent.mjs','drive.mjs','drive-folder.mjs','client.mjs'])
    assert.doesNotMatch(await (await fetchFixture('/'+name)).text(),
      /https:\/\/(?:accounts|drive)\.google\.com|https:\/\/www\.googleapis\.com\/(?:upload|drive)|['"]https:\/\/menumoir\.weopendoers\.org['"]/,name)

  const links=async url=>{
    const response=await fetchFixture(url),text=await response.text()
    assert.match(text,/This is not Google/)
    return [...text.matchAll(/<a href="([^"]+)">([^<]+)</g)].map(([,href,label])=>({label,href:href.replaceAll('&#38;','&')}))
  }
  const follow=async(url,label)=>{
    const found=(await links(url)).find(link=>link.label===label)
    assert(found,label)
    return found.href
  }
  const verifier='c'.repeat(64),challenge=createHash('sha256').update(verifier).digest('base64url')
  const askGoogle=(extra={})=>'/fixture/google?'+new URLSearchParams({client_id:clientId,redirect_uri:origin+'/oauth-return',
    scope:'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',response_type:'code',
    access_type:'offline',state:'mm3r'+'d'.repeat(64),code_challenge:challenge,code_challenge_method:'S256',...extra})
  // Returns the code the app receives in its address.
  async function comeBack(url){
    const answer=await fetchFixture(url)
    assert.equal(answer.status,303)
    const to=answer.headers.get('Location')
    if(to.startsWith('/oauth-return'))return comeBack(to)
    return new URLSearchParams(to.slice(to.indexOf('#')+1)).get('code')
  }
  async function signIn(email){
    const grant=await (await service('session',{code:await comeBack(await follow(askGoogle(),email)),verifier,generationAware:true})).json()
    const cloud=drive(fetchFixture,async old=>{
      const response=await service('session',{ticket:old,generationAware:true})
      if(!response.ok)throw Object.assign(Error('Sign-in refused'),{revoked:response.status===401})
      return response.json()
    },(bearer,signal)=>pick(email,'OpenDoers',bearer,signal))
    cloud.authorize(grant.token,grant.seconds,grant.ticket,grant.generation)
    return {cloud,grant}
  }
  async function pick(email,folder,bearer,signal=new AbortController().signal){
    const attempt=await folderRequest(clientId),query=new URL(attempt.url).searchParams
    query.set('redirect_uri',origin+'/oauth-return')
    const folders=await follow('/fixture/google?'+query,email)
    const answer=await fetchFixture(await follow(folders,folder)),to=new URL(answer.headers.get('Location'),origin)
    const last=await fetchFixture(to.pathname+to.search)
    assert.match(last.headers.get('Content-Security-Policy'),/frame-ancestors 'self'.*script-src 'nonce-/)
    assert.match(await last.text(),/BroadcastChannel/)
    return confirmFolder(attempt,{state:to.searchParams.get('state'),code:to.searchParams.get('code'),id:to.searchParams.get('picked_file_ids')},
      bearer,signal,fetchFixture)
  }
  const [mine,other]=google.accounts.map(({email})=>email)

  // Cancel, one-time codes, two accounts and a folder nobody shared yet.
  assert.equal(await comeBack(await follow(askGoogle(),'Cancel')),'')
  assert.equal((await fetchFixture(askGoogle({client_id:'other'}))).status,400)
  const code=await comeBack(await follow(askGoogle(),mine))
  assert.equal((await service('session',{code,verifier:'e'.repeat(64),generationAware:true})).status,401)
  assert.equal((await service('session',{code,verifier,generationAware:true})).status,401)
  const a=await signIn(mine),b=await signIn(other)
  const [infoA,infoB]=[await a.cloud.account(),await b.cloud.account()]
  assert.deepEqual([infoA.id,infoA.count,infoB.label,infoB.count],[account,1,other,0])
  assert.equal((await (await service('member',{ticket:b.grant.ticket,action:'status',input:{}})).json()).active,false)
  const start={events:[fixtureMeal],keys,writer:'fictional-second-writer',check:()=>{}}
  await assert.rejects(b.cloud.sync({...start,anchor:'fixture-journal'}),/does not contain the linked journal/)
  const second=(await signIn(other)).cloud
  await assert.rejects(second.sync(start),/OpenDoers/)
  await fetchFixture('/fixture/my-drive?account=second',{method:'POST'})
  await assert.rejects(pick(mine,'OpenDoers',b.grant.token),/folder is in a different Google account/)
  const created=await second.sync(start)
  assert.equal(created.verified.inOpenDoers,true)
  assert.match(await (await fetchFixture('/fixture/my-drive?account=second')).text(),/OpenDoers<ul><li>Menumoir<ul>/)

  // A second device, through the app's own merge.
  const read=async()=>{
    const {events}=await a.cloud.inspect(keys,'fixture-journal')
    return view(events).entries.map(({name})=>name)
  }
  assert.match(await event('other-lunch'),/added “Lunch from another device 1”/)
  assert.deepEqual(await read(),['Lunch from another device 1',fixtureMeal.value.name])
  assert.match(await event('other-delete'),/deleted “Lunch from another device 1”/)
  assert.deepEqual(await read(),[fixtureMeal.value.name])
  assert.match(await event('other-lunch',{password:'wrong'}),/could not do that/)

  // Accidents change the fictional Drive only. Hidden app data stays.
  const sync=()=>a.cloud.sync({...start,anchor:'fixture-journal',writer})
  const file=()=>fetchFixture('/drive/v3/files/fixture-journal',{headers:{Authorization:'Bearer '+driveToken}})
  for(const [name,line,missing] of [['trash-menumoir',/Menumoir folder: in Trash\./,/^The Menumoir folder is in Trash/],
    ['trash-journal',/OpenDoers folder: there\..*Menumoir folder: there\./,/^The Menumoir journal file is in Trash/],
    ['trash-opendoers',/OpenDoers folder: in Trash\..*Menumoir folder: in Trash with/,/^The OpenDoers folder is in Trash/]]){
    assert.match(await event(name),/is now in Trash/)
    assert.match(await event(name),/Nothing changed/)
    assert.match(await state('first'),line)
    assert.equal((await (await file()).json()).trashed,true)
    // An account whose journal cannot be found is disconnected by the app.
    a.cloud.authorize(a.grant.token,3600,a.grant.ticket)
    await assert.rejects(sync(),error=>missing.test(error.message))
    assert.match(await event('restore'),/back from Trash/)
    a.cloud.authorize(a.grant.token,3600,a.grant.ticket)
    assert.equal((await sync()).events.some(({id})=>id===fixtureMeal.id),true)
  }
  assert.match(await event('other-return'),/^The other device added “Offline lunch .*and it is in Drive\.$/)
  // One upload breaks off after the person agreed. Then this device goes on.
  assert.match(await event('delete-menumoir'),/deleted for good/)
  const repair=async()=>sync().catch(error=>{
    assert.deepEqual(error.gone?.all,true)
    a.cloud.acceptGone(error.gone.ids)
    return sync()
  })
  await event('cut',{on:true})
  await assert.rejects(repair(),/did not answer/)
  assert.match(await event('other-return'),/only in its own browser.*did not answer/)
  await event('cut',{on:false})
  assert.match(await state('first'),/Menumoir folder: there\..*journal files: none/)
  const made=await sync()
  assert.notEqual(made.anchor,'fixture-journal')
  assert.equal((await a.cloud.inspect(keys)).events.some(({id})=>id===fixtureMeal.id),true)
  // The other device merges its lunches instead of replacing anything.
  assert.match(await event('other-return'),/and it is in Drive\.$/)
  assert.equal(view((await a.cloud.inspect(keys)).events).entries.filter(({name})=>/^Offline lunch/.test(name)).length,3)
  assert.match(await event('delete-journal'),/deleted for good/)
  assert.match(await event('other-return'),/agreed to repair/)
  assert.match(await event('delete-opendoers'),/deleted for good/)
  assert.match(await event('restore'),/Trash is empty/)
  const gone=await file()
  assert.deepEqual([gone.status,(await gone.json()).error.errors[0].reason],[404,'notFound'])
  assert.match(await state('first'),/journal files: none.*Hidden app data: [1-9]/)
  assert.equal((await fetchFixture('/fixture/other-device',{method:'POST'})).status,409)
  await fetchFixture('/fixture/situation?name=plain',{method:'POST'})
  const again=async()=>{
    const {cloud}=await signIn(mine)
    return {inspect:()=>cloud.inspect(keys,'fixture-journal'),sync:events=>cloud.sync({...start,events,anchor:'fixture-journal'})}
  }

  // Trouble lasts until it is switched off.
  const fresh=change([],crypto.randomUUID(),{...fixtureMeal.value,name:'Fixture pear'})
  const client=await again()
  assert.equal(await event('full',{on:true}),'Google Drive is full: on.')
  await assert.rejects(client.sync([fixtureMeal,fresh]),/Google Drive is full/)
  await event('full',{on:false})
  assert.equal((await client.sync([fixtureMeal,fresh])).events.length,2)
  await event('slow',{on:true})
  await client.inspect()
  await event('slow',{on:false})
  await event('silent',{on:true})
  assert.match(await (await fetchFixture(askGoogle())).text(),/Google does not answer/)
  const waiting=assert.rejects(client.inspect(),/did not answer/)
  await new Promise(resolve=>setTimeout(resolve,50))
  await event('silent',{on:false})
  await waiting
  await client.inspect()
  await event('offline',{on:true})
  await assert.rejects(client.inspect(),/did not answer/)
  await assert.rejects(service('session',{}),/Connection lost/)
  assert.match(await event('other-lunch'),/added/)
  assert.equal((await fetchFixture('/app.mjs')).status,200)
  await event('offline',{on:false})
  testOffline()

  // Removed access refuses old tokens and tickets until a new permission.
  const old=(await signIn(mine)).grant
  await event('removed',{on:true})
  const refused=await fetchFixture('/drive/v3/about',{headers:{Authorization:'Bearer '+old.token}})
  assert.deepEqual([refused.status,(await refused.json()).error.errors[0].reason],[401,'authError'])
  assert.equal((await service('session',{ticket:old.ticket})).status,401)
  assert.match(await event('other-lunch'),/lost its access/)
  assert.match(await state('second'),/access: allowed/)
  await event('removed',{on:false})
  assert.equal((await service('session',{ticket:old.ticket})).status,200)
  await event('removed',{on:true})
  await (await again()).inspect()
  assert.match(await state('first'),/access: allowed/)
  assert.equal((await service('session',{ticket:old.ticket})).status,401)

  // Password recovery asks for less and never gets a lasting permission.
  const small=await comeBack(await follow(askGoogle({scope:'https://www.googleapis.com/auth/drive.appdata',access_type:'online'}),other))
  const recovery=await (await service('session',{code:small,verifier,recoveryOnly:true,passwordRecovery:true})).json()
  assert.deepEqual([recovery.ticket,recovery.recoveryAccount],[undefined,infoB.id])
  const questions=await service('recovery',{action:'questions',account:infoB.id,storage:'local',version:keys.salt,session:recovery.recoverySession})
  assert.deepEqual([questions.status,(await questions.json()).questions],[200,[]])

  // A journal above 3.5 million characters uses Google's upload sessions.
  const large=Array.from({length:1500},(_,i)=>change([],crypto.randomUUID(),{...fixtureMeal.value,name:'Large '+i,notes:'x'.repeat(1900)}))
  assert((await (await again()).sync([fixtureMeal,...large])).events.length>large.length)
  assert([...driveFiles.values()].some(({contents})=>contents.length>3500000))

  // The real deletion service: fence, revoke, sign in again, erase, revoke.
  const {grant}=await signIn(mine),operationId=crypto.randomUUID()
  let reply=await (await service('delete',{action:'begin',mode:'data',operationId,accountId:account,ticket:grant.ticket})).json()
  const finalize=async()=>(await service('delete',{action:'finalize',operationId,deletionTicket:reply.deletionTicket})).json()
  reply=await finalize()
  assert.equal(reply.needsSignIn,true)
  const back=await service('session',{code:await comeBack(await follow(askGoogle(),mine)),verifier,generationAware:true})
  assert.equal(back.status,409)
  reply=await back.json()
  reply=await finalize()
  assert.equal(reply.state,'complete')
  assert.match(await state('first'),/journal files: none.*Hidden app data: none/)
  assert.match(await state('second'),/journal files: 1, there/)

  await event('full',{on:true})
  await fetchFixture('/fixture/reset',{method:'POST'})
  const clean=await (await fetchFixture('/fixture/state')).json()
  assert.equal(Object.values(clean.trouble).some(Boolean),false)
  assert.match(clean.accounts[1].lines.join(' '),/not given yet.*OpenDoers folder: not there/)
}
function testOffline(){
  const saved=new Map(),page={},seen=[],listeners={}
  Function('window','navigator','localStorage','('+noInternet+')('+JSON.stringify(offlineKey)+')')(
    {addEventListener:(name,run)=>{listeners[name]=run},dispatchEvent:({type})=>seen.push(type)},page,{getItem:key=>saved.get(key)??null})
  assert.equal(page.onLine,true)
  saved.set(offlineKey,'yes')
  listeners.storage({key:offlineKey})
  assert.equal(page.onLine,false)
  saved.clear()
  listeners.storage({key:null})
  listeners.storage({key:'other'})
  assert.deepEqual(seen,['offline','online'])
}

async function selfTest(){
  class FixtureResponse extends EventEmitter{
    writeHead(status,headers){this.status=status;this.headers=headers;return this}
    destroy(){this.destroyed=true;this.emit('close');this.resolve(Promise.reject(TypeError('Connection lost')))}
    end(body){this.resolve(new Response(this.status===204?null:body,{status:this.status,headers:this.headers}))}
  }
  function request(url,{method='GET',headers={},body=''}={},authority=host){
    const req=Object.assign(Readable.from([Buffer.from(body)]),{url,method,headers:{host:authority,
      ...Object.fromEntries(new Headers(headers))}})
    const res=new FixtureResponse()
    const response=new Promise(resolve=>{res.resolve=resolve})
    return {response,res,accepted:handler(req,res)}
  }
  function fetchFixture(url,options){
    const local=url===endpoint?origin+'/mock-ai':url.replace(/^https:\/\/www\.googleapis\.com(?=\/)/,origin)
    const parsed=new URL(local,origin)
    assert.equal(parsed.origin,origin)
    return request(parsed.pathname+parsed.search,options).response.then(response=>{
      // The unchanged Drive client expects Google's address, not this port.
      const upload=response.headers.get('Location')
      if(upload?.startsWith(origin+'/upload/'))response.headers.set('Location',upload.replace(origin,'https://www.googleapis.com'))
      return response
    })
  }
  assert.equal((await request('/',{},'example.org').response).status,403)
  assert.equal((await fetchFixture('/connect.html')).status,404)
  for(const route of ['/','/vip/'])
    assert.match(await (await fetchFixture(route)).text(),/connect-src 'self';/)
  assert.match(await (await fetchFixture('/fixture/setup.js')).text(),/deviceKey\(slot,'protect',/)
  assert.match(await (await fetchFixture('/app.mjs')).text(),/^\(function answerBoxes\(/)
  const local=JSON.parse(clientStorage.get(slot))
  assert.equal((await openJournalFile(local.blob,password)).events[0].value.name,fixtureMeal.value.name)
  assert.equal((await takeGrant({getItem:key=>clientStorage.get(key)},slot,keys)).ticket,ticket)

  setPaused(true)
  const opts={headers:{Authorization:'Bearer '+driveToken}}
  const waiting=request('/drive/v3/files/fixture-journal?alt=media',opts)
  await waiting.accepted
  assert.equal(status().held,1)
  const disconnected=request('/drive/v3/files/fixture-journal?alt=media',opts)
  await disconnected.accepted
  disconnected.res.emit('close')
  assert.equal(status().held,1)
  const credentials=await fetchFixture('/drive/v3/files?'+new URLSearchParams({
    spaces:'appDataFolder',q:"trashed = false and name = '"+keyFile+"'"
  }),opts)
  assert.deepEqual(await credentials.json(),{files:[]})

  assert.equal((await fetchFixture('/fixture/other-device',{method:'POST'})).status,200)
  assert.equal(driveFiles.get('fixture-other-chats').appProperties.role,'chat')
  const api=openAI(fetchFixture)
  api.configure(personalKey)
  const meal=await api.run({description:'Fictional apple and yogurt'})
  assert.equal(meal.amounts.kcal,240)
  let chat=''
  await api.chat({model:defaultModel,effort:'medium',text:'Fictional question',images:[],context:'',history:[]},
    {signal:new AbortController().signal,append:text=>{chat+=text}})
  assert.equal(chat,reply)
  assert.equal(status().aiWhileDriveHeld,2)

  setPaused(false)
  assert.equal(await (await waiting.response).text(),blob)
  assert.deepEqual(status(),{paused:false,held:0,journalRequests:2,journalStalls:2,journalReads:1,journalWrites:0,
    credentialReads:1,credentialWrites:0,plaintextKeyInDrive:0,estimates:1,chats:1,aiWhileDriveHeld:2,rejectedAI:0})
  // Use the normal Drive client to check inventory, conditional upload and
  // read-back against the same fake journal after the pause is released.
  const cloud=drive(fetchFixture)
  cloud.authorize(driveToken,3600,ticket)
  const added=change([],'c35decd6-cd2c-4159-8176-d530535c1091',{...fixtureMeal.value,name:'Fixture toast'})
  const merged=await cloud.sync({events:[fixtureMeal,added],keys,writer,anchor:local.anchor,check:()=>{}})
  assert.equal(merged.events.length,2)
  assert.equal(merged.verified.inOpenDoers,true)
  const reader=drive(fetchFixture)
  reader.authorize(driveToken,3600,ticket)
  assert.deepEqual((await reader.inspect(keys,local.anchor)).events,[fixtureMeal,added])
  assert.equal(status().journalWrites,1)
  await testSituations(fetchFixture)
  assert.equal((await fetchFixture('/fixture/other-device',{method:'POST'})).status,200)
  const reset=await fetchFixture('/fixture/reset',{method:'POST'})
  assert.deepEqual(await reset.json(),{paused:false,held:0,...zero})
  assert(!driveFiles.has('fixture-other-chats'))
  assert.equal(driveFiles.get('fixture-journal').contents,blob)
  testAnswers()
  await testEvents(fetchFixture)
  console.log('PASS: fixture isolation, returning encrypted journal, Drive pause and resume, estimate, streamed chat, '+
    'two-device meal, two-device settings, newer record, answered boxes, reset, practice sign-in '+
    'and folder choice, Drive accidents, Google trouble, removed access, Password recovery, other devices and account deletion.')
}

if(process.argv.includes('--self-test'))await selfTest()
else{
  const server=createServer(handler)
  server.listen(port,'127.0.0.1',()=>{
    console.log('Fictional data only. Open '+origin+'/fixture')
    console.log('Terminal commands: pause, resume, status')
  })
  createInterface({input:process.stdin}).on('line',line=>{
    const command=line.trim()
    if(command==='pause'||command==='resume')setPaused(command==='pause')
    else if(command!=='status')return console.log('Terminal commands: pause, resume, status')
    console.log(status())
  })
}
