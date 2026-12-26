import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {change,derive,importMaterial,material,openJournalFile,seal} from '../src/core.mjs'
import {journalLimit} from '../src/api.mjs'
import {savedMeals} from '../src/journal.mjs'
import {exportBackup,planRestore} from '../src/journal-backup.mjs'
import {passphraseSetup} from '../src/journal-passphrase.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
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
function fixture(saved={},extra={}){
  const values=new Map(Object.entries({[root]:JSON.stringify({mode:'local',blob,...saved}),...extra}))
  const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const files=[],opened=[],erased=[],$=elements()
  const ctx={$,localStorage,root,slot:root,snapshot:values.get(root),keys:null,metadata:{id:'old'},busy:false,recoveryPanel,maximumSuffix,
    counts:createCounts({product:'menumoir',allowed:()=>false},{localStorage}),
    exportBackup,planRestore,savedMeals,journalLimit,importMaterial,saveLocal,openLocal,crypto,SyntaxError,
    checkCopy(){if(ctx.snapshot!==(values.get(ctx.slot)||''))throw Error('Journal changed in another tab. Try again.')},
    retired:()=>false,pendingRemoval:()=>null,recoveryAccount:()=>extra.linked,rotationSlot:()=>root+':password-rotation:x',
    planLocalDeletion:options=>planLocalDeletion({...options,storage:localStorage}),
    async purgeLocalData(options){
      if(ctx.failing)throw Error('Could not finish clearing this browser.')
      if(ctx.full)localStorage.setItem=()=>{throw Error('Quota')}
      const done=(await import('node:timers/promises')).setImmediate
      await purgeLocalData({...options,storage:Object.assign(localStorage,{key:i=>[...values.keys()][i]??null,get length(){return values.size}}),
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
    async openJournal(...args){opened.push((await openLocal(ctx.snapshot,await importMaterial(args[3].recoveryMaterial))).events)},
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
  return {ctx,$,values,files,opened,erased,open,submit,check,setPassword}
}

test('a forgotten Password explains the loss and offers a download, a restore and a new journal',async()=>{
  const f=fixture(),{$}=f
  f.open()
  assert.equal($('recoveryTitle').textContent,'Forgot your Password?')
  assert.match($('recoveryLost').textContent,/nobody can read the entries.*including OpenDoers.*No reset method.*restore a backup or start a new journal/)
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
  for(const [text,secret,message] of [[undefined,backupPass,/Choose a journal backup/],[backup,'Fictional wrong orchard',/does not open this backup, or the file is damaged/],
    [damaged,backupPass,/does not open this backup, or the file is damaged/],[backup.slice(0,60),backupPass,/Choose an encrypted journal backup/],
    ['{"v":1}',backupPass,/Invalid encrypted file/],[await seal([{rev:'future'}],await derive(backupPass)),backupPass,/Update Menumoir/]]){
    $('recoveryError').textContent=''
    await f.check(text,secret)
    assert.match($('recoveryError').textContent,message)
    if(text!==undefined)assert.match($('recoveryError').textContent,/locked journal is unchanged/)
    assert($('recoveryErase').hidden&&!$('recoveryBackup').hidden)
  }
  assert.deepEqual([[...values],f.erased,f.opened],[before,[],[]])
})

for(const restore of [true,false])test((restore?'restoring a backup':'starting over')+' erases only after the new Password, then opens the verified journal',async()=>{
  const privacy=JSON.stringify({enabled:true}),f=fixture({},{[root+maximumSuffix]:privacy,[root+':recovery-offer']:'seen',[root+':device-credential:gemini']:'old key',
    'od.counts.v1':'enabled','od.counts.days.v1':'days'}),{$,values}=f,before=[...values]
  f.open()
  $(restore?'recoveryRestore':'recoveryFresh').onclick()
  if(restore){
    await f.check(backup,backupPass)
    assert.match($('recoveryIntro').textContent,/Backup checked\. It holds 2 meals\./)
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

test('synced, linked and large journals explain why they cannot start over while locked',()=>{
  for(const [saved,extra,message] of [[{mode:'drive'},{},/Google Drive/],[{},{linked:'owner'},/linked Google account/],
    [{},{[root+':password-rotation:x']:'queued'},/linked Google account/],[{segmented:true},{},/too large/]]){
    const f=fixture(saved,extra)
    f.open({google:true})
    assert.match(f.$('recoveryLost').textContent,message)
    assert(f.$('recoveryFresh').hidden&&f.$('recoveryRestore').hidden)
    assert.equal(f.$('recoveryTitle').textContent,'Reset password')
  }
})
