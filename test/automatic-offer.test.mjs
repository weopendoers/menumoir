import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {waitingNote,periodId} from '../src/automatic.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const slice=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to))
const code=slice('function autoStatus(','function scheduleRoutes(')+slice('function autoCheck()','const chat=chatView({')

function page(schedule={},{deviceRevision}={}){
  const calls={choices:[],shown:0,reserved:0,refreshed:0}
  const nodes={},node=()=>({textContent:'',hidden:false,querySelector(s){return this[s]??=node()}})
  const $=id=>nodes[id]??=node()
  const dialog=$('autoNotice')
  dialog.showModal=()=>{calls.shown++;dialog.open=true}
  dialog.finish=value=>{dialog.returnValue=value;dialog.open=false;dialog.onclose()}
  const plan={model:'m',effort:'low',time:'06:00',zone:'UTC',...schedule}
  const route={summary:'Plain text',notice:'Full route.',deviceRevision}
  const store={automatic:()=>({schedule:plan,reports:[{kind:'daily',from:'2026-12-24'}],conflicts:0}),
    serial:fn=>Promise.resolve(fn()),autoChoice:async(...args)=>{calls.choices.push(args)},
    prepareAuto:async()=>{calls.reserved++},scheduleNow:()=>plan}
  const api=Function('$','store','scheduleRoutes','scheduleAllowed','waitingNote','periodId','refresh','env',`
    const {keys,busy,firstSync,invalidated,mode}=env,document={hidden:false,querySelector:()=>null},navigator={onLine:true}
    const protectedHere=()=>false,background={running:()=>false},readyForAI=()=>true,attempted=new Map(),notify=()=>{}
    const rememberScheduleField=()=>'remember',autoDisclosure='Full consent text.',BudgetError=class extends Error{}
    let autoSession=0,autoRunning=false,autoMessage='',autoOffer='',nextCheck=0
    ${code}
    return {catchUp,reviewAuto,autoCheck}`)($,store,()=>({m:route}),()=>false,waitingNote,periodId,()=>calls.refreshed++,{keys:{},mode:'local'})
  return {...api,calls,$,dialog,route,plan}
}

test('due summaries without approval show an offer on the Yummary page and never open a window',async()=>{
  for(const [schedule,words] of [[{},/This is off, and each summary costs money/],[{autoAI:true},/paused in this browser/]]){
    const {catchUp,calls,$}=page(schedule)
    await catchUp(0)
    assert.equal(calls.shown,0)
    assert.equal(calls.reserved,0)
    assert.equal($('autoOffer').hidden,false)
    assert.match($('autoOffer').querySelector('p').textContent,words)
  }
  const off=page({autoAI:false})
  await off.catchUp(0)
  assert.equal(off.$('autoOffer').hidden,true,'Someone who declined is not asked again')
})

test('Review starts unticked, shows the full text in a closed detail and needs a deliberate choice',async()=>{
  const p=page({autoAI:true},{deviceRevision:'key'})
  const {$,dialog,calls}=p
  $('autoAccept').checked=true
  let done=p.reviewAuto()
  assert.equal($('autoAccept').checked,false)
  assert.equal($('autoRemember').hidden,true)
  assert.equal(dialog.querySelector('details').open,false)
  assert.equal($('autoSummary').textContent,'Plain text')
  assert.equal($('autoDisclosure').textContent,'Full route. Full consent text.')
  dialog.finish('cancel')
  await done
  assert.deepEqual(calls.choices,[],'Leaving the window changes nothing')

  for(const [value,ticked,enabled] of [['save',true,true],['save',false,false],['local',true,false]]){
    done=p.reviewAuto()
    $('autoAccept').checked=ticked
    dialog.finish(value)
    await done
    assert.deepEqual(calls.choices.pop(),[enabled,p.plan,p.route,false])
  }
  assert.equal(calls.reserved,0)
})
