import test from 'node:test'
import assert from 'node:assert/strict'
import {mount} from '../src/web/app.mjs'
import {addDays} from '../src/web/ui.mjs'

const flush=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve))}
const first='2026-12-20'

// Food log with three pages of thirty days, a search box and the meal form.
async function fixture(t){
  const doc=new EventTarget(),window=new EventTarget(),requests=[],drawn=[]
  const element=()=>Object.assign(new EventTarget(),{dataset:{},value:'',setAttribute(){},getAttribute:()=>null,removeAttribute(){},focus(){},
    replaceChildren(){},append(){},insertAdjacentHTML(){},scrollIntoView(){},close(){},querySelectorAll:()=>[]})
  let results=null,search=null,form=null
  const main=Object.assign(element(),{querySelector:()=>null})
  Object.defineProperty(main,'innerHTML',{set(html){
    drawn.push(html)
    const list=html.match(/<div id="results" aria-live="polite">([^]*)<\/div>$/)
    if(results)results.isConnected=false
    results=list&&Object.assign(element(),{innerHTML:list[1],isConnected:true})
    search=Object.assign(element(),{value:html.match(/id="query" value="([^"]*)"/)?.[1]})
  }})
  const dialog=Object.assign(element(),{open:false,contains:()=>false,showModal(){this.open=true},close(){this.open=false},
    querySelector:key=>key.startsWith(':scope')?null:form?.querySelector(key)})
  Object.defineProperty(dialog,'innerHTML',{set(html){
    const found=new Map(),fields=[]
    const label=Object.assign(element(),{querySelector:()=>null})
    const field=(name,value='')=>fields.push(fields[name]=Object.assign(element(),{name,value,closest:key=>key==='label'?label:null}))
    field('name','Soup');field('notes')
    field('local',html.match(/name="local"[^>]*value="([^"]*)"/)?.[1]);field('zone','UTC')
    form=Object.assign(element(),{isConnected:true,elements:fields,querySelector(key){
      if(!found.has(key))found.set(key,Object.assign(element(),{querySelector:()=>null,remove(){}}))
      return found.get(key)
    }})
  }})
  const elements={main,header:Object.assign(element(),{querySelector:()=>null}),dialog,'#archiveWarning':element(),'#toast':element()}
  doc.querySelector=key=>key==='#results'?results:key==='#query'?search:key==='dialog form'?form:elements[key]??null
  const globals={document:doc,window,location:{pathname:'/demo',search:'',hash:'#log'},scrollTo(){},
    FormData:class{*[Symbol.iterator](){for(const {name,value} of form.elements)yield [name,value]}
      get(name){return form.elements[name]?.value??null}getAll(){return []}has(name){return name in form.elements}
      entries(){return this[Symbol.iterator]()}}}
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]))
  Object.assign(globalThis,globals)
  t.after(()=>Object.assign(globalThis,original))
  t.mock.method(globalThis,'setInterval',()=>0)
  t.mock.method(globalThis,'setTimeout',run=>{doc.timer=run;return 0})
  const sync={state:'local',message:'Saved'}
  const resume=mount({api:async(path,data)=>{
    if(path==='status')return {sync,reportModels:[]}
    if(path==='entry')return {...data,local:data.local+':00'}
    if(!path.startsWith('log?'))return {goals:{},entries:[],sync,reportModels:[]}
    requests.push(path)
    const page=[null,addDays(first,-29),addDays(first,-59)].indexOf(new URLSearchParams(path.slice(4)).get('before'))
    const day=addDays(first,-30*page-29)
    return {entries:[{id:'meal-'+page,version:'one',name:'Soup',notes:'',source:'manual',local:day+'T12:00:00',zone:'UTC',nutrients:{}}],
      before:page<2?day:null}
  }})
  const press=async data=>{
    const event=new Event('click')
    Object.defineProperty(event,'target',{value:{closest:()=>({dataset:data})}})
    doc.dispatchEvent(event)
    await flush()
  }
  await resume()
  await flush()
  return {requests,drawn,press,list:()=>results.innerHTML,search:()=>search,form:()=>form,
    async type(value){search.value=value;search.oninput({target:search});doc.timer();await flush()},
    async save(){await form.onsubmit(new Event('submit',{cancelable:true}));await flush()}}
}

test('correcting a meal keeps the search, the earlier dates and the visible list',async t=>{
  const f=await fixture(t)
  await f.type('soup')
  await f.press({do:'more'})
  assert.match(f.list(),/meal-1/)
  assert.doesNotMatch(f.list(),/meal-2/)
  f.requests.length=f.drawn.length=0
  await f.press({edit:'meal-1'})
  await f.save()
  assert.equal(f.search().value,'soup')
  assert(f.requests.length>1)
  for(const path of f.requests)assert.match(path,/q=soup/)
  assert.match(f.drawn.at(-1),/meal-1/)
  assert.match(f.list(),/meal-0[^]*meal-1/)
  assert.doesNotMatch(f.list(),/meal-2/)
})

test('a new meal clears the search so that it is visible',async t=>{
  const f=await fixture(t)
  await f.type('soup')
  await f.press({do:'manual'})
  await f.save()
  assert.equal(f.search().value,'')
})
