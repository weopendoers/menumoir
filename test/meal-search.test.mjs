import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'
import {addDays} from '../src/web/ui.mjs'
import {requestBody} from '../src/api.mjs'

const day=i=>addDays('2025-02-01',i)
const row=(i,extra={})=>change([],crypto.randomUUID(),{
  local:day(i)+'T09:00',zone:'UTC',offset:'+00:00',name:'Bowl '+i,notes:'Oats',
  source:'manual',amounts:{kcal:100+i},...extra})
function fixture(events,analyze=()=>assert.fail('Unexpected AI request')){
  const {api}=journal({model:()=>null,analyze,history:()=>events,save:rows=>{events=combine(events,rows)}})
  return api
}
const ids=page=>page.entries.map(e=>e.id)
const selection=rows=>JSON.stringify(rows.map(({id,rev})=>({id,version:rev})))

test('recent picks vary by name, then expose older variants, skipping pending, disputed and current meals',async()=>{
  const rows=Array.from({length:6},(_,i)=>row(i))
  const variant=row(6,{name:'Bowl 3'}),current=row(7),pending=row(8,{needsEstimate:true}),conflict=row(9)
  const api=fixture([...rows,variant,current,pending,conflict,change([],conflict.id,rows[0].value)])
  const path='meal-search?exclude='+current.id
  const recent=await api(path)
  assert.deepEqual(ids(recent),[variant,rows[5],rows[4],rows[2],rows[1]].map(e=>e.id))
  assert.equal(recent.more,true)
  const rest=await api(path+'&offset=5')
  assert.deepEqual(ids(rest),[rows[3].id,rows[0].id])
  assert.equal(rest.more,false)
  assert.deepEqual(ids(await api(path+'&q=Bowl+3')),[variant.id,rows[3].id])
  assert.deepEqual(ids(await api('log?q=Bowl+8')),[pending.id])
  await assert.rejects(api('meal-search?offset=-1'),/page/)
})

test('search collapses only identical pickable content and preserves every food log occurrence',async()=>{
  const base={name:'Milk',notes:'Oat milk',amounts:{kcal:100,fiber:0}}
  const original=row(0,base),repeat=row(5,{...base,source:'text',amounts:{fiber:0,kcal:100}})
  const notes=row(1,{...base,notes:'Oat milk with ice'}),unknown=row(2,{...base,amounts:{kcal:100}})
  const value=row(3,{...base,amounts:{kcal:100.001,fiber:0}}),other=row(4,{...base,name:'Latte'})
  const api=fixture([original,other,value,repeat,unknown,notes])
  const q='?q=+OaT+'
  const expected=[repeat,other,value,unknown,notes].map(e=>e.id)
  assert.deepEqual(ids(await api('meal-search'+q)),expected)
  assert.deepEqual(ids(await api('log'+q)),[...expected,original.id])
  for(const path of ['log','meal-search']){
    assert.deepEqual(ids(await api(path+q+'&from='+day(1)+'&to='+day(2))),[unknown.id,notes.id])
    assert.deepEqual(ids(await api(path+'?q='+day(0))),[original.id])
  }
  const recent=await api('meal-search')
  assert.deepEqual(ids(recent),[repeat.id,other.id])
  assert.deepEqual(ids(await api('meal-search?offset=2')),expected.slice(2))
})

test('search pages newest first across the full journal and log dates stay together',async()=>{
  const rows=Array.from({length:31},(_,i)=>row(i))
  const late=row(1,{local:day(1)+'T18:00',name:'Dinner'})
  const api=fixture([...rows,late])
  const first=await api('log?q=oats')
  assert.equal(first.before,day(1))
  assert.equal(first.entries.length,31)
  assert.deepEqual(ids(first).slice(-2),[late.id,rows[1].id])
  assert.deepEqual(ids(await api('log?q=oats&before='+first.before)),[rows[0].id])
  const found=[]
  for(const count of [10,10,10,2]){
    const page=await api('meal-search?q=oats&offset='+found.length)
    assert.equal(page.entries.length,count)
    assert.equal(page.more,count===10)
    found.push(...ids(page))
  }
  assert.deepEqual(found,[...ids(first),rows[0].id])
})

test('only selected meal fields reach AI, in pick order, and removal takes effect on the next request',async()=>{
  const one=row(1,{followUp:{original:'Hidden original',fixed:['kcal'],turns:[{text:'Hidden turn',photos:0,change:'Test'}]}})
  const two=row(2),three=row(3),other=row(4,{notes:'Excluded label',amounts:{kcal:90909}})
  const requests=[]
  const api=fixture([one,two,three,other],async(input,meta,beforeSend)=>{
    await beforeSend?.()
    requests.push(JSON.parse(requestBody(input).input[0].content[0].text))
    return {referenceUse:'Compared portions.'}
  })
  const form=new FormData()
  form.set('description','Today’s oats')
  form.set('references',selection([two,three,one]))
  const result=await api('photo',form)
  assert.equal(result.referenceUse,'Compared portions.')
  assert.deepEqual(requests[0].references,[two,three,one].map(({value})=>({
    name:value.name,notes:value.notes,nutrients:value.amounts,fixed:['kcal']})))
  assert.doesNotMatch(JSON.stringify(requests[0]),/Hidden|Excluded|90909/)
  form.set('references',selection([one]))
  await api('photo',form)
  assert.deepEqual(requests[1].references,[requests[0].references[2]])
  form.delete('references')
  await api('photo',form)
  assert.deepEqual(requests[2],{description:'Today’s oats'})
})

test('stale or invalid references fail before sending, including a deletion during preview',async()=>{
  const rows=[row(1),row(2),row(3),row(4)],first=rows[0]
  const same=row(1),pending=row(6,{needsEstimate:true})
  let previews=0
  const api=fixture([...rows,same,pending],async(input,meta,beforeSend)=>{
    previews++
    await api('remove',{id:first.id,version:first.rev})
    await beforeSend()
    assert.fail('Unexpected send')
  })
  const form=new FormData()
  form.set('description','One bowl')
  for(const value of ['{','{}','[null]',selection(rows),selection([first,same]),selection([first,first]),
    selection([pending]),selection([row(9)]),selection([{...first,rev:rows[1].rev}])]){
    form.set('references',value)
    await assert.rejects(api('photo',form),/reference/)
  }
  form.set('references',selection([first]))
  form.set('exclude',first.id)
  await assert.rejects(api('photo',form),/reference/)
  assert.equal(previews,0)
  form.delete('exclude')
  await assert.rejects(api('photo',form),/unavailable/)
  await assert.rejects(api('photo',form),/unavailable/)
  assert.equal(previews,1)
})
