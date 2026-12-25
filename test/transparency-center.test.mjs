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
  return {tools,get,text:id=>get(id).children.map(el=>el.textContent).join(' ')}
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
    const html=site[route],{tools,get}=mock(t,html),visits=[]
    let opened=0,focused=0
    get('privacyChats').click=()=>opened++
    get('activityPanel').querySelector=selector=>{
      assert.equal(selector,'summary')
      return {focus:()=>focused++}
    }
    privacyShortcuts(id=>visits.push(id))
    assert.deepEqual(visits,[])
    assert.equal(opened+focused,0)
    for(const group of tools)for(const button of group.children){
      assert.equal(button.type,'button')
      assert(button.textContent)
      const controls=button['aria-controls']
      if(controls)assert(html.includes('id="'+controls+'"'))
      button.onclick()
      if(button['aria-haspopup']==='dialog')assert.equal(opened,1)
      else if(controls==='activityPanel')assert(get(controls).open)
      else assert.equal(visits.at(-1),controls)
    }
    assert.equal(focused,1)
    assert.equal(opened,1)
    for(const id of ['yourData','aiSettings','processingSettings','offlineSettings','photoSettings','usageSettings','backups'])assert(visits.includes(id))
    assert.match(html,/Each authenticated membership request asks Google/)
    assert.match(html,/reservation excludes the key and journal content/)
  })
  assert.match(site['privacy.html'],/Each authenticated request.*fresh Google Drive account lookup/)
  assert.doesNotMatch(site['transparency.mjs'],/\b(fetch|sendBeacon|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/)
  assert(site['sw.js'].includes('transparency.mjs'))
})

test('retention controls distinguish local removal, provider requests and older copies',()=>{
  for(const route of ['index.html','vip/index.html']){
    const center=site[route].split('id="retentionCenter"')[1].split('\n      </details>')[0]
    for(const label of ['photoSettings','privacyChats','activityPanel','usageSettings','aiSettings','backups','yourData','processingSettings'])
      assert(center.includes(label))
    assert.match(center,/Deleting a meal.*Encrypted history/)
    assert.match(center,/Deleted IDs, older Drive revisions/)
    assert.match(center,/AI usage records.*stay in encrypted journal history/)
    assert.match(center,/acknowledgment cannot establish erasure/)
    assert.match(center,/site data.*all local journals/)
    assert.match(center,/Cloudflare D1.*no automatic expiry/)
    assert.match(center,/cannot verify erasure of an AI provider/)
    assert.doesNotMatch(center,/onclick=|<form|<input/)
  }
  const notice=site['privacy.html']
  for(const warning of [/deletion acknowledgment applies only/,/Earlier unlinked reservation hashes cannot be selected by account/,
    /suspends the app.*when you return/,/unsaved edits can be lost/,/Activity before unlock.*missing/])
    assert.match(notice,warning)
})
