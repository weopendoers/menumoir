import {change} from './core.mjs'
import {nutrients,takesRange} from './web/nutrients.mjs'

// Clients up to 1.17 drop every target when one that used to take a single
// amount holds a range. Keep the low end in goals and the full range in an
// inactive record they preserve but never read, as for the Overview layout.
// Always save both parts together.
const rangesId='00000000-0000-5000-8000-000000000009'

const stored=(key,value)=>Object.hasOwn(nutrients,key)&&nutrients[key].kind!=='range'&&takesRange(key)&&
  Array.isArray(value)&&value.length===2&&value.every(Number.isFinite)&&value[0]>0&&value[0]<value[1]
const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value)

export function splitTargets(targets){
  const amounts={...targets},ranges={}
  for(const [key,value] of Object.entries(targets))if(stored(key,value)){
    amounts[key]=value[0]
    ranges[key]=value
  }
  return {amounts,ranges}
}
// A range belongs to its low end. If an older client changed that amount, its
// new amount is the latest choice and the range no longer applies.
export function joinTargets(amounts,ranges){
  if(!isObject(ranges)||!isObject(amounts))return amounts
  return {...amounts,...Object.fromEntries(Object.entries(ranges).filter(([key,value])=>
    stored(key,value)&&amounts[key]===value[0]))}
}

// Ranges by targets revision. A revision without its own record came from an
// older client or changed no range, so it keeps the ranges of its parents.
export function targetRanges(events){
  const saved=new Map(),result=new Map()
  for(const {id,value} of events){
    const record=id===rangesId&&value?.data?.targetRangesV1
    if(isObject(record)&&isObject(record.ranges))saved.set(record.goals,record.ranges)
  }
  if(!saved.size)return result
  // Parents always come first in a journal.
  for(const {rev,parents,value} of events)if(value?.kind==='goals'){
    const ranges=saved.get(rev)??Object.assign({},...parents.map(parent=>result.get(parent)).reverse())
    result.set(rev,splitTargets(joinTargets(value.data,ranges)).ranges)
  }
  return result
}

const same=(a,b)=>JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort())
export function targetChanges(events,id,targets){
  const {amounts,ranges}=splitTargets(targets)
  const goals=change(events,id,{type:'setting',kind:'goals',data:amounts})
  if(same(ranges,targetRanges([...events,goals]).get(goals.rev)??{}))return [goals]
  const record=change(events,rangesId,{type:'setting',kind:'schedule',data:{targetRangesV1:{goals:goals.rev,ranges}}})
  return [goals,record,change([record],rangesId,null)]
}
