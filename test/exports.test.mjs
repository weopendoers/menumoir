import test from 'node:test'
import assert from 'node:assert/strict'
import {readableJournal} from '../src/exports.mjs'
import {change} from '../src/core.mjs'
import {folderLink} from '../src/drive-folder.mjs'

test('readable exports include only resolved data and neutralize spreadsheet formulas',()=>{
  const events=[],id=crypto.randomUUID()
  const add=value=>events.push(change(events,crypto.randomUUID(),value))
  const meal={name:'Oats',notes:'Draft value',amounts:{kcal:200,protein:0},local:'2026-12-10T10:00',zone:'UTC',offset:'+00:00',source:'manual'}
  events.push(change(events,id,meal))
  events.push(change(events,id,{...meal,name:' =1+2',notes:'A, "B"\n水果'}))
  add({type:'setting',kind:'draft',data:{text:'Private draft'}})
  add({type:'setting',kind:'goal',data:'More fiber'})
  add({type:'setting',kind:'report',data:{generatedAt:'2026-12-11',days:1}})
  const json=readableJournal(events,'json'),csv=readableJournal(events,'csv')
  for(const text of [json,csv])assert.doesNotMatch(text,/Private draft|Draft value/)
  const result=JSON.parse(json)
  assert.equal(result.entries.length,1)
  assert.equal(result.entries[0].name,'=1+2')
  assert.equal(result.goalNote,'More fiber')
  assert.equal(result.reports.length,1)
  assert.match(csv,/"'=1\+2","A, ""B""\n水果"/)
  assert.match(csv,/protein \(g\)/)
  assert.match(csv,/,200,0,""/)
  assert.doesNotMatch(csv,/More fiber/)
  events.push(change(events.slice(0,1),id,null))
  assert.throws(()=>readableJournal(events,'csv'),/Resolve/)
})
test('Drive links use a fixed origin and reject malformed IDs',()=>{
  assert.equal(folderLink('test-_123'),'https://drive.google.com/drive/folders/test-_123')
  for(const value of [null,undefined,'','../','a?b','javascript:alert(1)'])assert.equal(folderLink(value),'')
})
