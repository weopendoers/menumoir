import {change} from './core.mjs'
import {fingerprint} from './yummary-transfer.mjs'
import {joinTargets,splitTargets,targetRanges} from './target-ranges.mjs'

const uuid=hex=>[hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-')

// Index the comparison period too. Keep the existing stamp format for old clients.
export function sourceIndex(entries){
  const byDay=new Map()
  for(const row of entries){
    const day=row.local.slice(0,10)
    if(!byDay.has(day))byDay.set(day,[])
    byDay.get(day).push(row.version)
  }
  const days=[...byDay.keys()].sort()
  return report=>{
    const from=report.previous?.from??report.from
    let low=0,high=days.length
    while(low<high){
      const middle=Math.floor((low+high)/2)
      if(days[middle]<from)low=middle+1
      else high=middle
    }
    const versions=[]
    for(let i=low;i<days.length&&days[i]<=report.to;i++){
      for(const version of byDay.get(days[i]))versions.push(version)
    }
    return versions.sort().join(',')
  }
}

// A deleted or moved meal no longer appears in the active stamp for its old
// date. Include those edits in local snapshot identity and publication time.
export function removalIndex(events){
  const mealDates=new Map(),removals=new Map()
  for(const {rev,value,parents} of events){
    const local=value?.local?.slice(0,10)
    if(local)mealDates.set(rev,local)
    for(const parent of parents){
      const day=mealDates.get(parent)
      // Concurrent departures of the same revision have one effect on its
      // original date. Pick the same source regardless of delivery order.
      if(day&&day!==local&&(!removals.has(parent)||rev<removals.get(parent).version)){
        removals.set(parent,{local:day,version:rev})
      }
    }
  }
  return sourceIndex(removals.values())
}

// Two offline writers must agree on the whole immutable revision, including
// its timestamp. A rules-based snapshot is dated by its latest input edit.
// AI versions and imported history retain their actual publication times.
export async function reportEvents(history,reports){
  const edits=new Map(history.map(e=>[e.rev,e.edited]))
  const goals=history.filter(e=>e.value?.kind==='goal').sort((a,b)=>a.rev.localeCompare(b.rev))
  const settings=history.filter(e=>e.value?.kind==='goals').sort((a,b)=>a.rev.localeCompare(b.rev))
  const savedRanges=targetRanges(history)
  const result=[]
  for(const current of reports){
    const {amounts,ranges}=splitTargets(current.targetSnapshot??{})
    // Older clients reject a report whose snapshot holds a new range.
    const report=Object.keys(ranges).length?{...current,targetSnapshot:amounts,targetRanges:ranges}:current
    const {goal,...rest}=report
    const source=goal&&goals.findLast(e=>e.value.data===goal)
    const data=source?{...rest,goalRevision:source.rev}:report
    if(report.analysis){
      result.push(change([],crypto.randomUUID(),{type:'setting',kind:'report',data}))
      continue
    }
    const inputs=new Set([data.stamp,data.removedStamp].filter(Boolean).flatMap(value=>value.split(',')))
    if(source)inputs.add(source.rev)
    const targets=settings.findLast(e=>
      JSON.stringify(joinTargets(e.value.data,savedRanges.get(e.rev)))===JSON.stringify(current.targetSnapshot))
    if(targets)inputs.add(targets.rev)
    const edited=[...inputs].map(rev=>edits.get(rev)).sort().at(-1)??data.due+'T00:00:00.000Z'
    const local={...data,generatedAt:edited,sourceRevision:inputs.size,localRules:1}
    const hash=await fingerprint(['Menumoir local report',local])
    result.push({id:uuid(hash.slice(0,32)),rev:uuid(hash.slice(32)),parents:[],edited,
      value:{type:'setting',kind:'report',data:local}})
  }
  return result
}
