import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,unseal} from '../src/core.mjs'
import {localCredentials} from '../src/local-credentials.mjs'

const fictionalOpenAI='sk-'+'fictional-openai-key-'.repeat(3)
const fictionalGemini='fictional-gemini-key-'.repeat(3)
const keys=await derive('Fictional breakfast journal')
const otherKeys=await derive('Fictional dinner journal')
const check=()=>{}
function memory(){
  const values=new Map()
  return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),values}
}
test('device storage starts empty and contains only opt-in encrypted provider records',async()=>{
  const storage=memory(),local=localCredentials(storage,'journal-a')
  assert.equal(await local.read('openai',keys),undefined)
  assert.equal(storage.values.size,0)
  await local.write('openai',keys,fictionalOpenAI,null,check)
  await local.write('gemini',keys,fictionalGemini,null,check)
  const records=[...storage.values.values()]
  assert(records.every(value=>!value.includes(fictionalOpenAI)&&!value.includes(fictionalGemini)))
  const reopened=localCredentials(storage,'journal-a')
  assert.equal(await reopened.read('openai',keys),fictionalOpenAI)
  assert.equal(await reopened.read('gemini',keys),fictionalGemini)
  assert.equal(await localCredentials(storage,'journal-b').read('openai',keys),undefined)
  for(const record of records)
    await assert.rejects(unseal(record,keys,'Menumoir:credentials:v1'),/Cannot unlock/)
})
test('a copied or stale encrypted record cannot reopen under another provider, slot or Password',async()=>{
  const storage=memory(),local=localCredentials(storage,'journal-a')
  const record=await local.write('openai',keys,fictionalOpenAI,null,check)
  const other=localCredentials(storage,'journal-b')
  storage.setItem(other.name('openai'),record)
  storage.setItem(local.name('gemini'),record)
  await assert.rejects(other.read('openai',keys),/could not be opened/)
  await assert.rejects(local.read('gemini',keys),/could not be opened/)
  await assert.rejects(local.read('openai',otherKeys),/could not be opened/)
  await assert.rejects(local.read('openai',keys,'malformed'),/could not be opened/)
  assert.equal(local.record('openai'),record)
})
test('forget is scoped and rejects late writes or removal targeting an older revision',async()=>{
  const storage=memory(),local=localCredentials(storage,'journal-a')
  const prior=await local.write('openai',keys,fictionalOpenAI,null,check)
  const gemini=await local.write('gemini',keys,fictionalGemini,null,check)
  const late=local.write('openai',keys,fictionalOpenAI+'-new',prior,check)
  local.forget('openai',prior)
  await assert.rejects(late,/changed/)
  assert(!local.current('openai',prior))
  assert.equal(local.record('openai'),null)
  assert.equal(local.record('gemini'),gemini)
  const newer=await local.write('openai',keys,fictionalOpenAI,null,check)
  assert.notEqual(newer,prior)
  assert.throws(()=>local.forget('openai',prior),/changed/)
  assert.equal(local.record('openai'),newer)
})
test('session invalidation and quota failure leave the encrypted state intact',async()=>{
  const storage=memory(),local=localCredentials(storage,'journal-a')
  const prior=await local.write('openai',keys,fictionalOpenAI,null,check)
  await assert.rejects(local.write('openai',keys,fictionalOpenAI+'-new',prior,()=>{
    throw Error('Journal changed.')
  }),/Journal changed/)
  storage.setItem=()=>{throw Error('Unavailable')}
  await assert.rejects(local.write('openai',keys,fictionalOpenAI+'-new',prior,check),/Could not save/)
  assert.equal(local.record('openai'),prior)
})
