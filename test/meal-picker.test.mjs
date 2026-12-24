import test from 'node:test'
import assert from 'node:assert/strict'
import {logAgain,mealDetails,referenceControl} from '../src/web/meal-picker.mjs'

const bowl={name:'Oats <small>',local:'2025-01-01T08:30',notes:'<b>Half</b>',nutrients:{kcal:100,fiber:0},id:'one'}
const copy={...bowl,id:'copy'}
const other={...bowl,id:'two',name:'Granola'}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function picker(){
  const dialog={open:true}
  const input={value:'',focus(){},setAttribute(){}},more={},list={
    html:'',buttons:[],replaceChildren(){this.html='';this.buttons=[]},
    insertAdjacentHTML(_,text){
      this.html+=text
      for(const [,pick] of text.matchAll(/data-pick="([0-9]+)"/g)){
        const mark={innerHTML:''}
        this.buttons.push({dataset:{pick},mark,querySelector:()=>mark,
          setAttribute(key,value){this[key]=value},getAttribute(key){return this[key]}})
      }
    },
    querySelectorAll:()=>list.buttons,contains:()=>false
  }
  const elements={input,'.pick-more':more,'.pick-list':list,'.pick-count':{},'.pick-selected':{},'.pick-status':{},
    '.ib':{focus(){}},'.primary':{}}
  const modes=['recent','favorites','frequent'].map(mode=>({dataset:{mode},setAttribute(){},focus(){}}))
  const star={focus(){},outerHTML:''}
  return {isConnected:true,closest:()=>dialog,dialog,ownerDocument:{},querySelectorAll:()=>modes,querySelector:key=>elements[key]??
    (key.startsWith('[data-star=')?star:modes.find(b=>key==='[data-mode="'+b.dataset.mode+'"]')),input,list,more,star,
    addEventListener(_,fn){this.click=dataset=>fn({target:{closest:()=>({dataset,focus(){}})}});this.choose=pick=>this.click({pick})}}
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
  root.choose('1')
  assert.equal(requests.length,4)
  assert.equal(requests[3].path,'meal-repeat')
  assert.deepEqual(choices,[])
  requests[3].resolve(other)
  await tick()
  assert.deepEqual(choices,[other])
})

test('changing lists or closing the dialog cancels a pending repeat',async()=>{
  const root=picker(),pending=[],choices=[]
  const api=path=>path.startsWith('meal-search?')?Promise.resolve({entries:[bowl]}):
    new Promise(resolve=>pending.push(resolve))
  logAgain(root,api,meal=>choices.push(meal))
  await tick()
  root.choose('0')
  root.click({mode:'favorites'})
  pending.shift()(bowl)
  await tick()
  root.choose('0')
  root.dialog.open=false
  pending.shift()(bowl)
  await tick()
  assert.deepEqual(choices,[])
})

test('reference picker cancels edits, toggles matching copies, honors three slots and preserves selection order',async t=>{
  const open={focus(){},scrollIntoView(){}},panel=picker(),calls=[],changed=[]
  const dialog=Object.assign(new EventTarget(),{scrollTop:80,childNodes:[],replaceChildren(){},querySelector:()=>open})
  globalThis.document={createElement:()=>{panel.list.replaceChildren();return panel}}
  t.after(()=>{delete globalThis.document})
  const api=async path=>{
    calls.push(path)
    return {entries:[copy,other,{...bowl,id:'3',name:'Kiwi'},{...bowl,id:'4',name:'Peach'}]}
  }
  const root={querySelector:()=>open,querySelectorAll:()=>[]}
  referenceControl(root,{toggle:open,dialog,api,exclude:'current',references:[bowl],change:next=>changed.push(next)})
  assert.match(open.innerHTML,/References<span>1\/3/)
  assert.equal(root.hidden,false)
  open.onclick()
  await tick()
  assert.match(calls[0],/exclude=current/)
  assert.doesNotMatch(calls[0],/mode=/)
  assert.doesNotMatch(panel.list.html,/data-star/)
  const marks=()=>panel.list.buttons.map(button=>Boolean(button.mark.innerHTML))
  assert.deepEqual(marks(),[true,false,false,false])
  assert.doesNotMatch(panel.list.html,/<span class="pick-check"><svg/)
  panel.choose('1')
  dialog.dispatchEvent(new Event('cancel'))
  assert.equal(changed.length,0)
  assert.equal(dialog.scrollTop,80)
  open.onclick()
  await tick()
  panel.choose('0')
  assert.equal(panel.querySelector('.pick-count').textContent,'0 of 3 selected')
  assert.deepEqual(marks(),[false,false,false,false])
  for(const i of ['2','1','3','0'])panel.choose(i)
  assert.deepEqual(marks(),[false,true,true,true])
  panel.querySelector('.primary').onclick()
  assert.match(open.innerHTML,/References<span>3\/3/)
  assert.deepEqual(changed[0].map(meal=>meal.name),['Kiwi','Granola','Peach'])
  assert.match(root.innerHTML,/#1.*Kiwi.*#2.*Granola.*#3.*Peach/s)
})

test('stars never choose a meal, filtered searches retain the query and stale sources cannot open',async()=>{
  const root=picker(),calls=[],choices=[]
  let favorite=false,changed=false
  const api=async(path,data)=>{
    calls.push([path,data])
    if(path.startsWith('meal-search?')){
      const p=new URLSearchParams(path.split('?')[1])
      return {entries:p.get('mode')==='favorites'&&!favorite?[]:[{...bowl,favorite,version:'seen'}]}
    }
    if(path==='meal-favorite'){favorite=data.favorite;return}
    if(path==='meal-repeat'&&changed)throw Object.assign(Error('changed'),{status:409})
    assert.fail(path)
  }
  logAgain(root,api,meal=>choices.push(meal))
  await tick()
  assert.match(root.innerHTML,/Recent.*Favorites.*Frequent/s)
  root.click({star:'0'})
  await tick()
  assert.equal(favorite,true)
  assert.match(root.star.outerHTML,/aria-pressed="true"/)
  root.input.value='oats'
  root.click({mode:'favorites'})
  await tick()
  assert.match(calls.at(-1)[0],/q=oats.*mode=favorites/)
  root.click({star:'0'})
  await tick()
  assert.equal(favorite,false)
  assert.match(root.querySelector('.pick-status').textContent,/Removed.*No matching favorites/)
  root.click({mode:'frequent'})
  await tick()
  assert.match(root.querySelector('.pick-status').textContent,/last 30 days/)
  changed=true
  root.choose('0')
  await tick()
  assert.match(root.querySelector('.pick-status').textContent,/meal changed/)
  assert.deepEqual(choices,[])
})
