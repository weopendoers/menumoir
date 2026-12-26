import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {change,derive,historyExtends,mergeHistory,summary} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {checkMaximum,maximumState,restoreChoices} from '../src/maximum-privacy.mjs'
import {readAIPrivacy} from '../src/ai-privacy.mjs'
import {openLocal,sameJournal,saveLocal} from '../src/local-journal.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end))
const code=section('function readCache(','const loginChanges=')
const slot='menumoir-pwa-v1:fixture',day='2026-02-03'
const keys=await derive('Fictional shared journal')
const other=await derive('Fictional replacement')
const meal=name=>({id:crypto.randomUUID(),version:0,name,notes:'',local:day+'T10:00',zone:'UTC',
  source:'manual',nutrients:{kcal:180}})

// Every tab runs the app's own save path. They share only browser storage.
function browser({locks=true,threshold,mode='local'}={}){
  const values=new Map(),blocks=new Map(),tabs=[]
  const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const io={read:async ids=>ids.map(id=>blocks.get(id)),
    write:async rows=>rows.forEach(([id,value])=>blocks.set(id,value)),remove:async ids=>ids.forEach(id=>blocks.delete(id))}
  let tail=Promise.resolve()
  const navigator=locks?{locks:{request(_,run){const next=tail.then(run);tail=next.catch(()=>{});return next}}}:{}
  async function tab(){
    const ctx={slot,localStorage,navigator,keys,mode,anchor:mode==='drive'?'file':'',account:'',writer:'one',savedSalt:keys.salt,
      snapshot:values.get(slot)||'',events:[],invalidated:false,lost:'',verified:null,elements:{},leaving:new Set(),deviceRecord:null,remembered:false,messages:[],syncs:0,refreshes:0,retiredHere:false,removing:false,
      deletionApplies:()=>ctx.removing,pendingRemoval:()=>null,retired:()=>ctx.retiredHere,
      aiPrivacy:{},checkMaximum(){if(ctx.maximumChanged)throw Error('Privacy changed in another tab.')},
      sameJournal,historyExtends,mergeHistory,revokeSchedule(){},showConflicts(){},notify:text=>ctx.messages.push(text),
      window:{addEventListener:(_,run)=>ctx.leaving.add(run),removeEventListener:(_,run)=>ctx.leaving.delete(run)},
      status:()=>({}),restoreChoices,restoreAIPrivacy(){},updatePrivacy:{verify(){}},accounts:{remember(){}},
      refreshDevice(){},rememberDrive(){},retries:{reset(){}},
      requestSync:()=>{ctx.syncs++},refresh:{update:()=>ctx.store.api('status').then(()=>{ctx.refreshes++}),sync(){}},cloud:{grant:()=>null},
      openLocal:(text,secret)=>openLocal(text,secret,io),
      saveLocal:async options=>{await ctx.beforeSave?.();return saveLocal({...options,io,threshold})}}
    ctx.$=id=>ctx.elements[id]??={hidden:id!=='journal',querySelector:()=>({})}
    runInNewContext(code,ctx)
    if(ctx.snapshot)ctx.events=(await openLocal(ctx.snapshot,keys,io)).events
    ctx.store=journal({history:()=>ctx.events,adopt:()=>ctx.adoptSaved(),model:()=>null,status:()=>({}),
      save:changes=>ctx.cache([...ctx.events,...changes]),deferReports:()=>true})
    tabs.push(ctx)
    return ctx
  }
  return {tab,values,blocks,localStorage,saved:async()=>(await openLocal(values.get(slot),keys,io)).events}
}
const names=events=>view(events).entries.map(entry=>entry.name).sort()

test('a tab adopts meals saved in another tab, then saves its own meal and text draft',async()=>{
  const f=browser(),a=await f.tab()
  await a.store.api('entry',meal('Oats'))
  const b=await f.tab()
  await b.store.api('entry',meal('Tofu'))
  a.journalChanged()
  await a.store.serial(()=>{})
  assert.deepEqual(names(a.events),['Oats','Tofu'])
  // The view reads through the same queue, so it must never wait inside it.
  while(!a.refreshes)await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(a.messages,[])
  await b.store.api('entry',meal('Rice'))
  // No storage event has arrived yet.
  const draft=await a.store.writeDraft('Unsaved soup',{local:day+'T12:00',zone:'UTC'})
  assert.equal(draft.text,'Unsaved soup')
  await a.store.api('entry',meal('Soup'))
  assert.deepEqual(names(await f.saved()),['Oats','Rice','Soup','Tofu'])
  assert.equal(view(await f.saved()).values.draft.text,'Unsaved soup')
})

for(const locks of [true,false])for(const threshold of [undefined,1])
  test('simultaneous saves keep every meal '+(locks?'with':'without')+' Web Locks in '+(threshold?'segmented':'compact')+' storage',async()=>{
    const f=browser({locks,threshold}),a=await f.tab()
    await a.store.api('entry',meal('Oats'))
    const b=await f.tab()
    const list=Array.from({length:3},(_,i)=>[a.store.api('entry',meal('A'+i)),b.store.api('entry',meal('B'+i))]).flat()
    await Promise.all(list)
    assert.deepEqual(names(await f.saved()),['A0','A1','A2','B0','B1','B2','Oats'])
  })

test('edits of one meal in two tabs need a current version and never overwrite each other',async()=>{
  const f=browser(),a=await f.tab()
  await a.store.api('entry',meal('Oats'))
  const b=await f.tab(),[original]=view(b.events).entries
  await b.store.api('entry',{...original,name:'Oats B'})
  await assert.rejects(a.store.api('entry',{...original,name:'Oats A'}),error=>error.status===409)
  assert.deepEqual(names(await f.saved()),['Oats B'])
  // Both pass the version check before either save commits.
  const [latest]=view(a.events).entries
  const revised=name=>[change(a.events,latest.id,{...latest,amounts:latest.nutrients,name})]
  await b.store.serial(()=>{})
  await Promise.all([a.cache([...a.events,...revised('One')]),b.cache([...b.events,...revised('Two')])])
  assert.equal(summary(await f.saved(),day).conflicts[0].length,2)
})

test('a failed save after adopting another tab never drops its meals later',async()=>{
  const f=browser(),a=await f.tab()
  await a.store.api('entry',meal('Oats'))
  const b=await f.tab()
  await b.store.api('entry',meal('Tofu'))
  a.beforeSave=()=>{throw Error('Browser storage full.')}
  await assert.rejects(a.cache([...a.events,change([],crypto.randomUUID(),{...meal('Lost'),amounts:{}})]),/full/)
  a.beforeSave=null
  await a.store.api('entry',meal('Soup'))
  assert.deepEqual(names(await f.saved()),['Oats','Soup','Tofu'])
})

test('a Drive merge in another tab is adopted and offered to Drive again',async()=>{
  const f=browser({mode:'drive'}),a=await f.tab()
  await a.store.api('entry',meal('Oats'))
  const b=await f.tab()
  const remote=change([],crypto.randomUUID(),{...meal('Phone lunch'),amounts:{kcal:300}})
  await b.cache(mergeHistory(b.events,[remote]))
  a.journalChanged()
  await a.store.serial(()=>{})
  assert.deepEqual(names(a.events),['Oats','Phone lunch'])
  assert.equal(a.syncs,1)
  await a.store.serial(()=>{})
  assert.equal(a.syncs,1)
  await a.store.api('entry',meal('Soup'))
  assert.equal((await f.saved()).length,3)
})

test('key, account, mode, deletion and privacy changes still stop the other tab',async()=>{
  const pointer=f=>JSON.parse(f.values.get(slot))
  const cases={
    key:async f=>f.values.set(slot,await saveLocal({slot,storage:f.localStorage,snapshot:f.values.get(slot),events:[],keys:other,metadata:{mode:'local'}})),
    mode:f=>f.values.set(slot,JSON.stringify({...pointer(f),mode:'drive'})),
    account:f=>f.values.set(slot,JSON.stringify({...pointer(f),account:'b'.repeat(64)})),
    file:f=>f.values.set(slot,JSON.stringify({...pointer(f),anchor:'other'})),
    generation:f=>f.values.set(slot,JSON.stringify({...pointer(f),generation:2})),
    damaged:f=>f.values.set(slot,'{'),
    removing:(f,a)=>{a.removing=true},
    retired:(f,a)=>{a.retiredHere=true},
    privacy:(f,a)=>{a.maximumChanged=true}
  }
  for(const [name,run] of Object.entries(cases)){
    const f=browser(),a=await f.tab()
    await a.store.api('entry',meal('Oats'))
    await run(f,a)
    const before=f.values.get(slot)
    await assert.rejects(a.store.api('entry',meal('Soup')),error=>!!error.message,name)
    assert.equal(f.values.get(slot),before,name)
    if(before!==a.snapshot){
      a.journalChanged()
      assert(a.invalidated,name)
      assert.match(a.messages.at(-1),/Lock and reopen/)
    }
  }
})

const cleared=async(f,options)=>{
  const a=await f.tab(options)
  await a.store.api('entry',meal('Oats'))
  f.values.clear()
  f.blocks.clear()
  return a
}
for(const threshold of [undefined,1])test('a journal whose saved copy was cleared can be saved again'+(threshold?', in segments':''),async()=>{
  const f=browser({threshold}),a=await cleared(f)
  // No storage event has arrived. The save itself finds out.
  await assert.rejects(a.store.api('entry',meal('Soup')),error=>/This page may hold the only copy/.test(error.message)&&!/[Ll]ock/.test(error.message))
  assert.equal(f.values.size,0,'Nothing comes back by itself')
  assert.equal(a.elements.copyLost.hidden,false)
  assert.equal(a.elements.saveAgain.hidden,false)
  assert.equal(a.leaving.size,1,'Leaving the page asks first')
  await a.saveAgain()
  assert.deepEqual(names(await f.saved()),['Oats'])
  assert.equal(a.elements.copyLost.hidden,true)
  assert.equal(a.leaving.size,0)
  await a.store.api('entry',meal('Soup'))
  assert.deepEqual(names(await f.saved()),['Oats','Soup'])
})

test('a deleted journal is never offered or saved again',async()=>{
  for(const mark of ['removing','retiredHere']){
    const f=browser(),a=await cleared(f)
    a[mark]=true
    await assert.rejects(a.saveAgain(),/changed again/)
    await assert.rejects(a.store.api('entry',meal('Soup')),/delet/)
    assert.equal(f.values.size,0)
    assert(!a.lost)
  }
  // Another tab deletes it: the log out signal closes the open page before anything is removed.
  assert.match(app,/for\(const plan of job\.plans\)localStorage\.setItem\(plan\.slot\+':logout',job\.id\)[^]*?await runDeletion\(job\)/)
  assert.match(app,/if\(event\.key===slot\+':logout'&&event\.newValue\)endSession\(\)/)
})

test('another journal in the same place is kept, and the open one asks for a backup',async()=>{
  const f=browser(),a=await cleared(f)
  a.journalChanged()
  const fresh=await saveLocal({slot,storage:f.localStorage,snapshot:'',events:[],keys:other,metadata:{mode:'local',writer:'two'}})
  a.journalChanged()
  assert.equal(a.lost,'replaced')
  assert.equal(a.elements.saveAgain.hidden,true)
  assert.equal(a.elements.lostBackup.hidden,false)
  await assert.rejects(a.saveAgain(),/changed again/)
  await assert.rejects(a.store.api('entry',meal('Soup')),/export an encrypted backup/)
  assert.equal(f.values.get(slot),fresh)
})

test('the same journal saved again in one tab brings the other tab back with its own meals',async()=>{
  const f=browser(),a=await cleared(f),b=await f.tab()
  b.events=[...a.events]
  b.snapshot=a.snapshot
  b.journalChanged()
  assert.equal(b.lost,'gone')
  b.events=[...b.events,change([],crypto.randomUUID(),{...meal('Only in B'),amounts:{}})]
  a.journalChanged()
  await a.saveAgain()
  b.journalChanged()
  await b.store.serial(()=>{})
  assert.equal(b.lost,'')
  assert.deepEqual(names(await f.saved()),['Oats','Only in B'])
})

test('saving again never loosens Maximum Privacy or AI choices',async()=>{
  for(const [mode,privacy] of [['local',{manual:true,epoch:'one'}],['drive',{manual:true,epoch:'one'}],['drive',{manual:true}],['local',{manual:false}]]){
    const f=browser({mode})
    restoreChoices(f.localStorage,slot,privacy,mode)
    const state=maximumState(f.localStorage,slot),choice=readAIPrivacy(f.localStorage,slot)
    checkMaximum(f.localStorage,slot,privacy)
    assert.equal(state.enabled,!!privacy.epoch&&mode==='local')
    assert.equal(state.paused,!!privacy.epoch)
    assert.equal(choice.background||choice.repair,false)
    assert.equal(choice.personal,true)
    assert.equal(choice.manual,privacy.manual)
  }
})

test('a Password or storage change needs the exact saved copy',async()=>{
  const f=browser(),a=await f.tab()
  await a.store.api('entry',meal('Oats'))
  const b=await f.tab()
  await b.store.api('entry',meal('Tofu'))
  const before=f.values.get(slot)
  await assert.rejects(a.cache(a.events,await derive('Fictional replacement')),/Try again/)
  await assert.rejects(a.cache(a.events,keys,'drive','file'),/Try again/)
  assert.throws(()=>a.checkCopy(),/Try again/)
  assert.equal(f.values.get(slot),before)
})
