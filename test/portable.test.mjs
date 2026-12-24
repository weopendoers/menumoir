import {favoriteMeals,starMeal} from '../src/meal-favorites.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {change,derive,seal,unseal} from '../src/core.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {chatView} from '../src/chat.mjs'
import {mergeChats,revise} from '../src/chat-merge.mjs'
import {historyStore} from '../src/chat-history.mjs'
import {defaults} from '../src/chat-context.mjs'
import {view} from '../src/journal.mjs'
import {defaultLayout,overviewChanges,overviewState,trendChanges,trendState} from '../src/overview.mjs'
import {budgetChanges,readBudget} from '../src/usage.mjs'
import {autoApproved} from '../src/privacy-summary.mjs'
import {exportPortable,planPortable} from '../src/portable.mjs'

const source=await derive('Synthetic source'),target=await derive('Synthetic target')
const uuid=()=>crypto.randomUUID()
const meal=change([],uuid(),{name:'Rice',local:'2026-11-06T12:00',zone:'UTC',notes:'Lunch',source:'manual',amounts:{kcal:200,fat:0}})
const removed=change([],uuid(),meal.value)
const setting=(kind,data,id=uuid())=>change([],id,{type:'setting',kind,data})
const enabled={time:'06:30',zone:'UTC',autoAI:false,selectiveAI:true,periods:['weekly'],dailyFoods:true,foodProfile:true,weeklyFoods:true}
const events=[meal,...starMeal(meal.id),removed,change([removed],removed.id,null),setting('goal','Test goal'),setting('goals',{protein:90}),
  setting('report',{generatedAt:'2026-11-06T12:00:00Z',days:1}),setting('photo',{model:'example',guidance:'quick'}),
  setting('schedule',enabled,'00000000-0000-4000-8000-000000000003'),
  ...trendChanges([],['protein','kcal','saturatedFat']),...overviewChanges([],defaultLayout),...budgetChanges([],{limit:42,action:'notify',alerts:[50]},readBudget([]))]
const thread={id:uuid(),title:'Synthetic chat',choice:defaults(),turns:[{id:uuid(),text:'Breakfast?',answer:'Oats',photos:1}]}
const saved=revise(mergeChats(),{limit:'all',chats:[thread]})
saved.deleted.push(uuid())
saved.chats[0].turns[0].image='excluded'
saved.chats[0].choice.apiKey='excluded'
saved.deviceOnly=true
saved.grant='excluded'

// Exercise the actual chat controller, including its second encrypted read and
// compare-before-write. No browser, identity service, Drive or AI connection.
function fixture(t,initial=[]){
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
  const rows=new Map(),copies=new Map()
  const storage={getItem:k=>copies.get(k),setItem:(k,v)=>copies.set(k,v)}
  const state={rows,copies,events:initial,revoked:0,writes:0}
  globalThis.document={createElement:element}
  globalThis.indexedDB={open(){
    const open={result:{close(){},transaction(){
      const tx={abort(){this.aborted=true;this.onabort()},objectStore(){return {
        get(slot){
          const request={result:rows.get(slot)}
          queueMicrotask(()=>{request.onsuccess();if(!tx.aborted)tx.oncomplete()})
          return request
        },
        put(value,slot){
          if(state.failChat)return tx.abort()
          rows.set(slot,state.damage?'broken':value)
        }
      }}}
      return tx
    }}}
    queueMicrotask(()=>open.onsuccess())
    return open
  }}
  t.after(()=>{delete globalThis.document;delete globalThis.indexedDB})
  function controller(slot,keys){
    return chatView({profile:()=>({slot,keys,cache:{remove(){}}}),provider:()=>({names:{}}),check(){}})
  }
  state.chat=controller('target',target)
  state.pack=async(history=saved,sourceEvents=events)=>{
    if(history)await (await historyStore('source',source)).save(history)
    return exportPortable(sourceEvents,source,controller('source',source))
  }
  state.plan=(file,pass=source)=>planPortable(state.events,target,state.chat,file,pass)
  state.actions={
    check(){},revoke(){state.revoked++},
    async save(next){
      await saveLocal({slot:'target',snapshot:copies.get('target')||'',storage,events:next,keys:target})
      state.events=next
      state.writes++
    },
    async read(){return (await openLocal(copies.get('target'),target)).events}
  }
  return state
}

test('one file restores a complete history and chats into a fresh account with different keys, then verifies twice',async t=>{
  const f=fixture(t),file=await f.pack()
  const original=f.rows.get('source')
  assert.doesNotMatch(file,/Synthetic chat|Test goal|"Rice"|"Oats"/)
  const payload=await unseal(file,source,'Menumoir:account-transfer:v1')
  assert.doesNotMatch(JSON.stringify(payload),/excluded|deviceOnly|apiKey|grant/)
  const plan=await f.plan(file,'Synthetic source')
  assert.match(plan.message,/1 meals · 1 Yummary reports · 2 nutrient values/)
  assert.match(plan.message,/Saved chats: 1/)
  assert.equal(f.rows.has('target'),false)
  assert.equal(f.copies.size+f.revoked,0)
  await plan.commit(f.actions)
  const recovered=await f.actions.read(),state=view(recovered)
  assert.deepEqual(recovered.slice(0,events.length),events)
  assert.equal(state.values.schedule.autoAI,false)
  assert.equal(state.values.schedule.selectiveAI,false)
  assert.equal(autoApproved(state.values.schedule),false)
  assert.equal(state.values.schedule.time,'06:30')
  assert.equal(state.entries[0].nutrients.fat,0)
  assert.deepEqual(favoriteMeals(recovered,state.entries).foods.map(e=>e.id),[meal.id])
  assert.equal(state.values.goals.protein,90)
  assert.equal(readBudget(recovered).limit,42)
  assert.deepEqual(overviewState(recovered).layout,defaultLayout)
  assert.deepEqual(trendState(recovered).layout,['protein','kcal','saturatedFat'])
  assert.match(plan.message,/File includes 1 deletion revisions/)
  assert.equal(f.rows.get('source'),original)
  assert.equal(f.revoked,1)
  await assert.rejects(openLocal(f.copies.get('target'),source))
  await assert.rejects(historyStore('target',source))
  const chat=(await historyStore('target',target)).initial
  assert.equal(chat.limit,5)
  assert.equal(chat.chats[0].turns[0].answer,'Oats')
  assert.deepEqual(chat.deleted,saved.deleted)
  f.chat.reset()
  const retry=await f.plan(file)
  assert.equal(retry.changed,false)
  assert.match(retry.message,/matching IDs: 1/)
  await retry.commit(f.actions)
  assert.equal(f.revoked,1)
  assert.equal(f.writes,1)
})

test('journal-only transfers handle concurrent edits, reject invalid keys and malformed or tampered data before writes',async t=>{
  const local=change([meal],meal.id,{...meal.value,name:'Bowl'})
  const remote=change([meal],meal.id,null)
  const f=fixture(t,[meal,local]),file=await f.pack(null,[meal,remote])
  await assert.rejects(f.plan(file,target),/Cannot open transfer/)
  const corrupt=JSON.parse(file)
  corrupt.data=(corrupt.data.startsWith('A')?'B':'A')+corrupt.data.slice(1)
  await assert.rejects(f.plan(JSON.stringify(corrupt)),/Cannot open transfer/)
  await assert.rejects(f.plan(await seal(events,source)),/Cannot open transfer/)
  await assert.rejects(f.pack(null,[setting('photo',{model:'example',nested:{credentials:'excluded'}})]),/private fields/)
  await assert.rejects(f.pack(null,[remote]),/Invalid journal/)
  const plan=await f.plan(file)
  assert.match(plan.message,/conflicts after merge: 1/)
  assert.match(plan.message,/1 new · 1 existing/)
  assert.equal(f.revoked+f.writes,0)
  await plan.commit(f.actions)
  assert.equal(view(f.events).conflicts.size,1)
  assert.equal(f.rows.has('target'),false)
})

test('partial chat failure retries the same package without duplicating journal revisions',async t=>{
  const f=fixture(t),file=await f.pack()
  f.failChat=true
  await assert.rejects((await f.plan(file)).commit(f.actions),/Journal verified. Chats unconfirmed.*same file/)
  assert.equal(f.writes,1)
  assert.equal(f.rows.has('target'),false)
  f.failChat=false
  f.chat.reset()
  const retry=await f.plan(file)
  assert.match(retry.message,/0 new/)
  await retry.commit(f.actions)
  assert.equal(f.writes,1)
  assert.equal((await historyStore('target',target)).initial.chats.length,1)
})

test('storage races and failed readbacks cannot report verified success',async t=>{
  const f=fixture(t),file=await f.pack()
  const plan=await f.plan(file)
  await (await historyStore('target',target)).save(mergeChats())
  await assert.rejects(plan.commit(f.actions),/Chats changed/)
  assert.equal(f.revoked+f.writes,0)
  f.chat.reset()
  await assert.rejects((await f.plan(file)).commit({...f.actions,read:async()=>[]}),/Journal verification failed/)
  f.damage=true
  await assert.rejects((await f.plan(file)).commit(f.actions),/Chats unconfirmed/)
})

test('both routes include transfer controls, preview, activity hooks and offline code',()=>{
  const files=bundle()
  for(const page of ['index.html','vip/index.html']){
    for(const id of ['portableSource','portableSwitch','portableTarget','portableFile','portableStatus','restorePreview'])
      assert.ok(files[page].includes('id="'+id+'"'))
  }
  assert.match(files['sw.js'],/portable.mjs/)
  assert.match(files['app.mjs'],/activity.record\('portableExport'\)/)
  assert.match(files['app.mjs'],/activity.record\('portableImport'\)/)
})

test('segmented journals rewrite blocks when older copies omitted meal follow-ups under the same revision',async t=>{
  const f=fixture(t,[meal])
  const full={...meal,value:{...meal.value,followUp:{original:'Oats',turns:[],fixed:[]}}}
  const file=await f.pack(null,[full])
  const blocks=new Map(),io={
    async write(rows){for(const [id,data] of rows)blocks.set(id,data)},
    async read(ids){return ids.map(id=>blocks.get(id))},
    async remove(ids){ids.forEach(id=>blocks.delete(id))}
  }
  const storage={getItem:()=>snapshot,setItem:(_,data)=>{snapshot=data}}
  let snapshot=''
  const save=next=>saveLocal({slot:'target',storage,snapshot,keys:target,io,threshold:0,
    events:next,previous:f.events,prior:target})
  await save([meal])
  const plan=await f.plan(file)
  assert.match(plan.message,/missing follow-up/)
  const read=async()=>(await openLocal(snapshot,target,io)).events
  await plan.commit({...f.actions,save,read})
  assert.deepEqual(await read(),[full])
})

test('existing automatic approval pauses even for chat-only merges and stale approvals cannot be reused',async t=>{
  const schedule=setting('schedule',{...enabled,selectiveAI:false,autoAI:true},events[7].id)
  const f=fixture(t,[schedule]),file=await f.pack(saved,[])
  const plan=await f.plan(file)
  assert.ok(autoApproved(view(f.events).values.schedule))
  await assert.rejects(plan.commit({...f.actions,revoke(){throw Error('Approval unavailable')}}),/Approval unavailable/)
  assert.equal(f.writes,0)
  await plan.commit(f.actions)
  assert.equal(view(f.events).values.schedule.autoAI,false)
  assert.notEqual(f.events.at(-1).rev,schedule.rev)
  assert.equal(f.revoked,1)
})

test('a retention mismatch blocks the whole import before writes or AI consent changes',async t=>{
  const f=fixture(t)
  await (await historyStore('target',target)).save({limit:0,chats:[]})
  await assert.rejects(f.plan(await f.pack()),/Increase the limit/)
  assert.equal(f.writes+f.revoked,0)
})
