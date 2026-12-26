import {change,heads} from './core.mjs'
import {normalizeUsage} from './token-usage.mjs'

// Standard API prices, USD per million tokens. See docs/ai-usage.md.
const prices={
  'gpt-6.2-sol':[2,10,.1,2.5],
  'gpt-6.1-terra':[1,5,.05,1.25],
  'gpt-6-luna':[.1,.5,.01,.125],
  'gpt-6.3-astra':[8,40,.4,10],
  'gpt-6.2-astra':[8,40,.4,10],
  'gemini-3.5-flash-lite':[.30,2.50,.03,.30],
  'gemini-3.8-flash':[1.50,7.50,.15,1.50]
}
export function priceAt(model,at,tokens){
  if(!Object.hasOwn(prices,model))return
  const [input,output,cached,write]=model==='gemini-3.8-flash'&&at<'2027-01-01'?
    [.75,3.75,.075,.75]:prices[model]
  const long=model.startsWith('gpt-')&&tokens>272000
  const factor=long?2:1
  return {input:input*factor,output:output*(long?1.5:1),cached:cached*factor,write:write*factor}
}
export function estimateCost({input,output,cached=0,write=0,rates}){
  if(!rates||input==null||output==null)return
  return ((input-cached-write)*rates.input+cached*rates.cached+write*rates.write+output*rates.output)/1e6
}

// A rough amount before sending: the most that recent requests of this kind
// cost, or the ceiling set by the text, photos and reply limit.
// Photos are at most 1600 pixels wide and high. OpenAI counts up to 50 x 50
// patches at 1.2 tokens, Gemini 1120 tokens. See docs/ai-usage.md.
const photoTokens=model=>model.startsWith('gemini-')?1120:3000
export function roughCost(records,{model,effort,feature,phase},{bytes,limit,photos},at=new Date().toISOString()){
  const recent=records.filter(r=>r.model===model&&r.effort===effort&&r.feature===feature&&r.phase===phase&&
    !r.vip&&r.status==='complete'&&r.cost!=null).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,5)
  if(recent.length)return {count:recent.length,
    cost:Math.max(...recent.map(r=>estimateCost({...r,rates:priceAt(model,at,r.input)})))}
  // Text never has more tokens than bytes. Cache writes are the dearest input.
  const input=bytes+photos*photoTokens(model),rates=priceAt(model,at,input)
  if(!rates||!limit)return
  return {count:0,cost:(input*Math.max(rates.input,rates.write)+limit*rates.output)/1e6}
}

export class BudgetError extends Error {}

// As with Overview, old v1 clients retain historical settings but see no
// active schedule. Always save the pair together under a non-schedule ID.
const budgetId='00000000-0000-5000-8000-000000000007'
const prefix='a1c05701-'
function revisions(events,id,data){
  const meta=change(events.filter(e=>e.id===id),id,{type:'setting',kind:'schedule',data})
  return [meta,change([meta],id,null)]
}
function budgetFields(value){
  const {limit,alerts,action}=value||{}
  if(Number.isFinite(limit)&&limit>=0&&Array.isArray(alerts)&&alerts.every(n=>[50,80,100].includes(n))&&
    ['notify','automatic','all'].includes(action))return {limit,alerts:[...new Set(alerts)].sort((a,b)=>a-b),action}
}
export function readBudget(events){
  const history=events.filter(e=>e.id===budgetId)
  const values=new Map(history.map(e=>[e.rev,e.value]))
  const current=heads(history)
  const choices=current.map(e=>e.value===null&&e.parents.length===1&&budgetFields(values.get(e.parents[0])?.data?.budgetV1))
  const conflict=choices.some(v=>!v||JSON.stringify(v)!==JSON.stringify(choices[0]))
  const fallback={limit:0,alerts:[50,80,100],action:'notify'}
  return {...(!conflict&&choices[0]||fallback),conflict,version:current.map(e=>e.rev).sort().join(',')}
}
export function budgetChanges(events,next,previous){
  if(previous.version!==readBudget(events).version)throw Error('Budget changed. Reopen Usage & cost to review it.')
  const budgetV1=budgetFields(next)
  if(!budgetV1)throw Error('Review the budget and alert options.')
  return revisions(events,budgetId,{budgetV1})
}

function fields(id,data){
  if(!data)return
  const {at,day,feature,provider,model,effort,automatic,vip,status}=data
  if(typeof at!=='string'||!Number.isFinite(Date.parse(at))||new Date(at).toISOString()!==at||
    typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||!new Date(day).toISOString().startsWith(day)||
    !['food','followUp','targets','chat','test','daily','weekly','monthly','quarterly','annual'].includes(feature)||
    !['openai','gemini'].includes(provider)||typeof model!=='string'||!/^[a-z0-9.-]{1,80}$/.test(model)||
    !['low','medium','high'].includes(effort)||typeof automatic!=='boolean'||typeof vip!=='boolean'||
    !['pending','complete','failed','stopped'].includes(status))return
  const row={id,at,day,feature,provider,model,effort,automatic,vip,status,...normalizeUsage(data)}
  if(['reformat','retry'].includes(data.phase))row.phase=data.phase
  const {input,output,cached,write}=data.rates||{}
  if([input,output,cached,write].every(n=>Number.isFinite(n)&&n>=0&&n<1e6)){
    row.rates={input,output,cached,write}
    const cost=estimateCost(row)
    if(cost!=null)row.cost=cost
  }
  return row
}
export function usageRecords(events){
  const rows=new Map()
  for(const {id,value} of events){
    if(!id.startsWith(prefix)||value?.kind!=='schedule')continue
    const row=fields(id,value.data.usageV1)
    if(row&&(!rows.has(id)||rows.get(id).status==='pending'))rows.set(id,row)
  }
  return [...rows.values()]
}
export function monthlySpend(rows,budget,month){
  const known=rows.filter(r=>!r.vip&&r.day.startsWith(month)&&r.cost!=null)
  // Compare in billionths of a dollar to avoid rounding across a threshold.
  const units=1e9
  const spent=known.reduce((sum,r)=>sum+Math.round(r.cost*units),0)
  const cost=spent/units
  const crossed=n=>budget.limit>0&&spent>=Math.round(budget.limit*units*n/100)
  return {cost,reached:crossed(100),alert:budget.alerts.filter(crossed).at(-1)}
}
export function checkBudget({vip,automatic},budget,spend){
  if(vip)return
  if(budget.conflict)throw new BudgetError('Review conflicting budgets in Settings → AI → Usage & cost before personal requests.')
  if(spend.reached&&(budget.action==='all'||automatic&&budget.action==='automatic'))
    throw new BudgetError('Monthly AI budget reached. Review Settings → AI → Usage & cost.')
}

// One ID per generation, including retrievals and duplicate terminal events.
// Keep the network wait outside the journal queue. An interrupted tab leaves
// an unpriced pending record, never an instruction to resubmit.
export function usageMeter({history,save,serial,session,day,warn}){
  let source,records,budget
  function state(){
    const events=history()
    if(source!==events){
      source=events
      records=usageRecords(events)
      budget=readBudget(events)
    }
    const month=day().slice(0,7)
    return {records,budget,month,...monthlySpend(records,budget,month)}
  }
  function check(request){
    const current=state()
    checkBudget(request,current.budget,current)
  }
  async function track(request,send,{queued=false,signal,validate,onUnrecorded}={}){
    const start=session(),id=prefix+crypto.randomUUID().slice(prefix.length)
    const write=queued?fn=>fn():serial
    const guard=()=>{
      if(start!==session())throw Error('Journal changed. Review usage before retrying.')
    }
    let pending
    await write(async()=>{
      guard()
      signal?.throwIfAborted()
      validate?.()
      check(request)
      pending=fields(id,{...request,at:new Date().toISOString(),day:day(),status:'pending'})
      if(!pending)throw Error('Check the model and AI feature settings.')
      await save(revisions(history(),id,{usageV1:pending}))
    })
    let tokens,status='failed'
    try{
      guard()
      signal?.throwIfAborted()
      validate?.()
      check(request)
      const result=await send(value=>{tokens=normalizeUsage(value)??tokens})
      status='complete'
      return result
    }catch(error){
      if(signal?.aborted||error?.name==='AbortError')status='stopped'
      throw error
    }finally{
      // A storage failure after dispatch must never turn a successful
      // request into an apparent provider failure or trigger another charge.
      if(start===session())try{
        await write(async()=>{
          guard()
          const rates=priceAt(pending.model,pending.at,tokens?.input)
          const usageV1=fields(id,{...pending,status,...tokens,rates})
          await save(revisions(history(),id,{usageV1}))
        })
      }catch{
        onUnrecorded?.()
        if(start===session())warn('Could not save final AI usage. Check your provider before retrying.')
      }
    }
  }
  return {state,check,track,reset(){source=records=budget=undefined}}
}
