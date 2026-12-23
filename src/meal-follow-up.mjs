import {nutrients} from './web/nutrients.mjs'
import {maxMealDescription,maxPhotos} from './web/photo-limits.mjs'

const limit=12
const validText=(value,max)=>typeof value==='string'&&value.length<=max
const photoCount=n=>Number.isInteger(n)&&n>=0&&n<=maxPhotos
const invalid=()=>{throw Error('Check the meal follow-up details.')}

// Whitelist only food evidence. Never forward the entry ID, time or draft.
export function historyOf(history={}){
  if(!history||typeof history!=='object'||Array.isArray(history))invalid()
  const {original='',turns=[],fixed=[]}=history
  if(!validText(original,maxMealDescription)||!Array.isArray(turns)||turns.length>limit||
    !Array.isArray(fixed)||fixed.length>Object.keys(nutrients).length||
    fixed.some(k=>typeof k!=='string'||!Object.hasOwn(nutrients,k)))invalid()
  return {original,turns:turns.map(({text,photos,change})=>{
    if(!validText(text,maxMealDescription)||!photoCount(photos)||(!text.trim()&&!photos)||
      !validText(change,500)||!change.trim())invalid()
    return {text,photos,change}
  }),fixed:[...new Set(fixed)]}
}

export function mealContext({name,notes,nutrients:values,followUp,previousPhotos=0}){
  if(!validText(name,200)||!name.trim()||!validText(notes,4000)||!photoCount(previousPhotos)||
    !values||typeof values!=='object'||Array.isArray(values))invalid()
  const amounts={}
  for(const [key,value] of Object.entries(values)){
    if(!Object.hasOwn(nutrients,key)||!Number.isFinite(value)||value<0||value>10000000)invalid()
    amounts[key]=value
  }
  return {name,notes,nutrients:amounts,followUp:historyOf(followUp),previousPhotos}
}

export function manualFields(entry,changed){
  const fixed=entry.followUp?.fixed??(entry.source==='manual'||entry.needsEstimate?Object.keys(entry.nutrients||{}):[])
  return [...new Set([...fixed,...changed])]
}

export function applyUpdate(entry,result,text,photos){
  const {mode,change,name,notes}=result
  if(!['add','revise'].includes(mode))invalid()
  const {original,turns,fixed}=historyOf(entry.followUp)
  const followUp=historyOf({original,fixed,turns:[...turns,{text,photos,change}].slice(-limit)})
  const values={}
  for(const key of Object.keys(nutrients)){
    const before=entry.nutrients[key],next=result.nutrients[key]
    if(mode==='add'){
      // A partial amount is not a total. Missing values are distinct from zero.
      if(before!=null&&next!=null)values[key]=Number((before+next).toFixed(6))
      else if(fixed.includes(key)&&before!=null)values[key]=before
    }else{
      const value=fixed.includes(key)?before:next
      if(value!=null)values[key]=value
    }
  }
  if(!Object.keys(values).length)throw Error('No complete totals. Add details about the original meal or reanalyze it.')
  return mealContext({name,notes,nutrients:values,followUp})
}
