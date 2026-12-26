import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {derive,seal,unseal,change} from '../src/core.mjs'
import {exportChats,readChats,planChats} from '../src/chat-backup.mjs'
import {historyStore,browserOnly} from '../src/chat-history.mjs'
import {mergeChats,revise,chatPurpose} from '../src/chat-merge.mjs'
import {defaults} from '../src/chat-context.mjs'
import {inspectBackup} from '../scripts/read-backup.mjs'

const source=await derive('Fictional source'),destination=await derive('Fictional destination')
const turn=()=>({id:crypto.randomUUID(),at:1720000000000,text:'燕麦, milk?',answer:'Example.',photos:2,stopped:true})
const chat=()=>({id:crypto.randomUUID(),title:'Breakfast',choice:defaults(),turns:[turn()]})
const one=chat(),two=chat(),removed=chat()
const all=revise(mergeChats(),{limit:'all',chats:[one,two,removed]})
const saved=revise(all,{limit:'all',chats:[one,two]})
const file=await exportChats(saved,source)
const incoming=await readChats(file,source)
function database(){
  let ciphertext
  return async(slot,before,after)=>{
    assert.equal(slot,'target')
    if(after){
      if(before!==ciphertext)throw Error('stale')
      ciphertext=after
    }
    return ciphertext
  }
}

test('a separate v1 chat file restores into a fresh store with different keys, then reopens and deduplicates',async()=>{
  const expected=structuredClone(saved)
  const io=database(),open=()=>historyStore('target',destination,io)
  const store=await open(),stale=await open()
  const {next,changed,message}=planChats(mergeChats(store.initial),await readChats(file,'Fictional source'))
  assert.ok(changed)
  assert.match(message,/add: 2 .*delete: 0/)
  assert.equal((await open()).initial.chats.length,0)
  assert.equal(next.limit,5)
  await store.save({...next,deviceOnly:true})
  assert.equal(await stale.current(),false)
  await assert.rejects(stale.save(next),/stale/)
  await assert.rejects(historyStore('target',source,io))
  const {initial}=await open()
  assert.equal(browserOnly(initial),true)
  assert.deepEqual(initial.chats,JSON.parse(JSON.stringify(expected.chats)))
  assert.deepEqual(initial.deleted,[removed.id])
  assert.equal(planChats(initial,incoming).changed,false)
  assert.equal(planChats(initial,all).changed,false)
  assert.deepEqual(saved,expected)
})

test('sync-compatible projection excludes temporary conversations, deleted text, nested credentials and images',async()=>{
  const secret='excluded-value'
  const copy=structuredClone(saved)
  copy.keys=copy.deviceOnly=copy.recovery=secret
  copy.chats.push({...chat(),title:secret,temporary:true})
  const c=copy.chats[0]
  c.choice.apiKey=c.images=c.turns[0].attachments=c.turns[0].privateKey=secret
  const encrypted=await exportChats(copy,source)
  assert.ok(!encrypted.includes(one.title))
  const clean=await unseal(encrypted,source,chatPurpose)
  assert.ok(!JSON.stringify(clean).includes(secret))
  assert.deepEqual(clean,JSON.parse(JSON.stringify(saved)))
  const inspected=await inspectBackup('chats',encrypted,source)
  assert.deepEqual(inspected.counts,{chats:2,turns:2,deletions:1})
  assert.deepEqual(JSON.parse(inspected.json()),clean)
  await assert.rejects(readChats(file,'Incorrect passphrase'))
  await assert.rejects(readChats(file.slice(0,-2),source))
  await assert.rejects(readChats(await seal([],source),source))
  await assert.rejects(inspectBackup('journal',file,source))
})

test('a tombstone beats an offline edit in either order and a newer rename and additional turn merge once',()=>{
  const edited=revise(all,{limit:'all',chats:[one,two,{...removed,turns:[...removed.turns,turn()]}]})
  const plan=planChats(edited,incoming)
  assert.match(plan.message,/delete: 1/)
  assert.deepEqual(plan.next.deleted,[removed.id])
  assert.equal(planChats(saved,edited).changed,false)
  const renamed=revise(saved,{limit:'all',chats:[{...one,title:'Late breakfast',turns:[...one.turns,{...turn(),at:1720000000001}]},two]})
  const merged=planChats(saved,renamed).next
  const updated=merged.chats.find(c=>c.id===one.id)
  assert.equal(updated.title,'Late breakfast')
  assert.equal(updated.turns.length,2)
  assert.equal(planChats(merged,renamed).changed,false)
  const small=mergeChats({limit:1,chats:[chat()]})
  assert.throws(()=>planChats(small,incoming),/Increase the limit/)
  assert.throws(()=>planChats(mergeChats({limit:0,chats:[]}),incoming),/Increase the limit/)
})

test('contradictory immutable turns, malformed fields and duplicate identifiers are refused',async()=>{
  const bad=structuredClone(incoming)
  bad.chats[0].turns[0].text='changed'
  assert.throws(()=>planChats(saved,bad),/Conflicting chat turns/)
  for(const change of [c=>c.choice.ids=[{}],c=>c.turns[0].photos=['image'],c=>c.title={},c=>c.turns.push(c.turns[0]),c=>c.id=removed.id]){
    const state=structuredClone(saved)
    change(state.chats[0])
    await assert.rejects(readChats(await seal(state,source,chatPurpose),source),/incompatible/)
  }
  const legacy=mergeChats({limit:5,chats:[{...one,turns:[{text:'Hi',answer:'Hello'}]}]})
  const restored=await readChats(await exportChats(legacy,source),source)
  assert.equal(restored.chats[0].turns[0].id,one.id+'-0')
})

test('offline journal JSON and chat selections preserve IDs, offsets, units, zero and missing amounts',async()=>{
  const meal={name:'燕麦, oats',local:'2024-11-03T01:30',zone:'America/Los_Angeles',offset:'-07:00',source:'manual',notes:'',amounts:{fiber:0,kcal:21}}
  const first=change([],crypto.randomUUID(),meal)
  const second=change([],crypto.randomUUID(),{...meal,offset:'-08:00',amounts:{kcal:30}})
  const edit=change([second],second.id,{...second.value,amounts:{kcal:31}})
  const old=change([],crypto.randomUUID(),meal)
  const events=[first,second,edit,old,change([old],old.id,null)]
  const journal=await inspectBackup('journal',await seal(events,source),source)
  const choice={...defaults(),period:'selected',ids:[first.id,second.id]}
  const linked=revise(mergeChats(),{limit:5,chats:[{...one,choice}]})
  const transcript=await inspectBackup('chats',await exportChats(linked,source),source)
  assert.equal(journal.counts.revisions,5)
  const {entries,units}=JSON.parse(journal.json())
  assert.equal(entries.length,2)
  const ids=JSON.parse(transcript.json()).chats[0].choice.ids
  const rows=ids.map(id=>entries.find(e=>e.id===id))
  assert.equal(rows[0].name,meal.name)
  assert.equal(rows[0].nutrients.fiber,0)
  assert.equal(rows[1].nutrients.fiber,undefined)
  assert.equal(units.kcal.unit,'kcal')
  assert.equal(rows.reduce((n,e)=>n+e.nutrients.kcal,0),52)
  const instants=rows.map(e=>Date.parse(e.local+e.offset))
  assert.equal(instants[1]-instants[0],3600000)
})

test('both offline routes include separate chat actions and a shared review step',()=>{
  const files=bundle('')
  for(const page of ['index.html','vip/index.html']){
    for(const id of ['downloadChats','importChats','chatBackup','restorePreview'])assert.ok(files[page].includes('id="'+id+'"'))
  }
  assert.ok(files['sw.js'].includes('chat-backup.mjs'))
})

// Only the empty conversation controls and async history transactions are needed.
function element(){
  const children=new Map()
  return {
    ownerDocument:{defaultView:{}},dataset:{},classList:{toggle(){}},options:[],value:'',
    setAttribute(){},addEventListener(){},close(){},remove(){},querySelectorAll(){return []},
    get parentElement(){return this},
    querySelector(name){
      if(!children.has(name))children.set(name,element())
      return children.get(name)
    },
    replaceChildren(){this.options=[]},append(option){this.options.push(option)}
  }
}

test('sample Chat keeps unsent drafts in the shared composer without opening saved history',async t=>{
  const {sampleChat}=await import('../src/sample-chat.mjs')
  globalThis.document={createElement:element}
  globalThis.matchMedia=()=>({matches:false})
  t.after(()=>{delete globalThis.document;delete globalThis.matchMedia})
  const sample=sampleChat({featureModel:()=>({model:'',effort:'low'}),read:()=>({values:{goal:'Fictional goal'},entries:[]})})
  let root
  const main={contains:()=>false,replaceChildren:node=>{root=node}}
  sample.show(main)
  assert.deepEqual(await sample.privacy(),{limit:5,local:true})
  assert.equal(sample.backup,undefined)
  assert.equal(sample.review,undefined)
  const find=s=>root.querySelector(s)
  assert.equal(find('.history').disabled,false)
  assert.equal(find('.chat-controls').querySelector('.chat-connect').hidden,false)
  assert.equal(typeof find('.context').onclick,'function')
  assert.equal(typeof find('.photo-menu').onclick,'function')
  const input=find('textarea')
  input.value='Fictional question'
  input.oninput()
  await find('.send').onclick()
  assert.match(find('.chat-error').textContent,/Sending is off in the sample/)
  assert.match(find('.chat-sharing').innerHTML,/your message and goal\. <strong>Meals: Not shared/)
  sample.show(main)
  assert.equal(find('textarea').value,'Fictional question')
  sample.reset()
  sample.show(main)
  await sample.privacy()
  assert.equal(find('textarea').value,'')
  sample.reset()
})

test('chat controller separates review from commit, checks the destination and keeps a local restore off Drive',async t=>{
  const {chatView}=await import('../src/chat.mjs')
  const rows=new Map(),writes=[],purges=[],syncs=[]
  const db={close(){},transaction(){
    const tx={abort(){this.aborted=true;this.onabort()},objectStore(){return {
      get(slot){
        const read={result:rows.get(slot)}
        queueMicrotask(()=>{read.onsuccess();if(!tx.aborted)tx.oncomplete()})
        return read
      },
      put(value,slot){writes.push(slot);rows.set(slot,value)}
    }}}
    return tx
  }}
  globalThis.document={createElement:element}
  globalThis.indexedDB={open(){
    const request={result:db}
    queueMicrotask(()=>request.onsuccess())
    return request
  }}
  t.after(()=>{delete globalThis.indexedDB;delete globalThis.document})
  let drive=false
  const view=chatView({
    profile:()=>({slot:'offline',keys:destination,cache:{remove:(_,ids)=>purges.push(...ids)}}),
    provider:()=>({names:{}}),check(){},drive:()=>drive,
    syncHistory:async history=>{syncs.push(history);return history}
  })
  await assert.rejects(view.backup(),/No saved chats/)
  await assert.rejects(view.review(file,'Wrong passphrase'),/That Password does not open this chat backup/)
  const cancelled=await view.review(file,source)
  assert.match(cancelled.message,/stay in this browser/)
  assert.deepEqual(writes,[])
  drive=true
  await assert.rejects(cancelled.commit(),/review the backup again/)
  const online=await view.review(file,source)
  assert.match(online.message,/sync with Google Drive/)
  view.reset()
  await assert.rejects(online.commit(),/unavailable/)
  assert.deepEqual(writes,[])
  assert.deepEqual(syncs,[])
  drive=false
  const plan=await view.review(file,source)
  await plan.commit()
  assert.deepEqual(writes,['offline'])
  assert.deepEqual(purges,[removed.id])
  assert.ok(!rows.get('offline').includes(one.title))
  view.reset()
  drive=true
  assert.equal((await view.privacy()).local,true)
  const copy=await view.backup()
  const opened=await readChats(copy,destination)
  assert.deepEqual(opened.chats,incoming.chats)
  assert.deepEqual(opened.deleted,incoming.deleted)
  assert.equal((await view.review(copy,destination)).commit,undefined)
  assert.deepEqual(writes,['offline'])
  assert.deepEqual(syncs,[])
  view.reset()
})
