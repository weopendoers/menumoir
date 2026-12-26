import test from 'node:test'
import assert from 'node:assert/strict'
import {change,combine,summary} from '../src/core.mjs'
import {idOf,journal,view} from '../src/journal.mjs'
import {settingConflict} from '../src/web/setting-conflict.mjs'

const setting=(kind,data)=>data===null?null:{type:'setting',kind,data}
// One original setting, changed on two devices before they sync.
function conflict(kind,first,...versions){
  const id=kind==='report'?crypto.randomUUID():idOf(kind)
  const base=change([],id,setting(kind,first))
  const edits=versions.map(data=>change([base],id,setting(kind,data)))
  const events=combine([base],edits)
  return {events,edits,list:summary(events,'2026-02-03').conflicts[0]}
}
const differences=html=>[...html.matchAll(/class="meal-conflict-differences">(.*?)<\/div>\s*<details>/gs)]
  .map(([,rows])=>Object.fromEntries([...rows.matchAll(/<dt>(.*?)<\/dt>\s*<dd>(.*?)<\/dd>/gs)].map(([,key,value])=>[key,value])))

test('target conflicts name nutrients, units, ranges and limits and mark targets missing from a version',()=>{
  const {list}=conflict('goals',{fiber:25},{protein:80,fiber:30,solubleFiber:[5,10]},{protein:95,sodium:2000,fiber:30,transFat:0})
  const html=settingConflict(list)
  assert.match(html,/<h2>Daily targets conflict<\/h2>/)
  assert.deepEqual(differences(html),[
    {Protein:'80 g','Soluble fiber':'5–10 g',Sodium:'No target','Trans fat':'No target'},
    {Protein:'95 g','Soluble fiber':'No target',Sodium:'Limit 2,000 mg','Trans fat':'Aim near 0 g'}])
  assert.match(html,/Full details for Version 1.*?<dt>Fiber<\/dt>\s*<dd>30 g/s)
  assert.match(html,/>Keep Version 1<\/button>.*>Keep Version 2<\/button>/s)
  assert.match(html,/aria-label="Keep Version 1, Daily targets"/)
  assert.doesNotMatch(html,/[{}"]protein|solubleFiber/)
})

test('goal, schedule, AI, draft and report conflicts use the names shown in the app and escape text',()=>{
  const schedule={time:'06:00',zone:'UTC',model:'gpt-6-luna',effort:'low',periods:['daily'],autoAI:false}
  const report={kind:'weekly',from:'2026-02-02',to:'2026-02-08',generatedAt:'2026-02-09T10:00:00.000Z',loggedFoods:[],findings:[]}
  const cases=[
    ['goal','Old','<b>More fiber</b>','',[{Goal:'&#60;b&#62;More fiber&#60;/b&#62;'},{Goal:'Empty'}]],
    ['schedule',schedule,{...schedule,time:'07:30'},{...schedule,autoAI:false,selectiveAI:true,periods:['daily','weekly']},
      [{'Automatic AI':'Off','Start time':'07:30',Summaries:'Daily'},{'Automatic AI':'On','Start time':'06:00',Summaries:'Daily, Weekly'}]],
    ['photo',{model:'gpt-6-luna'},{model:'gpt-6-luna',effort:'low',guidanceMode:'quick'},
      {model:'gemini-3.8-flash',effort:'high',features:{chat:{model:'gpt-6-luna',effort:'low'}}},
      [{'Default model':'GPT 6 Luna · low thinking','Meal guidance':'Quick','Chat model':'Default'},
        {'Default model':'Gemini 3.8 Flash · high thinking','Meal guidance':'Default','Chat model':'GPT 6 Luna · low thinking'}]],
    ['draft',{text:'Soup'},{text:'Soup and bread',time:{local:'2026-02-03T10:00',zone:'UTC'}},{text:'Salad'},
      [{Draft:'Soup and bread','Meal time':'2026-02-03 10:00 · UTC'},{Draft:'Salad','Meal time':'Not set'}]],
    ['report',report,{...report,analysis:{overview:'A steady week.',patterns:[],nextSteps:[]}},{...report,to:'2026-02-07'},
      [{Period:'Weekly · 2026-02-02 – 2026-02-08',Source:'AI',Summary:'A steady week.'},
        {Period:'Weekly · 2026-02-02 – 2026-02-07',Source:'Local',Summary:'Not set'}]]
  ]
  for(const [kind,first,left,right,expected] of cases){
    const html=settingConflict(conflict(kind,first,left,right).list)
    assert.deepEqual(differences(html),expected,kind)
    if(kind==='report')assert.match(html,/aria-label="Keep Version 2, Yummary, Weekly · 2026-02-02 – 2026-02-08"/)
    assert.doesNotMatch(html,/undefined|\[object|<b>/)
  }
})

test('a schedule choice says whether automatic AI is on even when both versions agree',()=>{
  const schedule={time:'06:00',zone:'UTC',model:'gpt-6-luna',effort:'low',periods:['daily'],autoAI:false}
  const html=settingConflict(conflict('schedule',schedule,{...schedule,time:'07:30'},{...schedule,periods:['daily','weekly']}).list)
  assert.deepEqual(differences(html),[{'Start time':'07:30',Summaries:'Daily'},{'Start time':'06:00',Summaries:'Daily, Weekly'}])
  // It stands above the marked differences, not among them.
  assert.equal(html.match(/<dt>Automatic AI<\/dt>\s*<dd>Off<\/dd><\/div><\/dl><div class="meal-conflict-differences">/g).length,2)
})

test('a deleted draft and an unreadable older setting can still be compared and resolved',async()=>{
  const removed=conflict('draft',{text:'Soup'},{text:'Soup and bread'},null)
  assert.match(settingConflict(removed.list),/Soup and bread.*Keep deletion \(Version 2\)/s)
  const {events,list}=conflict('goals',{fiber:25},{fiber:30},{fiber:35})
  list[1]={...list[1],value:setting('goals',{unknown:4})}
  assert.match(settingConflict(list),/can’t read these details/)
  let saved=events
  const store=journal({history:()=>saved,model:()=>null,save:async changes=>{saved=combine(saved,changes)}})
  await store.resolveConflict(list,list[0])
  assert.deepEqual(view(saved).values.goals,{fiber:30})
})

test('saving targets or a schedule with two versions waiting is refused with the next step',async()=>{
  const {events}=conflict('goals',{fiber:25},{fiber:30},{fiber:35})
  const store=journal({history:()=>events,save(){assert.fail('Nothing may be saved')},status:()=>({}),model:()=>({model:'gpt-6-luna',effort:'low'})})
  assert.deepEqual((await store.api('state?view=goal')).undecided,['goals'])
  await assert.rejects(store.api('goals',{changes:{protein:82},expected:{protein:null}}),
    error=>error.status===409&&/Choose which one to keep/.test(error.message))
})
