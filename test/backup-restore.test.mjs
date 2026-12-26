import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,change,seal} from '../src/core.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {exportChats,readChats} from '../src/chat-backup.mjs'
import {mergeChats} from '../src/chat-merge.mjs'
import {exportBackup,planRestore,readBackup} from '../src/journal-backup.mjs'
import {view} from '../src/journal.mjs'

const a=await derive('Synthetic source'),b=await derive('Synthetic destination')
const item=change([],crypto.randomUUID(),{name:'Sample',local:'2020-10-10T12:00',zone:'UTC',
  offset:'+00:00',source:'manual',notes:'',amounts:{fiber:0}})
const edit=name=>change([item],item.id,{...item.value,name})
const here=edit('Here'),there=edit('There')
const other=change([],crypto.randomUUID(),item.value)
const original=[item,here,other]
const remote=[item,there,other,change([other],other.id,null)]

test('preview detects conflicts and deletions before an isolated restore with different keys',async()=>{
  const file=await exportBackup(JSON.stringify({segmented:true,blob:'index'}),remote,a)
  const {added,message,next}=await planRestore(original,file,'Synthetic source')
  assert.equal(added,2)
  assert.match(message,/1 item has more than one version/)
  assert.equal(view(original).entries.length,2)
  assert.equal(view(next).entries.length,0)
  assert.equal(view(next).conflicts.size,1)
  let saved=''
  const storage={getItem:()=>saved,setItem:(_,v)=>{saved=v}}
  await saveLocal({storage,slot:'test',snapshot:'',events:next,keys:b,metadata:{mode:'local'}})
  await assert.rejects(openLocal(saved,a))
  const opened=await openLocal(saved,b)
  assert.deepEqual(opened.events,next)
  assert.equal(await exportBackup(saved,opened.events,b),JSON.parse(saved).blob)
  const repeat=await planRestore(opened.events,file,a)
  assert.equal(repeat.added,0)
  assert.equal(repeat.next,opened.events)
})

test('a fresh browser journal can preview and verify a backup with its original passphrase',async()=>{
  const newPass='Fixture birch bamboo bridge'
  const keys=await derive(newPass)
  let saved=''
  const storage={getItem:()=>saved,setItem:(_,value)=>{saved=value}}
  const write=events=>saveLocal({slot:'fresh',storage,snapshot:saved,events,keys,metadata:{mode:'local'}})
  await write([])
  const empty=saved
  const file=await seal([item],a)
  await assert.rejects(planRestore([],file,newPass),/That Password does not open this backup, or the file is damaged/)
  const preview=await planRestore([],file,'Synthetic source')
  assert.match(preview.message,/^Add 1 meal \(Oct 10, 2020\)\?\nMeals in this journal stay as they are\.$/)
  assert.match(preview.done,/1 meal added \(Oct 10, 2020\)\. Close Settings/)
  assert.equal(saved,empty)

  await preview.commit({check(){},save:write,read:async()=>(await openLocal(saved,newPass)).events})
  await assert.rejects(openLocal(saved,'Synthetic source'),/That Password is not correct/)
  const restored=await openLocal(saved,newPass)
  assert.deepEqual(restored.events,[item])
  assert.equal(view(restored.events).entries[0].nutrients.fiber,0)
})

test('restore rejects incomplete or inconsistent backups and flags incompatible history before writing',async()=>{
  const file=await seal(remote,a)
  await assert.rejects(planRestore(original,file,b))
  await assert.rejects(planRestore(original,file.slice(0,-1),a))
  await assert.rejects(planRestore(original,await seal([{...item,value:null}],a),a))
  const old={...other,id:crypto.randomUUID(),rev:crypto.randomUUID(),value:{type:'setting',kind:'goals',data:{fiber:-1}}}
  const preview=await planRestore(original,await seal([old],a),a)
  assert.match(preview.message,/Incompatible items \(goals\)/)
  assert.deepEqual(preview.next.at(-1),old)
  assert.deepEqual(original,[item,here,other])
})

test('the review counts meals and days, and says when a meal or setting here changes',async()=>{
  const meal=(day,id=crypto.randomUUID())=>change([],id,{...item.value,local:day+'T12:00'})
  const target=grams=>({type:'setting',kind:'goals',data:{fiber:grams}})
  const few=[meal('2020-10-12'),meal('2020-10-11'),meal('2020-10-11')]
  const review=async(base,rows)=>planRestore(base,await seal(rows,a),a)
  let plan=await review([item],few)
  assert.match(plan.message,/^Add 3 meals \(Oct 11, 2020; Oct 12, 2020\)\?/)
  plan=await review([item],[...few,meal('2020-11-01'),meal('2021-01-02')])
  assert.match(plan.message,/^Add 5 meals on 4 days \(Oct 11, 2020 to Jan 2, 2021\)\?/)
  assert.doesNotMatch(plan.message+plan.done,/revision|merge|conflict/i)

  plan=await review([item,other],[item,there,few[0]])
  assert.match(plan.message,/^Add 1 meal \(Oct 12, 2020\)\?\n1 meal already here will change[^]*All other meals/)
  assert.match(plan.done,/1 meal added \(Oct 12, 2020\), 1 meal updated/)
  const first=change([],crypto.randomUUID(),target(20)),second=change([first],first.id,target(30))
  assert.match((await review([first],[first,second])).message,/no new meals[^]*Newer targets or settings in the backup replace/)
  assert.doesNotMatch((await review([first,second],[first,item])).message,/replace/)
  assert.match((await review(few,few)).message,/already in this journal\. Nothing was changed/)
})

test('a damaged copy is not reported as the wrong kind of file',async()=>{
  const file=await seal(remote,a),{data,...rest}=JSON.parse(file)
  for(const cut of ['',file.slice(0,30),file.slice(0,60),file.slice(0,-1),JSON.stringify({...rest,data:'!'+data})])
    await assert.rejects(planRestore(original,cut,'Synthetic source'),/^Error: This backup file is damaged or incomplete\. Try another copy\.$/)
  for(const other of ['Fictional notes','[]','null','{"entries":[]}'])
    await assert.rejects(planRestore(original,other,'Synthetic source'),/^Error: Choose an encrypted journal backup/)
  await assert.rejects(planRestore(original,JSON.stringify({...rest,data:'AAAA'+data.slice(4)}),'Synthetic source'),/or the file is damaged/)
})

test('both entry routes expose a separate password form and a review step before merging',async()=>{
  const {bundle}=await import('../build.mjs')
  const site=bundle('')
  for(const file of ['index.html','vip/index.html']){
    const html=site[file]
    const welcome=html.match(/<details id="welcomeRestore">[^]*?<\/details>/)[0]
    assert.match(welcome,/Restore a local backup/)
    assert.match(welcome,/id="startRestore"[^>]*hidden>Create journal for restore/)
    assert.match(welcome,/\.chats\.enc[^<]*Import chats/)
    assert.match(html,/id="restoreIntro" hidden>[^<]*original Password or recovery key to preview/)
    assert.match(html,/<input type="file" id="backup"/)
    const dialog=html.match(/<dialog id="restore"[^]*?<\/dialog>/)?.[0]
    assert.match(dialog,/<input id="restorePass" type="password"[^>]*required/)
    assert.match(dialog,/id="restorePreview" role="status"/)
    assert.match(dialog,/data-close>Cancel/)
    assert.match(dialog,/type="submit">Review backup/)
  }
})

test('a journal backup and a chat backup are told apart, and only a wrong Password is blamed on it',async()=>{
  const journal=await seal(remote,a),chats=await exportChats(mergeChats(),a),pass='Synthetic source'
  await assert.rejects(planRestore(original,chats,pass),/This is a chat backup.*Import chats/)
  await assert.rejects(readChats(journal,pass),/This is a journal backup.*Import backup/)
  await assert.rejects(readChats(await seal([{rev:'future'}],a),pass),/This is a journal backup/)
  for(const [read,file] of [[planRestore.bind(null,original),journal],[planRestore.bind(null,original),chats],[readChats,chats],[readChats,journal]])
    await assert.rejects(read(file,'Another fictional phrase'),/That Password does not open this/)
})

test('importing refuses a wrong file before asking for a Password and shows the name of a good one',async()=>{
  const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
  const code=app.slice(app.indexOf('let restorePlan,'),app.indexOf("$('restore').oncancel"))
  const elements={},$=id=>elements[id]??={id,textContent:'',value:'chosen',files:[],querySelector:()=>$('restoreError'),showModal(){this.open=true}}
  const ctx={$,readBackup,keys:{}}
  runInNewContext(code+';this.plan=value=>value===undefined?restorePlan:restorePlan=value',ctx)
  $('options').open=true
  const choose=async(id,name,text,size=text.length)=>{
    $('restore').open=false
    $(id).files=[{name,size,text:async()=>text}]
    await $(id).onchange({target:$(id)})
    return $('restore').open
  }
  const good=await seal(remote,a)
  for(const [id,status,wanted] of [['backup','backupStatus',/journal backup \(\.enc\)/],['chatBackup','chatBackupStatus',/chat backup \(\.chats\.enc\)/],['portableFile','portableStatus',/transfer file/]]){
    assert.equal(await choose(id,'shopping-list.txt','milk'),false)
    assert.match($(status).textContent,/Could not import “shopping-list\.txt”/)
    assert.match($(status).textContent,wanted)
    assert.equal($(id).value,'')
    assert.equal(await choose(id,'big.enc','milk',1e12),false)
    assert.match($(status).textContent,/too large/)
    assert.equal(await choose(id,'mine.enc',good),true)
    assert.equal($('restoreFile').textContent,'File: mine.enc')
    assert.equal($(status).textContent,'')
  }
  // A reviewed file never carries its approval over to the next one.
  ctx.plan({commit(){}})
  assert.equal(await choose('backup','next.enc',good),true)
  assert.equal(ctx.plan(),undefined)
  // Settings closed while the file was read.
  $('options').open=false
  assert.equal(await choose('backup','mine.enc',good),false)
})
