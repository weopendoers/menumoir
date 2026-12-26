import test from 'node:test'
import assert from 'node:assert/strict'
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
  const full=[...html.matchAll(/<details><summary>Full details for Version (\d) .*?<\/summary>(.*?)<\/details>/gs)]
  assert.deepEqual(full.map(match=>match[1]),['1','2'])
  for(const [, ,details] of full)assert.match(details,/A shared recipe.*185 kcal.*Oats with water/s)
  for(const id of [base.id,base.rev,left.rev,right.rev])assert(!html.includes(id))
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
