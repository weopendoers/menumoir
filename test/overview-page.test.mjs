import test from 'node:test'
import assert from 'node:assert/strict'
import {mount} from '../src/web/app.mjs'
import {defaultLayout} from '../src/overview.mjs'
import {addDays,today,zone} from '../src/web/ui.mjs'

const flush=()=>new Promise(resolve=>setImmediate(resolve))
const meal=(date,overrides={})=>({id:'fixture',local:date+'T12:00:00',zone:zone(),offset:'',name:'Soup',notes:'',
  source:'manual',nutrients:{kcal:300},...overrides})

// Open Overview with the given meals and press its buttons.
async function fixture(t,entries,{hasMeals=true,...options}={}){
  const doc=new EventTarget(),window=new EventTarget(),focused=[],paths=[],layout={revision:'one'}
  const element=name=>Object.assign(new EventTarget(),{dataset:{},setAttribute(){},focus(){focused.push(name)},
    replaceChildren(){},append(){},close(){},querySelector:()=>null,querySelectorAll:()=>[]})
  const main=element('main'),header=element('header')
  const elements={main,header,dialog:element('dialog'),'#archiveWarning':element(),'#toast':element()}
  doc.querySelector=key=>elements[key]??null
  const globals={document:doc,window,location:{pathname:'/demo',search:'',hash:''},scrollTo(){}}
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]))
  Object.assign(globalThis,globals)
  t.after(()=>Object.assign(globalThis,original))
  t.mock.method(globalThis,'setInterval',()=>0)
  t.mock.method(globalThis,'setTimeout',()=>0)
  const sync={state:'local',message:'Saved'}
  const resume=mount({aiEnabled:()=>false,...options,api:async path=>path==='status'?{sync,reportModels:[]}:
    (paths.push(path),{goalNote:'',goals:{},entries,hasMeals,chart:'',reportModels:[],sync,overview:{layout:defaultLayout,conflicts:[],revisions:[]},
      ...(path.includes('view=trends')?{trends:{revisions:[layout.revision]}}:{})})})
  const click=async action=>{
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:()=>({dataset:{do:action}})}})
    doc.dispatchEvent(event)
    await flush()
  }
  await resume()
  const press=async(target,data,extra={})=>{
    const event=Object.assign(new Event('click'),extra)
    Object.defineProperty(event,'target',{value:{closest:()=>data}})
    target.dispatchEvent(event)
    await flush()
  }
  const visit=async hash=>{
    globals.location.hash=hash
    window.onhashchange()
    await flush()
  }
  return {main,header,focused,click,paths,layout,press,visit,doc}
}

test('an earlier day names the time zone of its meals and today names this device',async t=>{
  const away=zone()==='Asia/Tokyo'?'Europe/Paris':'Asia/Tokyo'
  const day=today(),before=addDays(day,-1),earlier=addDays(day,-2)
  const f=await fixture(t,[meal(day,{zone:away}),meal(before,{zone:away}),meal(earlier,{zone:away}),meal(earlier)])
  const heading=()=>f.main.innerHTML.match(/class="timezone">[\s\S]*? · ([^<]+)</)[1]
  const named=()=>f.main.innerHTML.includes('<small>'+away+'</small>')
  assert.equal(heading(),zone())
  assert(named())
  await f.click('prev')
  assert.equal(heading(),away)
  assert(!named())
  await f.click('prev')
  assert.equal(heading(),zone())
  assert(named())
})

test('Overview counts pending estimates once instead of under every nutrient',async t=>{
  const day=today()
  const waiting=meal(day,{nutrients:{},needsEstimate:true})
  let f=await fixture(t,[waiting])
  assert.equal(f.main.innerHTML.match(/estimate\. Totals can increase/g).length,1)
  assert.match(f.main.innerHTML,/This meal still needs an estimate\./)
  assert.doesNotMatch(f.main.innerHTML,/estimates? pending|Recorded in 0 of 1/)
  f=await fixture(t,[meal(day,{nutrients:{kcal:300,protein:10}}),meal(day,{nutrients:{kcal:100}}),waiting])
  assert.match(f.main.innerHTML,/1 of 3 meals still needs an estimate\./)
  assert.match(f.main.innerHTML,/coverage">Partial</)
  assert.match(f.main.innerHTML,/Partial · Recorded in 1 of 3 meals</)
  f=await fixture(t,[meal(day)])
  assert.doesNotMatch(f.main.innerHTML,/pending-note/)
})

test('the first control in the header skips the navigation',async t=>{
  const f=await fixture(t,[])
  assert.match(f.header.innerHTML.match(/<(?:a|button)[^>]*>/)[0],/data-do="skip-nav"/)
  await f.click('skip-nav')
  assert.equal(f.main.tabIndex,-1)
  assert.equal(f.focused.at(-1),'main')
})

test('a journal without meals shows one card with the first step',async t=>{
  const card=async options=>{
    const {main}=await fixture(t,[],{hasMeals:false,...options})
    const cards=main.innerHTML.match(/<section class="card (?:ai-offer|first-meal)">[^]*?<\/section>/g)??[]
    assert(cards.length<2)
    return cards[0]??''
  }
  assert.match(await card({aiOffer:()=>true}),/Log your first meal with AI[^]*Set up AI/)
  assert.match(await card({aiEnabled:()=>true}),/AI fills in the nutrients[^]*class="primary" data-do="photo"[^]*class="outline" data-do="manual"/)
  const manual=await card()
  assert.match(manual,/Log your first meal<[^]*class="primary" data-do="manual"[^]*class="outline" data-do="photo"/)
  assert.doesNotMatch(manual,/AI fills in/)
  assert.equal(await card({hasMeals:true}),'')
})

test('Overview in the menu opens today, also when an earlier day is already open',async t=>{
  const f=await fixture(t,[])
  const shown=()=>f.main.innerHTML.match(/type="date" value="([^"]+)"/)[1]
  await f.click('prev')
  assert.equal(shown(),addDays(today(),-1))
  await f.press(f.header,{},{metaKey:true})
  assert.equal(shown(),addDays(today(),-1))
  await f.press(f.header,{})
  assert.equal(shown(),today())
  await f.visit('#trends')
  assert.match(f.paths.at(-1),new RegExp('day='+today()),'Trends follows')
  await f.visit('#daily')
  await f.click('prev')
  await f.visit('#goal')
  await f.visit('#daily')
  assert.equal(shown(),addDays(today(),-1),'Back keeps the day')
})

test('Trends keeps the chosen nutrient between visits until its layout changes',async t=>{
  const f=await fixture(t,[])
  const asked=()=>new URLSearchParams(f.paths.at(-1).split('?')[1]).get('metric')
  await f.visit('#trends')
  await f.press(f.doc,{dataset:{metric:'fiber'}})
  assert.equal(asked(),'fiber')
  await f.visit('#goal')
  await f.visit('#trends')
  assert.equal(asked(),'fiber')
  await f.visit('#goal')
  f.layout.revision='two'
  await f.visit('#trends')
  assert.equal(asked(),'')
})
