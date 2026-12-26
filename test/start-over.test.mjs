import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {blockStore} from './block-store.mjs'
import {runInNewContext} from 'node:vm'
import {change,derive,importMaterial,material,openJournalFile,seal} from '../src/core.mjs'
import {savedMeals} from '../src/journal.mjs'
import {describeBackup,exportBackup,planRestore,readBackup} from '../src/journal-backup.mjs'
import {passphraseSetup} from '../src/journal-passphrase.mjs'
import {markSweep,openLocal,saveLocal,sweepBlocks} from '../src/local-journal.mjs'
import {planLocalDeletion,purgeLocalData} from '../src/local-deletion.mjs'
import {maximumSuffix} from '../src/maximum-privacy.mjs'
import {recoveryPanel} from '../src/password-recovery.mjs'
import {createCounts} from '../src/counts.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const code=app.slice(app.indexOf('let checkedBackup,startingOver'),app.indexOf("$('passwordRecovery').oncancel"))
const root='menumoir-pwa-v1:/',pass='Fictional forgotten password'
const keys=await derive(pass)
const events=[change([],crypto.randomUUID(),{name:'Test oats',notes:'',local:'2026-02-03T10:00',zone:'UTC',source:'manual',amounts:{kcal:180}})]
const blob=await seal(events,keys)
const backupPass='Fictional backup orchard',backup=await seal([...events,change([],crypto.randomUUID(),{...events[0].value,name:'Test tofu'})],await derive(backupPass))
const file=text=>({size:text.length,text:async()=>text})

function elements(){
  const map=new Map()
  const make=id=>{
    if(!map.has(id)){
      const classes=new Set()
      map.set(id,{id,hidden:false,value:'',textContent:'',open:false,focus(){},reset(){},querySelector:()=>map.get('formError')||make('formError'),replaceChildren(){},children:[],
        classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name),has:name=>classes.has(name)},
        showModal(){this.open=true},close(){this.open=false;this.onclose?.()}})
    }
    return map.get(id)
  }
  return make
}
function fixture(saved={},extra={},io=blockStore()){
  const values=new Map(Object.entries({[root]:JSON.stringify({mode:'local',blob,...saved}),...extra}))
  const localStorage={key:i=>[...values.keys()][i]??null,get length(){return values.size},getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const files=[],opened=[],erased=[],$=elements()
  const ctx={$,localStorage,root,slot:root,snapshot:values.get(root),keys:null,metadata:{id:'old'},busy:false,recoveryPanel,maximumSuffix,
    counts:createCounts({product:'menumoir',allowed:()=>false},{localStorage}),
    describeBackup,readBackup,planRestore,savedMeals,importMaterial,crypto,navigator:{},
    exportBackup:snapshot=>exportBackup(snapshot,undefined,undefined,io),
    saveLocal:options=>saveLocal({...options,io,threshold:ctx.threshold}),openLocal:(snapshot,keys)=>openLocal(snapshot,keys,io),
    markSweep:(old,fresh)=>markSweep(old,fresh,localStorage),sweepBlocks:()=>sweepBlocks(localStorage,io),
    checkCopy(){if(ctx.snapshot!==(values.get(ctx.slot)||''))throw Error('Journal changed in another tab. Try again.')},
    retired:()=>false,pendingRemoval:()=>null,recoveryAccount:()=>extra.linked,rotationSlot:()=>root+':password-rotation:x',
    planLocalDeletion:options=>planLocalDeletion({...options,storage:localStorage}),
    async purgeLocalData(options){
      if(ctx.failing)throw Error('Could not finish clearing this browser.')
      if(ctx.full)localStorage.setItem=()=>{throw Error('Quota')}
      const done=(await import('node:timers/promises')).setImmediate
      await purgeLocalData({...options,storage:localStorage,
        session:{getItem:()=>null,removeItem(){}},range:{bound:()=>null},locks:null,
        indexedDB:{open(){
          const request={}
          void done().then(()=>{
            const tx={objectStore:()=>({delete(){}})}
            request.result={transaction:()=>tx,close(){}}
            request.onsuccess()
            tx.oncomplete()
          })
          return request
        }}})
      erased.push(options.plan)
    },
    downloadFile:(...args)=>files.push(args),forgetDrive(){},offerRecovery(){},preferences(){},
    startScreen(){ctx.snapshot=values.get(root)||''},
    async openJournal(...args){opened.push((await openLocal(ctx.snapshot,await importMaterial(args[3].recoveryMaterial),io)).events)},
    async task(form,run){try{await run()}catch(error){(form===$('protection')?$('formError'):$('recoveryError')).textContent=error.message}}}
  ctx.setupPassphrase=passphraseSetup($,({newPass})=>ctx.task($('protection'),async()=>ctx.replace(await material(newPass))))
  runInNewContext(code+';this.ui=recoveryUI;this.replace=replaceLocked',ctx)
  const open=(options={})=>ctx.ui.choices({face:false,google:false,drive:false,fresh:!ctx.startOverBlock(),blocked:ctx.startOverBlock(),...options})
  const submit=()=>$('recoveryForm').onsubmit({preventDefault(){}})
  const check=(text,secret)=>{
    $('recoveryBackupFile').files=text===undefined?[]:[file(text)]
    $('recoveryBackupPass').value=secret
    return submit()
  }
  const setPassword=async value=>{
    $('newPass').value=$('repeatPass').value=value
    await $('protection').onsubmit({preventDefault(){}})
  }
  return {ctx,io,$,values,files,opened,erased,open,submit,check,setPassword}
}

test('a forgotten Password explains the loss and offers a download, a restore and a new journal',async()=>{
  const f=fixture(),{$}=f
  f.open()
  assert.equal($('recoveryTitle').textContent,'Forgot your Password?')
  assert.match($('recoveryLost').textContent,/nobody can read the entries.*including OpenDoers.*No reset method.*restore a backup if you know the Password it had.*or start a new journal/)
  assert(!$('recoveryFresh').hidden&&!$('recoveryRestore').hidden)
  $('recoveryFresh').onclick()
  assert(!$('recoveryErase').hidden&&$('recoveryChoices').hidden&&$('recoveryConsent').required)
  await $('recoveryDownload').onclick()
  assert.equal(f.files[0][2],'enc')
  assert.deepEqual((await openJournalFile(f.files[0][0],pass)).events,events)
  assert.match($('recoveryDownloaded').textContent,/Check your downloads/)
  assert.equal(f.erased.length,0)
})

test('a wrong Password, a damaged or unrelated file and no file keep the locked journal and stay on the backup step',async()=>{
  const f=fixture(),{$,values}=f,before=[...values]
  f.open()
  $('recoveryRestore').onclick()
  assert(!$('recoveryBackup').hidden&&$('recoveryErase').hidden&&$('recoveryBackupFile').required)
  const envelope=JSON.parse(backup),damaged=JSON.stringify({...envelope,data:'AAAA'+envelope.data.slice(4)})
  for(const [text,secret,message] of [[undefined,backupPass,/Choose an encrypted journal backup/],[backup,'Fictional wrong orchard',/does not open this backup, or the file is damaged/],
    [damaged,backupPass,/does not open this backup, or the file is damaged/],[backup.slice(0,60),backupPass,/damaged or incomplete/],['Fictional notes',backupPass,/Choose an encrypted journal backup/],
    ['{"v":1}',backupPass,/Choose an encrypted journal backup/],[await seal([{rev:'future'}],await derive(backupPass)),backupPass,/Update Menumoir/]]){
    $('recoveryError').textContent=''
    await f.check(text,secret)
    assert.match($('recoveryError').textContent,message)
    if(text!==undefined)assert.match($('recoveryError').textContent,/locked journal is unchanged/)
    assert($('recoveryErase').hidden&&!$('recoveryBackup').hidden)
  }
  // Choosing the file checks its kind before any Password is typed.
  const choose=text=>$('recoveryBackupFile').onchange({target:{files:[file(text)],focus(){}}})
  await choose('Fictional notes')
  assert.match($('recoveryError').textContent,/Choose an encrypted journal backup/)
  await choose(backup)
  assert.equal($('recoveryError').textContent,'')
  assert($('recoveryErase').hidden)
  assert.deepEqual([[...values],f.erased,f.opened],[before,[],[]])
})

for(const restore of [true,false])test((restore?'restoring a backup':'starting over')+' erases only after the new Password, then opens the verified journal',async()=>{
  const privacy=JSON.stringify({enabled:true}),f=fixture({},{[root+maximumSuffix]:privacy,[root+':recovery-offer']:'seen',[root+':device-credential:gemini']:'old key',
    'od.counts.v1':'enabled','od.counts.days.v1':'days'}),{$,values}=f,before=[...values]
  f.open()
  $(restore?'recoveryRestore':'recoveryFresh').onclick()
  if(restore){
    await f.check(backup,backupPass)
    assert.match($('recoveryIntro').textContent,/Backup checked\. It holds 2 meals \(Feb 3, 2026\)\./)
  }
  assert(!$('recoveryErase').hidden&&$('recoveryConsent').required)
  await f.submit()
  assert.match($('recoveryError').textContent,/checkbox/)
  $('recoveryConsent').checked=true
  await f.submit()
  assert($('protect').open&&!$('passwordRecovery').open)
  assert($('protectNext').classList.has('danger'))
  assert.equal($('protectNext').textContent,restore?'Erase and restore':'Erase and start new')
  await f.setPassword('short')
  assert.deepEqual([[...values],f.erased],[before,[]])
  await f.setPassword('Fictional new orchard')
  assert.deepEqual(f.erased.map(plan=>plan.blocks),[[]])
  const saved=JSON.parse(values.get(root))
  assert.equal(saved.mode,'local')
  const content=(await openJournalFile(saved.blob,'Fictional new orchard')).events
  assert.equal(content.length,restore?2:0)
  assert.deepEqual(f.opened,[content])
  assert.equal(values.get(root+maximumSuffix),privacy)
  assert(!values.has('od.counts.v1')&&!values.has('od.counts.days.v1'))
  assert.equal(values.get(root+':device-credential:gemini'),undefined)
})

test('leaving, another tab, a failed erase or full storage midway keeps the locked journal',async()=>{
  const ready=async(f=fixture())=>{
    f.open()
    f.$('recoveryRestore').onclick()
    await f.check(backup,backupPass)
    f.$('recoveryConsent').checked=true
    return f
  }
  let f=await ready(),before=f.values.get(root)
  f.ctx.ui.close()
  assert.equal(f.values.get(root),before)
  // A closed screen forgets the checked backup.
  f.open()
  f.$('recoveryRestore').onclick()
  assert(f.$('recoveryErase').hidden)

  f=await ready()
  await f.submit()
  f.ctx.setupPassphrase.cancel()
  assert.deepEqual([f.values.get(root),f.erased],[before,[]])

  f=await ready()
  await f.submit()
  f.values.set(root,before+' ')
  await f.setPassword('Fictional new orchard')
  assert.match(f.$('formError').textContent,/another tab/)
  assert.deepEqual([f.values.get(root),f.erased],[before+' ',[]])

  f=await ready()
  await f.submit()
  f.ctx.failing=true
  await f.setPassword('Fictional new orchard')
  assert.match(f.$('formError').textContent,/Could not finish/)
  assert.equal(f.values.get(root),before)

  f=await ready()
  await f.submit()
  f.ctx.full=true
  await f.setPassword('Fictional new orchard')
  assert.match(f.$('formError').textContent,/storage is full.*still here/)
  assert.equal(f.values.get(root),before)
  assert.deepEqual((await openJournalFile(JSON.parse(f.values.get(root)).blob,pass)).events,events)
})

test('synced and linked journals explain why they cannot start over while locked',()=>{
  for(const [saved,extra,message] of [[{mode:'drive'},{},/Google Drive/],[{},{linked:'owner'},/linked Google account/],
    [{},{[root+':password-rotation:x']:'queued'},/linked Google account/]]){
    const f=fixture(saved,extra)
    f.open({google:true,drive:saved.mode==='drive',linked:saved.mode!=='drive'})
    assert.match(f.$('recoveryLost').textContent,message)
    assert(f.$('recoveryFresh').hidden&&f.$('recoveryRestore').hidden)
    assert.equal(f.$('recoveryTitle').textContent,'Reset password')
  }
})

test('a journal that never used Google does not lead with it, but older links stay reachable',()=>{
  const f=fixture()
  f.open({google:true})
  assert.equal(f.$('recoveryTitle').textContent,'Forgot your Password?')
  assert.equal(f.$('recoveryGoogle').textContent,'I set up security questions with Google')
  f.open({google:true,drive:true})
  assert.equal(f.$('recoveryGoogle').textContent,'Continue with Google')
  assert.match(f.$('recoveryIntro').textContent,/only if you set up security questions earlier\..*Nothing is deleted by signing in/)
})

const owner='a'.repeat(64),label='local-first@example.org'
function syncedFixture({copy=true,segmented=false}={}){
  const f=fixture({mode:'drive',account:owner,...(segmented&&{segmented})}),{ctx}=f
  if(!copy){f.values.delete(root);ctx.snapshot=''}
  Object.assign(ctx,{account:owner,metadata:{id:owner,label},sameTab:()=>true,refresh:{reset(){}},deletionGrant:'',jobs:[],
    cloud:{available:()=>true,grant:()=>({ticket:'fresh ticket'})},recoverySession:()=>ctx.expired?null:{account:owner},
    deletionLock:run=>run(),resetJournal(){ctx.ui.close()},startDeletion:(_,job)=>({id:'job',...job}),
    runDeletion:async job=>ctx.jobs.push({job,grant:ctx.deletionGrant})})
  ctx.$('storage').value='drive'
  runInNewContext(app.slice(app.indexOf('function lockedOwner('),app.indexOf("$('passwordRecovery').oncancel"))+
    app.slice(app.indexOf('async function removeJournal('),app.indexOf('\n}\n',app.indexOf('async function removeJournal('))+3),ctx)
  ctx.ui.lost({label,copy})
  return f
}

test('a synced journal that cannot be reset is deleted only through the tick box and the deletion path',async()=>{
  for(const segmented of [false,true]){
    const f=syncedFixture({segmented}),{ctx,$}=f
    assert.match($('recoveryIntro').textContent,/local-first@example\.org has no security questions.*another device or browser where it still opens.*To keep everything as it is, choose Cancel/)
    assert($('recoveryErase').hidden)
    f.submit()
    assert.match($('recoveryIntro').textContent,/also from your other devices.*only on one device are lost.*sign in once more/)
    assert.match($('recoveryConsentText').textContent,/from Google Drive and this browser/)
    $('recoveryConsent').checked=false
    f.submit()
    assert.deepEqual([ctx.jobs,$('recoveryError').textContent],[[],'Select the checkbox to confirm.'])
    $('recoveryConsent').checked=true
    await f.submit()
    const [{job,grant}]=ctx.jobs
    assert.deepEqual([job.slot,job.account,job.drive,job.kind,job.plans.length,grant],[root,owner,true,'data',1,'fresh ticket'])
    // Nothing leaves this browser before the deletion path confirms Drive.
    assert.deepEqual([f.erased,JSON.parse(f.values.get(root)).blob],[[],blob])
    assert.equal(f.values.get(root+':logout'),'job')
    // The blocks cannot be listed without the key, so they are marked instead.
    assert.equal([...f.values.keys()].some(key=>/sweep/.test(key)),segmented)
  }
})

test('an expired sign-in, another account or a changed copy deletes nothing',async()=>{
  for(const change of [ctx=>{ctx.expired=true},ctx=>{ctx.metadata.id='b'.repeat(64)},ctx=>{ctx.keys=keys},
    ctx=>{ctx.localStorage.setItem(root,'changed elsewhere')}]){
    const f=syncedFixture(),{ctx,$}=f
    f.submit()
    $('recoveryConsent').checked=true
    change(ctx)
    await f.submit()
    assert.deepEqual(ctx.jobs,[])
    assert.match($('recoveryError').textContent,/Nothing was deleted|another tab/)
    assert.equal(f.values.has(root+':logout'),false)
  }
})

test('a new device offers no copy to download',async()=>{
  const f=syncedFixture({copy:false})
  f.submit()
  assert(f.$('recoveryDownload').hidden)
  f.$('recoveryConsent').checked=true
  await f.submit()
  assert.equal(f.ctx.jobs[0].job.plans[0].hash,null)
})

// A locked journal above the size kept in one piece.
async function largeFixture(rows=lots,extra={}){
  const io=blockStore()
  const saved=JSON.parse(await saveLocal({slot:root,snapshot:'',storage:{getItem:()=>null,setItem(){}},io,events:rows,keys,metadata:{mode:'local'}}))
  assert.equal(saved.segmented,true)
  return Object.assign(fixture(saved,extra,io),{before:JSON.stringify(saved),old:new Map(io.blocks)})
}
const lots=Array.from({length:4000},(_,i)=>change([],crypto.randomUUID(),{...events[0].value,name:'Test oats '+i,notes:'Fictional note '.repeat(20)}))

test('a large locked journal offers the same steps, and its copy restores with the old Password',async()=>{
  const f=await largeFixture(),{$,values,io}=f
  // Leftovers of this journal are erased too. Another journal is not touched.
  const other=crypto.randomUUID(),left=crypto.randomUUID()
  await io.write([[left,await seal([],keys)],[other,await seal([],await derive('Fictional other journal'))]])
  f.open()
  assert(!$('recoveryFresh').hidden&&!$('recoveryRestore').hidden)
  $('recoveryFresh').onclick()
  await $('recoveryDownload').onclick()
  const [copy,,extension]=f.files[0]
  assert.equal(extension,'enc')
  $('recoveryConsent').checked=true
  await f.submit()
  assert.equal(values.get(root),f.before)
  await f.setPassword('Fictional new orchard')
  assert.deepEqual(f.opened,[[]])
  assert.deepEqual([...io.blocks.keys()],[other])
  assert.equal(values.get('menumoir-journal-sweep-v1'),undefined)

  // The new journal is locked as well. Restore the large copy over it.
  const next=fixture(JSON.parse(values.get(root)),{},io)
  next.open()
  next.$('recoveryRestore').onclick()
  for(const [text,secret] of [[copy,'Fictional wrong orchard'],[copy.slice(0,-1),pass]]){
    await next.check(text,secret)
    assert.match(next.$('recoveryError').textContent,/damaged.*locked journal is unchanged/)
  }
  await next.check(copy,pass)
  assert.match(next.$('recoveryIntro').textContent,/It holds 4000 meals \S/)
  next.$('recoveryConsent').checked=true
  await next.submit()
  await next.setPassword('Fictional third orchard')
  assert.deepEqual(next.opened,[lots])
  const saved=JSON.parse(next.values.get(root))
  assert.equal(saved.segmented,true)
  const salt=JSON.parse(saved.blob).salt
  assert.equal([...io.blocks].filter(([id])=>id!==other).every(([,value])=>JSON.parse(value).salt===salt),true)
})

test('an interruption leaves a complete old or new large journal and the next start clears the rest',async()=>{
  const ready=async()=>{
    const f=await largeFixture()
    f.ctx.threshold=1
    f.open()
    f.$('recoveryRestore').onclick()
    await f.check(backup,backupPass)
    f.$('recoveryConsent').checked=true
    await f.submit()
    return f
  }
  const oldIntact=async f=>{
    assert.equal(f.values.get(root),f.before)
    assert.deepEqual((await openLocal(f.before,pass,f.io)).events,lots)
  }
  // Failures while the page stays open.
  for(const break_ of [f=>{f.ctx.failing=true},f=>{f.ctx.full=true},f=>{f.io.write=async()=>{throw Error('Storage failed')}}]){
    const f=await ready()
    break_(f)
    await f.setPassword('Fictional new orchard')
    assert.notEqual(f.$('formError').textContent,'')
    await oldIntact(f)
    assert.deepEqual([...f.io.blocks.keys()],[...f.old.keys()])
  }
  // The page is gone before the new journal is saved: nothing after that runs.
  let f=await ready()
  const sweep=f.ctx.sweepBlocks
  f.ctx.sweepBlocks=async()=>{}
  f.ctx.failing=true
  await f.setPassword('Fictional new orchard')
  assert(f.io.blocks.size>f.old.size)
  await sweep()
  await oldIntact(f)
  assert.equal(f.io.blocks.size,f.old.size)

  // The page is gone right after the new journal is saved.
  f=await ready()
  f.ctx.sweepBlocks=async()=>{}
  await f.setPassword('Fictional new orchard')
  assert(f.io.blocks.size>f.old.size)
  await sweepBlocks({key:i=>[...f.values.keys()][i]??null,get length(){return f.values.size},getItem:k=>f.values.get(k)??null,setItem:(k,v)=>f.values.set(k,v),removeItem:k=>f.values.delete(k)},f.io)
  assert.equal((await openLocal(f.values.get(root),'Fictional new orchard',f.io)).events.length,2)
  assert(![...f.old.keys()].some(id=>f.io.blocks.has(id)))
})

test('blocks stay while another saved copy uses them, then go',async()=>{
  const twin=root+':account:'+'a'.repeat(64),f=await largeFixture()
  f.values.set(twin,JSON.stringify({...JSON.parse(f.before),mode:'drive'}))
  f.open()
  f.$('recoveryFresh').onclick()
  f.$('recoveryConsent').checked=true
  await f.submit()
  await f.setPassword('Fictional new orchard')
  assert.deepEqual(f.opened,[[]])
  assert.deepEqual((await openLocal(f.values.get(twin),pass,f.io)).events,lots)
  f.values.delete(twin)
  await f.ctx.sweepBlocks()
  assert.equal(f.io.blocks.size,0)
})
