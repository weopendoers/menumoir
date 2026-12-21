import {nutrients} from './web/nutrients.mjs'
import {today,addDays,total} from './web/ui.mjs'
import {maxHistory} from './chat-stream.mjs'

export const periods={none:'No meals',today:'Today',yesterday:'Yesterday',week:'Last 7 days',month:'Last 30 days',custom:'Custom dates',selected:'Selected meals'}
export function defaults(){
  return {prior:5,goal:true,targets:true,period:'today',detail:true,from:today(),to:today(),ids:[]}
}
const known=values=>Object.entries(values).filter(([k,v])=>Object.hasOwn(nutrients,k)&&v!=null)
const quantities=values=>Object.fromEntries(known(values).map(([k,v])=>[k,{value:v,unit:nutrients[k].unit}]))
export function sharedJournal({values,entries},choice,day=today()){
  const data={},labels=[]
  if(choice.goal&&values.goal){data.goal=values.goal;labels.push('Goal')}
  if(choice.targets&&known(values.goals||{}).length){
    data.dailyTargets=quantities(values.goals)
    for(const [k,v] of Object.entries(data.dailyTargets))v.kind=nutrients[k].kind||'target'
    labels.push('Daily targets')
  }
  const period=choice.period
  if(period!=='none'){
    const [from,to]=period==='custom'?[choice.from,choice.to]:period==='yesterday'?[addDays(day,-1),addDays(day,-1)]:
      [addDays(day,period==='month'?-29:period==='week'?-6:0),day]
    if(!from||!to||from>to)throw Error('Choose a valid date range.')
    const selected=new Set(choice.ids)
    const rows=entries.filter(e=>period==='selected'?selected.has(e.id):e.local.slice(0,10)>=from&&e.local.slice(0,10)<=to)
    if(period==='selected'&&!rows.length)throw Error('Choose at least one meal.')
    const log={count:rows.length}
    if(period!=='selected')Object.assign(log,{from,to})
    if(choice.detail){
      log.meals=rows.map(({local,name,notes,nutrients,needsEstimate})=>({local,name,notes,nutrients:quantities(nutrients),needsEstimate}))
    }else{
      const days=new Map()
      for(const e of rows){
        const date=e.local.slice(0,10)
        if(!days.has(date))days.set(date,[])
        days.get(date).push(e)
      }
      log.recordedDays=days.size
      log.averageDailyRecorded={}
      for(const [k,{unit}] of Object.entries(nutrients)){
        const totals=Array.from(days.values(),list=>total(list,k)).filter(v=>v!=null)
        if(totals.length)log.averageDailyRecorded[k]={value:+(total(rows,k)/totals.length).toFixed(2),unit,daysWithData:totals.length}
      }
    }
    data.foodLog=log
    labels.push(periods[period]+' · '+rows.length+(rows.length===1?' meal':' meals')+(choice.detail?'':' summarized'))
  }
  return {context:labels.length?JSON.stringify(data):'',labels}
}

// Send only recent complete pairs from this conversation. Older photos and
// journal attachments never become part of the text transcript.
export const priorTurns=choice=>choice.previous===false?0:choice.prior??5
export function recentMessages(turns,prior=5){
  if(!Number.isInteger(prior)||prior<0||prior>40)throw Error('Choose 0 to 40 prior turns.')
  const messages=[]
  let size=0
  for(let i=turns.length-1;i>=0;i--){
    const {text,photos,answer,stopped}=turns[i]
    if(stopped||!answer)continue
    const content=text+(photos?' [Earlier photos unavailable]':'')
    size+=content.length+answer.length
    if(size>maxHistory||messages.length>=prior*2)break
    messages.unshift({role:'user',content},{role:'assistant',content:answer})
  }
  return messages
}
