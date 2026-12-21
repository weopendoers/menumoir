import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {bundle} from '../build.mjs'
import {change} from '../src/core.mjs'
import {receiver,prepare,digest,activeMeals,replacement} from '../src/transfer.mjs'
const example={id:crypto.randomUUID(),value:{name:'Test fruit',notes:'Sample',local:'2026-01-02T13:07:09',offset:'-08:00',zone:'America/Los_Angeles',source:'photo',amounts:{kcal:45,sodium:0}}}
test('transfer is bound to a receiving tab and email, rejects duplicates, preserves all meal fields',async()=>{
  const tab=await receiver(),other=await receiver()
  const email='person@example.org'
  const {file,digest:hash}=await prepare(tab.code,email,[example])
  assert(!file.includes(email)&&!file.includes(example.value.name))
  await assert.rejects(other.read(file,email))
  await assert.rejects(tab.read(file,'someone@example.org'))
  const incoming=await tab.read(file,email)
  assert.deepEqual(incoming,[example])
  assert.equal(await digest(incoming),hash)
  await assert.rejects(prepare(tab.code,email,[example,example]))
  assert.throws(()=>replacement([],[]))
  const old=change([],example.id,{...example.value,name:'Test melon'})
  assert.equal(await digest(activeMeals(replacement([old],incoming))),hash)
  assert.throws(()=>replacement([old,change([],example.id,null)],incoming))
  assert.throws(()=>replacement([change([],example.id,{type:'setting',kind:'goal',data:'Keep'})],incoming))
})
test('both entries default new keys to memory and expose a deterministic client file manifest',()=>{
  const files=bundle()
  for(const path of ['index.html','vip/index.html']){
    assert.match(files[path],/id="sessionKey" value="session" checked/)
    assert.doesNotMatch(files[path],/id="syncKey"[^>]*checked/)
    assert.match(files[path],/id="logout"/)
    assert.match(files[path],/How it works/)
  }
  assert.match(files['privacy.html'],/Client build <code>[0-9a-f]{20}/)
  assert.equal(files['checksums.txt'],bundle()['checksums.txt'])
  const rows=files['checksums.txt'].trim().split('\n')
  assert.equal(rows.length,Object.keys(files).filter(k=>!k.startsWith('_')&&k!=='checksums.txt').length)
  for(const row of rows){
    const [hash,name]=row.split('  ')
    assert.equal(hash,createHash('sha256').update(files[name]).digest('hex'))
  }
})
