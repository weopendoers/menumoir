import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {change,combine,derive,seal,summary,unseal} from '../src/core.mjs'
import {journal} from '../src/journal.mjs'
import {editTime,mealConflict} from '../src/web/meal-conflict.mjs'

const day='2026-12-19'
const time='2026-12-20T01:02:03.456Z'
const meal={name:'Test oats',notes:'A shared recipe',local:day+'T10:00',zone:'America/Los_Angeles',
  offset:'-08:00',source:'text',amounts:{kcal:185,fiber:4}}
const turn={text:'I added a pinch of cinnamon',photos:0,change:'Added cinnamon'}
const base=change([],crypto.randomUUID(),meal)
const version=value=>({...change([base],base.id,value),edited:time})
const conflict=events=>summary(events,day).conflicts[0]
const compare=(...versions)=>mealConflict(conflict([base,...versions]))
const differences=html=>[...html.matchAll(/class="meal-conflict-differences">(.*?)<\/div>\s*<details>/gs)]
  .map(match=>match[1])

test('equal-time meal versions reveal changes to follow-up text alone',()=>{
  const followUp={original:'Oats with water',turns:[turn]}
  const left=version({...meal,followUp})
  const right=version({...meal,followUp:{...followUp,turns:[{...turn,text:'Only half a pinch'}]}})
  const html=compare(left,right)
  const [first,second]=differences(html)
  assert.match(first,/<dt>Follow-up 1 text<\/dt>\s*<dd>I added a pinch of cinnamon<\/dd>/)
  assert.match(second,/<dt>Follow-up 1 text<\/dt>\s*<dd>Only half a pinch<\/dd>/)
  for(const shown of [first,second])assert.doesNotMatch(shown,/185 kcal|A shared recipe|Added cinnamon|Oats with water|0 photos/)
  assert.equal(html.split(`<time datetime="${time}">${editTime(time)}</time>`).length,3)
  assert.match(html,/<button type="button"[^>]*>Keep Version 1<\/button>/)
  assert.match(html,/<button type="button"[^>]*>Keep Version 2<\/button>/)
  const full=[...html.matchAll(/<details><summary[^>]*>Full details for Version (\d) .*?<\/summary>(.*?)<\/details>/gs)]
  assert.deepEqual(full.map(match=>match[1]),['1','2'])
  for(const [, ,details] of full)assert.match(details,/A shared recipe.*185 kcal.*Oats with water/s)
  for(const id of [base.id,base.rev,left.rev,right.rev])assert(!html.includes(id))
})

test('a version is marked as from this device only when it was saved here, and buttons name their meal',()=>{
  const left=version(meal),right=version({...meal,amounts:{kcal:95}}),list=conflict([base,left,right])
  const cards=(html=mealConflict(list))=>html.split('<article').slice(1)
  for(const card of cards())assert.doesNotMatch(card,/this device/)
  const marked=cards(mealConflict(list,new Set([right.rev]))),at=list.findIndex(item=>item.rev===right.rev)
  assert.match(marked[at],/Modified on this device · <time/)
  assert.doesNotMatch(marked[1-at],/this device/)
  assert.match(marked[0],/aria-label="Keep Version 1, Test oats, 2026-12-19 10:00:00 · America\/Los_Angeles · UTC-08:00">Keep Version 1</)
  assert.match(marked[1],/summary aria-label="Full details for Version 2, Test oats/)
  // Each button carries the name in its own version. A deletion names the meal it removes.
  const names=html=>[...html.matchAll(/<button[^>]*aria-label="([^"]*?), 2026/g)].map(match=>match[1]).sort()
  assert.deepEqual(names(compare(version({...meal,name:'Oats with berries'}),version({...meal,name:'Oats, half eaten'}))).map(text=>text.replace(/Version \d, /,'')).sort(),
    ['Keep Oats with berries','Keep Oats, half eaten'])
  const renamed=conflict([base,version({...meal,name:'Oats with berries'}),version({...meal,name:'Oats, half eaten'})])
  cards(mealConflict(renamed)).forEach((card,index)=>assert.equal(card.split(', '+renamed[index].value.name+', 2026-12-19').length,3))
  assert.match(names(compare(version(meal),version(null))).join(),/Keep deletion \(Version \d\), Test oats/)
  // Text from a meal never leaves the attribute.
  const name='"><b>Oats'
  assert.doesNotMatch(compare(version({...meal,name}),version({...meal,name,notes:''})),/<b>/)
})

test('the question names the choice and says the other version is dropped',async()=>{
  const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
  const code=app.slice(app.indexOf('const savedHere='),app.indexOf('let usageRefresh,'))+
    app.slice(app.indexOf('const displayedConflicts='),app.indexOf("for(const el of document.querySelectorAll('[data-close]'))"))
  const asked=[],shown=[],boxes=[],mine=version({...meal,amounts:{kcal:95}})
  const ctx={anchor:'',currentProof:()=>null,retries:{wake(){}},events:[base,version(meal)],keys:{},mode:'local',busy:false,spendingNotice(){},usageRefresh:null,aiPrivacy:null,summary,nowDay:()=>day,
    cache:async next=>{ctx.events=next},notify(){},targetRanges:()=>new Map(),settingConflict(){},
    mealConflict:(list,here)=>{shown.push(list.map(({rev})=>here.has(rev)));return ''},
    confirm:text=>{asked.push(text);return false},$:()=>({open:false,children:boxes,append:box=>boxes.push(box)}),
    node:()=>{const buttons=[{textContent:'Keep Version 1'},{textContent:'Keep deletion (Version 2)'}];return {dataset:{},buttons,querySelectorAll:()=>buttons}}}
  runInNewContext(code+';this.save=save',ctx)
  await ctx.save([mine])
  assert.equal(shown[0].filter(Boolean).length,1)
  for(const button of boxes[0].buttons)button.onclick()
  assert.deepEqual(asked,['Keep Version 1 on all your devices? The other version will no longer be used.',
    'Keep deletion (Version 2) on all your devices? The other version will no longer be used.'])
})

test('a protection-only edit shows the changed nutrient without repeating its amount',()=>{
  const left=version({...meal,followUp:{fixed:['kcal']}})
  const right=version({...meal,followUp:{fixed:['fiber','kcal']}})
  const [first,second]=differences(compare(left,right))
  assert.match(first,/<dt>Fiber manual protection<\/dt>\s*<dd>Unprotected<\/dd>/)
  assert.match(second,/<dt>Fiber manual protection<\/dt>\s*<dd>Protected<\/dd>/)
  for(const shown of [first,second])assert.doesNotMatch(shown,/Calories|4 g/)

  const legacy=version({...meal,source:'manual'})
  const explicit=version({...meal,source:'manual',followUp:{fixed:['fiber','kcal']}})
  const equivalent=compare(legacy,explicit)
  assert.match(equivalent,/The saved meal details match/)
  assert.deepEqual(differences(equivalent),[])
})

test('changed evidence, time and nutrients preserve blanks, zero, units and long plain text',()=>{
  const left=version({...meal,followUp:{turns:[turn]}})
  const text='<script>'+('x'.repeat(1400))+'</script>\nSecond line'
  const right=version({...meal,local:day+'T10:00:00',offset:'-07:00',needsEstimate:true,
    amounts:{...meal.amounts,vitaminA:0,sodium:0.001},
    followUp:{original:'Original description',turns:[{...turn,photos:1,change:'Updated amount'},{text,photos:2,change:'Review note'}]}})
  const html=compare(left,right)
  const [first,second]=differences(html)
  assert.match(first,/<dt>Vitamin A<\/dt>\s*<dd>Not recorded<\/dd>/)
  assert.match(second,/<dt>Vitamin A<\/dt>\s*<dd>0 mcg RAE<\/dd>/)
  assert.match(second,/<dt>Sodium<\/dt>\s*<dd>0\.001 mg<\/dd>/)
  assert.match(first,/UTC-08:00/)
  assert.match(second,/UTC-07:00/)
  assert.match(second,/Needs estimate/)
  assert.match(second,/Original description/)
  assert.match(first,/Follow-up 1 photos<\/dt>\s*<dd>0 photos/)
  assert.match(second,/Follow-up 1 photos<\/dt>\s*<dd>1 photo/)
  assert.match(second,/Follow-up 1 summary<\/dt>\s*<dd>Updated amount/)
  assert.match(first,/Follow-up 2 text<\/dt>\s*<dd>None saved/)
  assert(second.includes('&#60;script&#62;'+'x'.repeat(1400)+'&#60;/script&#62;\nSecond line'))
  assert.doesNotMatch(second,/I added a pinch of cinnamon/)
  assert.doesNotMatch(html,/<script>/)
})

test('meal comparison and resolution converge in either delivery order and after replay',async()=>{
  const control=change([],crypto.randomUUID(),{...meal,name:'Control meal',amounts:{kcal:60}})
  const initial=[base,control]
  const keys=await derive('Fictional meal comparison test')
  const edited=version({...meal,followUp:{original:'Plain oats',turns:[turn],fixed:['fiber']}})
  const other=version({...meal,followUp:{fixed:['kcal']}})
  const deleted=version(null)

  assert.equal(summary([...initial,deleted,version(null)],day).conflicts.length,0)
  for(const alternatives of [[other,edited],[deleted,edited]]){
    for(const ordered of [alternatives,[...alternatives].reverse()]){
      const branches=ordered.map(item=>[...initial,item])
      for(const winner of alternatives){
        let events=combine(...branches)
        const list=conflict(events)
        const index=list.findIndex(item=>item.rev===winner.rev)
        const html=mealConflict(list)
        assert.match(html,new RegExp(winner.value?'Keep Version '+(index+1):'Keep deletion \\(Version '+(index+1)+'\\)'))
        if(alternatives.includes(deleted))assert.match(html,/Version \d · Deleted/)
        assert.equal(summary(events,day).total.kcal.value,60)
        const store=journal({history:()=>events,model:()=>null,save:async revisions=>{
          events=combine(events,revisions)
        }})
        await store.resolveConflict(list,list[index])
        assert.deepEqual(new Set(events.at(-1).parents),new Set(alternatives.map(item=>item.rev)))
        for(const writer of branches){
          const disk=await seal(combine(writer,events),keys)
          const state=summary(combine((await unseal(disk,keys)).events,writer),day)
          assert.deepEqual(state.conflicts,[])
          assert.equal(state.total.kcal.value,60+(winner.value?.amounts.kcal??0))
          assert.deepEqual(state.meals.find(item=>item.id===base.id)?.value,winner.value??undefined)
        }
      }
    }
  }
})

test('modification times use the reader’s own time zone',()=>{
  assert.equal(editTime(time,'America/Los_Angeles').replace(/\s/g,' '),'Dec 19, 2026, 5:02:03 PM PST')
  assert.equal(editTime(time,'Asia/Tokyo').replace(/\s/g,' '),'Dec 20, 2026, 10:02:03 AM GMT+9')
})
