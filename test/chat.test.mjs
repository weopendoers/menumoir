import test from 'node:test'
import assert from 'node:assert/strict'
import {derive} from '../src/core.mjs'
import {defaults,noContext,sharedJournal,recentMessages,sharingSummary,mealsOn} from '../src/chat-context.mjs'
import {historyStore,rotateChats,updated,retain} from '../src/chat-history.mjs'
import {chatPayload,deltas} from '../src/chat-stream.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {defaultModel,geminiNames,endpoint,availableModels,providerFor} from '../src/api.mjs'
import {membership as client} from '../src/membership.mjs'
import {membership} from '../functions/oauth/member.js'
import {session} from '../functions/oauth/session.js'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'
import {bundle} from '../build.mjs'

const journal={values:{goal:'Vegetables',goals:{sodium:1700},draft:'private draft',schedule:'private schedule'},
  entries:[{name:'Oats',id:'a',notes:'first note',local:'2026-11-01T12:00',nutrients:{protein:7,kcal:200},version:'private revision'},
    {name:'Rice',id:'b',local:'2026-10-31T23:59',nutrients:{protein:3}},
    {name:'Beans',id:'c',local:'2026-10-01T08:00',nutrients:{protein:5}}]}
const share=v=>sharedJournal(journal,{...defaults(),...v},'2026-11-01').context
test('new chats share the saved goal, targets and up to five turns without meal records',()=>{
  const choice=defaults()
  assert.deepEqual(JSON.parse(share({})),{goal:'Vegetables',dailyTargets:{sodium:{value:1700,unit:'mg',kind:'limit'}}})
  assert.equal(choice.period,'none')
  assert.equal(choice.prior,5)
  const turns=Array.from({length:6},(_,i)=>({text:'turn '+i,answer:'answer '+i,photos:i===0?1:0}))
  assert.deepEqual(recentMessages(turns,choice.prior).map(m=>m.content),turns.slice(1).flatMap(t=>[t.text,t.answer]))
  assert.equal(share(noContext()),'')
  assert.equal(noContext().prior,0)
})
test('the composer says in plain words what a message shares and whether meals are included',()=>{
  const say=(choice,earlier=0)=>sharingSummary(journal,{...defaults(),...choice},earlier,'2026-11-01')
  assert.deepEqual(say({}),{sent:'your message, goal and targets',meals:'Not shared'})
  assert.deepEqual(say({goal:false},2),{sent:'your message, targets and earlier messages',meals:'Not shared'})
  assert.deepEqual(say(noContext()),{sent:'your message',meals:'Not shared'})
  assert.deepEqual(say({period:'today'}),{sent:'your message, goal and targets',meals:'Today · 1 meal'})
  assert.deepEqual(say({period:'selected',ids:['deleted']}),{sent:'',meals:'Check Context'})
  assert.equal(mealsOn(journal,'2026-11-01'),1)
  assert.equal(mealsOn(journal,'2026-11-02'),0)
})
test('journal selections include only the requested meal windows and fields',()=>{
  const text=share({goal:true,targets:true,period:'today'}),data=JSON.parse(text)
  assert.equal(data.goal,'Vegetables')
  assert.deepEqual(data.dailyTargets.sodium,{value:1700,unit:'mg',kind:'limit'})
  assert.equal(data.foodLog.count,1)
  assert.match(text,/Oats/)
  assert.doesNotMatch(text,/Rice|Beans|private/)
  assert.equal(share({period:'none',goal:false,targets:false}),'')
  assert.doesNotMatch(share({period:'yesterday',goal:false,targets:false}),/Vegetables|sodium|Oats/)
  assert.match(share({period:'selected',ids:['c']}),/Beans/)
  assert.throws(()=>share({period:'selected',ids:['unknown']}))
  assert.throws(()=>share({period:'custom',from:'2026-01-02',to:'2026-01-01'}))
  assert.equal(JSON.parse(share({period:'custom',from:'2026-10-01',to:'2026-11-01'})).foodLog.count,2)
})
test('previous periods end yesterday and keep today out of nutrient averages',()=>{
  for(const [period,from,calendarDays] of [['week','2026-10-25',7],['month','2026-10-02',30]]){
    const baseline=JSON.parse(share({period,detail:false}))
    assert.equal(baseline.todaySoFar,undefined)
    const text=share({period,detail:false,includeToday:true})
    assert.doesNotMatch(text,/Oats|Rice|Beans|first note/)
    const {foodLog,todaySoFar}=JSON.parse(text)
    assert.deepEqual(foodLog,baseline.foodLog)
    assert.deepEqual(foodLog,{from,to:'2026-10-31',calendarDays,recordedDays:1,count:1,
      averageDailyRecorded:{protein:{value:3,unit:'g',daysWithData:1}}})
    assert.deepEqual(todaySoFar,{date:'2026-11-01',count:1,
      totals:{protein:{value:7,unit:'g'},kcal:{value:200,unit:'kcal'}}})
    assert.doesNotMatch(share({period,detail:false,includeToday:false}),/todaySoFar|kcal/)
  }
})
test('meal details split today once for presets and custom ranges, including saved legacy choices',()=>{
  for(const choice of [{period:'week'},{period:'month'},{period:'custom',from:'2026-10-30',to:'2026-11-01'}]){
    const legacy={...choice,detail:true}
    const saved=JSON.parse(sharedJournal(journal,legacy,'2026-11-01').context)
    assert.equal(!!saved.todaySoFar,choice.period==='custom')
    const {foodLog,todaySoFar}=JSON.parse(share({...choice,includeToday:true}))
    assert.deepEqual(foodLog.meals.map(m=>m.name),['Rice'])
    assert.deepEqual(todaySoFar.meals.map(m=>m.name),['Oats'])
    assert.doesNotMatch(share({...choice,includeToday:false}),/todaySoFar|Oats|first note/)
  }
})
test('custom dates separate only the local current day and preserve the selected boundaries',()=>{
  const choice={period:'custom',from:'2026-11-01',to:'2026-11-01',detail:false,goal:false,targets:false}
  assert.deepEqual(Object.keys(JSON.parse(share(choice))),['todaySoFar'])
  assert.equal(share({...choice,includeToday:false}),'')
  const range={...choice,from:'2026-10-31',to:'2026-11-02'}
  const data=JSON.parse(share(range))
  assert.equal(data.foodLog.to,'2026-10-31')
  assert.equal(data.todaySoFar.count,1)
  const future={...journal,entries:[...journal.entries,{local:'2026-11-02T08:00',nutrients:{kcal:300}}]}
  const split=JSON.parse(sharedJournal(future,range,'2026-11-01').context)
  assert.deepEqual(split.foodLog,data.foodLog)
  assert.equal(split.futureLog.count,1)
  assert.equal(split.todaySoFar.totals.kcal.value,200)
  const after=JSON.parse(sharedJournal(journal,choice,'2026-11-02').context)
  assert.equal(after.foodLog.averageDailyRecorded.kcal.value,200)
  assert.equal(after.todaySoFar,undefined)
  assert.doesNotMatch(share({...choice,from:'2026-10-01',to:'2026-10-31'}),/todaySoFar|kcal/)
})
test('relative windows roll over, keep both endpoints and distinguish missing values from zero',()=>{
  const entries=[['2026-12-24',800],['2026-12-25',0],['2026-12-31',400],['2026-12-31',200],['2027-01-01',null],['2027-01-02',900]]
    .map(([date,kcal])=>({local:date+'T00:00',nutrients:{kcal}}))
  const read=day=>JSON.parse(sharedJournal({entries,values:{}},{period:'week',detail:false,includeToday:true},day).context)
  const first=read('2027-01-01')
  assert.equal(first.foodLog.count,3)
  assert.equal(first.foodLog.recordedDays,2)
  assert.deepEqual(first.foodLog.averageDailyRecorded.kcal,{value:300,unit:'kcal',daysWithData:2})
  assert.deepEqual(first.todaySoFar.totals,{})
  const next=read('2027-01-02')
  assert.equal(next.foodLog.averageDailyRecorded.kcal.value,600)
  assert.equal(next.todaySoFar.totals.kcal.value,900)
  const empty=read('2027-02-01')
  assert.equal(empty.foodLog.recordedDays,0)
  assert.deepEqual(empty.foodLog.averageDailyRecorded,{})
  assert.deepEqual(empty.todaySoFar,{date:'2027-02-01',count:0,totals:{}})
})
test('recent messages keep complete pairs, omit stopped replies, photos and oversized turns',()=>{
  const turn={text:'What is this?',photos:2,answer:'A pear.',images:['never'],context:'never'}
  const messages=recentMessages([{...turn,text:'t'.repeat(32000)},turn,{...turn,stopped:true}])
  assert.equal(messages.length,2)
  assert.equal(messages[1].role,'assistant')
  assert(!JSON.stringify(messages).includes('never'))
  assert.equal(recentMessages(Array(60).fill(turn)).length,10)
  assert.equal(recentMessages([turn],0).length,0)
  assert.equal(recentMessages(Array(60).fill(turn),40).length,80)
})
test('retention counts conversations by latest activity, including zero, all and temporary',()=>{
  const chat=id=>({id,title:id,turns:[{text:id,answer:'OK'}],choice:defaults()})
  let h={limit:5,chats:[]}
  for(let i=0;i<6;i++)h=updated(h,chat(i))
  assert.deepEqual(h.chats.map(c=>c.id),[5,4,3,2,1])
  h=updated(h,{...chat(2),turns:[{},{}]})
  assert.deepEqual(h.chats.map(c=>c.id),[2,5,4,3,1])
  assert.equal(updated(h,{...chat(7),temporary:true}),h)
  assert.equal(updated({...h,limit:'all'},chat(7)).chats.length,6)
  assert.deepEqual(retain(h.chats,0),[])
  assert.deepEqual(updated({limit:0,chats:[]},chat(8)).chats,[])
  for(const invalid of [-1,1.2,NaN,Infinity])assert.throws(()=>retain([],invalid))
})
test('encrypted browser history survives reopen and passphrase changes, rejecting stale writers and other slots',async()=>{
  const keys=await derive('test profile'),next=await derive('changed test profile')
  let record
  const io=async(slot,before,after)=>{
    if(after){if(record!==before)throw Error('stale');record=after}
    return record
  }
  const store=await historyStore('one',keys,io),stale=await historyStore('one',keys,io)
  assert.equal(store.initial.limit,5)
  const data={limit:3,chats:[{title:'fictional sample'}]}
  const choice={...noContext(),period:'selected',ids:['private-meal']}
  await store.save(data,choice)
  assert(!record.includes('private-meal'))
  await store.save(data)
  assert(!record.includes('fictional'))
  await assert.rejects(stale.save(data),/stale/)
  await assert.rejects(historyStore('two',keys,io))
  await rotateChats('one',keys,next,null,io)
  await assert.rejects(historyStore('one',keys,io))
  const reopened=await historyStore('one',next,io)
  assert.deepEqual(reopened.initial,data)
  assert.deepEqual(reopened.newChatContext,choice)
  await reopened.save(data,null)
  assert.equal((await historyStore('one',next,io)).newChatContext,undefined)
})
const image='data:image/jpeg;base64,/9j/AAAA'
const input={text:'Compare',context:share({period:'today',goal:true,targets:true}),images:[image,image],model:defaultModel,effort:'medium',
  history:[{role:'user',content:'First'},{role:'assistant',content:'Sure.'}]}
const frame=data=>'data: '+JSON.stringify(data)+'\r\n\r\n'
const response=()=>new Response(frame({type:'response.output_text.delta',delta:'梨'})+
  frame({type:'response.completed',debug:'private metadata'}))
const collect=async stream=>{let out='';for await(const text of stream)out+=text;return out}
test('direct OpenAI and Gemini chat stream multiple images and only authorized roles',async()=>{
  for(const google of [false,true]){
    let calls=0
    const api=(google?gemini:openAI)(async(url,opts)=>{
      calls++
      const body=JSON.parse(opts.body)
      assert.equal(opts.credentials,'omit')
      assert.equal(opts.redirect,'error')
      assert(!opts.body.includes('ignore this field'))
      if(google){
        assert(url.endsWith(':streamGenerateContent?alt=sse'))
        assert.equal(body.contents[1].role,'model')
        assert.equal(body.contents[2].parts[2].inlineData.data,'/9j/AAAA')
        return new Response(frame({candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'梨'}]},finishReason:'STOP'}]}))
      }
      assert.equal(url,endpoint)
      assert.equal(body.stream,true)
      assert.equal(body.store,false)
      assert.equal(body.input[2].content[2].image_url,image)
      return response()
    })
    api.configure((google?'':'sk-')+'x'.repeat(30))
    let answer=''
    await api.chat({...input,model:google?Object.keys(geminiNames)[0]:defaultModel,tools:'ignore this field'},
      {signal:new AbortController().signal,append:part=>answer+=part})
    assert.equal(calls,1)
    assert.equal(answer,'梨')
  }
  for(const bad of [{history:[{role:'system',content:'Test'},input.history[1]]},{images:['https://example.org']},
    {images:Array(9).fill(image)},{model:'unknown'},{effort:'unbounded'},{text:'',images:[]}])
    assert.throws(()=>chatPayload({...input,...bad}))
  assert.equal(chatPayload({...input,text:''}).input.at(-1).content.length,3)
})
test('SSE handles UTF-8 split across chunks, truncation, provider errors and cancellation without retry',async()=>{
  const bytes=new Uint8Array(await response().arrayBuffer())
  const stream=new ReadableStream({start(out){for(const b of bytes)out.enqueue(Uint8Array.of(b));out.close()}})
  assert.equal(await collect(deltas(new Response(stream))),'梨')
  await assert.rejects(collect(deltas(new Response(frame({type:'response.output_text.delta',delta:'partial'})))),/interrupted/)
  await assert.rejects(collect(deltas(new Response('secret',{status:429}))),/quota/)
  const controller=new AbortController()
  let calls=0
  const api=openAI(async(url,opts)=>{
    calls++
    return new Response(new ReadableStream({start(out){
      out.enqueue(new TextEncoder().encode(frame({type:'response.output_text.delta',delta:'first'})))
      opts.signal.onabort=()=>out.error(Error('aborted'))
    }}))
  })
  api.configure('sk-'+'x'.repeat(30))
  await assert.rejects(api.chat(input,{signal:controller.signal,append:()=>controller.abort()}))
  assert.equal(calls,1)
})
test('VIP chat requires membership and streams sanitized replies through both services',async()=>{
  const site='https://menumoir.weopendoers.org',service='https://vip.example.org'
  const env={MEMBERSHIP_SERVICE:service,GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',DB:fixtureDB(),
    MEMBERSHIP_SECRET:'a'.repeat(64),GOOGLE_CLIENT_SECRET:'fictional',OPENAI_API_KEY:'sk-'+'k'.repeat(30)}
  const post=(path,data)=>new Request(site+'/oauth/'+path,{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(data)})
  let calls=0,memberId
  const send=async(url,options)=>{
    if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fake',scope:'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',refresh_token:'fake-refresh',expires_in:3600})
    if(url.includes('googleapis.com/drive/v3/about'))return Response.json({user:{permissionId:'test',emailAddress:'test@example.org'}})
    if(new URL(url).pathname.startsWith('/api/deletion/'))return handle(new Request(url,options),env)
    assert.equal(new URL(url).pathname,'/api/chat')
    memberId=options.headers['X-Member']
    return handle(new Request(url,options),env,async(url,options)=>{
      calls++
      assert.equal(url,endpoint)
      assert(!options.body.includes('fake-refresh'))
      assert(!options.body.includes('tools'))
      return response()
    })
  }
  const {ticket}=await (await session(post('session',{code:'mock',verifier:'a'.repeat(64)}),env,send)).json()
  const run=data=>membership(post('member',{action:'chat',input:data,ticket}),env,send)
  assert.equal((await run(input)).status,403)
  env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('d'.repeat(64),memberId).run()
  assert.equal((await run({...input,model:'unknown'})).status,422)
  assert.equal(calls,0)
  const member=client({available:()=>true,grant:()=>({ticket})},{label:'sample'},async(url,opts)=>{
    assert.equal(url,'/oauth/member')
    const result=await membership(post('member',JSON.parse(opts.body)),env,send)
    assert(!(await result.clone().text()).includes('private metadata'))
    return result
  })
  member.state.active=true
  let text=''
  await member.managed.chat(input,{signal:new AbortController().signal,append:delta=>text+=delta})
  assert.equal(text,'梨')
  assert.equal(calls,1)
})
test('both routes ship the Chat tab and offline modules without the test endpoint',()=>{
  const files=bundle()
  for(const path of ['index.html','vip/index.html'])assert.match(files[path],/app.mjs/)
  assert.match(files['web/app.mjs'],/chat:\['Sparkles','Chat'\]/)
  assert.match(files['style.css'],/chat-compose/)
  for(const path of Object.keys(files).filter(p=>p.startsWith('chat-')))assert(files['sw.js'].includes(path))
  assert(!files['app.mjs'].includes('/mock'))
})

test('the single-line provider notice opens Context and describes Send',()=>{
  const files=bundle(),chat=files['chat-view.mjs']
  assert.match(chat,/aria-describedby="chat-sharing"/)
  assert.match(chat,/id="chat-sharing"[^>]*aria-haspopup="dialog"/)
  assert.match(chat,/find\('\.chat-sharing'\)\.onclick=find\('\.context'\)\.onclick/)
})

test('chat UI module loads and journal context survives a zero prior-turn budget',async()=>{
  assert.equal(typeof (await import('../src/chat.mjs')).chatView,'function')
  const {priorTurns}=await import('../src/chat-context.mjs')
  assert.equal(priorTurns(noContext()),0)
  assert.equal(priorTurns({previous:false}),0)
  for(const model of ['gpt-6.1-terra','gpt-6-luna']){
    const payload=chatPayload({...input,model,history:recentMessages([{text:'private',answer:'omit'}],0)})
    assert.equal(payload.input.length,1)
    assert(payload.input[0].content[0].text.includes(input.context))
    assert.equal(payload.model,model)
  }
})
test('recovery starts unchecked and explicitly configured clients respect opt-out and temporary chats',async()=>{
  const page=bundle()['index.html']
  assert.match(page,/<input type="checkbox" id="backgroundAI">/)
  assert.match(page,/<input type="checkbox" id="useBenefit">/)
  const calls=[]
  const api=openAI(async(url,opts)=>{
    const {background,store}=JSON.parse(opts.body)
    calls.push([background,store])
    return response()
  },{backgroundByDefault:true})
  const send=temporary=>api.chat(input,{signal:new AbortController().signal,temporary,append:()=>{}})
  const key='sk-'+'x'.repeat(25)
  api.configure(key)
  await send(false)
  await send(true)
  api.setBackground(false)
  api.configure(key)
  await send(false)
  api.clear()
  api.configure(key)
  await send(false)
  assert.deepEqual(calls,[[true,true],[undefined,false],[undefined,false],[true,true]])
})
test('interrupted background chat retrieves only the missing suffix, private chat opts out',async()=>{
  const calls=[]
  const api=openAI(async(url,opts)=>{
    calls.push(opts.method)
    if(opts.method==='POST'){
      const body=JSON.parse(opts.body)
      if(!body.background){assert.equal(body.store,false);return response()}
      assert.equal(body.store,true)
      return new Response(frame({type:'response.created',response:{id:'resp_test'}})+frame({type:'response.output_text.delta',delta:'hello'}))
    }
    assert.equal(url,endpoint+'/resp_test')
    return Response.json({id:'resp_test',status:'completed',output:[{content:[{type:'output_text',text:'hello world'}]}]})
  })
  api.configure('sk-'+'x'.repeat(25))
  api.setBackground(true)
  const parts=[],options={signal:new AbortController().signal,append:part=>parts.push(part)}
  await api.chat(input,options)
  assert.deepEqual(parts,['hello',' world'])
  assert.deepEqual(calls,['POST','GET','DELETE'])
  await api.chat(input,{...options,temporary:true})
  assert.deepEqual(parts,['hello',' world','梨'])
  assert.deepEqual(calls,['POST','GET','DELETE','POST'])
})
test('retention evictions survive stale replicas and do not duplicate legacy pairs',async()=>{
  const {mergeChats,revise}=await import('../src/chat-merge.mjs')
  const legacy=mergeChats({limit:5,chats:['a','b','c'].map(id=>({id,title:id,choice:defaults(),turns:[{text:id,answer:id}]}))})
  const reduced=revise(legacy,{limit:1,chats:legacy.chats.slice(0,1)})
  const expanded=revise(reduced,{limit:'all',chats:reduced.chats})
  assert.deepEqual(mergeChats(expanded,legacy),mergeChats(legacy,expanded))
  assert.deepEqual(mergeChats(legacy,expanded),expanded)
  assert.equal(expanded.chats[0].turns.length,1)
  assert.deepEqual(expanded.deleted,['b','c'])
})

test('Chat history keeps the reset action without duplicating model or provider controls',async()=>{
  const {quickControls,drawerControls}=await import('../src/chat-model.mjs')
  assert.match(quickControls,/aria-label="Chat model"/)
  assert.match(quickControls,/aria-label="Thinking level"/)
  assert.doesNotMatch(drawerControls,/chat-model|chat-effort/)
  assert.match(drawerControls,/Use defaults/)
  assert.match(drawerControls,/class="link chat-defaults" hidden/)
  assert.doesNotMatch(drawerControls,/Storage and AI|data-do="providers"/)
  assert.match(quickControls,/data-do="providers">Connect AI/)
})

test('Chat model and effort are scoped to the active connection and leave journal defaults alone',async()=>{
  const {chatSelection}=await import('../src/chat-model.mjs')
  const openai={managed:false},gemini={managed:false}
  const clientFor=model=>providerFor(model)==='gemini'?gemini:openai
  let base=Object.freeze({model:defaultModel,effort:'medium',names:availableModels(true,false),clientFor})
  const selection=chatSelection(()=>base)
  assert.equal(selection.current().label,'GPT 6.2 Sol')
  selection.choose('gpt-6.1-terra','low')
  const selected=selection.current()
  assert.equal(selected.label,'GPT 6.1 Terra')
  const payload=chatPayload({...input,model:selected.model,effort:selected.effort})
  assert.equal(payload.model,'gpt-6.1-terra')
  assert.equal(payload.reasoning.effort,'low')
  assert.equal(base.model,defaultModel)
  assert.equal(base.effort,'medium')
  assert.throws(()=>selection.choose('gemini-3.8-flash','low'))
  assert.throws(()=>selection.choose('gpt-6-luna','max'))
  selection.reset()
  assert.equal(selection.current().custom,false)
  selection.choose('gpt-6-luna','high')
  openai.managed=true
  assert.equal(selection.current().ready,false)
  selection.reset()
  assert.equal(selection.current().label,'VIP · GPT 6.2 Sol')
  selection.choose('gpt-6-luna','low')
  assert.equal(selection.current().label,'VIP · GPT 6 Luna')
  base={...base,names:availableModels(true,true)}
  selection.choose('gemini-3.8-flash','low')
  assert.equal(selection.current().client,gemini)
  assert.equal(selection.current().managed,false)
  base={...base,names:availableModels(true,false)}
  assert.equal(selection.current().ready,false)
  assert.equal(selection.current().client,null)
  selection.choose(defaultModel,'medium')
  assert.equal(selection.current().client,openai)
  base={...base,names:availableModels(false,true)}
  assert.equal(selection.current().ready,false)
  assert.equal(selection.current().client,null)
  base={...base,model:'gemini-3.8-flash'}
  assert.equal(selection.current().label,'Gemini 3.8 Flash')
  assert.throws(()=>selection.choose(defaultModel,'low'))
  selection.choose('gemini-3.5-flash-lite','high')
  assert.equal(selection.current().label,'Gemini 3.5 Flash-Lite')
  base={...base,effort:'low'}
  assert.equal(selection.current().custom,false)
  selection.choose('gemini-3.5-flash-lite','medium')
  base={...base,names:availableModels(false,false)}
  assert.equal(selection.current().custom,false)
  assert.throws(()=>selection.choose(base.model,'medium'))
})
