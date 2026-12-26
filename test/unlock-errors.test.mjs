import test from 'node:test'
import assert from 'node:assert/strict'
import {derive,openJournalFile,seal} from '../src/core.mjs'
import {openLocal} from '../src/local-journal.mjs'
import {openAccess,prepareAccess} from '../src/protection.mjs'
import {planRestore} from '../src/journal-backup.mjs'

const pass='Fictional pear orchard',keys=await derive(pass)
const wrong=/^Error: That Password is not correct\. Try again\.$/,newer=/cannot read part of this journal\. The Password is not the problem\. Update Menumoir/
const row=value=>({rev:crypto.randomUUID(),id:crypto.randomUUID(),parents:[],edited:'2026-02-03T10:00:00.000Z',value})
// A record a later version could write.
const future=await seal([row({type:'future-record',data:{}})],keys)
const good=await seal([row(null)],keys)

test('a wrong Password leads with the likely cause',async()=>{
  for(const typed of ['Fictional plum orchard','short','']){
    await assert.rejects(openJournalFile(good,typed),wrong)
    await assert.rejects(openLocal(JSON.stringify({blob:good}),typed),wrong)
    await assert.rejects(openLocal(JSON.stringify({blob:good,segmented:true}),typed),wrong)
    await assert.rejects(planRestore([],good,typed),/does not open this backup/)
  }
  const material={salt:keys.salt,raw:btoa('x'.repeat(32))}
  const {record}=await prepareAccess('account','anchor',{current:material,history:[]},pass)
  await assert.rejects(openAccess(record,'Fictional plum orchard'),wrong)
  assert((await openAccess(record,pass)).keys)
})

test('a record this version cannot read is not reported as a wrong Password',async()=>{
  await assert.rejects(openJournalFile(future,pass),newer)
  await assert.rejects(openJournalFile(future,keys),newer)
  await assert.rejects(openLocal(JSON.stringify({blob:future}),pass),newer)
  await assert.rejects(planRestore([],future,pass),newer)
  await assert.rejects(openJournalFile(future,'Fictional plum orchard'),wrong)
})

test('damaged data and a different key do not blame a typed Password',async()=>{
  const damaged=/^Error: Cannot unlock this journal\. Its data may be damaged/
  await assert.rejects(openJournalFile('damaged',pass),damaged)
  await assert.rejects(openJournalFile('{"v":2}',pass),damaged)
  await assert.rejects(openJournalFile(good,await derive('Fictional plum orchard')),damaged)
})
