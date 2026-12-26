import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {bundle} from '../build.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const page=readFileSync(new URL('../src/web/app.mjs',import.meta.url),'utf8')
const slot='menumoir-pwa-v1:/'

function fixture(){
  const saved=new Map(),opened=[]
  const element={value:'',hidden:false,classList:{toggle(){},add(){},remove(){}}}
  const ctx={scrollTo(){},keys:{},aiPrivacy:{manual:false},provider:'none',events:[],slot,document:{hidden:false,querySelector:()=>null},
    localStorage:{getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)},
    preferences:(...args)=>opened.push(args),$:()=>element,privacy:{leave(){},start(){}},refreshDevice(){},trimPhotos(){},showConflicts(){},
    apiFor:()=>({ready:()=>false}),selectedAI:()=>'openai',refresh:async()=>{}}
  const code=app.slice(app.indexOf('function enter('),app.indexOf("$('sample').onclick"))
  runInNewContext(code+';Object.assign(this,{enter,aiOffer,skipAI})',ctx)
  return {ctx,saved,opened}
}

test('a new journal opens on its own page and offers AI without opening Settings',async()=>{
  const {ctx,opened}=fixture()
  ctx.enter()
  await new Promise(resolve=>setTimeout(resolve))
  assert.deepEqual(opened,[])
  assert.equal(ctx.aiOffer(),true)
})

test('the AI offer ends after a meal, a connected provider, manual mode or a decision to continue without it',()=>{
  const {ctx,saved}=fixture()
  for(const change of [{events:[{value:{amounts:{kcal:1}}}]},{provider:'openai'},{aiPrivacy:{manual:true}},{keys:null}]){
    const before={...ctx}
    Object.assign(ctx,change)
    assert.equal(ctx.aiOffer(),false)
    Object.assign(ctx,before)
  }
  ctx.events=[{value:{type:'setting'}},{value:null}]
  assert.equal(ctx.aiOffer(),true)
  ctx.skipAI()
  assert.equal(ctx.aiOffer(),false)
  // Deleting the journal data clears every key under its slot, including this choice.
  assert.deepEqual([...saved.keys()],[slot+':ai-offer'])
  assert.match(readFileSync(new URL('../src/local-deletion.mjs',import.meta.url),'utf8'),/scopedKeys=\[[^\]]*'ai-offer'/)
})

test('the offer and key instructions explain the charge and give both choices',()=>{
  const card=page.match(/<section class="card ai-offer">[^]*?<\/section>/)[0]
  assert.match(card,/they charge your account for use/)
  assert.match(card,/'ai-setup','Set up AI'[^]*'primary'/)
  assert.match(card,/'ai-skip','Continue without AI',null,'outline'/)
  const site=bundle('')
  for(const file of ['index.html','vip/index.html']){
    assert.match(site[file],/class="outline wide" id="skipAI"/)
    const help=site[file].match(/<div id="keyHelp"[^]*?<\/div>/)[0]
    assert.match(help,/An API key is a private code/)
    assert.match(help,/provider charges that account for use/)
    assert.doesNotMatch(help,/\$\s?\d/)
    for(const url of ['https://platform.openai.com/api-keys','https://aistudio.google.com/apikey'])
      assert(help.includes('href="'+url+'" target="_blank" rel="noopener noreferrer"'))
  }
})
