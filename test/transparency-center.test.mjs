import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {privacyShortcuts,renderRoutes} from '../src/transparency.mjs'
import {dataRoutes} from '../src/privacy-summary.mjs'

const site=bundle('')
const marker='fictional-private-content'
const base={drive:true,linked:true,member:{active:true,email:marker},state:'offline',primary:'openai',
  providers:{openai:{ready:true,key:marker,vip:true,synced:true,syncUnknown:true},gemini:{ready:true}},
  schedule:{autoAI:true,dailyFoods:true,weeklyFoods:true,foodProfile:true,provider:'gemini',review:true}}

function mock(t,html=site['index.html']){
  const element=tag=>({tag,children:[],dataset:{},append(...items){this.children.push(...items)},
    replaceChildren(){this.children=[]},setAttribute(name,value){this[name]=value}})
  const nodes={},get=id=>nodes[id]??=element(id)
  const tools=Array.from(html.matchAll(/data-privacy-tools="([^"]+)"/g),([,targets])=>{
    const group=element('div')
    group.dataset.privacyTools=targets
    return group
  })
  for(const [,id,title] of html.matchAll(/<section id="(\w+)"[^>]*data-category="\w+" data-title="([^"]+)"/g))
    get(id).dataset.title=title
  globalThis.document={getElementById:get,createElement:element,querySelectorAll:()=>tools}
  t.after(()=>delete globalThis.document)
  return {tools,text:id=>get(id).children.map(el=>el.textContent).join(' ')}
}

test('route overview distinguishes personal, managed, paused and unknown access without copying private fields',()=>{
  const routes=options=>Object.fromEntries(dataRoutes({...base,...options}))
  assert.match(routes()['AI requests'],/OpenDoers → OpenAI .*Direct to Google Gemini/)
  assert.match(routes()['Auto Yummary'],/Review required/)
  assert.match(routes()['API keys'],/unverified/)
  assert.match(routes().Membership,/VIP member at last check/)
  assert.match(routes({linked:false}).Membership,/Not checked/)
  assert.match(routes({member:{unavailable:true}}).Membership,/unavailable/)
  assert.match(routes({member:{active:false}}).Membership,/No VIP/)
  assert.match(routes({manual:true})['AI requests'],/Manual only/)
  assert.match(routes({manual:true})['API keys'],/OpenAI/)
  assert(!JSON.stringify(routes()).includes(marker))
})

test('a new view isolates delayed results and reports local check failures without showing raw errors',async t=>{
  const {text}=mock(t),slow=Promise.withResolvers()
  const first=renderRoutes(dataRoutes(base),true,()=>slow.promise,()=>slow.promise)
  assert.match(text('routeList'),/offline/)
  assert.match(text('storageRoutes'),/Checking/)
  await renderRoutes(dataRoutes({...base,manual:true}),true,()=>{throw Error(marker)},async()=>{throw Error(marker)})
  slow.resolve({limit:6,local:false,meal:true,chat:true})
  await first
  assert.match(text('storageRoutes'),/Could not check.*Could not check/)
  assert.doesNotMatch(text('storageRoutes'),/Latest 6|24 hours|fictional-private/)
  assert.match(text('routeList'),/Manual only/)
  await renderRoutes(dataRoutes(base),true,()=>({meal:true,chat:false}),()=>({limit:5,local:false}))
  assert.match(text('storageRoutes'),/24 hours.*Chat off.*Latest 5.*Drive sync enabled/)
})

test('privacy shortcuts only navigate to existing controls on both routes',async t=>{
  for(const route of ['index.html','vip/index.html'])await t.test(route,t=>{
    const html=site[route],{tools}=mock(t,html),visits=[]
    privacyShortcuts(id=>visits.push(id))
    assert.deepEqual(visits,[])
    for(const group of tools)for(const button of group.children){
      assert.equal(button.type,'button')
      assert(button.textContent)
      button.onclick()
      assert.equal(visits.at(-1),button['aria-controls'])
    }
    for(const id of ['yourData','aiSettings','processingSettings','offlineSettings'])assert(visits.includes(id))
    assert.match(html,/Each authenticated membership request asks Google/)
    assert.match(html,/reservation excludes the key and journal content/)
  })
  assert.match(site['privacy.html'],/Each authenticated request.*fresh Google Drive account lookup/)
  assert.doesNotMatch(site['transparency.mjs'],/\b(fetch|sendBeacon|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/)
  assert(site['sw.js'].includes('transparency.mjs'))
})
