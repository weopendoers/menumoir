import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {estimate} from '../src/api.mjs'
import {readTargetPlan} from '../src/daily-targets.mjs'
import {openAI} from '../src/openai.mjs'
import {nutrients} from '../src/web/nutrients.mjs'
import {suggestTargets} from '../src/web/target-review.mjs'

const references=Object.fromEntries(Object.entries(nutrients).map(([key,{reference}])=>[key,reference??null]))
const reply=(changes,reasons=[])=>({targets:{...references,...changes},note:'Fictional targets',reasons})
const envelope=text=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]})
const row=(goal,key,value)=>readTargetPlan(reply({[key]:value}),goal).targets.find(target=>target.key===key)

test('goal evidence associates a complete quantity and its unit with a specific nutrient',()=>{
  for(const [goal,key,value] of [
    ['I want 30 g of fiber each day.','fiber',30],
    ['Daily fibre intake: at least 30 grams','fiber',30],
    ['30 g/day of dietary fibre','fiber',30],
    ['Protein 30 g and sodium 30 mg daily','protein',30],
    ['Protein 30 g and sodium 30 mg daily','sodium',30],
    ['每天摄入３０克膳食纤维。','fiber',30],
    ['膳食纖維30公克，鈉不超過2,100毫克','fiber',30],
    ['膳食纖維30公克，鈉不超過2,100毫克','sodium',2100],
    ['Soluble fiber 5 g to 10 g','solubleFiber',[5,10]],
    ['Between 5 and 10 g of soluble fibre daily','solubleFiber',[5,10]],
    ['每天可溶性膳食纤维5至10克','solubleFiber',[5,10]],
    ['250–500 mg EPA+DHA','omega3EpaDha',[250,500]],
    ['Vitamin A: 800 μg RAE','vitaminA',800],
    ['维生素B12 3微克','vitaminB12',3],
    ['Daily copper .75 mg','copper',0.75],
    ['每日反式脂肪0克','transFat',0],
  ])assert.equal(row(goal,key,value).fromGoal,true,goal+' → '+key)
})

test('plausible amounts with uncertain attribution, units or timing require review',()=>{
  for(const [goal,key,value] of [
    ['I want 30 g of fiber each day.','sodium',30],
    ['Fiber 30 mg','fiber',30],
    ['Fiber 30','fiber',30],
    ['Sodium 2 g daily','sodium',2],
    ['Vitamin A: 800 μg','vitaminA',800],
    ['30 g insoluble dietary fiber','fiber',30],
    ['每天30克可溶性膳食纤维','fiber',30],
    ['每天30克不溶性膳食纖維','fiber',30],
    ['15 g monounsaturated fat','fat',15],
    ['30 g added sugar','sugar',30],
    ['Use 30 g, and eat more fiber','fiber',30],
    ['30 g protein or fiber','protein',30],
    ['Fiber or protein 30 g','protein',30],
    ['Fiber: 25 g, fiber: 30 g','fiber',30],
    ['Fiber 30 g or 35 g','fiber',30],
    ['Fiber 25–30 g','fiber',30],
    ['Soluble fiber 5 g or 10 g','solubleFiber',[5,10]],
    ['Soluble fiber 5 mg to 10 g','solubleFiber',[5,10]],
    ['30 g fiber per serving','fiber',30],
    ['30 g protein per 100 g','protein',30],
    ['30 grams per 100 grams of protein','protein',100],
    ['30 mg/100 g sodium','sodium',30],
    ['30 g fiber every week','fiber',30],
    ['每份膳食纤维30克','fiber',30],
    ['I currently eat 30 g fiber.','fiber',30],
  ])assert.equal(row(goal,key,value).fromGoal,false,goal+' → '+key)
})

test('unsupported numbers and invalid full replies still fail validation',()=>{
  for(const [goal,key,value] of [
    ['300 g fiber','fiber',30],
    ['30.5 g fiber','fiber',30],
    ['1,030 mg sodium','fiber',30],
    ['Plan A30, more fiber','fiber',30],
    ['Vitamin B12, more fiber','fiber',12],
    ['Omega-3, more fiber','fiber',3],
    ['Fiber -30 g','fiber',30],
    ['Fiber 3e-2 g','fiber',3],
    ['Fiber 30/100 g','fiber',30],
    ['Fiber 2,30 g','fiber',30],
    ['Fiber '+ '1,'.repeat(2000)+'30x','fiber',30],
    ['Sodium 2,500 mg','sodium',2500],
    ['Fiber 113 g','fiber',113],
    ['Fiber 0 g','fiber',0],
    ['Trans fat −1 g','transFat',-1],
    ['Soluble fiber 5–10 g','solubleFiber',[10,5]],
    ['Fiber 30 g','fiber','30'],
    ['Fiber 30 g','fiber',null],
  ])assert.throws(()=>row(goal,key,value),/invalid daily targets/,goal+' → '+key)

  const goal='Daily fiber: 30 g'
  const parse=text=>estimate(200,envelope(text),false,true,false,{targets:true,goal})
  const valid=JSON.stringify(reply({fiber:30},[{key:'fiber',reason:'Fictional rationale'}]))
  for(const invalid of ['{',valid.replace('"fiber":30','"fiber":22,"fiber":30'),
    valid.replace('"fiber":30','"fiber":22,"\\u0066iber":30'),valid.replace('"fiber":30,','')])
    assert.throws(()=>parse(invalid))
  assert.deepEqual(parse(JSON.stringify({note:'Please clarify.',targets:null,reasons:[]})),{note:'Please clarify.',targets:[]})
  assert.equal(parse(valid).targets.find(target=>target.key==='fiber').fromGoal,true)
})

// Feed the generated control values to the real review handlers without a browser or services.
function reviewForm(html){
  const elements={}
  for(const key of Object.keys(nutrients)){
    const [box]=html.match(new RegExp(`name="use\\.${key}"[^>]*`))
    const [,value]=html.match(new RegExp(`name="n\\.${key}"[^>]*value="([^"]*)"`))
    elements['use.'+key]={name:'use.'+key,checked:box.includes('checked'),disabled:box.includes('disabled')}
    elements['n.'+key]={name:'n.'+key,value,defaultValue:value}
  }
  const submit={},alert={},all={},total={}
  const controls={'[type=submit]':submit,'[role=alert]':alert,'#allChanges':all,'#changeCount':total}
  return {elements,submit,all,total,inert:false,isConnected:true,querySelector:selector=>controls[selector]}
}

test('the full suggestion flow saves only checked rows and leaves uncertain rows out of bulk selection',async t=>{
  const goal='I want 30 g of fiber each day.'
  const result=reply({fiber:30,sodium:30},[{key:'sodium',reason:'The model claims the goal specified sodium.'}])
  const stored={calcium:1200}
  let providerCalls=0,saves=0,form,html,tracked
  const ai=openAI(async()=>{
    providerCalls++
    return Response.json(envelope(JSON.stringify(result)))
  })
  ai.configure('sk-'+'x'.repeat(28))
  const previousDocument=globalThis.document
  globalThis.document={querySelector:()=>({value:goal})}
  t.after(()=>{globalThis.document=previousDocument})
  const request={isConnected:true}
  const dialog={open:true,close(){this.open=false},querySelector(selector){
    return {'#requestTargets':request,'#reviewTargets':form,'[data-do=close]':{focus(){}}}[selector]
  }}
  const settings={model:'gpt-6-luna',effort:'low'}
  const openSuggestions=()=>suggestTargets({dialog,aiEnabled:()=>true,asksFirst:()=>false,refresh:async()=>{},toast(){},clear(){},track:(...args)=>{tracked=args},modal(_title,content){
    if(content.includes('id="reviewTargets"')){html=content;form=reviewForm(html)}
  },async api(path,data){
    if(path==='ai-features')return {defaults:settings,overrides:{}}
    if(path==='state?view=goal')return {goals:{...stored}}
    if(path==='suggest-targets')return ai.run({targets:true,...data.settings,goal:data.goal})
    assert.equal(path,'goals')
    saves++
    for(const [key,value] of Object.entries(data.expected))assert.equal(stored[key]??null,value)
    Object.assign(stored,data.changes)
  }})
  await openSuggestions()
  await request.onclick()
  assert.equal(providerCalls,1)
  assert.equal(saves,0)
  assert.match(html,/name="use.fiber" checked>\s*<span>Fiber<small>From your goal/)
  assert.match(html,/name="use.sodium" >\s*<span>Sodium limit<small>Check against your goal/)
  assert.match(html,/name="use.calcium" >\s*<span>Calcium<small>Reference<br>Your target: 1200 mg/)
  assert.equal(form.submit.textContent,'Apply selected (1)')
  assert.match(form.total.textContent,/ reviewed · 3 changes$/)
  const zinc=form.elements['n.zinc'],before=zinc.value
  Object.assign(zinc,{closest:()=>({querySelector(){}}),removeAttribute(){}})
  const edit=value=>{zinc.value=value;form.oninput({target:zinc})}
  edit('9')
  assert.match(form.total.textContent,/ reviewed · 4 changes$/)
  assert.equal(form.submit.textContent,'Apply selected (2)')
  edit(before)
  assert.match(form.total.textContent,/ reviewed · 3 changes$/)
  const [unsaved,busy,{title,discard,detail}]=tracked
  assert.equal(unsaved(),true,'An untouched paid answer still asks before it is lost')
  assert.equal(busy(),false)
  assert.match(title+discard+detail,/Leave these suggestions\?Discard suggestions.*new request, which can cost money/)
  form.all.checked=true
  form.oninput({target:form.all})
  const sodium=form.elements['use.sodium']
  assert.equal(sodium.checked,false)
  assert.equal(form.elements['use.calcium'].checked,true)
  form.all.checked=false
  form.oninput({target:form.all})
  form.elements['use.fiber'].checked=true
  form.oninput({target:form.elements['use.fiber']})
  await form.onsubmit({preventDefault(){}})
  assert.deepEqual(stored,{fiber:30,calcium:1200})
  assert.equal(saves,1)
  assert.equal(dialog.open,false)
  assert.equal(providerCalls,1)

  // The uncertain suggestion is editable and can still be confirmed by hand.
  dialog.open=true
  await openSuggestions()
  await request.onclick()
  form.elements['use.sodium'].checked=true
  form.oninput({target:form.elements['use.sodium']})
  await form.onsubmit({preventDefault(){}})
  assert.deepEqual(stored,{fiber:30,sodium:30,calcium:1200})
  assert.equal(saves,2)
  assert.equal(providerCalls,2)
})

test('a request that opens the send review has no second introduction and can be canceled or retried',async t=>{
  const previousDocument=globalThis.document
  globalThis.document={querySelector:()=>({value:'Fictional goal'})}
  t.after(()=>{globalThis.document=previousDocument})
  for(const [name,repeat,skipped] of [['ReviewCanceled',false,false],['ReviewCanceled',true,false],['Error',false,false],['Error',false,true]]){
    const pages=[],toasts=[],asked=[],nodes={}
    let requests=0,guarded=false
    const node=()=>({isConnected:true,textContent:'',focus(){}})
    const dialog={open:true,close(){this.open=false},querySelector(s){
      if(s==='[role=status]'&&!pages.at(-1).includes('role="status"'))return null
      return nodes[s]??=node()
    }}
    await suggestTargets({dialog,aiEnabled:()=>true,asksFirst:feature=>{asked.push(feature);return !skipped},
      toast:text=>toasts.push(text),track:()=>{guarded=true},clear:()=>{guarded=false},modal:(_,html)=>pages.push(html),async api(path){
        if(path==='ai-features')return {defaults:{model:'gpt-6-luna',effort:'low'},overrides:{}}
        if(path==='state?view=goal')return {goals:{}}
        requests++
        assert.ok(guarded,'Leaving asks while the request runs')
        throw Object.assign(Error('Fictional stop'),{name,repeat})
      }})
    assert.deepEqual(asked,['targets'])
    assert.equal(guarded,false,'Nothing is running, so leaving needs no question')
    const request=nodes['#requestTargets']
    if(skipped){
      assert.equal(requests,0,'A skipped review still needs the explicit button')
      assert.match(pages[0],/Fictional goal[\s\S]*Suggest all/)
      continue
    }
    assert.equal(requests,1)
    assert.doesNotMatch(pages[0],/Fictional goal|Suggest all/)
    const canceled=name==='ReviewCanceled'&&!repeat
    assert.equal(dialog.open,!canceled)
    assert.deepEqual(toasts,canceled?['Nothing was sent.']:[])
    if(canceled)continue
    assert.equal(nodes['[role=alert]'].textContent,'Fictional stop')
    assert.equal(request.hidden,false)
    await request.onclick()
    assert.equal(requests,2)
  }
})

test('asking for suggestions without a connected provider opens its settings and says why',async t=>{
  const previousDocument=globalThis.document
  globalThis.document={querySelector:()=>({value:'Fictional goal'})}
  t.after(()=>{globalThis.document=previousDocument})
  const opened=[]
  for(const model of ['gpt-6-luna','gemini-3.8-flash'])
    await suggestTargets({aiEnabled:()=>false,featureModel:()=>({model}),preferences:(...args)=>opened.push(args),
      api:()=>assert.fail('No request before a provider is connected')})
  assert.deepEqual(opened.map(([page])=>page),['aiSettings','aiSettings'])
  assert.match(opened[0][1].reason,/need AI\. Connect OpenAI here.*Suggest daily targets again/)
  assert.match(opened[1][1].reason,/Connect Google Gemini here/)
  const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
  assert.match(app,/settings\.open\(page\)\n  \$\('aiReason'\)\.textContent=reason/)
})

test('the row that selects all changes keeps its place when the first amount is edited',()=>{
  const source=readFileSync(new URL('../src/web/target-review.mjs',import.meta.url),'utf8')
  assert.match(source,/all\.disabled=!available/)
  assert.doesNotMatch(source,/all\.closest\('label'\)\.hidden/)
})
