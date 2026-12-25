// Run with Node 24.13+ from the PWA checkout: node test/local-first-preview.mjs
// Use a fresh PORT for a separate desktop or mobile rehearsal. Open /fixture
// to install the fictional returning Drive journal, then unlock using Password.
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
import {change,importMaterial,material,openJournalFile,seal} from '../src/core.mjs'
import {drive} from '../src/drive.mjs'
import {openAI} from '../src/openai.mjs'
import {protectDevice,registerDevice} from '../src/passkey.mjs'
import {today,zone} from '../src/web/ui.mjs'
import {authorizedDrive,insert,listing} from './drive-fixture.mjs'
import {authenticator} from './passkey-fixture.mjs'

const port=Number(process.env.PORT||47967)
assert(Number.isInteger(port)&&port>=1024&&port<=65535,'Choose a port from 1024 through 65535.')
const host='127.0.0.1:'+port,origin='http://'+host
const password='Fictional local-first journal'
const personalKey='sk-fictional-local-first-preview-only'
const driveToken='fictional-drive-access',ticket='fictional-drive-ticket'
const namespace='Menumoir PWA v1.enc',keyFile='Menumoir PWA keys v1.enc'
const types={'.txt':'text/plain','.webmanifest':'application/manifest+json','.html':'text/html',
  '.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}
const digest=value=>createHash('sha256').update(value).digest('hex')
const permissionId='local-first-fixture'
const account=digest('Menumoir Drive '+permissionId)
const root='menumoir-pwa-v1:/',slot=root+':account:'+account
const writer='fictional-local-writer'
const value=await material(password),keys=await importMaterial(value)
const fixtureMeal=change([],'56f16087-a616-44c2-b2eb-756759a911ed',{
  name:'Fixture oats',notes:'Fictional breakfast',source:'manual',
  local:today()+'T08:00',zone:zone(),amounts:{kcal:185,protein:6}
})
const blob=await seal([fixtureMeal],keys)
const clientStorage=new Map([
  [root+':active',slot],
  [slot,JSON.stringify({mode:'drive',blob,account,anchor:'fixture-journal',writer})],
  [slot+':recovery-offer','seen']
])
await keepGrant({setItem:(key,data)=>clientStorage.set(key,data)},slot,keys,{
  token:driveToken,ticket,until:Date.now()+3600000,visibleDrive:true,label:'local-first@example.org'
})
const fakeDevice=authenticator()
const device=await protectDevice(slot,await registerDevice(fakeDevice),value,fakeDevice)

const files=bundle('',output=>{
  output['index.html']=output['index.html']
    .replace('<body>','<body><strong>Local-first rehearsal · Fictional data only</strong>')
    .replace(/connect-src [^;]+;/,"connect-src 'self';")
  output['api.mjs']=output['api.mjs'].replace(endpoint,origin+'/mock-ai')
  output['drive.mjs']=output['drive.mjs'].replaceAll('https://www.googleapis.com',origin)
  // Force the Password fallback without asking for a system passkey prompt.
  output['app.mjs']="if(navigator.credentials)Object.defineProperty(navigator.credentials,'get',{value:async()=>null});\n"+output['app.mjs']
})
const setupScript=`
  import {deviceKey} from '/device.mjs'
  const slot=${JSON.stringify(slot)},entries=${JSON.stringify([...clientStorage])}
  const status=document.querySelector('p[role=status]')
  document.querySelector('button').onclick=async()=>{
    const route=document.querySelector('select').value
    try{
      if(!localStorage.getItem(slot)){
        await deviceKey(slot,'protect',${JSON.stringify(device)})
        for(const [name,value] of entries)localStorage.setItem(name,value)
      }
      location.assign(route)
    }catch{status.textContent='Could not prepare the fictional journal. Use a fresh loopback port.'}
  }`
const setupPage=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Menumoir local-first rehearsal</title><h1>Menumoir local-first rehearsal</h1>
<p>Fictional data only. Choose Use Password when the fixture asks to unlock.</p>
<p>Password: <code>${password}</code></p>
<p>OpenAI test key: <code>${personalKey}</code></p>
<label>App entry <select><option value="/">Standard</option><option value="/vip/">VIP entry</option></select></label>
<button type="button">Open fictional journal</button><p role="status"></p>
<p><a href="/fixture/status" target="_blank" rel="noopener">Request counters</a></p>
<script type="module" src="/fixture/setup.js"></script></html>`

const folderType='application/vnd.google-apps.folder'
const driveFiles=authorizedDrive()
function seed(id,name,role,parent,mimeType,contents='',properties={}){
  driveFiles.set(id,{id,name,version:'1',ownedByMe:true,shared:false,mimeType,parents:[parent],contents,
    appProperties:{menumoir:namespace,role,...properties}})
}
seed('fixture-folder','Menumoir','root','root',folderType)
seed('fixture-backups','Backups','backups','fixture-folder',folderType)
seed('fixture-guide','README.txt','guide','fixture-folder','text/plain')
seed('fixture-journal','Journal.enc','journal','fixture-folder','application/json',blob,{writer})
const totals={journalRequests:0,journalStalls:0,journalReads:0,journalWrites:0,
  credentialReads:0,credentialWrites:0,plaintextKeyInDrive:0,estimates:0,chats:0,aiWhileDriveHeld:0,rejectedAI:0}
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
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; frame-ancestors 'none'"}).end(setupPage)
    if(path==='/fixture/setup.js')return send(200,setupScript,'text/javascript')
    if(path==='/fixture/status')return json(200,status())
    if(Object.hasOwn(files,file)&&types[extname(file)]&&!/^connect\./.test(file))
      return send(200,files[file],types[extname(file)])
  }
  const body=await readBody(req)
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
  if(path==='/oauth/session'&&req.method==='POST'){
    if(JSON.parse(body).ticket!==ticket)return send(401)
    return json(200,{token:driveToken,seconds:3600,ticket})
  }
  if(path==='/oauth/member'&&req.method==='POST'){
    const input=JSON.parse(body)
    if(input.ticket!==ticket||input.action!=='status')return send(403)
    return json(200,{active:false,admin:false})
  }
  if(!/^\/(?:upload\/)?drive\/v3\/(?:about|files)(?:\/|$)/.test(path))return send(404)
  const auth=req.headers.authorization==='Bearer '+driveToken
  if(body.includes(personalKey)||req.url.includes(personalKey)||req.headers.authorization==='Bearer '+personalKey)
    totals.plaintextKeyInDrive++
  if(!auth)return send(401)
  if(path==='/drive/v3/about')return json(200,{user:{permissionId,emailAddress:'local-first@example.org'}})

  const record=driveFiles.get(path.split('/').at(-1))
  const credentials=record?.name===keyFile||url.searchParams.get('q')?.includes(keyFile)||body.includes(keyFile)
  const read=req.method==='GET'
  if(credentials)totals[read?'credentialReads':'credentialWrites']++
  else totals.journalRequests++
  function respond(){
    if(res.destroyed)return
    if(path==='/drive/v3/files')return json(200,read?{files:listing(driveFiles,url)}:insert(driveFiles,body,false))
    if(path==='/upload/drive/v3/files'&&req.method==='POST'){
      if(!credentials)totals.journalWrites++
      return json(200,insert(driveFiles,body,true))
    }
    if(!record)return send(404)
    if(req.method==='PATCH'){
      if(url.searchParams.has('addParents')){
        if(record.parents[0]!==url.searchParams.get('removeParents'))return send(412)
        record.parents=[url.searchParams.get('addParents')]
        return json(200,{id:record.id,parents:record.parents})
      }
      const etag=req.headers['if-match']
      if(etag&&etag!=='"'+record.version+'"')return send(412)
      if(!credentials)totals.journalWrites++
      record.contents=body
      record.version=String(Number(record.version)+1)
      return json(200,{id:record.id})
    }
    if(read&&url.searchParams.get('alt')!=='media'){
      const {contents,...metadata}=record
      return json(200,{...metadata,size:String(Buffer.byteLength(contents))})
    }
    if(read&&record.appProperties?.role?.startsWith('journal'))totals.journalReads++
    return res.writeHead(200,{'Cache-Control':'no-store',ETag:'"'+record.version+'"'}).end(record.contents)
  }
  if(!paused||credentials)return respond()
  totals.journalStalls++
  held.set(res,respond)
  res.once('close',()=>held.delete(res))
}

async function readBody(req){
  const parts=[]
  let bytes=0
  for await(const part of req){
    bytes+=part.length
    if(bytes>4*1024*1024)throw Error('Fixture request exceeds limit')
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

async function selfTest(){
  class FixtureResponse extends EventEmitter{
    writeHead(status,headers){this.status=status;this.headers=headers;return this}
    end(body){this.resolve(new Response(body,{status:this.status,headers:this.headers}))}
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
    return request(parsed.pathname+parsed.search,options).response
  }
  assert.equal((await request('/',{},'example.org').response).status,403)
  assert.equal((await fetchFixture('/connect.html')).status,404)
  for(const route of ['/','/vip/'])
    assert.match(await (await fetchFixture(route)).text(),/connect-src 'self';/)
  assert.match(await (await fetchFixture('/fixture/setup.js')).text(),/deviceKey\(slot,'protect',/)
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
  console.log('PASS: fixture isolation, returning encrypted journal, Drive pause and resume, estimate and streamed chat.')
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
