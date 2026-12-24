import test from 'node:test'
import assert from 'node:assert/strict'
import {profiles} from '../src/accounts.mjs'

test('a new Google account has its own empty slot and a return path after unlock and restart',()=>{
  const rows=new Map(),storage={getItem:k=>rows.get(k),setItem:(k,v)=>rows.set(k,v)}
  const accounts=profiles('journal',storage)
  const a=accounts.choose('a'.repeat(64),[])
  rows.set(a,'{"blob":"original","anchor":"first"}')
  accounts.remember(a)
  const b=accounts.choose('b'.repeat(64),[])
  assert.notEqual(b,a)
  assert.equal(rows.has(b),false)
  assert.equal(accounts.back(b),a)
  rows.set(b,'{"blob":"target"}')
  accounts.remember(b)
  accounts.remember(b)
  assert.equal(profiles('journal',storage).back(b),a)
  accounts.remember(a)
  assert.equal(accounts.back(a),b)
  assert.equal(JSON.parse(rows.get(a)).blob,'original')
  rows.delete(b)
  assert.equal(accounts.back(a),undefined)
  rows.set('journal:return','journal:grant')
  rows.set('journal:grant','unrelated')
  assert.equal(accounts.back(a),undefined)
  rows.set('journal','{}')
  assert.equal(accounts.back(a),'journal')
})
