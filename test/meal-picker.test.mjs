import test from 'node:test'
import assert from 'node:assert/strict'
import {logAgain,mealDetails,referenceControl} from '../src/web/meal-picker.mjs'

const bowl={name:'Oats <small>',local:'2025-01-01T08:30',notes:'<b>Half</b>',nutrients:{kcal:100,fiber:0},id:'one'}
const copy={...bowl,id:'copy'}
const other={...bowl,id:'two',name:'Granola'}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function picker(){
  const input={value:'',focus(){}},more={},list={
    html:'',replaceChildren(){this.html=''},insertAdjacentHTML(_,text){this.html+=text},querySelectorAll(){return []}}
  const elements={input,'.pick-more':more,'.pick-list':list,'.pick-count':{},'.pick-selected':{},'.pick-status':{},
    '.ib':{focus(){}},'.primary':{}}
  return {isConnected:true,querySelector:key=>elements[key],input,list,more,
    addEventListener(_,fn){this.choose=pick=>fn({target:{closest:()=>({dataset:{pick}})}})}}
}

test('log again filters stale pages and opens only the chosen row, escaping meal text',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const root=picker(),requests=[],choices=[]
  logAgain(root,path=>new Promise(resolve=>requests.push({path,resolve})),meal=>choices.push(meal))
  root.input.value='oats & fruit'
  root.input.oninput()
  t.mock.timers.tick(250)
  assert.match(requests[1].path,/meal-search\?q=oats\+%26\+fruit&offset=0/)
  requests[1].resolve({entries:[bowl],more:true})
  await tick()
  requests[0].resolve({entries:[other],more:false})
  await tick()
  assert.doesNotMatch(root.list.html,/Granola|Oats <small>/)
  assert.match(root.list.html,/Oats &#60;small&#62;/)
  assert.match(mealDetails(bowl),/&#60;b&#62;Half.*Fiber.*0 g/s)
  const loaded=root.more.onclick()
  assert.match(requests[2].path,/offset=1/)
  requests[2].resolve({entries:[other],more:false})
  await loaded
  root.choose('1')
  assert.deepEqual(choices,[other])
})

test('reference picker cancels edits, toggles matching copies, honors three slots and preserves selection order',async t=>{
  const open={focus(){},scrollIntoView(){}},panel=picker(),calls=[],changed=[]
  const dialog=Object.assign(new EventTarget(),{scrollTop:80,childNodes:[],replaceChildren(){},querySelector:()=>open})
  globalThis.document={createElement:()=>panel}
  t.after(()=>{delete globalThis.document})
  const api=async path=>{
    calls.push(path)
    return {entries:[copy,other,{...bowl,id:'3',name:'Kiwi'},{...bowl,id:'4',name:'Peach'}]}
  }
  const root={querySelector:()=>open,querySelectorAll:()=>[]}
  referenceControl(root,{dialog,api,exclude:'current',references:[bowl],change:next=>changed.push(next)})
  open.onclick()
  await tick()
  assert.match(calls[0],/exclude=current/)
  panel.choose('1')
  dialog.dispatchEvent(new Event('cancel'))
  assert.equal(changed.length,0)
  assert.equal(dialog.scrollTop,80)
  open.onclick()
  await tick()
  panel.choose('0')
  assert.equal(panel.querySelector('.pick-count').textContent,'0 of 3 selected')
  for(const i of ['2','1','3','0'])panel.choose(i)
  panel.querySelector('.primary').onclick()
  assert.deepEqual(changed[0].map(meal=>meal.name),['Kiwi','Granola','Peach'])
  assert.match(root.innerHTML,/#1.*Kiwi.*#2.*Granola.*#3.*Peach/s)
})
