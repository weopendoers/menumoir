import {reportKinds} from './web/reports.mjs'
import {validCards} from './food-cards.mjs'
import {nutrients} from './web/nutrients.mjs'
import {clock} from './web/time.mjs'

const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const text=v=>typeof v==='string'
const date=v=>text(v)&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)
const optional=(v,test)=>v===undefined||test(v)
const strings=v=>Array.isArray(v)&&v.every(text)
const amount=v=>Number.isFinite(v)&&v>=0
const nutrient=k=>text(k)&&Object.hasOwn(nutrients,k)
function targets(values){
  return object(values)&&Object.entries(values).every(([k,v])=>{
    if(!nutrient(k))return false
    if(nutrients[k].kind==='range')return Array.isArray(v)&&v.length===2&&v.every(amount)&&v[0]>0&&v[0]<v[1]
    return amount(v)&&(v>0||nutrients[k].kind==='minimize')
  })
}
// A disconnected or retired model may still appear in an older journal.
const model=v=>text(v)&&v.trim().length>0
const featureModels=v=>object(v)&&Object.values(v).every(x=>object(x)&&model(x.model)&&model(x.effort))
const periods=v=>strings(v)&&new Set(v).size===v.length&&v.every(kind=>reportKinds.includes(kind))
const periodStarts=v=>object(v)&&Object.entries(v).every(([kind,start])=>reportKinds.includes(kind)&&date(start))
function schedule(v){
  if(!object(v))return false
  if(v.zone!==undefined)clock(v.zone)
  return optional(v.time,t=>text(t)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t))&&
    optional(v.autoFrom,date)&&optional(v.quarterlyFrom,date)&&optional(v.model,model)&&optional(v.effort,model)&&
    optional(v.periods,periods)&&optional(v.periodStarts,periodStarts)&&
    (!v.selectiveAI||v.autoAI===false&&v.periods?.length>0)&&
    [v.autoAI,v.selectiveAI,v.dailyFoods,v.foodProfile,v.weeklyFoods].every(flag=>optional(flag,x=>typeof x==='boolean'))
}
function analysis(v){
  return object(v)&&text(v.overview)&&strings(v.patterns)&&strings(v.nextSteps)&&
    optional(v.riskAnalysis,strings)&&optional(v.changes,strings)&&optional(v.foodProfile,text)&&
    optional(v.foodCards,validCards)&&optional(v.foodStamp,text)&&optional(v.foodRevision,text)&&
    optional(v.brief,b=>object(b)&&Object.values(b).every(strings))
}
function report(v){
  if(!object(v)||!text(v.generatedAt)||!Number.isFinite(Date.parse(v.generatedAt)))return false
  // Early exports included report headers without a period or body.
  if(v.kind===undefined)return Number.isSafeInteger(v.days)&&v.days>=0&&v.from===undefined
  return ['daily','weekly','monthly','quarterly','half-year','annual'].includes(v.kind)&&date(v.from)&&date(v.to)&&v.from<=v.to&&
    [v.first,v.last].every(t=>t==null||text(t))&&optional(v.goal,text)&&
    optional(v.sources,rows=>Array.isArray(rows)&&rows.every(row=>object(row)&&text(row.source)))&&
    optional(v.due,date)&&optional(v.targetSnapshot,targets)&&optional(v.analysis,analysis)&&
    Array.isArray(v.loggedFoods)&&v.loggedFoods.every(pair=>Array.isArray(pair)&&text(pair[0])&&amount(pair[1]))&&
    Array.isArray(v.findings)&&v.findings.every(f=>object(f)&&nutrient(f.key)&&[f.value,f.bound].every(n=>n==null||amount(n)))&&
    optional(v.coverage,c=>Array.isArray(c)&&c.every(m=>object(m)&&nutrient(m.key)&&
      [m.average,m.completeAverage,m.known,m.complete].every(n=>n==null||amount(n))))&&
    optional(v.previous,p=>object(p)&&date(p.from)&&date(p.to)&&object(p.metrics)&&Array.isArray(v.coverage)&&
      Object.entries(p.metrics).every(([k,row])=>nutrient(k)&&Array.isArray(row)&&row.every(amount)))
}
const checks={
  goal:text,goals:targets,schedule,report,
  photo:v=>object(v)&&model(v.model)&&optional(v.effort,model)&&optional(v.features,featureModels),
  draft:v=>object(v)&&text(v.text)&&optional(v.id,text)&&optional(v.entry,e=>object(e)&&text(e.id)&&text(e.version))&&
    optional(v.time,t=>date(t)||object(t)&&text(t.local)&&text(t.zone))
}
// Older v1 writers checked the kind and presence of data only. Preserve that
// exact payload in history, even if the current UI cannot safely use it.
export function knownSetting(kind,data){
  return typeof kind==='string'&&Object.hasOwn(checks,kind)&&data!=null
}
export function usableSetting({kind,data}){
  try{return knownSetting(kind,data)&&checks[kind](data)}
  catch{return false} // A historical time zone can be invalid on this device.
}
export function validateSetting(kind,data){
  if(!knownSetting(kind,data)||!checks[kind](data))throw Error('Invalid journal setting. Check the data before saving.')
}
