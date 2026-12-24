import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,unseal,seal,openJournalFile} from '../src/core.mjs'
import {exportBackup} from '../src/journal-backup.mjs'
import {readableJournal} from '../src/exports.mjs'
import {activityPanel,localActivity,describeActivity} from '../src/privacy-activity.mjs'

const [keys,next]=await Promise.all(['Fictional old phrase','Fictional new phrase'].map(pass=>derive(pass)))
const detail={provider:'vip',feature:'chat',photos:true,context:false}
const fixture=()=>{
  const data=new Map()
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
  const open=(slot='demo',key=keys,current=()=>true,locks)=>localActivity(storage,slot,key,current,locks)
  return {data,storage,open}
}

test('off by default, only enumerated details survive encryption, newest 50, no journal writes',async()=>{
  const {data,open}=fixture(),log=open()
  const snapshot=JSON.stringify({blob:await seal([],keys)})
  data.set('demo',snapshot)
  assert.equal(log.enabled(),false)
  assert.equal(await log.record('unlock'),false)
  assert.equal(data.size,1)
  await log.setEnabled(true)
  const marker='synthetic-sensitive-value'
  for(const item of [null,{...detail,photos:[marker]},{...detail,context:marker},{...detail,provider:'constructor'},{...detail,feature:'__proto__'}])
    assert.equal(await log.record('ai',item),false)
  assert.equal(await log.record(marker),false)
  assert.equal(await log.record('ai',{...detail,at:42,key:marker,email:marker,chat:marker}),true)
  const raw=data.get(log.name)
  for(const field of [marker,'photos','context','feature','provider','chat','vip'])assert(!raw.includes('"'+field+'"'))
  const {blob}=JSON.parse(raw)
  const [event]=await unseal(blob,keys,'Menumoir:activity:v1:demo')
  assert.equal(event.at%60000,0)
  assert.deepEqual(event,{kind:'ai',at:event.at,...detail})
  assert.equal(describeActivity(event),'Chat → OpenDoers → OpenAI (VIP) · Photos')
  await assert.rejects(openJournalFile(blob,keys))
  const kinds=['sync','chats','enc','backup','json','csv','recover','unlock']
  const sent=Array.from({length:55},(_,i)=>kinds[i%kinds.length])
  assert((await Promise.all(sent.map(kind=>log.record(kind)))).every(Boolean))
  assert.deepEqual((await open().list()).map(item=>item.kind),sent.slice(-50).reverse())
  assert.equal(data.get('demo'),snapshot)
  const backup=await exportBackup(snapshot,[],keys)
  assert.deepEqual((await openJournalFile(backup,keys)).events,[])
  for(const format of ['json','csv'])assert.doesNotMatch(readableJournal([],format),/activity|unlock|recover|synthetic-sensitive-value/i)
})

test('activity cannot move to another journal with the same key or be read by a different key',async()=>{
  const {open,data}=fixture(),a=open(),b=open('second')
  await a.setEnabled(true)
  await a.record('json')
  assert.deepEqual(await b.list(),[])
  assert.equal(b.enabled(),false)
  data.set(b.name,data.get(a.name))
  await assert.rejects(b.list())
  await assert.rejects(open('demo',next).list())
  await assert.rejects(b.record('csv'))
  await b.clear()
  assert.deepEqual(await b.list(),[])
  assert.equal((await a.list())[0].kind,'json')
})

test('clearing, disabling, re-enabling or ending a session invalidates queued writes and stale reads',async()=>{
  const {open}=fixture(),other=open()
  let current=true
  const {promise,resolve}=Promise.withResolvers()
  const log=open('demo',keys,()=>current,{request:async(name,run)=>{await promise;return run()}})
  await other.setEnabled(true)
  await other.record('sync')
  const delayed=log.record('json'),pending=log.list()
  await other.setEnabled(false)
  assert.equal(await pending,undefined)
  assert.equal((await other.list())[0].kind,'sync')
  assert.equal(await log.record('enc'),false)
  await other.setEnabled(true)
  const delayedAgain=log.record('ai',detail)
  await other.clear()
  resolve()
  assert.deepEqual(await Promise.all([delayed,delayedAgain]),[false,false])
  assert.deepEqual(await other.list(),[])
  const fresh=log.record('csv')
  current=false
  assert.equal(await fresh,false)
  assert.deepEqual(await other.list(),[])
  await assert.rejects(log.setEnabled(true))
})

test('clear during encryption invalidates the write and a storage failure does not break later actions',async()=>{
  const {open,storage}=fixture(),log=open(),other=open()
  await log.setEnabled(true)
  const pending=log.record('json')
  await Promise.resolve()
  await Promise.resolve()
  await other.clear()
  assert.equal(await pending,false)
  assert.deepEqual(await log.list(),[])
  const save=storage.setItem
  storage.setItem=()=>{throw Error('Full')}
  await assert.rejects(log.record('backup'),/Full/)
  storage.setItem=save
  assert.equal(await log.record('backup'),true)
  assert.equal((await log.list()).length,1)
})

function panelFixture(t){
  const {storage,open,data}=fixture()
  const controls={}
  const element=()=>({children:[],replaceChildren(){this.children=[]},append(...items){this.children.push(...items)}})
  const get=id=>controls[id]??=element()
  globalThis.window=new EventTarget()
  globalThis.document=Object.assign(new EventTarget(),{getElementById:get,createElement:element})
  t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.confirm})
  let state={slot:'demo',keys,valid:true}
  const panel=activityPanel({storage,session:()=>state})
  panel.open()
  return {storage,open,data,panel,get,state}
}

test('panel listens only while unlocked and drops old ciphertext on key rotation',async t=>{
  const {storage,open,data,panel,state}=panelFixture(t)
  const send=()=>document.dispatchEvent(new CustomEvent('menumoir:ai-dispatch',{detail}))
  const log=open()
  await log.setEnabled(true)
  const saved=Promise.withResolvers(),save=storage.setItem
  storage.setItem=(k,v)=>{save(k,v);saved.resolve()}
  send()
  await saved.promise
  assert.equal((await log.list())[0].provider,'vip')
  const before=data.get(log.name)
  panel.close()
  send()
  assert.equal(data.get(log.name),before)
  state.keys=next
  await panel.open(true)
  const rotated=open('demo',next)
  assert.equal(rotated.enabled(),true)
  assert.deepEqual(await rotated.list(),[])
  await rotated.record('unlock')
  await assert.rejects(log.list())
  assert.equal((await rotated.list())[0].kind,'unlock')
})

test('controls show empty, disabled, cancellation, confirmed deletion and unavailable states',async t=>{
  const {storage,open,data,panel,get}=panelFixture(t)
  const log=open(),toggle=get('activityEnabled'),clear=get('clearActivity'),list=get('activityList')
  const feedback=get('activityFeedback')
  get('activityPanel').open=true
  await get('activityPanel').ontoggle()
  assert.match(feedback.textContent,/No activity/)
  toggle.checked=true
  await toggle.onchange()
  await log.record('ai',detail)
  toggle.checked=false
  await toggle.onchange()
  assert.equal(log.enabled(),false)
  assert.equal(list.children.length,1)
  assert.match(list.children[0].children[0],/Chat.*VIP.*Photos/)
  globalThis.confirm=()=>false
  await clear.onclick()
  assert.equal((await log.list()).length,1)
  globalThis.confirm=()=>true
  await clear.onclick()
  assert.equal(list.children.length,0)
  assert.equal(data.size,0)
  data.set(log.name,'damaged')
  await panel.refresh()
  assert.match(feedback.textContent,/Could not read/)
  await clear.onclick()
  assert.equal(data.size,0)
  storage.setItem=()=>{throw Error('private diagnostic')}
  toggle.checked=true
  await toggle.onchange()
  assert.equal(toggle.checked,false)
  assert.match(feedback.textContent,/Could not save/)
  assert.doesNotMatch(feedback.textContent,/private diagnostic/)
})

test('another tab disabling or clearing at the final storage write cannot be overwritten',async()=>{
  for(const action of ['disable','clear']){
    const {open,storage}=fixture(),a=open(),b=open()
    await a.setEnabled(true)
    const save=storage.setItem
    let revoke
    storage.setItem=(name,value)=>{
      // Simulate a second tab acting between the final comparison and write.
      storage.setItem=save
      revoke=action==='clear'?b.clear():b.setEnabled(false)
      save(name,value)
    }
    await a.record('sync')
    await revoke
    assert.equal(b.enabled(),action==='clear')
    if(action==='clear')assert.deepEqual(await b.list(),[])
    else{
      assert.equal(await a.record('unlock'),false)
      assert.equal(a.enabled(),false)
    }
  }
})

test('revocation before a delayed commit prevents a stale tab restoring activity or its preference',async()=>{
  for(const action of ['disable','disable and re-enable','clear','logout']){
    const {open,storage}=fixture(),control=open()
    await control.setEnabled(true)
    await control.record('sync')
    const ready=Promise.withResolvers(),resume=Promise.withResolvers()
    const delayed=open('demo',keys,()=>true,{async request(name,run){
      ready.resolve()
      await resume.promise
      return navigator.locks.request(name,run)
    }})
    const pending=delayed.record('ai',detail)
    await ready.promise
    if(action==='logout'){
      storage.setItem('demo:logout','synthetic')
      await assert.rejects(control.setEnabled(true))
    }else if(action==='clear')await control.clear()
    else{
      await control.setEnabled(false)
      if(action==='disable and re-enable')await control.setEnabled(true)
    }
    const before=storage.getItem(control.name)
    resume.resolve()
    assert.equal(await pending,false)
    assert.equal(storage.getItem(control.name),before)
    assert.equal(control.enabled(),action!=='disable')
    assert.deepEqual((await control.list()).map(row=>row.kind),action==='clear'?[]:['sync'])
  }
})

test('two tabs can append concurrently and all supported AI routes use fixed, content-free labels',async()=>{
  const {open}=fixture(),a=open(),b=open()
  await a.setEnabled(true)
  for(const provider of ['openai','gemini','vip']){
    for(const feature of ['meal','chat','targets','report','repair','test']){
      const saved=await Promise.all([a.record('ai',{provider,feature,photos:false,context:true}),b.record('csv')])
      assert.deepEqual(saved,[true,true])
    }
  }
  const rows=await a.list()
  assert.equal(rows.length,36)
  const labels=rows.filter(row=>row.kind==='ai').map(describeActivity)
  assert.equal(new Set(labels).size,18)
  for(const label of labels)assert.match(label,/ → (OpenAI|Google Gemini|OpenDoers → OpenAI \(VIP\)) · Context$/)
})

test('without Web Locks a browser can still disable and clear, but cannot risk an unlocked write',async()=>{
  const {open}=fixture(),a=open(),b=open('demo',keys,()=>true,null)
  await a.setEnabled(true)
  await a.record('sync')
  assert.equal(b.supported,false)
  assert.equal(await b.record('enc'),false)
  await b.setEnabled(false)
  assert.equal(a.enabled(),false)
  assert.equal((await b.list()).length,1)
  await b.clear()
  assert.deepEqual(await a.list(),[])
  await assert.rejects(b.setEnabled(true))
})

test('encrypted chat download is distinct from journal backup and chat sync and omits chat data',async()=>{
  const {open}=fixture(),log=open()
  await log.setEnabled(true)
  await log.record('chats')
  await log.record('enc')
  assert.equal(await log.record('chats.enc',{title:'Synthetic title',messages:['Synthetic message']}),true)
  assert.equal(await log.record('Synthetic title.chats.enc'),false)
  const rows=await log.list()
  assert.deepEqual(rows.map(describeActivity),[
    'Encrypted chat backup requested','Encrypted backup requested','Chat history checked with Drive'
  ])
  assert.deepEqual(Object.keys(rows[0]).sort(),['at','kind'])
  assert.doesNotMatch(JSON.stringify(rows),/Synthetic/)
})

test('late completions cannot cross recording periods, accounts or sessions',async t=>{
  const {activityScope}=await import('../src/activity-scope.mjs')
  const {open,state,panel}=panelFixture(t),log=open()
  state.account='fictional-account'
  const disabled=activityScope()
  await log.setEnabled(true)
  await disabled('checked')
  await activityScope('different')('identity')
  const current=activityScope(state.account)
  await current('reserved')
  await current('not an approved event')
  assert.deepEqual((await log.list()).map(row=>row.kind),['reserved'])
  await log.clear()
  await current('deleted')
  const beforeLock=activityScope()
  panel.close()
  await panel.open()
  await beforeLock('deletionFailed')
  assert.deepEqual(await log.list(),[])
  await activityScope()('downloaded')
  assert.equal((await log.list())[0].kind,'downloaded')
})

test('OpenAI cleanup independently attempts deletion and checks the exact acknowledgment',async()=>{
  const {release}=await import('../src/background.mjs')
  for(const [reply,ok] of [[{deleted:true,id:'resp_mock'},true],[{deleted:false,id:'resp_mock'},false],
    [{deleted:true,id:'resp_other'},false],[null,false],['offline',false]]){
    const events=[],methods=[]
    const result=await release(async(url,{method})=>{
      methods.push(method)
      if(method==='POST'||reply==='offline')throw Error('unavailable')
      return Response.json(reply,{status:reply?200:500})
    },'inert','resp_mock',true,kind=>events.push(kind))
    assert.equal(result,ok)
    assert.deepEqual(methods,['POST','DELETE'])
    assert.deepEqual(events,['deletion',ok?'deleted':'deletionFailed'])
  }
})

test('member, renewal and reservation results contain only fixed labels and time',async t=>{
  const {membership}=await import('../src/membership.mjs')
  const {exchange}=await import('../src/offline-auth.mjs')
  const {open,state,storage}=panelFixture(t)
  const log=open()
  state.account='private-account'
  await log.setEnabled(true)
  const grant={ticket:'private-ticket',token:'private-token',seconds:3600}
  const member=membership({grant:()=>grant,available:()=>true},{id:state.account},
    async()=>Response.json({granted:true}))
  const settled=Promise.withResolvers(),save=storage.setItem
  let writes=0
  storage.setItem=(name,value)=>{save(name,value);if(++writes===3)settled.resolve()}
  await exchange({ticket:grant.ticket},async()=>Response.json(grant))
  await member.request('reserve',{period:'private-period'})
  await settled.promise
  const entries=await log.list()
  assert.deepEqual(entries.map(row=>row.kind),['reserved','identity','renewed'])
  assert(!JSON.stringify(entries).includes('private-'))
})
