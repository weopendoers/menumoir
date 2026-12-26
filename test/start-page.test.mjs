import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {journalName,keptAddress,profiles} from '../src/accounts.mjs'
import {lossAtLogin} from '../src/drive-lost.mjs'
import {loginSecret} from '../src/journal-passphrase.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const part=from=>{const start=app.indexOf(from);assert(start>=0,from);return app.slice(start,app.indexOf('\n}\n',start)+3)}
const line=from=>{const start=app.indexOf(from);assert(start>=0,from);return app.slice(start,app.indexOf('\n',start)+1)}
const root='journal',label='second-person@example.org'

function page({saved={},metadata=null,connected=false,storage='drive',pending=null,slot=root,...extra}={}){
  const nodes=new Map(),values=new Map(Object.entries(saved).map(([key,value])=>[key,JSON.stringify(value)]))
  const $=id=>nodes.get(id)||nodes.set(id,{id,value:'',textContent:'',hidden:false,disabled:false,firstChild:{},reset(){},
    querySelector:()=>$(id+' part'),setAttribute(){},removeAttribute(){}}).get(id)
  $('storage').value=storage
  $('target').value='local'
  const localStorage={get length(){return values.size},key:i=>[...values.keys()][i],getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const context={$,localStorage,root,slot,snapshot:values.get(slot)||'',metadata,keys:null,mode:'local',anchor:'',busy:false,continueMerge:false,
    clientId:'client',cloud:{available:()=>connected,grant:()=>null},driveKept:()=>false,membership:()=>null,viaInvite:false,
    accounts:{back:key=>[...values.keys()].find(other=>other!==key&&!other.endsWith(':address'))},journalName,keptAddress,protectedHere:()=>false,canUseDevice:()=>false,
    passFallback:false,trusted:null,deviceRecord:null,deviceName:'Face ID',loginSecret,displayProof(){},pendingRemoval:()=>pending,
    retired:()=>false,openHere:false,hereOnly:()=>'',lossAtLogin,calls:[],
    forgetDrive(){context.connected=connected=false},startScreen(){context.calls.push(['start',context.slot]);context.snapshot=values.get(context.slot)||''},
    ...extra}
  runInNewContext(line('const browserPlaceFree=')+['function driveControls(','function canStartHere(','function useBrowserPlace(','function canStartRestore(','function storageInfo('].map(part).join('\n'),context)
  context.driveControls()
  runInNewContext(line("  $('greeting').textContent=snapshot?")+line("  $('storage').disabled=!!(snapshot"),context)
  return {$,context,values}
}

test('an unfinished deletion leaves one clearly named action on the start page',()=>{
  const {$}=page({saved:{[root]:{mode:'drive'},other:{mode:'drive'}},pending:{id:'job'}})
  for(const id of ['linkDrive','switchHome','previousHome','openHere','putBack','open','recover','welcomeRestore'])assert.equal($(id).hidden,true,id)
  assert.match($('storageHint').textContent,/when the deletion is finished/)
  assert.match(readFileSync(new URL('../src/index.html',import.meta.url),'utf8'),/id="deletionResume"[^>]*>Finish deleting</)
})

test('connecting shows an unfinished deletion and never continues it unasked',()=>{
  const calls=[],context={busy:false,pendingRemoval:()=>({id:'job'}),showDeletion:job=>calls.push(['show',job.id]),
    retryDeletion:callback=>calls.push(['retry',callback.deletionId])}
  runInNewContext(part('function linkDrive('),context)
  context.linkDrive({})
  context.linkDrive({},true)
  // A sign-in started before the deletion must not continue it either.
  context.linkDrive({},false,{code:'code'})
  assert.deepEqual(calls,[['show','job'],['show','job'],['show','job']])
  context.linkDrive({},false,{code:'code',deletionId:'job'})
  assert.deepEqual(calls[3],['retry','job'])
})

const empty={id:'b',label,count:0}
const other={[root]:{mode:'drive',account:'a'}},b=root+':account:b'

test('an account without a journal is not announced as an existing one',()=>{
  assert.equal(page({metadata:empty,connected:true}).$('greeting').textContent,'Set up your journal')
  assert.equal(page({metadata:{...empty,count:1},connected:true}).$('greeting').textContent,'Open your journal')
})

test('a fixed storage choice says why, and a free place can still be used',()=>{
  const locked=page({saved:other});locked.context.storageInfo()
  assert.equal(locked.$('storage').disabled,true)
  assert.match(locked.$('storageHint').textContent,/unlock it and open Settings → Storage & sync/)
  const taken=page({saved:other,slot:b,metadata:empty,connected:true});taken.context.storageInfo()
  assert.equal(taken.$('storage').disabled,true)
  assert.match(taken.$('storageHint').textContent,/already has a journal without Google Drive/)
  const free=page({saved:{other:{mode:'drive'}},slot:b,metadata:empty,connected:true});free.context.storageInfo()
  assert.equal(free.$('storage').disabled,false)
})

test('restoring a backup beside another journal starts in the free place and keeps that journal',()=>{
  const saved={[b]:{mode:'drive',account:'b'}},f=page({saved,slot:b}),before=[...f.values]
  f.context.storageInfo()
  assert.equal(f.$('startRestore').hidden,false)
  assert.match(f.$('restoreStartHint').textContent,/recovery key it had when it was made.*journal already here stays unchanged/)
  f.context.useBrowserPlace()
  assert.deepEqual([f.context.slot,f.$('storage').value,f.context.metadata],[root,'local',null])
  assert.deepEqual([...f.values],before)
  assert.equal(f.context.canStartRestore(),true)
  // Without a free place, the hint leads through the open journal.
  const full=page({saved:other});full.context.storageInfo()
  assert.equal(full.$('startRestore').hidden,true)
  assert.match(full.$('restoreStartHint').textContent,/Open this journal, then choose Settings/)
})

test('changing the account of a journal being connected never opens another journal',()=>{
  for(const [continueMerge,switching] of [[true,false],[false,true]]){
    const calls=[],context={$:id=>nodes[id],continueMerge,linkDrive:(form,change)=>calls.push(change)},nodes={switchHome:{},login:{}}
    runInNewContext(line("$('switchHome').onclick="),context)
    nodes.switchHome.onclick()
    assert.deepEqual(calls,[switching])
  }
  for(const [mode,connected,switching] of [['local',true,false],['drive',true,true]]){
    const calls=[],nodes={switchAccount:{},preferences:{}},context={$:id=>nodes[id],mode,cloud:{available:()=>connected},linkDrive:(form,change)=>calls.push(change)}
    runInNewContext(line("$('switchAccount').onclick="),context)
    nodes.switchAccount.onclick()
    assert.deepEqual(calls,[switching])
  }
})

test('the sync button says merge only when two journals are joined',()=>{
  for(const [state,text] of [[{found:null},'Sync with Google Drive'],[{found:0},'Copy to Google Drive'],[{found:2},'Merge with Google Drive'],
    [{found:null,anchor:'a'},'Continue syncing'],[{drive:false},'Stop Drive sync']]){
    const node={}
    runInNewContext(line("  $('applyStorage').textContent=drive?"),{$:()=>node,drive:true,anchor:'',found:null,...state})
    assert.equal(node.textContent,text)
  }
})

test('a refused Password is not shown for the other journal',()=>{
  const start=app.indexOf("$('previousHome').onclick=")
  assert.match(app.slice(start,app.indexOf('\n}\n',start)),/slot=fallback\n  \$\('login'\)\.reset\(\)\n  \$\('login'\)\.querySelector\('\.error'\)\.textContent=''/)
})

test('a Password reset returns from Google to the journal it was started for',()=>{
  const boot=app.slice(app.lastIndexOf('\ntry{\n  const pending=returning()'))
  const drive='menumoir:account:'+'b'.repeat(64),values=new Map([['menumoir','{}'],[drive,'{}']])
  const accounts=profiles('menumoir',{getItem:key=>values.get(key)??null})
  for(const [pending,expected] of [[{recoveryAction:'reset',source:drive},drive],[{recoveryAction:'reset',source:'menumoir:grant'},'menumoir'],
    [{recoveryAction:'edit',recoveryOnly:true,source:drive},drive],[{source:drive},'menumoir'],[undefined,'menumoir']]){
    const seen=[],context={returning:()=>pending,accounts,slot:'menumoir',continuation:null,$:()=>({}),
      startScreen(){seen.push(context.slot)},finishLocalRecovery(){},linkDrive(){}}
    runInNewContext(boot,context)
    assert.deepEqual(seen,[expected])
  }
})

test('the locked page tells two Drive journals apart by their shortened addresses',()=>{
  const f=page({saved:{...other,[b]:{mode:'drive',account:'b'}},slot:b})
  f.values.set(root+':address','lo…@example.org')
  f.values.set(b+':address','se…@example.org')
  f.context.driveControls()
  assert.equal(f.$('previousHome').textContent,'Open the Google Drive journal of lo…@example.org')
  assert.equal(f.$('journalOwner').textContent,'This browser has more than one journal. This is the Google Drive journal of se…@example.org.')
})
