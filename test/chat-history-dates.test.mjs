import test from 'node:test'
import assert from 'node:assert/strict'
import {chatDate,historyDialog} from '../src/chat-dialogs.mjs'

const now=new Date(2026,11,25,18,0)
const chat=(at,title='Fictional chat',text='Question')=>({id:title,title,turns:[{id:'t',text,answer:'Reply',at}]})

test('a saved chat shows the local day of its latest message',()=>{
  const day=(...parts)=>chatDate(chat(+new Date(...parts)),now)
  assert.equal(day(2026,11,25,0,5),'Today, 12:05 AM')
  assert.equal(day(2026,11,24,23,59),'Yesterday, 11:59 PM')
  assert.equal(day(2026,11,3,9,0),'Dec 3')
  assert.equal(day(2025,11,31,9,0),'Dec 31, 2025')
})

test('chats from before times were kept show no invented date',()=>{
  assert.equal(chatDate(chat(0),now),'')
  assert.equal(chatDate(chat(5),now),'')
  assert.equal(chatDate({turns:[]},now),'')
})

function dialog(rows){
  const nodes=new Map()
  const node=()=>({elements:{policy:{parentElement:{}},count:{parentElement:{}}},dataset:{},textContent:''})
  return {open:true,innerHTML:'',classList:{toggle(){}},setAttribute(){},close(){},
    querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)},
    querySelectorAll:()=>rows}
}

test('history lists dates and offers search only when the list is long',()=>{
  const chats=[...Array(6)].map((_,i)=>chat(i,'Chat '+i,i===4?'Is miso salty?':'Question'))
  const rows=chats.map(()=>({hidden:false})),long=dialog(rows)
  chats[0]=chat(+new Date(2025,0,2,12),'Dated')
  const open=(d,list)=>historyDialog(d,{chats:list,limit:'all'},()=>{},()=>true,{status:''})
  open(long,chats)
  assert.match(long.innerHTML,/Dated<small>Jan 2, 2025<\/small>/)
  assert.match(long.innerHTML,/Search chats/)
  const search=value=>long.querySelector('.search input').oninput({target:{value}})
  assert.match(long.innerHTML,/aria-label="Delete Dated"/)
  assert.match(long.innerHTML,/aria-label="Rename Chat 4"/)
  assert.equal(long.querySelector('.chat-limit-note').hidden,true,'Keep all has no limit to explain')
  const asked=[],previous=globalThis.confirm
  globalThis.confirm=text=>{asked.push(text);return false}
  long.querySelector('.chat-list').onclick({target:{closest:()=>({dataset:{remove:'4'}})}})
  globalThis.confirm=previous
  assert.deepEqual(asked,['Delete “Chat 4”?'])
  search(' MISO ')
  assert.deepEqual(rows.map(r=>r.hidden),[true,true,true,true,false,true])
  search('salty, miso')
  assert.deepEqual(rows.map(r=>r.hidden),[true,true,true,true,false,true],'Words match in any order')
  search('question Jan 2, 2025')
  assert.deepEqual(rows.map(r=>r.hidden),[false,true,true,true,true,true],'The day shown in the list counts too')
  search('nothing like this')
  assert.equal(long.querySelector('.chat-none').textContent,'No chats match.')
  search('')
  assert(rows.every(r=>!r.hidden))
  assert.equal(long.querySelector('.chat-none').textContent,'')
  const short=dialog([])
  open(short,chats.slice(0,5))
  assert.doesNotMatch(short.innerHTML,/Search chats/)
})
