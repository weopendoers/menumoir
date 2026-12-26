import {num} from './ui.mjs'

// Preserve a recorded zero and keep small positive estimates distinguishable from it.
export function recordedAmount(value,unit){
  if(value==null)return 'Unknown'
  if(unit==='kcal'){
    if(value>0&&value<1)return '<1'
    return num(Math.round(value))
  }
  if(value>0&&value<0.01)return '<0.01'
  return num(value)
}
// Portions are estimates, so a report shows an average such as 72.86 g as 72.9 g.
export function reportedAmount(value,unit){
  return recordedAmount(value>=1?Number(value.toFixed(value<1000?1:0)):value,unit)
}

export const dayCountLabel=count=>num(count)+(count===1?' day':' days')

export function loggedCoverage(logged,known,complete){
  return `${num(complete)} complete · ${num(known-complete)} partial · ${num(logged-known)} unknown`
}
