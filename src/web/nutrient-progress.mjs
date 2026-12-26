import {nutrients} from './nutrients.mjs'
import {amount,total} from './ui.mjs'

const pendingLabel=n=>n+' estimate'+(n===1?'':'s')+' pending'

export function pendingNote(rows){
  const pending=rows.filter(row=>row.needsEstimate).length
  if(!pending)return ''
  return `<p class="pending-note">${rows.length===1?'This meal':pending+' of '+rows.length+' meals'} still ${pending===1?'needs':'need'} an estimate. Totals can increase.</p>`
}

// A list of nutrients shows pendingNote once instead of repeating it in each row.
export function recordedNutrient(rows,key,{pendingShown=false}={}){
  const value=total(rows,key)
  const known=rows.filter(row=>row.nutrients[key]!=null).length
  const pending=rows.filter(row=>row.needsEstimate).length
  const partial=value!=null&&(known<rows.length||pending>0)
  const missing=rows.some(row=>row.nutrients[key]==null&&!(pendingShown&&row.needsEstimate))
  const parts=[]
  if(partial)parts.push('Partial')
  if(missing)parts.push('Recorded in '+known+' of '+rows.length+(rows.length===1?' meal':' meals'))
  if(pending&&!pendingShown)parts.push(pendingLabel(pending))
  return {value,partial,coverage:parts.join(' · ')}
}

function targetCaption(n,target,custom){
  const source=custom?'Your target':'Reference'
  if(target==null)return ''
  if(Array.isArray(target))return 'Your range '+target.map(amount).join('–')+' '+n.unit
  const quantity=amount(target)+' '+n.unit
  if(n.limit)return (custom?'Your limit':'Reference limit')+' ≤ '+quantity
  if(n.kind==='minimize')return source+' · aim near '+quantity
  return source+' '+quantity
}

function comparison(n,value,partial,target,custom){
  if(value==null||target==null)return ''
  const range=Array.isArray(target)
  const [low,high]=(range?target:[target,target]).map(bound=>Number(bound.toPrecision(15)))
  value=Number(value.toPrecision(15))
  const bound=n.limit?'limit':range?'range':custom?'target':'reference'
  const difference=value>high?value-high:low-value
  const quantity=amount(Math.abs(difference))+' '+n.unit
  // A partial subtotal can already exceed a bound. Below the bound, it
  // cannot tell us how much is left or whether the total is in range.
  if(value>high)return quantity+(n.limit?' over ':' above ')+bound+(partial?' in recorded meals':'')
  if(partial)return ''
  if(range&&value>=low)return 'Within range'
  if(value===low)return 'At '+bound
  return quantity+(custom&&!n.kind&&!range?' to ':' below ')+bound
}

export function nutrientProgress(rows,key,goals){
  const n=nutrients[key]
  const {value,partial,coverage}=recordedNutrient(rows,key,{pendingShown:true})
  const custom=goals[key]!=null
  const target=goals[key]??n.reference
  // Drop the binary error first, so an exact half such as 28.5 always rounds up.
  // The bar fills at the low end of a range and passes 100% only above the high end.
  // A limit fills it at the limit.
  const [low,high]=[target].flat()
  const full=high==null||value<low?low:Math.min(value,high)
  const percent=value!=null&&(!n.kind||n.limit)&&full>0?Number((value/full*100).toPrecision(12)):null
  return {
    amount:value==null?'—':amount(value),
    caption:targetCaption(n,target,custom),
    difference:comparison(n,value,partial,target,custom),
    percent,coverage,partial,
    over:Boolean(n.limit)&&(percent>100||full===0&&value>0),
  }
}
