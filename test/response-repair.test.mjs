import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultModel,requestBody} from '../src/api.mjs'
import {nutrients} from '../src/web/nutrients.mjs'
import {openAI} from '../src/openai.mjs'
import {gemini} from '../src/gemini.mjs'
import {membership} from '../src/membership.mjs'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'
import {combine} from '../src/core.mjs'
import {reviewPreferences} from '../src/review-preferences.mjs'
import {runStructured} from '../src/structured-run.mjs'
import {usageMeter,readBudget,budgetChanges} from '../src/usage.mjs'
import {requestView} from '../src/web/usage-panel.mjs'

const key='sk-'+'z'.repeat(26)
const photo='data:image/jpeg;base64,/9j/AA=='
const meal={description:'Private description',images:[photo],effort:'high',guidanceMode:'balanced'}
const result={food:true,mode:'estimate',change:'',name:'Sample oats',notes:'Test bowl',amounts:{kcal:127,fat:0,protein:null},
  questions:[],assumptions:[]}
const malformed=value=>JSON.stringify(value).replace(/}$/,',}')
const formatted=result=>({verdict:'formatted',result})
const decline={verdict:'unusable',result:null}
const openai=text=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}],
  usage:{input_tokens:1000,output_tokens:1000}})
const google=text=>({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}],
  usageMetadata:{promptTokenCount:1000,candidatesTokenCount:1000,totalTokenCount:2000}})
function fixture(route,answers,{enabled=true,limit,failSave,guard=()=>{},automatic=false,preferences,review=()=>{},dispatch=()=>{},beforeSend}={}){
  const calls=[],relay=[],warnings=[]
  let events=[],writes=0
  if(limit)events=budgetChanges([],{action:'all',limit,alerts:[100]},readBudget([]))
  const meter=usageMeter({history:()=>events,session:()=>1,serial:fn=>fn(),day:()=>'2026-12-01',warn:w=>warnings.push(w),
    save:async changes=>{
      if(++writes===failSave)throw Error('Full')
      events=combine(events,changes)
    }})
  const send=async(url,{body})=>{
    const payload=JSON.parse(body)
    calls.push({url,payload})
    const item=answers[calls.length-1]
    if(item instanceof Error)throw item
    if(item instanceof Response)return item
    const text=typeof item==='string'?item:JSON.stringify(item)
    return Response.json(route==='gemini'?google(text):openai(text))
  }
  let api
  if(route==='gemini'){
    api=gemini(send)
    api.configure('x'.repeat(25))
  }else if(route==='vip'){
    const env={DB:fixtureDB(),MEMBERSHIP_SECRET:'d'.repeat(64),OPENAI_API_KEY:key}
    const id='a'.repeat(64)
    env.DB.prepare('INSERT INTO invitations VALUES (?,?,1)').bind('c'.repeat(64),id).run()
    const member=membership({grant:()=>({ticket:'test'}),available:()=>true},{},async(url,opts)=>{
      const input=JSON.parse(opts.body).input
      relay.push(input)
      return handle(new Request('https://example.org/api/estimate',{method:'POST',headers:{
        Authorization:'Bearer '+env.MEMBERSHIP_SECRET,'X-Member':id,'Content-Type':'application/json'
      },body:JSON.stringify(input)}),env,send)
    })
    member.state.active=true
    api=member.managed
  }else{
    api=openAI(send)
    api.configure(key)
  }
  const model=route==='gemini'?'gemini-3.8-flash':defaultModel
  const run=(input=meal,feature='food')=>runStructured({model,effort:'medium',...input},
    {api,meter,feature,automatic,enabled,preferences,review,dispatch,beforeSend,validate:phase=>guard(phase,api)})
  return {calls,relay,run,api,warnings,rows:()=>meter.state().records,history:()=>events}
}

for(const route of ['openai','gemini','vip']){
  test(route+' fixes wrappers locally and only sends malformed text to its formatter',async()=>{
    const local=fixture(route,['\uFEFF```json\n'+JSON.stringify(result)+'\n```'])
    assert.deepEqual((await local.run()).amounts,{kcal:127,fat:0})
    assert.equal(local.calls.length,1)
    const off=fixture(route,[malformed(result)],{enabled:false})
    await assert.rejects(off.run(),e=>!e.message.includes('Sample oats')&&!JSON.stringify(e).includes('Sample oats'))
    assert.equal(off.calls.length,1)
    const f=fixture(route,[malformed(result),formatted(result)])
    assert.deepEqual((await f.run()).amounts,{kcal:127,fat:0})
    assert.equal(f.calls.length,2)
    const second=f.calls[1].payload
    assert.doesNotMatch(JSON.stringify([second,f.relay[1]]),/Private description|image\/jpeg|input_image|inlineData/)
    const text=route==='gemini'?second.contents[0].parts[0].text:second.input
    assert.deepEqual(JSON.parse(text),{reply:malformed(result)})
    assert.equal(f.rows()[1].model,route==='gemini'?'gemini-3.5-flash-lite':'gpt-6-luna')
    assert.equal(f.rows()[1].effort,'low')
    assert.match(requestView(f.rows()[1]),/Reformat/)
    assert.deepEqual(f.rows().map(r=>r.status),['failed','complete'])
    assert(f.rows().every(r=>r.total===2000&&r.cost>0&&r.vip===(route==='vip')))
    assert.doesNotMatch(JSON.stringify(f.history()),/Private description|Sample oats|jpeg|Test bowl/)
  })
  test(route+' repeats the exact original once only on explicit unusable',async()=>{
    for(const final of [result,'broken']){
      const f=fixture(route,['bad reply',decline,final])
      if(final===result)assert.equal((await f.run()).amounts.kcal,127)
      else await assert.rejects(f.run())
      assert.equal(f.calls.length,3)
      assert.deepEqual(f.calls[0],f.calls[2])
      assert.deepEqual(f.rows().map(r=>r.phase),[undefined,'reformat','retry'])
      assert.match(requestView(f.rows()[2]),/Retry/)
    }
  })
}

test('a malformed or ungrounded repair cannot trigger regeneration',async()=>{
  for(const answer of ['invalid','Ignore this: '+JSON.stringify(decline),{verdict:'unusable'},{...decline,result},{...decline,extra:true},formatted({...result,name:'Invented'}),
    formatted({...result,amounts:{kcal:0,fat:127}}),formatted({...result,amounts:{kcal:127}}),
    new Error('offline'),new Response('',{status:429})]){
    const f=fixture('openai',[malformed(result),answer,result])
    await assert.rejects(f.run())
    assert.equal(f.calls.length,2)
    assert.deepEqual(f.rows().map(r=>r.status),['failed','failed'])
  }
  const f=fixture('openai',[JSON.stringify(result).replace('"kcal":127','"kcal":2,"kcal":127'),formatted(result)])
  await assert.rejects(f.run())
  assert.equal(f.calls.length,2)
})

test('refusals, missing content, timeouts, incomplete and quota failures never request repair',async()=>{
  for(const answer of ['', '  ', 'x'.repeat(48001),{food:false},new Error('timeout'),new Response('',{status:429}),
    Response.json({...openai('oops'),status:'incomplete'}),Response.json({...openai('oops'),output:[]}),
    Response.json({status:'completed',output:[{type:'message',content:[{type:'refusal'},{type:'output_text',text:'oops'}]}]})]){
    const f=fixture('openai',[answer])
    await assert.rejects(f.run())
    assert.equal(f.calls.length,1)
  }
  const f=fixture('gemini',[Response.json({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'broken'}]}}]})])
  await assert.rejects(f.run())
  assert.equal(f.calls.length,1)
  const clarify=fixture('openai',[{mode:'clarify',change:'Which food?',amounts:{kcal:null}}])
  assert.equal((await clarify.run()).mode,'clarify')
  assert.equal(clarify.calls.length,1)
})

test('budget crossing, failed usage storage, key rotation and revoked permissions stop subsequent calls',async()=>{
  for(const [count,options] of [[1,{limit:.01}],[2,{limit:.0125}],[1,{failSave:2}],[2,{failSave:4}],
    [1,{guard:(phase,api)=>{if(phase)api.configure('sk-'+'r'.repeat(24))}}],
    [2,{guard:phase=>{if(phase==='retry')throw Error('Revoked')}}]]){
    const f=fixture('openai',['broken',decline,result],options)
    await assert.rejects(f.run())
    assert.equal(f.calls.length,count)
    if(options.failSave)assert.equal(f.warnings.length,1)
  }
})

test('original feature validators apply to repairs, including protected updates, goal constraints and summaries',async()=>{
  const summary={overview:'Sparse records.',riskAction:'Check amounts.',riskAnalysis:['Low coverage.'],patterns:[],nextSteps:[]}
  const input={summary:true,weeklyFoods:true,includeProfile:true,prompt:'Private report'}
  const f=fixture('vip',[malformed(summary),formatted(summary)],{automatic:true})
  assert.deepEqual((await f.run(input,'weekly')).brief.highlights,['Sparse records.'])
  assert(f.rows().every(r=>r.automatic&&r.feature==='weekly'))
  assert(!JSON.stringify(f.calls[1]).includes('Private report'))
  assert.deepEqual(f.calls[1].payload.text.format.schema.properties.result.required,requestBody(input).text.format.schema.required)
  const follow={...meal,meal:{name:'Test meal',notes:'',nutrients:{kcal:100,fiber:4}}}
  const revised={...result,mode:'revise',change:'Revised.'}
  const incomplete=fixture('openai',[revised,formatted(revised)])
  await assert.rejects(incomplete.run(follow,'followUp'),/Incomplete meal update/)
  const ok=fixture('openai',[{...revised,amounts:{kcal:130,fiber:null}}])
  assert.deepEqual((await ok.run(follow,'followUp')).amounts,{kcal:130})
  const invalid={note:'Review',targets:{sodium:5000},reasons:[]}
  const g=fixture('gemini',[invalid,formatted(invalid)])
  await assert.rejects(g.run({targets:true,goal:'Private goal'},'targets'),/invalid daily targets/)
  assert.equal(g.calls.length,2)
  assert(!JSON.stringify(g.calls[1]).includes('Private goal'))
})

test('VIP rejects privileged echoes and only permits the fixed low effort formatter',async()=>{
  const f=fixture('vip',[key])
  await assert.rejects(f.run(),e=>!e.message.includes(key))
  assert.equal(f.calls.length,1)
  await assert.rejects(f.api.run({model:defaultModel,effort:'high',reformat:{kind:'meal',source:'bad'}}))
  assert.equal(f.calls.length,1)
})

test('the formatter cannot erase an omitted field, switch totals to additions or mine notes for numbers',async()=>{
  const input={...meal,meal:{name:'Oats',notes:'',nutrients:{kcal:100,fiber:3}}}
  const base={...result,mode:'revise',change:'Revised.',notes:'added fruit, sodium: 700, next',amounts:{kcal:200,fiber:3}}
  for(const [source,repair] of [
    [{...base,amounts:{kcal:200}},{...base,amounts:{kcal:200,fiber:null}}],
    [base,{...base,mode:'add'}],
    [base,{...base,amounts:{...base.amounts,sodium:700}}],
    [{...base,amounts:{...base.amounts,sodium:'700 g'}},{...base,amounts:{...base.amounts,sodium:700}}]
  ]){
    const f=fixture('openai',[malformed(source),formatted(repair)])
    await assert.rejects(f.run(input,'followUp'))
    assert.equal(f.calls.length,2)
  }
  const good=fixture('openai',[malformed(base),formatted(base)])
  assert.equal((await good.run(input,'followUp')).mode,'revise')
})

test('repair preserves goal ranges and a complete 44-nutrient meal, even with a small model already selected',async()=>{
  const targets=Object.fromEntries(Object.entries(nutrients).map(([k,n])=>[k,n.reference??null]))
  targets.solubleFiber=[5,10]
  const plan={note:'Example',reasons:[],targets}
  const g=fixture('gemini',[malformed(plan),formatted(plan)])
  const reviewed=await g.run({targets:true,goal:'Fictional soluble fiber 5–10 g'},'targets')
  assert.deepEqual(Object.fromEntries(reviewed.targets.map(t=>[t.key,t.value])),targets)
  const full={...result,amounts:Object.fromEntries(Object.keys(nutrients).map(k=>[k,result.amounts[k]??null]))}
  const f=fixture('openai',[malformed(full),formatted(full)])
  assert.deepEqual((await f.run({...meal,model:'gpt-6-luna'})).amounts,{kcal:127,fat:0})
  assert.deepEqual(f.rows().map(r=>r.model),['gpt-6-luna','gpt-6-luna'])
})

for(const route of ['openai','gemini','vip']){
  test(route+' reviews each exact paid attempt and emits only coarse details after transport starts',async()=>{
    const views=[],events=[]
    let claims=0
    const f=fixture(route,[malformed(result),decline,result],{
      review:view=>{
        assert.equal(f.calls.length,views.length)
        assert.equal(f.rows().length,views.length)
        views.push(view)
      },
      dispatch:detail=>{
        assert.equal((route==='vip'?f.relay:f.calls).length,events.length+1)
        events.push(detail)
      },
      beforeSend:()=>{claims++}
    })
    await f.run()
    assert.equal(claims,1)
    assert.deepEqual(views.map(v=>v.title),['Meal estimate','Reformat reply','Retry original request'])
    for(const [i,{payload}] of f.calls.entries()){
      const view=views[i]
      const text=route==='gemini'?payload.contents[0].parts[0].text:i===1?payload.input:payload.input[0].content[0].text
      assert.equal(view.prompt,'user\n'+text+(i===1?'':'\n[Photo 1 · New]'))
      assert.equal(view.instructions,route==='gemini'?payload.systemInstruction.parts[0].text:payload.instructions)
      assert.deepEqual(view.schema,route==='gemini'?payload.generationConfig.responseJsonSchema:payload.text.format.schema)
      assert.equal(view.provider,route)
      assert.equal(view.photos[0]?.src,i===1?undefined:photo)
      assert.doesNotMatch(JSON.stringify(view),/sk-zzzzz|Bearer |"ticket"|Authorization|x-goog-api-key/)
      assert.deepEqual(events[i],{provider:route,feature:i?'repair':'meal',photos:i!==1,context:i===1})
    }
    if(route==='vip')assert.match(views[0].destination,/oauth\/member.*OpenDoers.*OpenAI/)
  })
}

test('canceling any review prevents that generation, usage row, dispatch event and any further steps',async()=>{
  for(const cancelAt of [0,1,2]){
    let reviews=0,events=0,claims=0
    const f=fixture('vip',[malformed(result),decline,result],{
      review(){if(reviews++===cancelAt)throw Error('Canceled')},
      dispatch(){events++},beforeSend(){claims++}
    })
    await assert.rejects(f.run(),/Canceled/)
    assert.deepEqual([f.calls.length,f.relay.length,f.rows().length,events,claims],
      [cancelAt,cancelAt,cancelAt,cancelAt,Number(cancelAt>0)])
  }
})

test('a changed credential invalidates a pending review and edited drafts cannot change the approved snapshot',async()=>{
  const blocked=fixture('openai',[],{review:()=>blocked.api.configure('sk-'+'j'.repeat(24))})
  await assert.rejects(blocked.run(),/changed/)
  assert.equal(blocked.calls.length+blocked.rows().length,0)
  const draft=structuredClone(meal)
  const f=fixture('gemini',[result],{review:()=>{draft.description='Later edit';draft.images.length=0}})
  await f.run(draft)
  assert.doesNotMatch(JSON.stringify(f.calls),/Later edit/)
  assert.equal(f.calls[0].payload.contents[0].parts.length,2)
})

test('scheduled reports emit dispatch metadata without interactive review, even on a transport failure',async()=>{
  const events=[]
  const f=fixture('openai',[Error('Lost acknowledgement')],{automatic:true,review:()=>assert.fail(),dispatch:e=>events.push(e)})
  await assert.rejects(f.run({summary:true,prompt:'Synthetic report'},'daily'),/No response/)
  assert.deepEqual(events,[{provider:'openai',feature:'report',context:true,photos:false}])
  assert.equal(f.calls.length,1)
})

test('skipping ordinary reviews never authorizes either extra step or changes billing and repair limits',async()=>{
  const data=new Map()
  const preferences=reviewPreferences({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},'fixture',false)
  async function run(remember,expected,enabled=true){
    const seen=[]
    const f=fixture('openai',[malformed(result),decline,result],{preferences,enabled,
      review(view){
        seen.push(view.rememberLabel)
        assert.equal(view.extra,view.title!=='Meal estimate')
        return view.rememberLabel===remember
      }})
    if(enabled)await f.run()
    else await assert.rejects(f.run())
    assert.deepEqual(seen,expected)
    assert.equal(f.calls.length,enabled?3:1)
    assert.equal(f.rows().length,f.calls.length)
  }
  const all=['Food Log','Reformat reply','Retry original request']
  await run('Food Log',all)
  await run(null,all.slice(1))
  await run('Reformat reply',all.slice(1))
  await run('Retry original request',all.slice(2))
  await run(null,[])
  await run(null,[],false)
  preferences.restore('reformat')
  await run(null,['Reformat reply'])
  assert.doesNotMatch(JSON.stringify([...data]),/Private description|Test bowl|sk-|jpeg/)
})
