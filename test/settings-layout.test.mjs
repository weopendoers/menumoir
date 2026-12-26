import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {featurePanel,bindModel,bindSchedule} from '../src/web/ai-features.mjs'

const defaults={model:'gpt-6.2-sol',effort:'medium'}
const custom={model:'gemini-3.5-flash-lite',effort:'high'}
const config={defaults,models:[defaults.model,custom.model],efforts:['low','medium','high'],
  overrides:{food:null,chat:null,targets:null},schedule:{...defaults,zone:'America/Los_Angeles',time:'06:00'}}

function control(){
  const attributes=new Map()
  return {value:'',textContent:'',hidden:false,setAttribute:(k,v)=>attributes.set(k,v),
    getAttribute:k=>attributes.get(k),removeAttribute:k=>attributes.delete(k),
    scrollIntoView(options){this.scrolled=options.block}}
}
function fixture(){
  const fields=new Map()
  const get=name=>{
    if(!fields.has(name))fields.set(name,control())
    return fields.get(name)
  }
  const model=get('[data-model]'),effort=get('[data-effort]')
  effort.closest=()=>get('effortLabel')
  model.value=defaults.model
  effort.value=defaults.effort
  get('[data-time]').value=config.schedule.time
  get('[data-zone]').value=config.schedule.zone
  get('.ai-periods').querySelectorAll=()=>[{value:'weekly'}]
  return {querySelector:get,...control(),addEventListener(type,handler){this[type]=handler}}
}

test('model defaults hide the redundant effort selector while an override makes it editable',()=>{
  const root=fixture(),get=root.querySelector
  const model=get('[data-model]'),effort=get('[data-effort]')
  model.value=''
  const read=bindModel(root,config,null)
  assert.equal(get('effortLabel').hidden,true)
  assert.equal(read(),null)
  model.value=custom.model
  model.onchange()
  assert.equal(get('effortLabel').hidden,false)
  assert.equal(effort.disabled,false)
  effort.value='high'
  assert.deepEqual(read(),custom)
  model.value=''
  model.onchange()
  assert.equal(get('effortLabel').hidden,true)
  assert.equal(effort.value,defaults.effort)
})

test('the schedule shows a familiar zone name and saves the same IANA value as before',()=>{
  const root=fixture(),input=root.querySelector('[data-zone]')
  const read=bindSchedule(root,config.schedule,config)
  input.value='Eastern time'
  assert.equal(read().zone,'America/New_York')
  input.onchange()
  assert.equal(input.value,'New York · Eastern Time')
  assert.equal(read().zone,'America/New_York')
  input.value='Los Angeles · Pacific Time'
  assert.equal(read().zone,'America/Los_Angeles')
  input.value='Atlantis'
  input.onchange()
  assert.equal(read().zone,'Atlantis')
})

test('periods and full disclosure appear together without losing the selection when turned off',()=>{
  const root=fixture(),get=root.querySelector
  const master=get('[data-auto]')
  const read=bindSchedule(root,config.schedule,config)
  for(const enabled of [false,true,false,true]){
    master.checked=enabled
    master.onchange()
    assert.equal(get('.ai-periods').hidden,!enabled)
    assert.equal(get('.ai-periods').disabled,!enabled)
    assert.equal(get('[data-sharing]').hidden,!enabled)
    assert.equal(get('[data-cost]').hidden,enabled)
    assert.deepEqual(read(),{...config.schedule,autoAI:enabled,remember:false,periods:['weekly']})
  }
})

test('feature sections preserve independent edits, indicate failed saves and clear only saved changes',async()=>{
  const demand=fixture(),schedule=fixture(),choices=[control(),control()],models={}
  const lookup=demand.querySelector
  for(const name of ['food','chat','targets']){
    const item=fixture()
    item.querySelector('[data-model]').value=''
    models['[data-feature='+name+']']=item
  }
  demand.querySelector=name=>models[name]||lookup(name)
  const panel={parentElement:{scrollTop:200},querySelector:key=>key==='[data-schedule]'?schedule:demand,querySelectorAll:()=>choices}
  let fail=true
  const calls=[]
  const store={featureConfig:()=>config,api:async(path,values)=>{
    calls.push(path)
    assert.equal(values.overrides.food.model,custom.model)
    if(fail)throw Error('Storage full')
    return {...config,overrides:values.overrides}
  }}
  const editor=featurePanel(panel,{store})
  assert.match(panel.innerHTML,/aria-controls="onDemandModels"/)
  assert.match(panel.innerHTML,/id="yummarySchedule"[^>]*hidden/)
  const food=models['[data-feature=food]'].querySelector('[data-model]')
  food.value=custom.model
  food.onchange()
  demand.onchange()
  assert.equal(choices[0].getAttribute('aria-description'),'Unsaved changes')
  schedule.hidden=true
  choices[1].onclick()
  assert.equal(choices[1].getAttribute('aria-pressed'),'true')
  assert.equal(demand.hidden,true)
  assert.equal(panel.parentElement.scrollTop,0)
  choices[0].onclick()
  assert.equal(demand.hidden,false)
  assert.equal(food.value,custom.model)
  assert.deepEqual(calls,[])
  await lookup('button').onclick()
  assert.equal(lookup('[role=alert]').textContent,'Storage full')
  assert.equal(lookup('[role=alert]').scrolled,'nearest')
  assert.equal(choices[0].getAttribute('aria-description'),'Unsaved changes')
  fail=false
  await lookup('button').onclick()
  assert.equal(lookup('[role=status]').scrolled,'nearest')
  assert.equal(choices[0].getAttribute('aria-description'),undefined)
  assert.deepEqual(calls,['ai-features','ai-features'])
  const zone=schedule.querySelector('[data-zone]'),marked=[],original=zone.value
  Object.assign(zone,{value:'Californa',name:'zone',focus(){marked.push('focus')},addEventListener(){},removeAttribute(){},
    setAttribute(...pair){marked.push(pair.join())},closest:()=>({querySelector:()=>null,insertAdjacentHTML(){},scrollIntoView(){}})})
  await schedule.querySelector('button').onclick()
  assert.deepEqual(marked,['aria-invalid,true','aria-describedby,error-zone','focus'])
  assert.deepEqual(calls,['ai-features','ai-features'],'Nothing is sent')
  zone.value=original
  assert.equal(editor.canLeave(),true)
})

test('the bundled settings layout uses available panel width and preserves the mobile navigation targets',()=>{
  const files=bundle()
  assert.match(files['style.css'],/#settingsBody\{container-type:inline-size/)
  assert.match(files['style.css'],/\.feature-nav\{position:sticky/)
  assert.match(files['style.css'],/#settingsBody \.trust\{min-height:44px/)
  assert.match(files['style.css'],/#modelSettings \.pair,#backups>\.row\{grid-template-columns:minmax\(0,1fr\)/)
  assert.doesNotMatch(files['style.css'],/#options \.pair\{/)
  for(const page of ['index.html','vip/index.html']){
    assert.match(files[page],/id="featureSettings" data-category="intelligence"/)
    assert.match(files[page],/id="settingsBack" aria-label="Back to Settings"/)
  }
})

test('the schedule review and the saved consent follow the selected model together',()=>{
  const root=fixture(),get=root.querySelector
  const routes={[defaults.model]:{notice:'VIP via Menumoir'},[custom.model]:{notice:'Direct to Gemini'}}
  const read=bindSchedule(root,config.schedule,{...config,routes})
  const model=get('[data-model]')
  for(const choice of [defaults,custom,defaults]){
    model.value=choice.model
    model.onchange()
    assert.equal(get('[data-route]').textContent,routes[choice.model].notice)
    assert.deepEqual(read().route,routes[choice.model])
  }
})

test('only enabled schedules with a browser key offer persistence and edits reset the choice',()=>{
  for(const remembered of [false,true]){
    const root=fixture(),get=root.querySelector
    const master=get('[data-auto]'),remember=get('[data-remember-schedule]'),choice=get('[data-remember-choice]')
    master.checked=true
    const routes={[defaults.model]:{deviceRevision:'encrypted revision',remembered},[custom.model]:{connection:'session'}}
    const read=bindSchedule(root,config.schedule,{...config,routes})
    assert(!choice.hidden)
    assert.equal(read().remember,remembered)
    for(const field of ['[data-time]','[data-zone]','[data-effort]','[data-model]','weekly']){
      remember.checked=true
      root.input({target:remember})
      assert(read().remember)
      root.input({target:get(field)})
      assert(!read().remember)
    }
    master.checked=false
    master.onchange()
    assert(choice.hidden)
    master.checked=true
    master.onchange()
    assert(!choice.hidden)
    const model=get('[data-model]')
    model.value=custom.model
    model.onchange()
    assert(choice.hidden)
    assert(!read().remember)
  }
})

test('key buttons keep their distance and a new key is not reported as working before a test',()=>{
  const files=bundle('')
  const rule=files['style.css'].match(/#aiSettings>:is\(#editKey,#forget,#forgetDeviceKey,#forgetDriveKey\)\{([^}]+)\}/)?.[1]??''
  assert.match(rule,/margin-top:12px/)
  assert.match(rule,/width:100%/)
  const app=files['app.mjs']
  assert.match(app,/action==='connect'\?'Key added, not checked yet\. Tap Test API below to check it\.'/)
  assert.doesNotMatch(app,/Key connected/)
  const check=app.slice(app.indexOf("$('testKey').onclick"),app.indexOf('let editKey=false'))
  assert(check.indexOf("$('aiStatus').textContent=''")>check.indexOf("throw Error('The response did not contain calories.')"),
    'Only a successful test may clear the unchecked status')
})
