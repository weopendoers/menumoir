import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {change,combine} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'
import {pendingNote} from '../src/web/nutrient-progress.mjs'
import {mealZone} from '../src/web/ui.mjs'

const app=readFileSync(new URL('../src/web/app.mjs',import.meta.url),'utf8')
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end))
const day='2026-02-03',other='2026-02-04'
const meal=(name,date=day)=>({name,notes:'',local:date+'T12:00',zone:'UTC',offset:'+00:00',source:'manual',amounts:{kcal:200}})
const soup=change([],crypto.randomUUID(),meal('Soup')),edit=value=>change([soup],soup.id,value)
const show=async(events,date=day)=>{
  const store=journal({history:()=>events,model:()=>'',status:()=>({}),save:async()=>{},deferReports:()=>true})
  const ctx={state:await store.api('state?day='+date+'&view=daily'),day:date,today:()=>date,monthDay:String,dayName:String,ib:()=>'',btn:()=>'',icon:()=>'',
    esc:String,zone:()=>'UTC',pendingNote,mealZone,highlights:()=>'',moreNutrients:()=>'',mealRows:rows=>rows.map(row=>row.name).join(),
    empty:title=>title,aiOffer:null,logRange:()=>['',''],fromDate:'',logEntries:[],logBefore:null,longDay:String,
    groupByDay:()=>({}),foodLogDay:()=>''}
  runInNewContext(section('function waitingNote(','// Search the same days')+section('function historyRows(','async function loadLog(')+
    ';this.daily=daily();this.log=historyRows(false);this.filtered=historyRows(true)',ctx)
  return ctx
}

test('a meal waiting for a choice is not reported as an empty day',async()=>{
  const events=combine([soup],[edit(meal('Tomato soup')),edit(meal('Pea soup'))])
  let view=await show(events)
  for(const html of [view.daily,view.log]){
    assert.match(html,/1 meal has more than one version\. Choose which to keep at the top of the page/)
    assert.doesNotMatch(html,/No meals logged yet|No entries yet/)
  }
  assert.match(view.filtered,/No matching entries/)

  // Other days stay as they are, and a logged meal still shows beside the note.
  view=await show(events,other)
  assert.match(view.daily,/No meals logged yet/)
  view=await show([...events,change([],crypto.randomUUID(),meal('Rice'))])
  assert.match(view.daily,/1 meal has more than one version[^]*Rice/)
})

test('a meal moved to another day on one device waits on both days',async()=>{
  const events=combine([soup],[edit(meal('Soup')),edit(meal('Soup',other))])
  for(const date of [day,other])assert.match((await show(events,date)).daily,/1 meal has/)
  const view=await show([soup])
  assert.match(view.daily,/Soup/)
  assert.doesNotMatch(view.daily+view.log,/more than one version/)
  assert.match(view.log,/No entries yet/)
})
