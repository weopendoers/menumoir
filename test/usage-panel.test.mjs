import test from 'node:test'
import assert from 'node:assert/strict'
import {budgetValue,breakdownView,requestView,spendingView,shiftUsageMonth,usagePanel,usageStats} from '../src/web/usage-panel.mjs'
import {today} from '../src/web/ui.mjs'

const row={id:'test',at:'2028-03-01T02:15:55Z',day:'2028-02-29',feature:'food',automatic:false,
  provider:'openai',model:'gpt-6.2-sol',effort:'medium',vip:false,status:'complete',
  cost:.1,input:1200,output:180,reasoning:80,total:1380,cached:0,write:10,rates:{input:2,output:10,cached:.1,write:2.5}}
const budget={limit:1,alerts:[50,80,100],action:'notify'}
const partial={...row,reasoning:undefined,input:undefined,cached:undefined,write:undefined,cost:undefined,total:undefined}

test('recorded tokens retain zero and partial coverage, with reasoning included just once',()=>{
  const sum=usageStats([row,partial])
  assert.equal(sum.input,1200)
  assert.equal(sum.output,360)
  assert.equal(sum.reasoning,80)
  assert.equal(sum.total,1380)
  assert.equal(sum.cached,0)
  assert.equal(sum.write,10)
  assert.equal(sum.priced,1)
  assert.equal(sum.average,.1)
  assert.deepEqual(sum.partial,new Set(['input','reasoning','total','cached','write','cost']))
  for(const key of sum.partial)assert.equal(usageStats([partial])[key],undefined)
  const html=breakdownView([row,partial],'feature')
  assert.match(html,/\$0\.10\*/)
  assert.match(html,/1 of 2 priced/)
  assert.match(html,/Cached input<\/dt><dd>0\*/)
})

test('current month spending excludes VIP, projects calendar days and suppresses incomplete projections',()=>{
  const vip={...row,vip:true,cost:4.1}
  const feb=rows=>spendingView(rows,'2028-02',budget,'2028-02-10')
  const monthly=feb([row,vip])
  assert.match(monthly,/\$0\.10/)
  assert.match(feb([{...row,cost:.01124}]),/\$0\.01124/)
  assert.match(monthly,/10%/)
  assert.match(monthly,/VIP value.*\$4\.10/)
  assert.match(monthly,/Projected this month.*\$0\.29/)
  assert.doesNotMatch(feb([row,partial]),/Projected/)
  assert.doesNotMatch(feb([partial]),/\$0\.00|>0%/)
  assert.match(feb([partial]),/costs are unavailable/)
  assert.doesNotMatch(spendingView([row],'2028-02',budget,'2028-03-01'),/Projected|Budget/)
  assert.match(feb([]),/No AI requests/)
  assert.equal(shiftUsageMonth('2028-01',-1),'2027-12')
  assert.equal(shiftUsageMonth('2028-12',1),'2029-01')
})

test('group names, chronological days, historic rates, small amounts and request detail are safe',()=>{
  const other={...row,feature:'weekly',automatic:true,provider:'gemini',model:'gemini-3.8-flash',effort:'high',day:'2028-02-02'}
  for(const [key,left,right] of [['feature','Food logging','Weekly Yummary'],['provider','OpenAI','Google Gemini'],
    ['model','GPT 6.2 Sol','Gemini 3.8 Flash'],['effort','Medium','High'],['day','February 2','February 29']]){
    const grouped=breakdownView([row,other],key)
    assert.ok(grouped.includes(left)&&grouped.includes(right))
    assert.ok(grouped.indexOf(left)<grouped.indexOf(right))
  }
  const html=requestView({...row,cost:.000001,model:'<script>',id:'"><img>',notes:'never include this'})
  assert.match(html,/2028-03-01 · 02:15:55 UTC/)
  assert.match(html,/February 29/)
  assert.match(html,/Cache writes \$2\.50/)
  assert.match(html,/\$0\.000001/)
  assert.doesNotMatch(html,/<script>|<img>|never include this/)
  assert.match(requestView({...partial,status:'pending',output:undefined}),/Ongoing or interrupted/)
  assert.match(requestView({...partial,status:'stopped',output:undefined}),/Usage unavailable/)
})

test('personal budget accepts fractional dollars, validates decimals and can be disabled',()=>{
  for(const input of ['-1','e4','0.123','.', '9'.repeat(400)])assert.throws(()=>budgetValue(input,[],'notify'))
  for(const input of ['  ','0','0.00'])assert.equal(budgetValue(input,[],'all').limit,0)
  assert.deepEqual(budgetValue('.50',[80],'automatic'),{limit:.5,alerts:[80],action:'automatic'})
})

test('usage refresh preserves draft settings and retries a failed save against the original budget',async()=>{
  const fields=new Map(),shown=[]
  const find=key=>{
    if(key.endsWith(':focus'))return null
    if(!fields.has(key))fields.set(key,{setAttribute(){},focus(){},scrollIntoView(){shown.push(key)}})
    return fields.get(key)
  }
  const boxes=[50,80,100].map(value=>({value}))
  const panel={contains:()=>true,querySelector:find,querySelectorAll(selector){
    if(selector==='input[type=checkbox]')return boxes
    if(selector.endsWith(' button'))return [find(selector+1),find(selector+2)]
    return []
  }}
  const rows=[]
  let current=budget,attempts=0
  const refresh=usagePanel(panel,{records:()=>rows,budget:()=>current,async saveBudget(value,previous){
    attempts++
    assert.deepEqual(previous,budget)
    if(attempts===1)throw Error('Offline write failed.')
    current=value
  }})
  assert.doesNotMatch(panel.innerHTML,/<form|<button (?!type="button")/)
  const amount=find('.usage-budget input'),save=find('.usage-budget button')
  amount.value='12.50'
  boxes[0].checked=false
  find('.usage-budget select').value='all'
  find('.usage-budget').oninput()
  rows.push({...row,day:today()})
  refresh()
  assert.match(find('[data-spending]').innerHTML,/\$0\.10/)
  assert.equal(amount.value,'12.50')
  await save.onclick()
  assert.equal(find('.usage-budget [role=alert]').textContent,'Offline write failed.')
  assert.equal(save.disabled,false)
  assert.equal(amount.value,'12.50')
  await save.onclick()
  assert.deepEqual(shown,['.usage-budget [role=alert]','.usage-budget [role=status]'])
  assert.deepEqual(current,{limit:12.5,alerts:[80,100],action:'all'})
  assert.match(find('[data-spending]').innerHTML,/\$12\.50/)
  const month=today().slice(0,7)
  rows.push({...row,day:shiftUsageMonth(month,-1)+'-01',feature:'weekly',vip:true})
  refresh()
  assert.equal(find('.usage-calendar button1').disabled,false)
  find('.usage-calendar button1').onclick()
  assert.match(find('[data-tokens]').innerHTML,/VIP tokens/)
  assert.match(find('[data-requests]').innerHTML,/Weekly Yummary/)
  assert.equal(find('.usage-calendar button1').disabled,true)
  find('.usage-calendar button2').onclick()
  assert.match(find('[data-tokens]').innerHTML,/Personal tokens/)
  assert.equal(find('.usage-calendar button2').disabled,true)
})
