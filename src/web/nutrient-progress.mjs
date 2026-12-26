import {nutrients} from './nutrients.mjs'
import {amount,total} from './ui.mjs'

const pendingLabel=n=>n+' estimate'+(n===1?'':'s')+' pending'

export function recordedNutrient(rows,key){
  const value=total(rows,key)
  const known=rows.filter(row=>row.nutrients[key]!=null).length
  const pending=rows.filter(row=>row.needsEstimate).length
  const partial=value!=null&&(known<rows.length||pending>0)
  let coverage=''
  if(rows.length&&(known<rows.length||pending)){
    const parts=[]
    if(partial)parts.push('Partial')
    if(known<rows.length)parts.push('Recorded in '+known+' of '+rows.length+(rows.length===1?' meal':' meals'))
    if(pending)parts.push(pendingLabel(pending))
    coverage=parts.join(' · ')
  }
  return {value,partial,coverage}
}

function targetCaption(n,target,custom){
  const source=custom?'Your target':'Reference'
  if(target==null)return ''
  if(Array.isArray(target))return 'Your range '+target.map(amount).join('–')+' '+n.unit
  const quantity=amount(target)+' '+n.unit
  if(n.limit)return (custom?'Your limit':'Reference limit')+' ≤ '+quantity
  if(n.kind==='minimize')return source+' · aim near '+quantity
  if(n.kind==='flexible')return 'Flexible target '+quantity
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
  return quantity+(custom&&!n.kind?' to ':' below ')+bound
}

export function nutrientProgress(rows,key,goals){
  const n=nutrients[key]
  const {value,partial,coverage}=recordedNutrient(rows,key)
  const custom=goals[key]!=null
  const target=goals[key]??n.reference
  // Drop the binary error first, so an exact half such as 28.5 always rounds up.
  const percent=value!=null&&!n.kind&&target>0?Number((value/target*100).toPrecision(12)):null
  return {
    amount:value==null?'—':amount(value),
    caption:targetCaption(n,target,custom),
    difference:comparison(n,value,partial,target,custom),
    percent,coverage,partial,
  }
}
