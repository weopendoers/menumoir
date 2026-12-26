import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {change,importMaterial} from '../src/core.mjs'
import {savedMeals} from '../src/journal.mjs'
import {photoCache,prune,rotatePhotos} from '../src/photo-cache.mjs'
import {replicaKeys} from '../src/protection.mjs'
import {chatPhotos} from '../src/chat-photos.mjs'
import {priorWithPhotos} from '../src/chat-context.mjs'
import {chatPayload} from '../src/chat-stream.mjs'
import {updated} from '../src/chat-history.mjs'
import {revise,mergeChats} from '../src/chat-merge.mjs'
import {defaultModel,geminiNames} from '../src/api.mjs'
import {descriptionOf,mealPhoto,photoJpeg} from '../src/web/meal-estimate.mjs'

const day=86400000
const testFile=new Blob(['synthetic JPEG placeholder'],{type:'image/jpeg'})
const image='data:image/jpeg;base64,/9j/AAAA'
async function fixture(){
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  let now=100*day
  const databases=new Map()
  const io=async(slot,update)=>{
    const db=databases.get(slot)||{state:{meal:true,chat:true,items:[]},rows:new Map()}
    databases.set(slot,db)
    const {state,rows}=db
    const {item,write,preview}=update(state)
    for(const k of rows.keys())if(!state.items.some(row=>row.key===k))rows.delete(k)
    if(item&&write)rows.set(item.key,write)
    return {state:structuredClone(state),item,data:rows.get(item?.key)?.[preview?'thumbs':'full']}
  }
  const open=(slot='a',salt='s')=>photoCache(slot,{key,salt},io,()=>now)
  return {cache:open(),open,io,db:()=>databases.get('a'),advance:n=>now+=n}
}
test('compressed photos and thumbnails are separate encrypted records, scoped to one local journal',async()=>{
  const {cache,db,open}=await fixture()
  await cache.put('chat','chat1','turn',[testFile],[new Blob(['tiny'])])
  const row=[...db().rows.values()][0]
  assert(!Buffer.from(row.full[0].bytes).includes('synthetic'))
  assert(!JSON.stringify(db().state).includes('synthetic'))
  assert.equal((await open('b').get('chat','chat1','turn')).length,0)
  assert.equal((await open().get('chat','other','turn')).length,0)
  assert.equal(await (await open().get('chat','chat1','turn'))[0].text(),await testFile.text())
  assert.equal(await (await open().get('chat','chat1','turn',true))[0].text(),'tiny')
  assert.equal((await open('a','changed').inspect()).items.length,0)
  assert.equal(db().rows.size,0)
})
test('meal count, replacement without extending expiry, text fallback, and 30-day chat expiry',async()=>{
  const {cache,db,advance}=await fixture()
  await cache.put('chat','c','turn',[testFile])
  for(let i=0;i<=10;i++)await cache.put('meal',i,i,[testFile])
  assert.equal(db().rows.size,11)
  assert.equal((await cache.get('meal',0,0)).length,0)
  advance(day-1)
  const file=mealPhoto((await cache.get('meal',5,5))[0],0)
  assert.equal(await photoJpeg(file),file)
  await cache.put('meal',5,5,[file])
  assert.equal(db().rows.size,11)
  advance(1)
  assert.deepEqual((await cache.inspect()).items.map(i=>i.kind),['chat'])
  assert.equal(db().rows.size,1)
  advance(29*day)
  assert.deepEqual(await cache.get('chat','c','turn'),[])
  assert.equal(db().rows.size,0)
  assert.equal(descriptionOf({notes:'Meal description: Half a bowl\nWith milk\n\nEstimated.'}),'Half a bowl\nWith milk')
  assert.equal(descriptionOf({notes:'Meal description: One pear\nEarlier estimate.'}),'One pear')
  assert.equal(descriptionOf({source:'photo',name:'Oats',notes:'Estimated portion'},true),'')
  assert.equal(descriptionOf({name:'Oats',notes:'With berries'}),'Oats\nWith berries')
})
test('byte limits are independent, retain whole groups, and accept the exact maximum',()=>{
  const items=['meal','chat'].flatMap(kind=>[1,kind==='meal'?19999999:49999999,1].map(size=>({size,at:10,kind})))
  assert.deepEqual(prune({items,meal:true,chat:true},10).items.map(x=>x.size),[1,19999999,1,49999999])
})
test('disable clears only that category, persists locally and prevents later writes',async()=>{
  const {cache,open,db}=await fixture()
  await cache.put('chat','c','t',[testFile])
  await cache.put('meal','m','m',[testFile])
  await cache.configure(false,true)
  assert.equal(db().rows.size,1)
  assert.equal(await open().put('meal','m','m',[testFile]),false)
  assert.equal((await open().inspect()).meal,false)
  await cache.clear()
  assert.equal(db().rows.size,0)
  assert.equal((await open().inspect()).meal,false)
})
test('local and synced deletions and retention eviction remove photos by conversation',async()=>{
  const {cache,db}=await fixture()
  const chats=['new','old'].map((id,i)=>({id,at:2-i,title:id,turns:[]}))
  for(const {id} of chats)for(const turn of ['a','b'])await cache.put('chat',id,turn,[testFile])
  const start=mergeChats({limit:5,chats})
  const keep=revise(start,{limit:1,chats})
  await cache.remove('chat',new Set(keep.deleted))
  assert.equal(db().rows.size,2)
  const remote=mergeChats(keep,revise(keep,{...keep,chats:[]}))
  await cache.remove('chat',new Set(remote.deleted))
  assert.equal(db().rows.size,0)
})
test('temporary photos use only memory and are released on conversation reset',async()=>{
  const gallery=chatPhotos(null,async()=>new Blob(['small']))
  await gallery.save('c','t',[testFile],true)
  assert.equal((await gallery.read('c','t',true))[0],testFile)
  assert.equal(await (await gallery.read('c','t',true,true))[0].text(),'small')
  gallery.reset()
  assert.deepEqual(await gallery.read('c','t',true),[])
})
test('follow-ups include only eligible photos and never serialize them into saved text',async()=>{
  const turns=['old','missing','latest','stopped'].map(id=>({id,text:'',photos:2,answer:'ok',stopped:id==='stopped'}))
  const load=async id=>id==='missing'?[]:[image,image]
  const history=await priorWithPhotos(turns,5,3,load)
  assert.equal(history.length,6)
  assert.match(history[0].content,/unavailable/)
  assert.deepEqual(history[4].images,[image,image])
  assert.deepEqual(await priorWithPhotos(turns,0,8,assert.fail),[])
  assert.deepEqual(await priorWithPhotos([{...turns[0],answer:'a'.repeat(32000)}],5,8,assert.fail),[])
  const input={text:'Protein?',model:defaultModel,effort:'medium',context:'',history,images:[]}
  assert.equal(chatPayload(input).input[4].content[1].image_url,image)
  assert.equal(chatPayload({...input,model:Object.keys(geminiNames)[0]},true).contents[4].parts[1].inlineData.data,image.split(',')[1])
  assert.throws(()=>chatPayload({...input,images:Array(7).fill(image)}))
  for(const [i,images] of [[0,['https://example.org']],[1,[image]]]){
    const copy=structuredClone(input)
    copy.history[i].images=images
    assert.throws(()=>chatPayload(copy))
  }
  const saved=updated({limit:5,chats:[]},{id:'a',turns:turns.map(t=>({...t,images:[image]}))})
  assert(!JSON.stringify(saved).includes(image))
})

test('a new Password keeps saved photos, their dates and their time limits',async()=>{
  const {io,db}=await fixture()
  const keys=await Promise.all(['a','b','c'].map(async salt=>({salt,key:await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])})))
  let now=100*day
  const open=key=>photoCache('a',key,io,()=>now),from=key=>salt=>salt===key.salt&&key
  await open(keys[0]).put('meal','m','m',[testFile])
  await open(keys[0]).put('chat','c','turn',[testFile,testFile],[new Blob(['tiny']),new Blob(['tiny'])])
  const before=(await open(keys[0]).inspect()).items,stored=[...db().rows.keys()]
  now+=day/2
  assert.equal(await rotatePhotos('a',from(keys[0]),keys[1],io),true)
  assert(stored.every(key=>!db().rows.has(key)))
  const next=open(keys[1]),moved=(await next.inspect()).items
  assert.deepEqual(moved.map(({kind,owner,id,at,size})=>({kind,owner,id,at,size})),before.map(({kind,owner,id,at,size})=>({kind,owner,id,at,size})))
  const [photo]=await next.get('meal','m','m')
  assert.equal(await photo.text(),await testFile.text())
  assert.equal(photo.lastModified,100*day)
  assert.equal((await next.get('chat','c','turn')).length,2)
  assert.equal(await (await next.get('chat','c','turn',true))[1].text(),'tiny')
  // A device that catches up later holds the earlier keys in its journal access.
  const raw=btoa('x'.repeat(32)),salt=btoa('d'.repeat(16)),old=await importMaterial({salt,raw})
  // A reset has no open session. Its journal access holds the key that opened it.
  assert.equal(await rotatePhotos('a',salt=>replicaKeys(salt,{keys:keys[1],history:[]}),old,io),true)
  assert.equal(await rotatePhotos('a',id=>replicaKeys(id,{keys:keys[2],history:[{salt,raw}]}),keys[2],io),true)
  assert.equal((await open(keys[2]).get('meal','m','m')).length,1)
  now+=day/2
  assert.deepEqual((await open(keys[2]).inspect()).items.map(row=>row.kind),['chat'])
  // Without the earlier key nothing is claimed to be kept.
  assert.equal(await rotatePhotos('a',from(keys[0]),keys[1],io),false)
})
test('independent cache toggles preserve a concurrent opt-out in another tab',async()=>{
  const {cache,open}=await fixture()
  const other=open()
  await cache.put('chat','c','turn',[testFile])
  await cache.configure(false,undefined)
  await other.configure(undefined,false)
  assert.deepEqual(await cache.inspect(),{meal:false,chat:false,items:[]})
  await cache.configure(true,undefined)
  assert.equal((await other.inspect()).chat,false)
})

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const trim=app.slice(app.indexOf('async function trimPhotos('),app.indexOf('setInterval(()=>{if(!document.hidden)void trimPhotos()}'))
test('photos stay while a meal has competing versions and go once the meal is deleted',async()=>{
  const {cache}=await fixture()
  const meal=name=>({name,notes:'',local:'2026-02-03T10:00',zone:'UTC',source:'photo',amounts:{kcal:100}})
  const [edited,erased,gone]=['Edited twice','Edited and deleted','Deleted'].map(name=>change([],crypto.randomUUID(),meal(name)))
  const twins=[meal('One'),meal('Two')].map(value=>change([edited],edited.id,value))
  const removal=change([erased],erased.id,null)
  const ctx={savedMeals,keys:{},invalidated:false,snapshot:'saved',readCache:()=>'saved',photos:()=>cache,
    store:{serial:async run=>run()},chat:{refreshPhotos(){}},
    events:[edited,...twins,erased,change([erased],erased.id,meal('Changed')),removal,gone,change([gone],gone.id,null)]}
  for(const {id} of [edited,erased,gone])await cache.put('meal',id,id,[testFile])
  const owners=async()=>(await cache.inspect()).items.map(item=>item.owner).sort()
  runInNewContext(trim,ctx)
  // Do not judge photos against a copy that another tab has already replaced.
  ctx.readCache=()=>'newer'
  await ctx.trimPhotos()
  assert.equal((await owners()).length,3)
  ctx.readCache=()=>'saved'
  await ctx.trimPhotos()
  assert.deepEqual(await owners(),[edited.id,erased.id].sort())
  ctx.events=[...ctx.events,change(ctx.events,edited.id,twins[0].value),change(ctx.events,erased.id,null)]
  await ctx.trimPhotos()
  assert.deepEqual(await owners(),[edited.id])
})

test('every key change moves the photos before anything opens them with the new key',()=>{
  const cache=app.slice(app.indexOf('async function cache('),app.indexOf('function journalChanged('))
  const change=cache.slice(cache.indexOf('if(access?.history||prior&&prior.salt!==keys.salt){'))
  assert.match(change,/replicaKeys\(salt,access\)[^]*rotatePhotos\(slot,earlier,keys\)[^]*chat\.reset\(\)[^]*trimPhotos\(\)/)
})
