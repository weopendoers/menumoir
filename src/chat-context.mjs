import {nutrients} from './web/nutrients.mjs'
import {today,addDays,total,completeNutrient,groupByDay} from './web/ui.mjs'
import {dayCount} from './web/report-context.mjs'
import {maxHistory} from './chat-limits.mjs'

export const periods={none:'No meals',today:'Today',yesterday:'Yesterday',week:'Previous 7 days',month:'Previous 30 days',custom:'Custom dates',selected:'Selected meals'}
export function defaults(){
  return {...noContext(),prior:5,goal:true,targets:true}
}
export function noContext(){
  return {prior:0,goal:false,targets:false,period:'none',detail:true,from:today(),to:today(),ids:[]}
}
export const includesToday=choice=>choice.includeToday??(choice.period==='custom')
const known=values=>Object.entries(values).filter(([k,v])=>Object.hasOwn(nutrients,k)&&v!=null)
const quantities=values=>Object.fromEntries(known(values).map(([k,v])=>[k,{value:v,unit:nutrients[k].unit}]))
function logData(rows,detail,soFar=false){
  const log={count:rows.length}
  if(detail){
    log.meals=rows.map(({local,name,notes,nutrients,needsEstimate})=>({local,name,notes,nutrients:quantities(nutrients),needsEstimate}))
  }else if(soFar){
    log.totals={}
    for(const [k,{unit}] of Object.entries(nutrients)){
      const value=total(rows,k)
      if(value!=null)log.totals[k]={value:+value.toFixed(2),unit,...(!completeNutrient(rows,k)?{partial:true}:{})}
    }
  }else{
    const days=Object.values(groupByDay(rows))
    log.recordedDays=days.length
    log.averageDailyRecorded={}
    for(const [k,{unit}] of Object.entries(nutrients)){
      const recorded=days.filter(list=>total(list,k)!=null)
      const daysWithData=recorded.length
      const partialDays=recorded.filter(list=>!completeNutrient(list,k)).length
      if(daysWithData)log.averageDailyRecorded[k]={value:+(total(rows,k)/daysWithData).toFixed(2),unit,daysWithData,...(partialDays?{partialDays}:{})}
    }
  }
  return log
}

export function sharedJournal({values,entries},choice,day=today()){
  const data={},labels=[]
  if(choice.goal&&values.goal){data.goal=values.goal;labels.push('Goal')}
  if(choice.targets&&known(values.goals||{}).length){
    data.dailyTargets=quantities(values.goals)
    for(const [k,v] of Object.entries(data.dailyTargets))v.kind=Array.isArray(v.value)?'range':nutrients[k].kind||'target'
    labels.push('Daily targets')
  }
  const {period,detail}=choice
  let separateToday=false,coverage
  if(period==='selected'){
    const selected=new Set(choice.ids)
    const rows=entries.filter(e=>selected.has(e.id))
    if(!rows.length)throw Error('Choose at least one meal.')
    data.foodLog=logData(rows,detail)
  }else if(period!=='none'){
    const yesterday=addDays(day,-1)
    const previous=period==='week'?7:period==='month'?30:0
    const [from,to]=previous?[addDays(day,-previous),yesterday]:period==='custom'?[choice.from,choice.to]:
      period==='yesterday'?[yesterday,yesterday]:[day,day]
    if(!from||!to||from>to)throw Error('Choose a valid date range.')
    separateToday=previous>0||(period==='custom'&&from<=day&&day<=to)
    const range=(start,end)=>entries.filter(e=>e.local.slice(0,10)>=start&&e.local.slice(0,10)<=end)
    const end=separateToday?yesterday:to
    if(from<=end){
      const rows=range(from,end),log=logData(rows,detail)
      const calendarDays=dayCount(from,end)
      const recordedDays=log.recordedDays??Object.keys(groupByDay(rows)).length
      data.foodLog={from,to:end,calendarDays,recordedDays,...log}
      if(from<end||separateToday)coverage={from,to:end,calendarDays,recordedDays}
    }
    if(separateToday&&includesToday(choice)){
      data.todaySoFar={date:day,...logData(range(day,day),detail,true)}
    }
    // A custom range can extend past today. Keep future entries out of the historical baseline.
    if(separateToday&&to>day){
      const start=addDays(day,1),rows=range(start,to)
      if(rows.length)data.futureLog={from:start,to,...logData(rows,detail)}
    }
  }
  if(data.foodLog||data.todaySoFar||data.futureLog){
    const count=(data.foodLog?.count||0)+(data.todaySoFar?.count||0)+(data.futureLog?.count||0)
    labels.push(periods[period]+(data.todaySoFar?' + today':'')+' · '+count+(count===1?' meal':' meals')+(detail?'':' summarized'))
  }
  return {context:labels.length?JSON.stringify(data):'',labels,separateToday,coverage}
}

// Say what the next message shares, in the words used beside the composer.
export function sharingSummary(journal,choice,earlier,day=today()){
  let labels
  try{({labels}=sharedJournal(journal,choice,day))}
  catch{return {sent:'',meals:'Check Context'}}
  const parts=['your message']
  if(labels.includes('Goal'))parts.push('goal')
  if(labels.includes('Daily targets'))parts.push('targets')
  if(earlier)parts.push('earlier messages')
  const last=parts.pop()
  return {sent:parts.length?parts.join(', ')+' and '+last:last,meals:choice.period==='none'?'Not shared':labels.at(-1)}
}
export const mealsOn=({entries},day=today())=>entries.filter(e=>e.local.slice(0,10)===day).length

// Send only recent complete pairs from this conversation. Older photos and
// journal attachments never become part of the text transcript.
export const priorTurns=choice=>choice.previous===false?0:choice.prior??5
export function sameSharing(a,b){
  if(!!a.goal!==!!b.goal||!!a.targets!==!!b.targets||a.period!==b.period||priorTurns(a)!==priorTurns(b))return false
  if(a.period==='none')return true
  if(a.detail!==b.detail)return false
  if(a.period==='selected'){
    const ids=new Set(a.ids),other=new Set(b.ids)
    return ids.size===other.size&&[...ids].every(id=>other.has(id))
  }
  if(a.period==='custom'&&(a.from!==b.from||a.to!==b.to))return false
  return !['custom','week','month'].includes(a.period)||includesToday(a)===includesToday(b)
}
export function recentMessages(turns,prior=5,selected=[]){
  if(!Number.isInteger(prior)||prior<0||prior>40)throw Error('Choose 0 to 40 earlier questions.')
  const messages=[]
  let size=0
  for(let i=turns.length-1;i>=0;i--){
    const {text,photos,answer,stopped}=turns[i]
    if(stopped||!answer)continue
    const content=text+(photos?' [Earlier photos unavailable]':'')
    size+=content.length+answer.length
    if(size>maxHistory||messages.length>=prior*2)break
    selected.unshift(turns[i])
    messages.unshift({role:'user',content},{role:'assistant',content:answer})
  }
  return messages
}

// Use exactly the complete turns within the chosen context and text budget.
// Newly attached photos take priority, then the newest whole photo groups.
export async function priorWithPhotos(turns,prior,remaining,load){
  const selected=[]
  const history=recentMessages(turns,prior,selected)
  for(let i=selected.length-1;i>=0&&remaining;i--){
    const {photos,id,text}=selected[i]
    if(!photos||photos>remaining)continue
    const images=await load(id)
    if(images.length!==photos)continue
    history[i*2]={role:'user',content:text||'[Photos]',images}
    remaining-=images.length
  }
  return history
}
