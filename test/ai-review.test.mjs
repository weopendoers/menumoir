import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewPreferences,reviewPrefix} from '../src/review-preferences.mjs'
import {showReviewSettings} from '../src/review-settings.mjs'
import {maximumSuffix} from '../src/maximum-privacy.mjs'
import {defaultModel} from '../src/api.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {membership} from '../src/membership.mjs'
import {delivery,inspection,prepareSend,reviewRequest,cancelReview,scheduleDisclosure,scheduleSummary} from '../src/ai-review.mjs'
import {noContext,sharedJournal,priorWithPhotos,priorTurns} from '../src/chat-context.mjs'

const model=defaultModel,effort='medium',photo='data:image/jpeg;base64,/9j/AA=='
const base={model,effort,description:'Fictional meal'}
const api={background:()=>true}

test('targets, tests, reports and follow-ups use provider content and exclude transport metadata',()=>{
  const google='gemini-3.8-flash'
  for(const chosen of [model,google]){
    const preview=(input,feature)=>inspection({model:chosen,effort,...input,ticket:'Excluded',key:'Excluded',auth:'Excluded'},
      delivery(chosen,api),{feature,drive:true})
    const goal=preview({targets:true,goal:'Unsaved goal'},'targets')
    assert.match(goal.prompt,/Unsaved goal/)
    assert.doesNotMatch(JSON.stringify(goal),/Excluded/)
    assert.equal(goal.background,chosen===model)
    const report=preview({summary:true,prompt:'Actual summary prompt'},'weekly')
    assert.equal(report.prompt,'user\nActual summary prompt')
    assert.match(report.context,/hashed period/)
    const meal=preview({description:'Update',images:[photo,photo,photo],afterPhotos:1,
      meal:{name:'Oats',notes:'With pears',nutrients:{kcal:120},previousPhotos:1}},'followUp')
    assert.match(meal.prompt,/With pears/)
    assert.deepEqual(meal.photos.map(p=>p.label),['Photo 1 · Earlier','Photo 2 · New','Photo 3 · Leftovers'])
    const probe=preview({description:'Banana'},'test')
    assert.match(probe.prompt,/Banana/)
    assert.match(probe.retry,/No automatic/)
  }
  assert.match(scheduleDisclosure(model,{managed:true},true),/OpenDoers.*store=false.*gpt-6-luna/)
  assert.match(scheduleDisclosure(google,{},false),/Gemini.*Local repair only/)
  const plain=scheduleSummary(google,{},false)
  assert.match(plain,/full goal, daily targets, nutrient statistics and meal names to Google Gemini without asking each time\. Each summary is a paid request on your API key\.$/)
  assert.match(scheduleSummary(model,{managed:true},true),/OpenAI, through the OpenDoers VIP service.*VIP quota.*up to two more/)
})

test('chat preview shows exactly the selected journal, prior pairs and photos through each route',async()=>{
  const journal={values:{goal:'HiddenGoal'},entries:[{id:'a',name:'SelectedOats',nutrients:{kcal:130}},
    {id:'b',name:'HiddenRice',nutrients:{kcal:9321}}]}
  const turns=[{text:'HiddenOlder',answer:'Other'},{id:'t',text:'PriorMsg',answer:'PriorReply',photos:1}]
  for(const provider of ['openai','vip','gemini']){
    const calls=[],events=[]
    const send=async(url,options)=>{
      calls.push([url,JSON.parse(options.body)])
      return Response.json({},{status:429})
    }
    const member=membership({grant:()=>({ticket:'FakeTicket'}),available:()=>true},{},send)
    member.state.active=true
    const client=provider==='vip'?member.managed:provider==='openai'?openAI(send,{backgroundByDefault:true}):gemini(send)
    client.configure?.((provider==='openai'?'sk-':'')+'Q'.repeat(25))
    for(const selected of [true,false]){
      const choice=selected?{...noContext(),period:'selected',ids:['a'],prior:1}:noContext()
      const {context}=sharedJournal(journal,choice)
      const history=await priorWithPhotos(turns,priorTurns(choice),7,async()=>[photo])
      const input={model:provider==='gemini'?'gemini-3.8-flash':model,effort,text:'NextMsg',images:[photo],context,history}
      let view
      const signal=new AbortController().signal
      const options=await prepareSend(input,{api:client,feature:'chat',temporary:true,signal,guard(){},
        review:value=>{view=value},dispatch:event=>events.push(event)})
      assert.equal(view.background,false)
      assert.equal(view.provider,provider)
      assert.doesNotMatch(JSON.stringify(view),/FakeTicket|QQQQQ|Hidden|9321/)
      assert.equal(view.photos.length,selected?2:1)
      if(selected)assert.match(view.prompt,/PriorMsg.*Earlier.*PriorReply.*SelectedOats.*NextMsg/s)
      else assert.doesNotMatch(view.prompt,/PriorMsg|PriorReply|SelectedOats/)
      assert.equal(events.length,calls.length)
      await assert.rejects(client.chat(input,{...options,signal,temporary:true,append(){}}),/quota/)
      assert.deepEqual(events.at(-1),{provider,feature:'chat',photos:true,context:selected})
      const [url,body]=calls.at(-1)
      assert.equal(url.startsWith('/oauth/member'),provider==='vip')
      assert.doesNotMatch(JSON.stringify(body),/Hidden|9321/)
      assert.equal(JSON.stringify(body).includes('SelectedOats'),selected)
      assert.equal(JSON.stringify(body).includes('PriorReply'),selected)
    }
    assert.equal(calls.length,2)
  }
})

function mockDocument(t){
  class Element{
    children=[]
    append(...children){this.children.push(...children)}
    setAttribute(){}
    showModal(){this.open=true}
    close(){this.open=false}
    replaceChildren(){this.children=[]}
    remove(){doc.body.replaceChildren()}
    set innerHTML(value){assert.fail('Untrusted content must be rendered as text')}
  }
  const doc=Object.assign(new EventTarget(),{body:new Element(),createElement:()=>new Element(),getElementById:()=>null})
  globalThis.document=doc
  t.after(()=>{cancelReview();delete globalThis.document})
  const events=[]
  doc.addEventListener('menumoir:ai-dispatch',event=>events.push(event.detail))
  return {doc,events,buttons:()=>doc.body.children[0].children.at(-1).children}
}

test('review requires its own click, escapes text and clears the dialog on cancel, abort or hiding',async t=>{
  const {doc,events,buttons}=mockDocument(t)
  const input={...base,description:'<img src=x>',images:[photo]}
  const view=inspection(input,delivery(model,api),{feature:'food'})
  for(const action of ['escape','cancel','abort','hide','lock']){
    const controller=new AbortController()
    const pending=reviewRequest(view,controller.signal)
    const [cancel,send]=buttons()
    assert.equal(send.textContent,'Send')
    assert(cancel.autofocus)
    await assert.rejects(reviewRequest(view),/open AI review/)
    if(action==='escape')doc.body.children[0].oncancel({preventDefault(){}})
    if(action==='cancel')cancel.onclick()
    if(action==='abort')controller.abort()
    if(action==='hide'){doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));doc.hidden=false}
    if(action==='lock')cancelReview()
    send.onclick()
    await assert.rejects(pending,/canceled/)
    assert.equal(doc.body.children.length,0)
  }
  const client=openAI(async()=>Response.json({},{status:429}))
  client.configure('sk-'+'a'.repeat(25))
  const pending=prepareSend(input,{api:client,feature:'food',guard(){}})
  const send=buttons()[1]
  send.onclick()
  send.onclick()
  const options=await pending
  assert.equal(events.length,0)
  await assert.rejects(client.run(input,options),/quota/)
  assert.deepEqual(events,[{provider:'openai',feature:'meal',photos:true,context:false}])
})

test('the review leads with a plain summary and keeps the exact content in one closed section',async t=>{
  const {doc,buttons}=mockDocument(t)
  const input={model,effort,targets:true,goal:'More fiber please'}
  const view=inspection(input,delivery(model,{}),{feature:'targets'})
  const pending=reviewRequest(view)
  const all=node=>[node.textContent??'',...node.children.flatMap(all)].join('\n')
  const panel=doc.body.children[0].children[0]
  const exact=panel.children.find(node=>node.children.some(child=>child.textContent==='Show exactly what is sent'))
  assert(!exact.open)
  assert.equal(exact,panel.children.at(-1))
  const summary=panel.children.filter(node=>node!==exact).map(all).join('\n')
  assert.match(summary,/To OpenAI · GPT 6\.2 Sol[\s\S]*may charge you[\s\S]*More fiber please[\s\S]*meals and saved targets stay private[\s\S]*not to store/)
  assert.doesNotMatch(summary,/store=false|api\.openai\.com|reasoning|[{}]|0 photos/)
  const details=all(exact)
  for(const text of [view.prompt,view.instructions,view.destination,view.retention,model,JSON.stringify(view.schema,null,2)])
    assert(details.includes(text))
  assert.match(details,/store=false/)
  const send=buttons()[1]
  send.onclick({detail:2})
  assert.equal(doc.body.children.length,1,'A carried-over double-click must not send')
  send.onclick({detail:1})
  await pending
  const background=inspection(input,delivery(model,api),{feature:'targets'})
  assert.match(background.storage,/OpenAI stores this request and reply.*can fail/)
})

test('direct Chat sends once without a dialog and still honors abort, guards and activity logging',async t=>{
  const {preview}=await import('./chat-preview.mjs')
  const {doc,events,buttons}=mockDocument(t)
  const calls=[]
  const client=openAI(async(_,options)=>{
    calls.push(JSON.parse(options.body))
    const req=Object.assign([options.body],{headers:{host:'127.0.0.1:'+(process.env.PORT||47966)},url:'/mock',method:'POST'})
    let stream=''
    await preview(req,{writeHead(status){assert.equal(status,200)},write(chunk){stream+=chunk},end(){}})
    return new Response(stream)
  })
  client.configure('sk-'+'x'.repeat(25))
  const signal=new AbortController().signal
  async function send(text,signal,guard=()=>{},directChat=true){
    const input={model,effort,text,images:[],history:[],context:''}
    const options=await prepareSend(input,{api:client,feature:'chat',directChat,signal,guard})
    let result=''
    await client.chat(input,{...options,signal,append:delta=>{result+=delta}})
    return result
  }
  await assert.rejects(send('Canceled draft',AbortSignal.abort()),{name:'AbortError'})
  await assert.rejects(send('Changed context',signal,()=>{throw Error('Changed')}),/Changed/)
  assert.equal(calls.length,0)
  assert.equal(events.length,0)
  assert.equal(doc.body.children.length,0)
  const pending=send('Protected draft',signal,undefined,false)
  const [cancel,stale]=buttons()
  cancel.onclick()
  await assert.rejects(pending,{name:'ReviewCanceled'})
  const next=send('Revised draft',signal)
  stale.onclick()
  assert.equal(doc.body.children.length,0)
  assert.equal(await next,'Simulated reply. 0 prior turns. 0 photos. No oats. No goal. No targets.')
  assert.equal(calls.length,1)
  assert.match(calls[0].instructions,/missing food log data.*Context → Food log.*Apply/)
  assert.equal(calls[0].input[0].content[0].text,'Question\nRevised draft')
  assert.deepEqual(events,[{provider:'openai',feature:'chat',photos:false,context:false}])
  assert.equal(doc.body.children.length,0)
})

test('the chat rehearsal serves the versioned stylesheet from both entry pages',async()=>{
  const {preview}=await import('./chat-preview.mjs')
  const read=async url=>{
    let body
    const headers={host:'127.0.0.1:'+(process.env.PORT||47966)}
    await preview({headers,url},{writeHead(status){assert.equal(status,200);return this},end(data){body=data}})
    return body
  }
  for(const entry of ['/','/vip/']){
    const path=(await read(entry)).match(/href="\.(\/style\.css\?build=[a-f0-9]+)"/)[1]
    assert.match(await read(path),/\.chat-sharing/)
  }
})

function reviewStore(){
  const map=new Map()
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key),map}
}

test('only checked Send remembers a review, never hiding, canceling, failed validation or ordinary Send',async t=>{
  const {doc,buttons}=mockDocument(t)
  const storage=reviewStore(),preferences=reviewPreferences(storage,'one',false)
  for(const action of ['escape','cancel','hide','changed','once','remember']){
    let changed=false
    const pending=prepareSend(base,{api,feature:'food',preferences,guard(){if(changed)throw Error('Changed')}})
    const [label,cancel,send]=buttons()
    const [box,copy]=label.children
    assert.equal(box.type,'checkbox')
    assert(!box.checked)
    assert.match(copy.textContent,/Don’t ask again for Food Log/)
    box.checked=action!=='once'
    if(action==='escape')doc.body.children[0].oncancel({preventDefault(){}})
    if(action==='cancel')cancel.onclick()
    if(action==='hide'){doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));doc.hidden=false}
    changed=action==='changed'
    send.onclick()
    if(['once','remember'].includes(action))await pending
    else await assert.rejects(pending,/Changed|canceled/)
    assert.equal(storage.map.size,action==='remember'?1:0)
  }
  const options=await prepareSend(base,{api,feature:'food',preferences,guard(){},review:()=>assert.fail()})
  assert.equal(doc.body.children.length,0)
  preferences.restore('food')
  assert.throws(options.checkReview,/preference changed/)
})

test('manual groups survive reopening separately and only on their approved journal and route',async()=>{
  const storage=reviewStore()
  const seen=[]
  async function send(feature,input=base,{slot='one',drive=false,client=api,remember=true,automatic=false}={}){
    return prepareSend(input,{feature,api:client,automatic,preferences:reviewPreferences(storage,slot,drive),
      guard(){},review:view=>{seen.push(view.rememberLabel);return remember}})
  }
  const report={model,effort,summary:true,prompt:'Fictional weekly report'}
  const targets={model,effort,targets:true,goal:'Fictional goal'}
  for(let pass=0;pass<2;pass++){
    await send('food')
    await send('followUp')
    await send('weekly',report)
    await send('daily',report)
    await send('targets',targets)
    await send('test')
  }
  assert.deepEqual(seen,['Food Log','Manual Yummary','Daily targets','API test'])
  await send('daily',report,{slot:'other',automatic:true})
  assert.equal(storage.map.size,4)
  await send('food',base,{slot:'other'})
  await send('food',base,{drive:true,remember:false})
  await send('food',base,{client:{},remember:false})
  await send('food',base,{client:{managed:true},remember:false})
  await send('food',{...base,model:'gemini-3.8-flash'},{remember:false})
  assert.deepEqual(seen.slice(4),Array(5).fill('Food Log'))
  assert.doesNotMatch(JSON.stringify([...storage.map]),/Fictional|goal|prompt/)
  const prefs=reviewPreferences(storage,'one',false)
  prefs.restore('report')
  await send('daily',report)
  await send('food')
  assert.deepEqual(seen.slice(9),['Manual Yummary'])
  storage.setItem('one'+reviewPrefix+'food','invalid')
  await send('food')
  assert.equal(seen.length,11)
  storage.setItem=()=>{throw Error('Full')}
  await assert.rejects(send('test',base,{slot:'new'}),/Could not save/)
  await send('test',base,{slot:'new',remember:false})
})

test('Maximum Privacy offers no skip control and old choices stay invalid after leaving it',async()=>{
  const storage=reviewStore(),preferences=reviewPreferences(storage,'one',false)
  const prompts=[]
  const send=()=>prepareSend(base,{api,feature:'food',preferences,guard(){},review:view=>{prompts.push(view.rememberLabel);return true}})
  await send()
  const skipped=await send()
  for(const enabled of [true,false]){
    storage.setItem('one'+maximumSuffix,JSON.stringify({enabled,epoch:String(enabled),paused:true,photosPaused:true,keysPaused:true}))
    assert.throws(skipped.checkReview,/changed/)
    await send()
  }
  assert.deepEqual(prompts,['Food Log',undefined,'Food Log'])
})

test('settings list each review, isolate reset from other approvals and keep the sample read-only',t=>{
  const {doc}=mockDocument(t)
  const list=doc.body,status={}
  const panel={querySelector:s=>s==='[data-reviews]'?list:status}
  const prefs=reviewPreferences(reviewStore(),'fixture',false)
  const route=delivery(model,api)
  for(const feature of ['test','food'])prefs.choice(base,feature,null,route).remember()
  let refreshed=0
  showReviewSettings(panel,prefs,false,()=>refreshed++)
  assert.deepEqual(list.children.map(row=>row.children[0].textContent),
    ['Food Log','Manual Yummary','Daily targets','API test','Reformat reply','Retry original request'])
  const [label,detail,reset]=list.children[0].children
  label.focus=()=>{}
  reset.remove=()=>{}
  reset.onclick()
  assert.equal(refreshed,1)
  assert.equal(detail.textContent,'Ask every time')
  assert(!prefs.read('food'))
  assert(prefs.read('test'))
  showReviewSettings(panel,null,false)
  assert.equal(list.children.length,6)
  assert(list.children.every(row=>row.children.length===2))
})

test('the review shows a rough cost only with a sound basis and leaves the request alone',async()=>{
  const row=(day,cost,changes)=>({model,effort,feature:'food',vip:false,status:'complete',at:'2026-12-'+day+'T12:00:00.000Z',
    input:1000,output:cost*1e5-200,cached:0,write:0,cost,...changes})
  const rough=(records,input={},options={},provider={})=>
    inspection({...base,...input},delivery(input.model||model,provider),{feature:'food',records,...options}).rough
  // Only the last five finished requests of the same kind count.
  const earlier=[row('01',.09),row('10',.012),row('11',.02),row('12',.014),row('13',.013),row('14',.011)]
  const others=[row('20',.5,{feature:'chat'}),row('21',.5,{effort:'high'}),row('22',.5,{model:'gpt-6-luna'}),row('23',.5,{vip:true}),
    row('24',.5,{phase:'retry'}),row('25',.5,{status:'failed'}),row('26',undefined,{output:undefined})]
  assert.equal(rough([...earlier,...others]),'Rough cost: up to about $0.02, going by your last 5 requests of this kind. The real amount can differ.')
  assert.match(rough([row('10',.004)]),/less than \$0\.01, going by your last request of this kind\./)
  assert.match(rough(earlier,{images:[photo]}),/ More photos cost more\.$/)
  // Without earlier requests, text and photos have a ceiling.
  assert.match(rough([]),/^Rough cost: up to about \$0\.0[4-9], at standard prices\. The real amount can differ\.$/)
  const cents=(images,input={})=>Number(rough(others,{...input,images}).match(/^Rough cost: up to about \$(0\.\d\d), at standard prices/)[1])
  const large='data:image/jpeg;base64,/9j/'+'A'.repeat(500000),many=Array(8).fill(large)
  assert.equal(cents([large]),cents([photo]),'The size of the photo data is not text')
  assert(cents(many)-cents([])>=.05&&cents(many)-cents([])<=.07,'8 photos of 3000 tokens at $2.50 per million')
  assert(cents(many,{model:'gemini-3.8-flash'})<cents(many))
  assert.match(rough([],{model:'gemini-3.8-flash'}),/at standard prices/)
  assert.equal(rough(earlier,{},{},{managed:true}),undefined,'VIP requests cost the person nothing')

  const plain=inspection(base,delivery(model,api),{feature:'food'}),known=inspection(base,delivery(model,api),{feature:'food',records:earlier})
  assert.deepEqual({...known,rough:0},{...plain,rough:0})
  // Records are read only for a review, and declining still sends nothing.
  let reads=0
  const records=()=>{reads++;return earlier}
  const send=options=>prepareSend(base,{api,feature:'food',guard(){},records,...options})
  await send({automatic:true})
  assert.equal(reads,0)
  await assert.rejects(send({review:async view=>{assert.match(view.rough,/last 5 requests/);throw Error('Declined')}}),/Declined/)
  assert.equal(reads,1)
})
