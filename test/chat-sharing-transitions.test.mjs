import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {bundle} from '../build.mjs'
import {defaultModel} from '../src/api.mjs'
import {prepareSend} from '../src/ai-review.mjs'
import {defaults,noContext} from '../src/chat-context.mjs'
import {historyStore,rotateChats} from '../src/chat-history.mjs'
import {chatPurpose,mergeChats} from '../src/chat-merge.mjs'
import {chatView} from '../src/chat-view.mjs'
import {change,derive,seal,unseal} from '../src/core.mjs'
import {drive} from '../src/drive.mjs'
import {saveLocal} from '../src/local-journal.mjs'
import {openAI} from '../src/openai.mjs'
import {today} from '../src/web/ui.mjs'
import {authorizedDrive,insert,listing} from './drive-fixture.mjs'

const slot='Fictional journal',keys=await derive('Fictional local recovery')
const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const start=app.indexOf("$('applyStorage').onclick=")
const handler=app.slice(start,app.indexOf("$('options').onclose=",start))
const sheet=app.slice(app.indexOf('function switchInfo(){'),app.indexOf("$('target').onchange=switchInfo"))
const meal={name:'Meal selected',notes:'Selected notes',local:'2026-12-20T12:00',zone:'UTC',amounts:{kcal:185},source:'manual'}
const journal={values:{goal:'Saved goal marker',goals:{protein:80}},entries:[
  {id:'included',...meal,nutrients:meal.amounts},
  {id:'excluded',name:'Meal excluded',local:'2026-12-19T12:00',nutrients:{kcal:9317}}
]}
const oldChat={id:'saved',title:'Fictional conversation',choice:noContext(),turns:[{
  id:'before',text:'Earlier question marker',answer:'Earlier response marker',at:15
}]}

test('both storage panels use the fixed-width settings checkbox for the hidden chat choice',()=>{
  const files=bundle('')
  for(const page of ['index.html','vip/index.html']){
    assert.match(files[page],/<div id="driveChatMigration" hidden>\s*<label class="trust"><input id="driveChatSync" type="checkbox"/,
      'The hidden migration row should use the shared settings checkbox style.')
  }
  const checkbox=files['style.css'].match(/\.trust input\[type=checkbox\]\{([^}]+)\}/)?.[1]??''
  assert.match(checkbox,/\bwidth:\d+px/)
  assert.match(checkbox,/\bflex:none/)
})

function element(){
  const nodes=new Map(),children=[],classes=new Set(),attrs=new Map()
  let html=''
  return {
    value:'',dataset:{},options:children,childNodes:children,ownerDocument:{defaultView:{}},
    classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name)},
      remove:name=>classes.delete(name),contains:name=>classes.has(name)},
    get parentElement(){return this},
    setAttribute:(name,value)=>attrs.set(name,value),getAttribute:name=>attrs.get(name),
    addEventListener(){},focus(){},remove(){},insertAdjacentHTML(){},
    querySelectorAll:()=>[],
    querySelector(selector){
      if(!nodes.has(selector))nodes.set(selector,element())
      return nodes.get(selector)
    },
    get elements(){
      return Object.fromEntries(['goal','targets','period','includeToday','from','to','detail','prior','remember','none','restore',
        'policy','count','sync'].map(name=>[name,this.querySelector(name)]))
    },
    get valueAsNumber(){return Number(this.value)},
    get innerHTML(){return html},
    set innerHTML(value){html=value},
    append(child){children.push(child)},replaceChildren(){children.length=0},
    showModal(){this.open=true},close(){this.open=false;queueMicrotask(()=>this.onclose?.())}
  }
}
async function eventually(predicate){
  for(let i=0;i<400;i++){
    if(await predicate())return
    await new Promise(resolve=>setTimeout(resolve,5))
  }
  assert.fail('Timed out waiting for the synthetic transition')
}
function fixture(t,{initial,paused=false,mode='local',anchored=false,mouse=true,syncHistory=async state=>state}={}){
  const nodes=new Map(),calls=[],reviews=[],rows=new Map()
  let activeKeys=keys,anchor=anchored?'prior-journal':'',modelLabel='Synthetic OpenAI',root,review=async()=>{},reply='Synthetic reply'
  const io=async(key,before,after,guard)=>{
    const current=rows.get(key)
    if(!after)return current
    guard?.()
    assert.equal(before,current)
    rows.set(key,after)
  }
  const open=(slot,keys,_,guard)=>historyStore(slot,keys,io,guard)
  const transport=openAI(async(url,request)=>{
    calls.push({url,body:JSON.parse(request.body)})
    return new Response((reply?`data: {"type":"response.output_text.delta","delta":"${reply}"}\n\n`:'')+
      'data: {"type":"response.completed"}\n\n',{headers:{'Content-Type':'text/event-stream'}})
  })
  transport.configure('sk-'+'Q'.repeat(24))
  const client={async chat(input,options){
    const approval=await prepareSend(input,{api:transport,feature:'chat',temporary:options.temporary,signal:options.signal,
      directChat:!paused,guard:options.validate,
      review:view=>{reviews.push(view);return review(view)},dispatch(){}})
    return transport.chat(input,{...options,...approval})
  }}
  const document={createElement:element,querySelector:()=>null,getElementById(id){
    if(!nodes.has(id))nodes.set(id,element())
    return nodes.get(id)
  }}
  const online=Object.getOwnPropertyDescriptor(navigator,'onLine')
  Object.defineProperty(navigator,'onLine',{configurable:true,value:true})
  globalThis.document=document
  globalThis.matchMedia=()=>({matches:mouse})
  globalThis.FileReader=class {
    async readAsDataURL(file){
      this.result='data:image/jpeg;base64,'+Buffer.from(await file.arrayBuffer()).toString('base64')
      this.onload()
    }
  }
  const waiting=[]
  const view=chatView({
    onWaiting:value=>{waiting.push(value)},
    profile:()=>({slot,keys:activeKeys,paused,cache:{get:async()=>[],remove:async()=>{},inspect:async()=>({items:[]})}}),
    drive:()=>mode==='drive',driveAnchor:()=>!!anchor,check(){},read:()=>journal,syncHistory,historyStore:open,
    provider:()=>({model:defaultModel,effort:'medium',names:{[defaultModel]:modelLabel},clientFor:()=>client})
  })
  t.after(()=>{
    view.reset()
    delete globalThis.document
    delete globalThis.matchMedia
    delete globalThis.FileReader
    if(online)Object.defineProperty(navigator,'onLine',online)
    else delete navigator.onLine
  })
  return {waiting,
    view,document,calls,reviews,reviewWith:fn=>{review=fn},history:async()=>await open(slot,activeKeys),
    setReply:text=>{reply=text},
    setModelLabel:label=>{modelLabel=label},
    get root(){return root},get mode(){return mode},get anchor(){return anchor},
    async seed(){if(initial)await (await open(slot,activeKeys)).save(initial)},
    async show(){view.show({contains:()=>false,replaceChildren:node=>{root=node}},file=>file);await view.privacy()},
    async useDrive(merged){
      if(merged.keys.salt!==activeKeys.salt){
        view.reset()
        await rotateChats(slot,activeKeys,merged.keys,undefined,io)
        activeKeys=merged.keys
      }
      mode='drive'
      anchor=merged.anchor
      view.sync()
    }
  }
}

function fakeDrive(){
  const files=authorizedDrive()
  const api=drive(async(address,options)=>{
    const url=new URL(address),id=url.pathname.split('/').at(-1)
    assert.equal(url.origin,'https://www.googleapis.com')
    if(url.pathname.endsWith('/about'))return Response.json({user:{permissionId:'fixture-owner'}})
    if(options.method==='POST')return Response.json(insert(files,options.body,url.searchParams.has('uploadType')))
    if(options.method==='PATCH'){
      const file=files.get(id)
      file.version=String(Number(file.version)+1)
      file.contents=options.body
      return Response.json({id})
    }
    if(url.searchParams.has('alt'))return new Response(files.get(id).contents)
    return Response.json({files:listing(files,url)})
  })
  api.authorize('fictional-drive-token',3600)
  return {api,chats:()=>[...files.values()].filter(file=>file.appProperties.role==='chat')}
}

for(const scenario of ['unchecked','checked with a new key','canceled','failed then retried','failed after journal switch','legacy local false',
  'legacy missing flag','previously enabled','previously paused','empty','privacy history paused']){
  test('Storage & sync migrates only eligible conversations · '+scenario,async t=>{
    const enabled=scenario==='previously enabled',paused=scenario==='previously paused',anchored=enabled||paused
    const historyPaused=scenario==='privacy history paused'
    const seeded=anchored||scenario.startsWith('legacy')||historyPaused
    const initial=seeded?{limit:5,chats:[oldChat],...(scenario==='legacy missing flag'?{}:{deviceOnly:paused,changed:''})}:undefined
    const {api,chats}=fakeDrive()
    const writer=crypto.randomUUID()
    const write={events:[change([],crypto.randomUUID(),meal)],keys,writer,check(){}}
    let remote,fail=false,failAfterSwitch=false
    const f=fixture(t,{initial,anchored,paused:historyPaused,syncHistory:(history,check)=>api.syncChats({
      ...remote,writer,folder:remote.verified.folder,history,check
    })})
    await f.seed()
    await f.show()
    if(!seeded&&scenario!=='empty'){
      f.root.querySelector('textarea').value='New local question'
      await f.root.querySelector('.send').onclick()
      assert.equal((await f.history()).initial.chats.length,1)
    }
    const values=new Map()
    const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)}
    let snapshot=await saveLocal({slot,snapshot:'',storage,events:write.events,keys,metadata:{mode:'local'}})
    const $=id=>f.document.getElementById(id)
    $('target').value='drive'
    $('options').open=true
    if(scenario==='checked with a new key'){
      const remoteKeys=await derive('Fictional Drive recovery')
      await api.sync({...write,writer:crypto.randomUUID(),keys:remoteKeys})
      $('drivePass').value='Fictional Drive recovery'
    }
    const context={
      $,get mode(){return f.mode},get anchor(){return f.anchor},keys,metadata:{id:'fixture-owner'},account:'',cloud:api,
      driveKeeps:()=>'',currentProof:()=>null,
      maximum:()=>({paused:historyPaused}),protectedHere:()=>false,driveControls(){},task:(_,run)=>run(),chat:f.view,
      loadStorage(){},showPhotoSettings(){},refresh:{sync(){}},status(){},
      async prepareDriveMerge(pass){return {expected:(await api.inspect(pass||keys)).events}},
      async synchronize(pass,{expected}){
        if(fail)throw Error('Fictional journal write failed')
        remote=await api.sync({...write,pass,expected})
        snapshot=await saveLocal({slot,snapshot,storage,events:remote.events,keys:remote.keys,
          metadata:{mode:'drive',anchor:remote.anchor}})
        await f.useDrive(remote)
        if(failAfterSwitch)throw Error('Fictional verification interrupted')
      }
    }
    runInNewContext('let storageChatCheck=0,storageChatCount=0\n'+sheet+handler+'\nswitchInfo()',context)
    const choice=$('driveChatSync')
    assert.equal(choice.checked,false)
    const migration=!anchored&&!historyPaused&&scenario!=='empty'
    if(migration){
      await eventually(()=>$('driveChatMigration').hidden===false)
      assert.equal($('driveChatLabel').textContent,'Sync 1 saved chat with Google Drive')
    }else assert.equal($('driveChatMigration').hidden,true)

    if(scenario==='canceled'){
      choice.checked=true
      $('target').value='local'
      runInNewContext('switchInfo()',context)
      assert(!choice.checked)
      assert.equal(f.mode,'local')
      assert.equal(chats().length,0)
      return
    }
    if(scenario==='failed then retried'){
      choice.checked=fail=true
      await assert.rejects($('applyStorage').onclick(),/Fictional journal write failed/)
      assert(!choice.checked)
      assert.equal(JSON.parse(snapshot).mode,'local')
      assert.equal(chats().length,0)
      await f.show()
      assert.equal((await f.history()).initial.deviceOnly,true)
      fail=false
    }
    if(scenario==='failed after journal switch'){
      choice.checked=failAfterSwitch=true
      await assert.rejects($('applyStorage').onclick(),/Fictional verification interrupted/)
    }else{
      if(scenario==='checked with a new key')choice.checked=true
      await $('applyStorage').onclick()
    }
    assert.equal(JSON.parse(snapshot).mode,'drive')
    await eventually(()=>!f.view.reloadState().busy)
    f.view.reset()
    await f.show()
    await eventually(()=>!f.view.reloadState().busy)
    const saved=(await f.history()).initial
    if(scenario==='checked with a new key'||enabled){
      assert.equal(chats().length,1)
      const history=await unseal(chats()[0].contents,remote.keys,chatPurpose)
      assert.equal(history.chats.length,1)
      assert.equal(history.chats[0].turns[0].text,enabled?oldChat.turns[0].text:'New local question')
      assert.equal(saved.deviceOnly,false)
    }else{
      assert.equal(chats().length,0)
      if(scenario!=='empty'){
        assert.equal(saved.chats.length,1)
        assert.equal(saved.deviceOnly,true)
      }
    }
    if(scenario==='unchecked'){
      const dialog=f.root.querySelector('dialog')
      const prior=f.root.querySelector('.history')
      await prior.onclick()
      const form=dialog.querySelector('form')
      form.elements.sync.checked=true
      form.elements.count.value=5
      form.onsubmit({preventDefault(){}})
      await eventually(()=>chats().length===1&&!f.view.reloadState().busy)
    }
    if(scenario==='empty'){
      f.root.querySelector('textarea').value='First Drive chat'
      await f.root.querySelector('.send').onclick()
      await eventually(()=>chats().length===1&&!f.view.reloadState().busy)
    }
  })
}

for(const removed of [true,false]){
  test('a synced '+(removed?'deletion':'context change')+' keeps the draft until review and sends the approved scope',async t=>{
    let remote={limit:5,chats:[]}
    const f=fixture(t,{mode:'drive',anchored:true,initial:{limit:5,changed:'',deviceOnly:false,chats:[oldChat]},
      syncHistory:async history=>mergeChats(history,remote)})
    await f.seed()
    await f.show()
    await eventually(()=>!f.view.reloadState().busy)
    const root=f.root,dialog=root.querySelector('dialog'),input=root.querySelector('textarea'),send=root.querySelector('.send')
    root.querySelector('.history').onclick()
    dialog.querySelector('.chat-list').onclick({target:{closest:()=>({dataset:{index:'0'}})}})
    input.value='Current draft marker'
    input.oninput()
    const image='/9j/AAAA'
    const attachment=new File([Buffer.from(image,'base64')],'excluded-file-name.jpg',{type:'image/jpeg'})
    const files=root.querySelector('[multiple]')
    files.files=[attachment]
    files.onchange()
    await eventually(()=>!f.view.reloadState().busy)
    assert.equal(root.querySelector('.chat-attachments').childNodes.length,1)
    remote=removed?{limit:5,chats:[],deleted:[oldChat.id]}:{limit:5,chats:[{
      ...oldChat,selected:'1-remote',choice:{...defaults(),targets:false,period:'selected',ids:['included'],prior:1}
    }]}
    f.view.sync()
    await eventually(()=>!f.view.reloadState().busy)
    assert.equal(input.value,'Current draft marker')
    assert.equal(root.querySelector('.chat-attachments').childNodes.length,1)
    await send.onclick()
    assert(dialog.open)
    assert.match(dialog.innerHTML,removed?/No journal data .* No earlier messages/:/Goal .* Selected meals .* 1 meal .* 1 earlier question with replies/)
    assert.equal(f.calls.length,0)

    dialog.querySelector('.review-context').onclick()
    assert.equal(dialog.getAttribute('aria-label'),'Context')
    assert.match(dialog.querySelector('pre').textContent,removed?/No journal data/:/Meal selected/)
    dialog.close()
    assert.equal(f.calls.length,0)
    await send.onclick()
    dialog.querySelector('.review-cancel').onclick()
    assert.equal(input.value,'Current draft marker')
    assert.equal(root.querySelector('.chat-attachments').childNodes.length,1)
    assert.equal(f.calls.length,0)

    await send.onclick()
    if(!removed){
      f.setModelLabel('Updated destination')
      await f.show()
      await dialog.querySelector('.review-send').onclick()
      assert.equal(f.calls.length,0)
      assert.match(dialog.innerHTML,/Updated destination/)
    }
    await dialog.querySelector('.review-send').onclick()
    assert.equal(f.calls.length,1)
    assert.equal(f.reviews.length,0)
    assert.equal(f.calls[0].url,'https://api.openai.com/v1/responses')
    const payload=JSON.stringify(f.calls[0].body)
    assert.match(payload,/Current draft marker/)
    assert(payload.includes('data:image/jpeg;base64,'+image))
    assert.doesNotMatch(payload,/excluded-file-name|Meal excluded|9317|dailyTargets/)
    if(removed){
      assert.doesNotMatch(payload,/Meal selected|Saved goal marker|Earlier question marker|Earlier response marker/)
      const {initial}=await f.history()
      assert(!initial.chats.some(chat=>chat.id===oldChat.id))
      assert.equal(initial.chats[0].choice.prior,0)
    }else assert.match(payload,/Earlier question marker.*Earlier response marker.*Saved goal marker.*Meal selected.*Current draft marker/)
    assert.equal(input.value,'')
    assert.equal(root.querySelector('.chat-attachments').childNodes.length,0)

    input.value='Ordinary next question'
    await send.onclick()
    assert.equal(f.calls.length,2)
    assert(!dialog.open)
    await eventually(()=>!f.view.reloadState().busy)
  })
}

test('paused history still requires Maximum Privacy send review and excludes prior turns',async t=>{
  const f=fixture(t,{paused:true,initial:{limit:5,chats:[oldChat]}})
  await f.seed()
  await f.show()
  f.reviewWith(()=>{
    assert.equal(f.calls.length,0)
    throw Object.assign(Error('Canceled fixture'),{name:'ReviewCanceled'})
  })
  const input=f.root.querySelector('textarea')
  input.value='Private draft'
  await f.root.querySelector('.send').onclick()
  assert.equal(input.value,'Private draft')
  assert.equal(f.calls.length,0)
  assert.equal(f.reviews.length,1)
  f.reviewWith(()=>{})
  await f.root.querySelector('.send').onclick()
  assert.equal(f.reviews.length,2)
  assert.equal(f.calls.length,1)
  assert.doesNotMatch(JSON.stringify(f.calls[0].body),/Earlier question marker|Saved goal marker|Meal selected|dailyTargets/)
  assert.equal((await f.history()).initial.chats.length,1)
})

const savedChats=(count,label)=>Array.from({length:count},(_,i)=>({...oldChat,id:label+i,title:label+' chat '+i,
  at:1000-i+(label==='Remote'?-100:0),turns:[{...oldChat.turns[0],id:label+'-turn-'+i}]}))

for(const choice of ['cancel','keep all','keep latest']){
  test('a sixth chat asks before the first removal · '+choice,async t=>{
    const f=fixture(t,{initial:mergeChats({limit:5,chats:savedChats(5,'Local')})})
    await f.seed()
    await f.show()
    const dialog=f.root.querySelector('dialog'),input=f.root.querySelector('textarea'),send=f.root.querySelector('.send')
    input.value='Sixth question'
    await send.onclick()
    assert(dialog.open)
    assert.match(dialog.innerHTML,/latest 5 chats[\s\S]*permanently deletes[\s\S]*Local chat 4/)
    assert.doesNotMatch(dialog.innerHTML,/Local chat [0-3]|all your devices/)
    assert.equal(f.calls.length,0)
    assert.equal(input.value,'Sixth question')
    if(choice==='cancel'){
      dialog.querySelector('.keep-cancel').onclick()
      assert.equal((await f.history()).initial.chats.length,5)
      assert.equal(input.value,'Sixth question')
      await send.onclick()
      assert(dialog.open,'Canceling must not count as a choice')
      assert.equal(f.calls.length,0)
      return
    }
    const all=choice==='keep all'
    await dialog.querySelector(all?'.keep-all':'.keep-latest').onclick()
    assert.equal(f.calls.length,1)
    let saved=(await f.history()).initial
    assert.equal(saved.limit,all?'all':5)
    assert.equal(saved.chats.length,all?6:5)
    assert.deepEqual(saved.deleted,all?[]:['Local4'])
    // The choice is remembered, including the unchanged default.
    globalThis.confirm=()=>true
    t.after(()=>delete globalThis.confirm)
    f.root.querySelector('.new-chat').onclick()
    input.value='Seventh question'
    await send.onclick()
    assert(!dialog.open)
    assert.equal(f.calls.length,2)
    saved=(await f.history()).initial
    assert.equal(saved.chats.length,all?7:5)
  })
}

test('an existing conversation continues at the limit without a removal question',async t=>{
  const f=fixture(t,{initial:mergeChats({limit:5,chats:savedChats(5,'Local')})})
  await f.seed()
  await f.show()
  const dialog=f.root.querySelector('dialog')
  f.root.querySelector('.history').onclick()
  dialog.querySelector('.chat-list').onclick({target:{closest:()=>({dataset:{index:'4'}})}})
  f.root.querySelector('textarea').value='Follow-up question'
  await f.root.querySelector('.send').onclick()
  assert(!dialog.open)
  assert.equal(f.calls.length,1)
  assert.equal((await f.history()).initial.chats.length,5)
})

for(const policy of ['default','chosen elsewhere'])for(const choice of ['keep all','keep latest']){
  test(`the first sync of two devices holds removals until ${choice} · limit ${policy}`,async t=>{
    const {api,chats}=fakeDrive()
    const base={events:[change([],crypto.randomUUID(),meal)],keys,check(){}}
    const other=await api.sync({...base,writer:crypto.randomUUID()})
    const remote=mergeChats({limit:5,chats:savedChats(5,'Remote'),changed:policy==='default'?'':Date.now()+60000+'-'+crypto.randomUUID()})
    const place={...other,keys,folder:other.verified.folder}
    const otherWriter=crypto.randomUUID(),writer=crypto.randomUUID()
    await api.syncChats({...place,writer:otherWriter,history:remote,check(){}})
    const before=chats().map(file=>file.contents)
    const f=fixture(t,{mode:'drive',anchored:true,initial:{...mergeChats({limit:5,chats:savedChats(5,'Local')}),deviceOnly:false},
      syncHistory:(history,check,approveRemoval)=>api.syncChats({...place,writer,history,check,approveRemoval})})
    await f.seed()
    await f.show()
    const notice=f.root.querySelector('.chat-held')
    await eventually(()=>notice.hidden===false&&!f.view.reloadState().busy)
    assert.equal(f.waiting.at(-1),true,'The header must not say Synced')
    assert.deepEqual(chats().map(file=>file.contents),before,'A held sync must not write to Drive')
    assert.equal((await f.history()).initial.chats.length,5)
    const dialog=f.root.querySelector('dialog')
    f.root.querySelector('.chat-held button').onclick()
    assert.match(dialog.innerHTML,/these 5 chats on all your devices[\s\S]*Remote chat 0[\s\S]*Remote chat 4/)
    dialog.querySelector('.keep-cancel').onclick()
    await eventually(()=>!f.view.reloadState().busy)
    assert.equal(notice.hidden,false)
    assert.deepEqual(chats().map(file=>file.contents),before)

    f.root.querySelector('.chat-held button').onclick()
    await dialog.querySelector(choice==='keep all'?'.keep-all':'.keep-latest').onclick()
    await eventually(()=>chats().length===2&&!f.view.reloadState().busy)
    const saved=(await f.history()).initial
    assert.equal(notice.hidden,true)
    assert.equal(f.waiting.at(-1),false)
    assert.equal(saved.limit,choice==='keep all'?'all':5)
    assert.equal(saved.chats.length,choice==='keep all'?10:5)
    assert.equal(saved.deleted.length,choice==='keep all'?0:5)
    // The other device follows the decision without a second question.
    const followed=await api.syncChats({...place,writer:otherWriter,history:remote,check(){},approveRemoval(removed,{changed}){
      assert(changed)
      assert.equal(removed.length,0)
    }})
    assert.equal(followed.chats.length,saved.chats.length)
  })
}

test('one tap includes today’s meals in this chat only and never replaces a synced sharing review',async t=>{
  const saved=journal.entries
  journal.entries=[...saved,{id:'now',name:'Meal today',local:today()+'T00:10',nutrients:{protein:21}}]
  t.after(()=>{journal.entries=saved})
  let remote={limit:5,chats:[]}
  const f=fixture(t,{mode:'drive',anchored:true,initial:{limit:5,changed:'',deviceOnly:false,chats:[]},
    syncHistory:async history=>mergeChats(history,remote)})
  await f.seed()
  await f.show()
  await eventually(()=>!f.view.reloadState().busy)
  const line=f.root.querySelector('.chat-sharing'),add=f.root.querySelector('.share-today')
  const input=f.root.querySelector('textarea'),send=f.root.querySelector('.send'),dialog=f.root.querySelector('dialog')
  assert.match(line.innerHTML,/your message, goal and targets\. <strong>Meals: Not shared\./)
  assert.equal(add.hidden,false)
  assert.equal(add.textContent,'Include today’s meals (1)')
  input.value='Private question'
  await send.onclick()
  assert.doesNotMatch(JSON.stringify(f.calls[0].body),/Meal today/)
  await eventually(()=>!f.view.reloadState().busy)

  await add.onclick()
  await eventually(()=>!f.view.reloadState().busy)
  assert.match(line.innerHTML,/<strong>Meals: Today · 1 meal\./)
  assert.equal(add.hidden,true)
  assert.equal(f.calls.length,1,'Including meals must not send anything')
  input.value='Protein today?'
  await send.onclick()
  assert.match(JSON.stringify(f.calls[1].body),/Meal today/)
  assert.doesNotMatch(JSON.stringify(f.calls[1].body),/Meal excluded|Meal selected/)
  await eventually(()=>!f.view.reloadState().busy)

  const current=(await f.history()).initial.chats[0]
  assert.equal(current.choice.period,'today')
  remote={limit:5,chats:[{...current,selected:Date.now()+60000+'-remote',choice:noContext()}]}
  f.view.sync()
  await eventually(()=>/Not shared/.test(line.innerHTML)&&!f.view.reloadState().busy)
  await add.onclick()
  await eventually(()=>!f.view.reloadState().busy)
  input.value='After a synced change'
  await send.onclick()
  assert(dialog.open)
  assert.match(dialog.innerHTML,/sharing settings for this chat changed/)
  assert.equal(f.calls.length,2)
  dialog.querySelector('.review-cancel').onclick()

  globalThis.confirm=()=>true
  t.after(()=>delete globalThis.confirm)
  f.root.querySelector('.new-chat').onclick()
  assert.match(line.innerHTML,/Meals: Not shared/)
})

test('typing works right after New chat with a mouse and while a reply is being saved',async t=>{
  for(const mouse of [true,false]){
    const f=fixture(t,{mouse})
    await f.show()
    const box=f.root.querySelector('textarea')
    let focused=0
    box.focus=()=>{focused++}
    // Record whether the box is usable while a reply streams and while it is saved.
    const seen=[],hidden=name=>f.root.querySelector(name).hidden
    Object.defineProperty(box,'disabled',{get:()=>seen.at(-1)?.disabled,set(disabled){
      seen.push({disabled,replying:!hidden('.stop'),busy:f.root.querySelector('.history').disabled})
    }})
    box.value='Fictional question'
    await f.root.querySelector('.send').onclick()
    assert(seen.some(({disabled,replying})=>replying&&disabled))
    const saving=seen.filter(({replying,busy})=>busy&&!replying)
    assert(saving.length&&saving.every(({disabled})=>!disabled))
    assert.equal(focused,0)
    f.root.querySelector('.new-chat').onclick()
    assert.equal(focused,mouse?1:0)
  }
})

test('Chat has one page heading and announces a finished reply only when it is complete',async t=>{
  const f=fixture(t)
  await f.show()
  assert.equal(f.root.innerHTML.match(/<h1>Chat<\/h1>/g).length,1)
  assert.match(f.root.innerHTML,/<p class="chat-status" role="status">/)
  const status=f.root.querySelector('.chat-status'),input=f.root.querySelector('textarea'),send=f.root.querySelector('.send')
  f.setReply('')
  input.value='Unanswered question'
  await send.onclick()
  assert.doesNotMatch(status.textContent,/ready/)
  assert(f.root.querySelector('.chat-error').textContent)
  f.setReply('Synthetic reply')
  await send.onclick()
  assert.equal(status.textContent,'Reply ready.')
  f.root.querySelector('.new-chat').onclick()
  assert.equal(status.textContent,'')
})

test('agreeing to lose one chat never releases a held sync that would delete others',async t=>{
  const {api,chats}=fakeDrive()
  const remote=await api.sync({events:[change([],crypto.randomUUID(),meal)],keys,writer:crypto.randomUUID(),check(){}})
  const place={...remote,keys,folder:remote.verified.folder},writer=crypto.randomUUID()
  const f=fixture(t,{mode:'drive',anchored:true,initial:{...mergeChats({limit:5,chats:savedChats(5,'Local')}),deviceOnly:false},
    syncHistory:(history,check,approveRemoval)=>api.syncChats({...place,writer,history,check,approveRemoval})})
  await f.seed()
  await f.show()
  // This device has synced before, without anyone choosing a limit.
  await eventually(()=>chats().length===1&&!f.view.reloadState().busy)
  await api.syncChats({...place,writer:crypto.randomUUID(),history:mergeChats({limit:'all',chats:savedChats(5,'Remote')}),check(){}})
  const other=chats()[1]
  // An older client uploaded its copy with the default limit and no choice.
  other.contents=await seal(mergeChats({limit:5,chats:savedChats(5,'Remote')}),keys,chatPurpose)
  other.version='2'
  f.view.sync()
  const notice=f.root.querySelector('.chat-held'),dialog=f.root.querySelector('dialog')
  await eventually(()=>notice.hidden===false&&!f.view.reloadState().busy)

  f.root.querySelector('textarea').value='Sixth question'
  await f.root.querySelector('.send').onclick()
  assert.match(dialog.innerHTML,/Local chat 4/)
  assert.doesNotMatch(dialog.innerHTML,/Remote chat/)
  await dialog.querySelector('.keep-latest').onclick()
  await eventually(()=>!f.view.reloadState().busy)
  f.view.sync()
  await eventually(()=>!f.view.reloadState().busy)
  assert.equal(notice.hidden,false,'The other chats still need their own answer')
  const own=await unseal(chats()[0].contents,keys,chatPurpose)
  assert(!own.deleted.some(id=>id.startsWith('Remote')))

  f.root.querySelector('.chat-held button').onclick()
  assert.match(dialog.innerHTML,/these 5 chats[\s\S]*Remote chat 0/)
  await dialog.querySelector('.keep-all').onclick()
  await eventually(()=>notice.hidden===true&&!f.view.reloadState().busy)
  const saved=(await f.history()).initial
  assert.equal(saved.chats.filter(c=>c.id.startsWith('Remote')).length,5)
  assert.deepEqual(saved.deleted,['Local4'])
})

test('an older chat is ready for typing with a mouse once its list has closed',async t=>{
  for(const mouse of [true,false]){
    const f=fixture(t,{mouse,initial:mergeChats({limit:5,chats:savedChats(2,'Local')})})
    await f.seed()
    await f.show()
    const dialog=f.root.querySelector('dialog'),opened=[]
    f.root.querySelector('.history').onclick()
    f.root.querySelector('textarea').focus=()=>opened.push(dialog.open)
    dialog.querySelector('.chat-list').onclick({target:{closest:()=>({dataset:{index:'1'}})}})
    assert.deepEqual(opened.map(Boolean),mouse?[false]:[])
  }
})

test('opening Chat is ready for typing with a mouse only, and stays quiet afterwards',async t=>{
  for(const mouse of [true,false]){
    const f=fixture(t,{mouse})
    await f.show()
    const input=f.root.querySelector('textarea')
    let focused=0,inside=false
    input.focus=()=>{focused++}
    const main={contains:()=>inside,replaceChildren(){inside=true}}
    f.document.querySelector=()=>({})
    f.view.show(main,file=>file)
    assert.equal(focused,0,'An open window keeps the cursor')
    inside=false
    f.document.querySelector=()=>null
    f.view.show(main,file=>file)
    assert.equal(focused,mouse?1:0)
    f.view.show(main,file=>file)
    assert.equal(focused,mouse?1:0,'A background refresh must not move the cursor')
  }
})

test('New chat during a reply says why it waits and keeps the conversation',async t=>{
  const f=fixture(t)
  await f.show()
  const find=s=>f.root.querySelector(s),button=find('.new-chat')
  find('textarea').value='Fictional question'
  const sending=find('.send').onclick()
  assert.equal(button.disabled,false)
  assert.equal(button.getAttribute('aria-disabled'),'true')
  button.onclick()
  assert.match(find('.chat-status').textContent,/^Wait for this reply or choose Stop/)
  await sending
  assert.equal(button.getAttribute('aria-disabled'),'false')
  assert.equal((await f.history()).initial.chats.length,1)
})
