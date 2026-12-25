import test from 'node:test'
import assert from 'node:assert/strict'
import {deletionApplies,deletionKey,finishDeletion,pendingDeletion,startDeletion} from '../src/deletion-flow.mjs'

function storage(){
  const values=new Map()
  return {
    getItem:key=>values.get(key)??null,
    setItem:(key,value)=>values.set(key,value),
    removeItem:key=>values.delete(key)
  }
}

test('a browser-only deletion never starts a cloud operation',async()=>{
  const local=storage(),called=[]
  const job=startDeletion(local,{slot:'current',account:'',drive:false,kind:'data'},'operation')
  assert.equal(job.phase,'browser')
  assert.equal(deletionApplies(job,'current',''),true)
  assert.equal(deletionApplies(job,'unrelated',''),false)
  await finishDeletion(local,job,{browser:async job=>called.push(job.slot)})
  assert.deepEqual(called,['current'])
  assert.equal(pendingDeletion(local),null)
})

test('a dropped server reply preserves the deletion ticket and never repeats begin',async()=>{
  const local=storage(),called=[]
  const job=startDeletion(local,{slot:'main',account:'account',drive:true,kind:'account'},'operation')
  assert.equal(deletionApplies(job,'vip','account'),true)
  assert.throws(()=>startDeletion(local,job,'second'),/Finish the pending deletion/)
  const begin=async()=>{called.push('begin');return {deletionTicket:'scoped ticket'}}
  const browser=async()=>called.push('browser')
  await assert.rejects(finishDeletion(local,job,{begin,browser,
    server:async()=>{called.push('server');throw Error('Network interrupted')}
  }),/Network interrupted/)
  assert.equal(pendingDeletion(local).phase,'server')
  assert.equal(pendingDeletion(local).deletionTicket,'scoped ticket')
  assert.deepEqual(called,['begin','server'])
  await finishDeletion(local,pendingDeletion(local),{browser,
    server:async()=>{called.push('server');return {receipt:'confirmed'}}
  })
  assert.deepEqual(called,['begin','server','server','browser'])
  assert.equal(pendingDeletion(local),null)
})

test('a stale operation cannot proceed past a replaced browser checkpoint',async()=>{
  const local=storage()
  const job=startDeletion(local,{slot:'main',account:'account',drive:true,kind:'data'},'operation')
  await assert.rejects(finishDeletion(local,job,{
    begin:async()=>local.removeItem(deletionKey),
    server:async()=>assert.fail('stale operation reached the server')
  }),/Deletion changed/)
})
