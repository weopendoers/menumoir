import {addDays} from './ui.mjs'
import {nutrients} from './nutrients.mjs'
import {reviewDay} from './daily-review.mjs'

const shiftMonth=(date,n)=>{
  const d=new Date(date.slice(0,7)+'-01')
  d.setUTCMonth(d.getUTCMonth()+n)
  return d.toISOString().slice(0,10)
}
export const dayCount=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/86400000)+1
export function previousPeriod(kind,from){
  const to=addDays(from,-1)
  const start=kind==='daily'?to:kind==='weekly'?addDays(from,-7):
    shiftMonth(from,-({monthly:1,'half-year':6,annual:12}[kind]))
  return {from:start,to,calendarDays:dayCount(start,to)}
}

export function segments({kind,from,to}){
  if(kind==='daily')return []
  const child=kind==='weekly'?'daily':kind==='monthly'?'weekly':'monthly'
  const result=[]
  for(let start=from;start<=to;){
    const end=child==='daily'?start:child==='weekly'?addDays(start,(7-new Date(start).getUTCDay())%7):
      addDays(shiftMonth(start,1),-1)
    const last=end>to?to:end
    result.push({kind:child,from:start,to:last,clipped:child==='weekly'&&dayCount(start,last)!==7})
    start=addDays(last,1)
  }
  return result
}

// Average daily totals from source meals, never averages of reports.
// A partial day's observed total remains available but cannot drive a delta.
export function measures(days,keys=Object.keys(nutrients)){
  return keys.flatMap(key=>{
    const known=days.filter(day=>Object.hasOwn(day.values,key))
    if(!known.length)return []
    const mean=rows=>Number((rows.reduce((sum,d)=>sum+d.values[key],0)/rows.length).toFixed(2))
    const complete=known.filter(day=>!day.pendingMeals&&day.complete.includes(key))
    const average=mean(known)
    return [{key,average,known:known.length,complete:complete.length,
      ...(complete.length&&complete.length!==known.length?{completeAverage:mean(complete)}:{})}]
  })
}
export function baseline(period,days){
  // Compact tuples keep encrypted history small. Field order is decoded below.
  const metrics=Object.fromEntries(measures(days).map(({key,average,known,complete,completeAverage})=>
    [key,completeAverage==null?[average,known,complete]:[average,known,complete,completeAverage]]))
  return {...period,meals:days.reduce((n,d)=>n+d.count,0),loggedDays:days.length,metrics}
}
export function comparisons({coverage,previous}){
  if(!previous)return []
  const current=new Map(coverage.map(m=>[m.key,m]))
  return [...new Set([...current.keys(),...Object.keys(previous.metrics)])].filter(k=>Object.hasOwn(nutrients,k)).map(key=>{
    const row=current.get(key)
    const [average=null,known=0,complete=0,priorMean=average]=previous.metrics[key]||[]
    const before=complete?priorMean:null
    const now=row?.complete?row.completeAverage??row.average:null
    const delta=before==null||now==null?null:Number((now-before).toFixed(2))
    return {nutrient:nutrients[key].name,unit:nutrients[key].unit,
      previousAverage:average,previousKnownDays:known,previousCompleteDays:complete,
      previousCompleteAverage:before,currentCompleteDays:row?.complete||0,currentCompleteAverage:now,delta}
  })
}

// Aggregate food mentions and timestamps cannot identify meal types.
// Apply this to older briefs too so unsupported claims do not propagate.
export const withoutMealType=text=>!/\b(?:snack(?:s|ed|ing)?|breakfasts?|brunch(?:es)?|lunch(?:es)?|dinners?|suppers?|desserts?)\b/i.test(text)
export function hasMealLabels(analysis){
  const {overview,patterns,nextSteps,changes,riskAnalysis,brief}=analysis
  return [overview,patterns,nextSteps,changes,riskAnalysis,...Object.values(brief??{})].flat().some(text=>!withoutMealType(text))
}
const fields=['highlights','concerns','patterns','actions']
export function compact(analysis){
  const brief=analysis.brief??{highlights:[analysis.overview],concerns:analysis.riskAnalysis||[],
    patterns:analysis.patterns||[],actions:analysis.nextSteps||[]}
  return Object.fromEntries(fields.map(k=>{
    const values=brief[k]
    if(!Array.isArray(values)||values.some(v=>typeof v!=='string'||!v.trim()))throw Error('Invalid short summary.')
    return [k,values.filter(withoutMealType).slice(0,2).map(v=>v.trim().slice(0,180))]
  }))
}
function localFacts(rows,goals){
  const grouped=new Map()
  for(const row of rows){
    const day=row.local.slice(0,10)
    if(!grouped.has(day))grouped.set(day,[])
    grouped.get(day).push(row)
  }
  const habits=new Map(),flags=new Map()
  for(const meals of grouped.values()){
    const day=reviewDay(meals,goals)
    for(const h of day.habits)habits.set(h,(habits.get(h)||0)+1)
    for(const flag of day.flags){
      if(flag.direction==='low'&&meals.some(m=>m.needsEstimate))continue
      const label=nutrients[flag.key].name+' '+flag.comparison
      flags.set(label,(flags.get(label)||0)+1)
    }
  }
  const top=m=>[...m].sort((a,b)=>b[1]-a[1]).slice(0,3)
  return {foodMentionsByDay:top(habits),flaggedDays:top(flags)}
}
export async function childSummaries(report,entries,reports,stale){
  const parts=[]
  for(const period of segments(report)){
    const {kind,from,to,clipped}=period
    const rows=entries.filter(e=>e.local.slice(0,10)>=from&&e.local.slice(0,10)<=to)
    const base={kind,from,to,loggedDays:new Set(rows.map(e=>e.local.slice(0,10))).size}
    if(!rows.length){parts.push({...base,source:'unlogged'});continue}
    // A full weekly summary must never leak a neighbouring month's meals.
    const saved=!clipped&&reports.find(r=>r.kind===kind&&r.from===from&&r.to===to&&r.analysis)
    if(saved&&!await stale(saved)){
      parts.push({...base,source:saved.analysis.brief?'AI':'legacy',brief:compact(saved.analysis)})
    }else{
      parts.push({...base,source:clipped?'partial week':'local',facts:localFacts(rows,report.targetSnapshot)})
    }
  }
  return parts
}
