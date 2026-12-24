import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultModel} from '../src/api.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {membership} from '../src/membership.mjs'
import {delivery,inspection,prepareSend,reviewRequest,cancelReview,scheduleDisclosure} from '../src/ai-review.mjs'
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
    append(child){this.children.push(child)}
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
