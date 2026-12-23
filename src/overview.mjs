import {change,heads} from './core.mjs'
import {nutrients} from './web/nutrients.mjs'

// v1 rejects unknown setting kinds. Reserve a separate, non-meal ID and
// commit metadata + an inactive head in ONE save. Old readers preserve the
// history but never see a live schedule. Never use the real schedule ID.
const id='00000000-0000-5000-8000-000000000006'
export const defaultLayout={primary:'kcal',secondary:['protein','carbs','fat'],
  additional:['fiber','sodium','potassium','calcium','iron','vitaminC']}

function valid(layout){
  if(!Array.isArray(layout?.secondary)||layout.secondary.length!==3||!Array.isArray(layout.additional))return false
  const keys=[layout.primary,...layout.secondary,...layout.additional]
  return keys.length<=Object.keys(nutrients).length&&keys.every(k=>typeof k==='string'&&Object.hasOwn(nutrients,k))&&
    new Set(keys).size===keys.length
}
const copy=({primary,secondary,additional})=>({primary,secondary:[...secondary],additional:[...additional]})

export function overviewState(events){
  const history=events.filter(e=>e.id===id)
  const records=new Map(history.map(e=>[e.rev,e]))
  // choices() coalesces concurrent inactive heads. Keep each here so distinct
  // offline edits can be resolved without blocking meals or scheduled reports.
  const current=heads(history).sort((a,b)=>a.rev.localeCompare(b.rev))
  const layouts=new Map()
  let incompatible=false
  // Early clients could resolve two concurrent inactive heads with another
  // inactive revision. Walk through those links to recover both choices.
  const pending=new Set(current)
  for(const head of pending){
    const parents=head.parents.map(rev=>records.get(rev))
    if(head.value===null&&parents.length&&parents.every(e=>e?.value===null)){
      for(const e of parents)pending.add(e)
      continue
    }
    const parent=parents[0]?.value
    const data=parent?.data?.overview
    if(head.value!==null||head.parents.length!==1||parent?.kind!=='schedule'||data?.version!==1||!valid(data)){
      incompatible=true
      continue
    }
    const layout=copy(data)
    layouts.set(JSON.stringify(layout),layout)
  }
  const options=[...layouts.values()]
  return {revisions:current.map(e=>e.rev),layout:options.length===1?options[0]:copy(defaultLayout),
    conflicts:options.length>1?options:[],incompatible}
}

export function overviewChanges(events,layout){
  if(!valid(layout))throw Error('Choose a different nutrient for each position.')
  const data={overview:{version:1,...copy(layout)}}
  const metadata=change(events.filter(e=>e.id===id),id,{type:'setting',kind:'schedule',data})
  return [metadata,change([metadata],id,null)]
}
