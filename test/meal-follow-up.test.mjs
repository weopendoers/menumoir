import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine,derive,openJournalFile,seal,summary} from '../src/core.mjs'
import {journal,view} from '../src/journal.mjs'
import {defaultModel,estimate,requestBody} from '../src/api.mjs'
import {geminiBody} from '../src/gemini.mjs'
import {nutrients} from '../src/web/nutrients.mjs'
import {membership} from '../src/membership.mjs'
import {applyUpdate,historyOf,mealContext} from '../src/meal-follow-up.mjs'
import {changeView,historyView,reviewHistory} from '../src/web/meal-review.mjs'

const base={id:crypto.randomUUID(),version:0,source:'text',name:'Oats',notes:'One bowl',local:'2026-11-01T01:15:22',
  zone:'America/Los_Angeles',offset:'-07:00',nutrients:{kcal:200,fat:0,carbs:30.1,fiber:3},followUp:{original:'One bowl of oats'}}
const apple={name:'Oats and apple',notes:'Oats with a small apple',mode:'add',change:'Added one apple.',
  nutrients:{kcal:80,fat:0,carbs:20.2,protein:1}}
const half={...apple,mode:'revise',change:'Halved the oats.',notes:'Half a bowl with an apple',nutrients:{kcal:180,fat:0,carbs:35}}
const jpeg='data:image/jpeg;base64,/9j/AA=='
const parse=out=>estimate(200,{status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(out)}]}]},false,false,true)

test('additional portions use arithmetic, corrections replace totals and manual edits survive',()=>{
  const original=structuredClone(base)
  const next=applyUpdate(base,apple,'Extra apple',0)
  assert.deepEqual(base,original)
  assert.deepEqual(next.nutrients,{kcal:280,fat:0,carbs:50.3})
  const form={querySelectorAll:()=>[{name:'n.kcal',value:'275',defaultValue:'280'},{name:'n.fat',value:'0',defaultValue:'0'}]}
  next.followUp=reviewHistory(next,form)
  next.nutrients.kcal=275
  assert.deepEqual(next.followUp.fixed,['kcal'])
  const corrected=applyUpdate(next,half,'',1)
  assert.deepEqual(corrected.nutrients,{kcal:275,fat:0,carbs:35})
  assert.equal(corrected.followUp.turns[1].photos,1)
  assert.equal(applyUpdate(corrected,apple,'One more',0).nutrients.kcal,355)
  corrected.followUp.fixed=[]
  assert.equal(applyUpdate(corrected,half,'Only half',0).nutrients.kcal,180)
  assert.match(changeView(base.nutrients,next.nutrients),/200 → 275 kcal/)
  assert.match(changeView(base.nutrients,next.nutrients),/3 → — g/)
  assert.doesNotMatch(historyView({turns:[{text:'<img>',change:'<script>',photos:1}]}),/<img>|<script>/)
})

test('text, photo and follow-up estimates request every supported amount in the correct unit',()=>{
  const keys=Object.keys(nutrients)
  assert.equal(keys.length,44)
  for(const input of [{description:'Oats'},{description:'',images:[jpeg]},{description:'Half the oats',meal:base}]){
    const body=requestBody(input)
    const gemini=geminiBody({...input,model:'gemini-3.8-flash'})
    assert.equal(gemini.systemInstruction.parts[0].text,body.instructions)
    assert.deepEqual(gemini.generationConfig.responseJsonSchema,body.text.format.schema)
    assert.match(body.instructions,/estimate all 44/i)
    assert.match(body.instructions,/typical food composition/i)
    assert.match(body.instructions,/null.*0 only for a known zero/i)
    const {amounts}=body.text.format.schema.properties
    assert.deepEqual(amounts.required,keys)
    for(const key of keys){
      assert.ok(body.instructions.includes(key+' ('+nutrients[key].unit+')'),key)
      assert.deepEqual(amounts.properties[key].type,['number','null'])
    }
  }
})

test('photo-only and mixed updates send bounded, selected evidence across provider routes',async()=>{
  const first=applyUpdate(base,apple,'苹果',1)
  const input={description:'',meal:{...first,id:'private',draft:'private',previousPhotos:1},images:[jpeg,jpeg]}
  const body=requestBody(input)
  assert.equal(body.text.format.name,'meal_update')
  assert.equal(body.input[0].content.length,3)
  const data=JSON.parse(body.input[0].content[0].text)
  assert.equal(data.meal.followUp.turns[0].text,'苹果')
  assert.equal(data.meal.previousPhotos,1)
  assert.ok(!JSON.stringify(body).includes('private'))
  const gemini=geminiBody({...input,description:'Label',model:'gemini-3.8-flash'})
  assert.equal(gemini.contents[0].parts.length,3)
  assert.deepEqual(gemini.generationConfig.responseJsonSchema,body.text.format.schema)
  assert.throws(()=>requestBody({...input,images:[jpeg]}))
  assert.throws(()=>requestBody({...input,images:Array(9).fill(jpeg)}))
  assert.throws(()=>requestBody({...input,meal:{...first,nutrients:{kcal:-1}}}))
  const vip=membership({grant:()=>({ticket:'test'}),available:()=>true},{},async(url,opts)=>{
    assert.deepEqual(JSON.parse(opts.body).input.meal,data.meal)
    return Response.json({mode:'revise'})
  })
  vip.state.active=true
  assert.equal((await vip.managed.run({...input,model:defaultModel,meal:data.meal})).mode,'revise')
})

test('questions and unusable estimates cannot overwrite a meal',()=>{
  const question={mode:'clarify',change:'Another apple?'}
  assert.deepEqual(parse(question),question)
  assert.throws(()=>applyUpdate(base,question,'Apple',0))
  const out={food:true,...apple,amounts:apple.nutrients}
  assert.equal(parse(out).mode,'add')
  assert.deepEqual(parse({...out,amounts:{iron:0.2,caffeine:0,iodine:null}}).amounts,{iron:0.2,caffeine:0})
  assert.throws(()=>parse({...out,amounts:{iron:null}}),/No nutrients estimated/)
  assert.throws(()=>parse({...out,mode:undefined}))
  assert.throws(()=>parse({...out,amounts:{kcal:-1}}))
  assert.throws(()=>applyUpdate(base,apple,'',0))
  assert.throws(()=>historyOf({fixed:['unknown']}))
  assert.throws(()=>historyOf({turns:[{text:'x',photos:9,change:'Updated'}]}))
  let meal=base
  for(let i=0;i<14;i++)meal=applyUpdate(meal,apple,String(i),0)
  assert.equal(meal.followUp.turns.length,12)
  assert.equal(meal.followUp.turns[0].text,'2')
  assert.equal(meal.followUp.original,base.followUp.original)
})

test('review before and after saving keeps one meal, its repeated-hour offset and encrypted history',async()=>{
  let events=[]
  const store=journal({model:()=>null,history:()=>events,save:async changes=>{events=combine(events,changes)},status:()=>({state:'local'}),
    analyze:async({description,meal})=>{
      if(description==='fail')throw Error('Unavailable')
      const answer=meal.followUp.turns.length?half:apple
      return {...answer,amounts:answer.nutrients}
    }})
  async function update(entry,text){
    const form=new FormData()
    form.append('meal',JSON.stringify(mealContext(entry)))
    form.append('description',text)
    return {...entry,...applyUpdate(entry,await store.api('photo',form),text,0)}
  }
  const next=await update(base,'An apple too')
  assert.equal(events.length,0)
  await store.api('entry',next)
  const [saved]=view(events).entries
  await assert.rejects(update(saved,'fail'),/Unavailable/)
  const revised=await update(saved,'Half the oats')
  assert.equal(events.length,1)
  await store.api('entry',revised)
  await assert.rejects(store.api('entry',revised),/Journal changed/)
  const keys=await derive('Fictional meal updates')
  const restored=(await openJournalFile(await seal(events,keys),keys)).events
  const {meals,total}=summary(restored,'2026-11-01')
  assert.equal(meals.length,1)
  assert.equal(meals[0].id,base.id)
  assert.equal(meals[0].value.local,base.local)
  assert.equal(meals[0].value.offset,base.offset)
  assert.equal(meals[0].value.followUp.turns.length,2)
  assert.equal(total.kcal.value,180)
})

test('legacy snapshots missing optional metadata merge without accepting other revision differences',()=>{
  const full=change([],base.id,{...base,amounts:base.nutrients})
  const old=structuredClone(full)
  delete old.value.followUp
  assert.deepEqual(combine([old],[full]),[full])
  assert.deepEqual(combine([full],[old]),[full])
  assert.throws(()=>combine([full],[{...full,value:{...full.value,followUp:{original:'Different'}}}]),/Inconsistent/)
  old.value.name='Different'
  assert.throws(()=>combine([old],[full]),/Inconsistent/)
})
