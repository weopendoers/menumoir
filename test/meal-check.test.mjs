import test from 'node:test'
import assert from 'node:assert/strict'
import {checkMeal,clearFixed,enteredTime,offerHour,returnMoves,unlikely} from '../src/web/meal-check.mjs'
import {addDays,today} from '../src/web/ui.mjs'

// Just enough of a form: named fields inside labels, two nested sections and the time row.
function mealForm(values){
  const form=new EventTarget(),elements={},outer={open:false,parentElement:{closest:()=>null}}
  const section={open:false,parentElement:{closest:()=>outer}}
  for(const [name,value] of Object.entries({name:'Fictional soup',local:'2026-06-01T12:00',zone:'UTC',...values})){
    const field={name,value,focus(){form.focused=name},setAttribute(key,text){this[key]=text},removeAttribute(key){delete this[key]}}
    const label={scrollIntoView(){form.shown=name},querySelector:()=>field.error?{remove(){field.error=''}}:null,insertAdjacentHTML(_where,html){field.error=html}}
    field.closest=selector=>selector==='label'?label:name.startsWith('n.')||name==='zone'?section:null
    elements[name]=field
  }
  const question={name:'offset',value:'',focus(){form.focused='offset'},setAttribute(){},removeAttribute(){},
    closest:selector=>selector==='label'?{scrollIntoView(){form.shown='offset'},querySelector(){},insertAdjacentHTML(_where,html){question.error=html}}:null}
  form.elements=elements
  form.querySelectorAll=()=>Object.values(elements).filter(field=>field.name.startsWith('n.'))
  form.querySelector=selector=>selector==='.pair'?{insertAdjacentHTML(_where,html){form.question=html}}:
    !form.question?null:selector==='.offset'?{remove(){form.question=null}}:question
  const time=offset=>({local:elements.local.value,zone:elements.zone.value,offset})
  function edit(name,value){
    const field=name==='offset'?question:elements[name]
    field.value=value
    const event=new Event('input')
    Object.defineProperty(event,'target',{value:field})
    form.dispatchEvent(event)
  }
  return {form,elements,section,outer,edit,time,check:offset=>checkMeal(form,time(offset))}
}

test('each wrong field is marked with its own limit, and the first one is opened and focused',()=>{
  const f=mealForm({name:'   ','n.kcal':'999999999','n.iron':'2-3','n.fat':'4','n.sodium':'1,150','n.carbs':'12,5'})
  assert.equal(f.check(),false)
  assert.match(f.elements.name.error,/Enter a name for this food/)
  assert.match(f.elements['n.kcal'].error,/Calories can be up to 10,000,000 kcal/)
  assert.match(f.elements['n.iron'].error,/Enter one number for Iron/)
  assert.equal(f.elements['n.fat'].error,undefined)
  assert.match(f.elements['n.sodium'].error,/Leave out the comma in Sodium, such as 1800 or 2\.5/)
  assert.equal(f.elements['n.carbs'].error,undefined)
  assert.equal(f.form.focused,'name')
  clearFixed(f.form,f.time)
  f.edit('name','Fictional soup')
  assert.equal(f.elements.name.error,'')
  assert.equal(f.check(),false)
  assert.equal(f.form.focused,'n.kcal')
  assert.equal(f.section.open&&f.outer.open,true)
  f.edit('n.kcal','999')
  f.edit('n.iron','2')
  f.edit('n.sodium','1150')
  assert.equal(f.check(),true)
})

test('impossible dates and unknown zones get plain messages on the right field',()=>{
  for(const local of ['0026-12-25T12:00','1026-12-25T12:00','202612-12-25T12:00']){
    const f=mealForm({local})
    assert.equal(f.check(),false,local)
    assert.match(f.elements.local.error,/Check the year/)
  }
  const blank=mealForm({local:''})
  assert.equal(blank.check(),false)
  assert.match(blank.elements.local.error,/Enter the date and time/)
  const skipped=mealForm({local:'2026-03-08T02:30',zone:'America/New_York'})
  assert.equal(skipped.check(),false)
  assert.match(skipped.elements.local.error,/clocks skip/)
  for(const zone of ['','Nowhere','Mars/Olympus']){
    const f=mealForm({zone})
    assert.equal(f.check(),false,zone)
    assert.match(f.elements.zone.error,/time zone/)
    assert.equal(f.elements.local.error,undefined)
    assert.equal(f.section.open,true)
  }
})

test('a repeated hour is asked in plain words and the question leaves with the time',()=>{
  const f=mealForm({local:'2026-11-01T01:30',zone:'America/New_York'})
  clearFixed(f.form,f.time)
  assert.equal(f.check(),false)
  assert.equal(f.form.focused,'offset')
  assert.equal(f.form.shown,'offset')
  assert.match(f.form.question,
    /Choose which one<.*value="-04:00">First \(Eastern Daylight Time\).*value="-05:00">Second \(Eastern Standard Time\)/s)
  assert.equal(f.check('-05:00'),true)
  f.edit('local','2026-12-25T12:00')
  assert.equal(f.form.question,null)
  assert.equal(f.check(),true)
  f.edit('local','2026-11-01T01:45')
  assert.match(f.form.question,/First.*Second/s)
})

test('a saved repeated hour shows which one it is and lets the user switch',()=>{
  const f=mealForm({local:'2026-11-01T01:30:20',zone:'America/New_York'})
  offerHour(f.form,f.time('-05:00'))
  assert.match(f.form.question,/value="-04:00">First.*value="-05:00" selected>Second/s)
  assert.doesNotMatch(f.form.question,/Choose which one/)
  offerHour(f.form,{local:'2026-11-01T03:30',zone:'America/New_York'})
  assert.equal(f.form.question,null)
})

test('leaving a time zone and typing it again shows the saved answer, and an open question is never answered silently',()=>{
  const saved={local:'2026-11-01T01:30:20',zone:'America/New_York',offset:'-04:00'}
  const f=mealForm({local:'2026-11-01T01:30',zone:'New York'})
  const readTime=offset=>enteredTime(f.time(offset),saved)
  assert.deepEqual(readTime(),saved)
  clearFixed(f.form,()=>readTime())
  f.edit('zone','Chicago')
  assert.match(f.form.question,/Choose which one/)
  f.edit('zone','New York')
  assert.match(f.form.question,/value="-04:00" selected>First/)
  assert.doesNotMatch(f.form.question,/Choose which one/)
  // The form shows a question without an answer, so saving must ask.
  assert.equal(checkMeal(f.form,readTime('')),false)
  assert.equal(readTime('-05:00').offset,'-05:00')
})

test('returning to a repeated hour keeps the last choice made in this form',()=>{
  const f=mealForm({local:'2026-11-01T01:30',zone:'America/New_York'})
  const chosen=()=>f.form.question?.match(/value="([^"]*)" selected/)?.[1]
  // The saved meal is the second 1:30, as an untouched time reports.
  const readTime=()=>f.time(f.elements.local.value==='2026-11-01T01:30'?'-05:00':undefined)
  offerHour(f.form,readTime())
  clearFixed(f.form,readTime)
  assert.equal(chosen(),'-05:00')
  f.edit('local','2026-11-01T03:15')
  assert.equal(f.form.question,null)
  f.edit('local','2026-11-01T01:30')
  assert.equal(chosen(),'-05:00')
  f.edit('offset','-04:00')
  f.edit('local','2026-11-01T03:15')
  f.edit('local','2026-11-01T01:30')
  assert.equal(chosen(),'-04:00')
  // Another repeated time is a new question.
  f.edit('local','2026-11-01T01:45')
  assert.equal(chosen(),undefined)
  assert.match(f.form.question,/Choose which one/)
})

test('a part above its total, for fiber and sugars, is questioned once and only when entered here',()=>{
  const ask=(nutrients,known)=>unlikely({local:today()+'T12:00',nutrients},{local:today()+'T12:00',nutrients:known})
  assert.equal(ask({fiber:1,solubleFiber:5}),'Is this right? Soluble fiber 5 g is more than the total, 1 g.')
  assert.equal(ask({sugar:18,addedSugar:30}),'Is this right? Added sugars 30 g is more than the total, 18 g.')
  assert.equal(ask({sugar:18,addedSugar:18}),'')
  assert.equal(ask({addedSugar:30}),'')
  assert.equal(ask({sugar:18,addedSugar:30},{sugar:18,addedSugar:30}),'')
  assert.match(ask({fiber:.002,solubleFiber:2}),/more than the total, 0\.002 g/)
  assert.match(ask({fiber:1,solubleFiber:5},{fiber:6,solubleFiber:5}),/more than the total/)
  for(const nutrients of [{fiber:5,solubleFiber:5},{fiber:5,solubleFiber:2},{solubleFiber:5},{fiber:5}])
    assert.equal(ask(nutrients),'')
  assert.equal(ask({fiber:1,solubleFiber:5},{fiber:1,solubleFiber:5}),'')
})

test('Return walks to the save button through open sections and never saves from a field',()=>{
  const form=new EventTarget(),order=[]
  const field=(name,tag,more={})=>({name,matches:selector=>selector.split(',').includes(tag),
    closest:selector=>selector==='details:not([open])'&&more.closed?{}:null,focus(){order.push(name)},select(){order.push('select '+name)},...more})
  const [name,iron,help,notes,save]=form.elements=[field('name','input'),field('iron','input',{closed:true}),
    field('remove','button'),field('notes','textarea'),field('save','[type=submit]')]
  const press=(target,more={})=>{
    const event=Object.assign(new Event('keydown',{cancelable:true}),{key:'Enter',...more})
    Object.defineProperty(event,'target',{value:target})
    form.dispatchEvent(event)
    return event.defaultPrevented
  }
  returnMoves(form)
  assert.equal(press(name),true)
  assert.equal(press(iron),true)
  // The text is not selected, so typing cannot replace existing notes.
  assert.deepEqual(order,['notes','notes'])
  assert.equal(press(notes),false)
  assert.equal(press(save),false)
  assert.equal(press(help),false)
  assert.equal(press(name,{isComposing:true}),false)
})

test('only unlikely dates and amounts raise a question, and saved values are not questioned again',()=>{
  const at=days=>addDays(today(),days)+'T12:00',ask=(days,nutrients={},known)=>unlikely({local:at(days),nutrients},known)
  for(const days of [0,1,-1,-1000])assert.equal(ask(days),'')
  assert.match(ask(2),/^Is this right\? .* is in the future\.$/)
  assert.match(ask(-3000),/more than five years ago/)
  assert.match(unlikely({local:'2062-12-25T12:00',nutrients:{}}),/December 25, 2062 is in the future/)
  // A large restaurant meal, liver, Brazil nuts and an energy drink.
  assert.equal(ask(0,{kcal:3500,protein:200,sodium:9000,vitaminA:9000,vitaminB12:90,selenium:540,caffeine:300}),'')
  assert.match(ask(0,{kcal:20001}),/Calories 20,001 kcal is a lot for one meal/)
  assert.match(ask(0,{kcal:20001,sodium:90000}),/Calories 20,001 kcal, Sodium 90,000 mg are a lot/)
  const known={local:at(30),nutrients:{kcal:20001}}
  assert.equal(ask(30,{kcal:20001},known),'')
  assert.match(ask(30,{kcal:20002},known),/a lot/)
  assert.match(ask(31,{kcal:20001},known),/future/)
})
