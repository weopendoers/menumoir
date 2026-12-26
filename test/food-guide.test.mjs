import test from 'node:test'
import assert from 'node:assert/strict'
import {guideIndex,foodList,foodDetail,personalReference,referenceFor,scalePortion,openFoodGuide} from '../src/web/food-guide.mjs'
import {guide} from '../src/web/nutrient-guide.mjs'

const row=(name,day,nutrients={})=>({name,local:day+'T12:00:00',nutrients,notes:'private note'})
const end='2028-03-01'
const card=(id,name,zh,logs)=>({id:'ai-'+id,name,zh,logs,group:'Other',tip:'Check the example label.',tipZh:'请查看示例标签。'})
test('Frequent counts distinct dates in AI-linked rows and Recent keeps older cards',()=>{
  const entries=[
    row('Milk','2028-01-31'),row('Milk','2028-02-01'),row('Milk + Eggs','2028-02-01'),
    row('鸡蛋','2028-02-29'),row('Banana',end),row('Oats','2027-09-30'),
    row('Eggs','2028-03-02'),{...row('Chicken',end),needsEstimate:true},
  ]
  const index=guideIndex(entries,end,[
    card(0,'Milk','牛奶',entries.slice(0,3)),
    card(1,'Eggs','鸡蛋',[entries[2],entries[3],entries[6]]),
    card(2,'Bananas','香蕉',[entries[4]]),
    card(3,'Oats','燕麦',[entries[5]]),
    card(4,'Chicken','鸡肉',[entries[7]]),
  ])
  const frequent=foodList(index,'frequent','',false)
  assert.match(frequent,/Eggs[\s\S]*2 days/)
  assert.match(frequent,/Milk[\s\S]*1 day ·/)
  assert.doesNotMatch(frequent,/Oats|Chicken/)
  assert.equal(index.get('ai-1').logs.length,2)
  assert.equal(index.get('egg').logs.length,1)
  assert.equal(index.has('ai-4'),false)
  assert.match(foodList(guideIndex(entries,end,[]),'frequent','',false),/Yummary → Archive → Weekly/)
  assert.doesNotMatch(foodList(guideIndex(entries,end,[]),'recent','',false),/data-fg-id/)
  assert.match(foodList(guideIndex(entries,end,[card(3,'Oats','燕麦',[entries[5]])]),'frequent','',false),/Choose Recent/)
  const recent=foodList(index,'recent','',true)
  assert(recent.indexOf('香蕉')<recent.indexOf('鸡蛋'))
  assert.match(recent,/燕麦[\s\S]*2027-09-30/)
  assert.match(foodList(index,'all','西红柿',false),/Tomatoes/)
  assert.match(foodList(index,'all','oatmeal',true),/燕麦/)
  assert.match(foodList(index,'all','unmatched <script>',false),/No matches/)
  assert.match(foodList(guideIndex([],end),'frequent','',true),/生成或更新 AI 周报/)
})

test('reference scaling uses published denominators and validates custom grams',()=>{
  const index=guideIndex([],end)
  const egg=referenceFor(index.get('egg'),false)
  assert.deepEqual(scalePortion(egg,50),[77.5,6.3,0.55,5.3,0,62])
  assert.equal(scalePortion(egg,100)[0],155)
  assert.equal(scalePortion(egg,12.5)[5],15.5)
  const apple=referenceFor(index.get('apple'),true)
  assert.deepEqual(scalePortion(apple,121),[65,0.5,17,0,2.5,0])
  assert.match(apple.title,/苹果/)
  for(const value of [NaN,'123',Infinity,-1,0,10001])assert.equal(scalePortion(egg,value),null)
  assert.match(foodDetail(index.get('egg'),false,'custom',''),/role="alert"/)
  const english=foodDetail(index.get('egg'),false,'custom','150')
  assert.match(english,/233 kcal/)
  assert.match(english,/food-details\/173424\/nutrients/)
  assert(english.includes(guide.protein[1]))
  assert(foodDetail(index.get('egg'),true).includes(guide.protein[2]))
})

test('all catalog entries render in both languages with verified data or explicit gaps',()=>{
  const index=guideIndex([],end)
  let count=0
  for(const food of index.values()){
    const english=foodDetail(food,false),chinese=foodDetail(food,true)
    assert(!/undefined|NaN/.test(english+chinese))
    assert(english.includes(food.name)&&chinese.includes(food.zh))
    const ref=referenceFor(food,true)
    if(ref){
      count++
      assert(ref.grams>0&&ref.values.length===6&&ref.values.every(n=>Number.isFinite(n)&&n>=0))
      assert(english.includes(ref.source))
      assert.match(english,/rel="noopener noreferrer"/)
    }else{
      assert.match(english,/No weight-based values/)
      assert.doesNotMatch(english,/data-fg-grid/)
    }
  }
  assert.equal(count,index.size)
  assert(count>=80)
})

test('personal estimates use explicit grams on a single food, with known zeros and missing values distinct',()=>{
  const index=guideIndex([
    row('100 g almonds','2028-02-01',{kcal:600}),row('50克杏仁','2028-02-29',{kcal:250,sodium:0}),
    row('200 g almonds + milk',end,{kcal:880}),row('2 cups almonds',end,{kcal:1200}),
    row('almonds <img src=x>',end),{...row('55 g almonds',end,{kcal:55}),needsEstimate:true},
  ],end)
  const food=index.get('almond')
  const ref=personalReference(food,false)
  assert.equal(ref.grams,50)
  assert.deepEqual(scalePortion(ref,100),[500,null,null,null,null,0])
  assert.match(foodDetail(food,false),/My entry/)
  const html=foodDetail(food,false,'serving','','personal')
  assert.match(html,/Median weight in single-food entries · 75 g/)
  assert.doesNotMatch(html,/almonds \+ milk|Milk \(1\)/)
  assert.equal(food.logs.length,3)
  assert.match(html,/Journal entry · 2028-02-29/)
  assert.match(html,/data-fg-day="2028-03-01"/)
  assert.match(html,/0 mg/)
  assert.match(html,/—/)
  assert.doesNotMatch(html,/private note|<img|880 kcal|1200 kcal|55 kcal/)
  assert.equal(personalReference(guideIndex([row('100 g walnuts + apples',end,{kcal:700})],end).get('walnut')),undefined)
})

test('food guide retains local state while navigating and delegates a matching log date',()=>{
  const control={focus(){},select(){},scrollIntoView(){}}
  const root={querySelector:()=>control}
  const dialog={querySelector:selector=>selector==='.food-guide'?root:control,scrollTop:0}
  let html='',language='',date=''
  openFoodGuide({dialog,entries:[row('Milk',end)],id:'milk',
    modal:(title,markup)=>{html=markup},setLanguage:value=>language=value,onDay:value=>date=value})
  const click=dataset=>root.onclick({target:{closest:()=>({dataset})}})
  click({fgPortion:'custom'})
  root.oninput({target:{hasAttribute:key=>key==='data-fg-weight',value:'200',valueAsNumber:200}})
  assert.match(control.innerHTML,/122 kcal/)
  click({fgLang:'zh'})
  assert.equal(language,'zh')
  assert.match(html,/牛奶/)
  assert.match(html,/122 kcal/)
  click({fgDay:end})
  assert.equal(date,end)
  click({fgBack:''})
  click({fgMode:'all'})
  root.oninput({target:{hasAttribute:key=>key==='data-fg-search',value:'Eggs'}})
  assert.match(control.innerHTML,/鸡蛋/)
  click({fgId:'egg'})
  assert.match(html,/78 kcal/)
  click({fgBack:''})
  assert.match(html,/value="Eggs"/)
})

test('Common foods covers the full catalog once and does not depend on journal contents',()=>{
  const empty=guideIndex([],end)
  const journal=guideIndex([row('Eggs + salmon',end)],end)
  const grid=foodList(empty,'all','',false)
  assert.equal(foodList(journal,'all','  ',false),grid)
  const groups=[...grid.matchAll(/data-fg-category="([^"]+)"/g)].map(m=>m[1].replaceAll('&#38;','&'))
  assert.equal(groups.length,10)
  const ids=[]
  for(const key of groups){
    const list=foodList(empty,'all','',true,key)
    assert.equal(foodList(journal,'all','',true,key),list)
    assert.match(list,/data-fg-id=/)
    ids.push(...Array.from(list.matchAll(/data-fg-id="([^"]+)"/g),m=>m[1]))
  }
  assert.deepEqual(ids.sort(),[...empty.keys()].sort())
  assert.match(foodList(empty,'all','海鲜',false),/Salmon/)
  assert.doesNotMatch(foodList(empty,'all','seafood',true),/鸡肉/)
  assert.match(foodList(empty,'all','meat',true),/鸡肉/)
  assert.doesNotMatch(foodList(empty,'all','egg',false),/Chicken/)
  assert.match(foodList(empty,'all','苹果',false,'Vegetables'),/No matches/)
})

test('Overview navigation restores categories and separates actual entries from guide matches',()=>{
  const control={focus(){}}
  const root={querySelector:()=>control}
  const dialog={querySelector:selector=>selector==='.food-guide'?root:control,scrollTop:0}
  const entries=Array.from({length:11},(_,i)=>row('Dish '+i,'2020-01-'+String(i+1).padStart(2,'0')))
  entries.push(row('House special <img>','2019-01-01'),row('Oats','2021-10-13'),
    row('future','9999-01-01'),{...row('pending','2022-01-01'),needsEstimate:true})
  let html=''
  openFoodGuide({dialog,entries,modal:(title,markup)=>{html=markup},setLanguage(){}})
  const click=dataset=>root.onclick({target:{closest:()=>({dataset})}})
  assert.match(html,/Common foods[\s\S]*data-fg-category="Fruit"/)
  assert.doesNotMatch(html,/Dish |data-fg-day=/)
  dialog.scrollTop=56
  click({fgCategory:'Fruit'})
  assert.match(html,/Search fruit/)
  assert.match(html,/Apples/)
  click({fgId:'apple'})
  click({fgLang:'zh'})
  click({fgBack:''})
  assert.match(html,/搜索水果/)
  click({fgUp:''})
  assert.equal(dialog.scrollTop,56)
  assert.match(html,/水产海鲜/)
  click({fgMode:'mine'})
  assert.equal(html.match(/data-fg-day=/g).length,10)
  assert.match(html,/Oats[\s\S]*Dish 10/)
  assert.doesNotMatch(html,/Dish 0<|future|pending|private note|苹果/)
  click({fgSort:'recent'})
  assert.doesNotMatch(html,/data-fg-id=/)
  assert.match(html,/AI 周报/)
  root.oninput({target:{hasAttribute:key=>key==='data-fg-search',value:'HOUSE'}})
  assert.match(control.innerHTML,/open>[\s\S]*House special &#60;img&#62;/)
  assert.doesNotMatch(control.innerHTML,/<img|Oats|private note|未找到/)
})

test('Chocolate Protein links only to its weekly AI card and never to chocolate reference values',()=>{
  const entries=[row('30 g Chocolate Protein',end,{protein:20}),row('Custom powder #2','2028-02-20'),
    row('Chocolate protein shake','2028-02-25'),row('Apple cinnamon protein bar',end)]
  const protein={...card(1,'Chocolate protein powder','巧克力味蛋白粉',entries.slice(0,2)),
    group:'Supplements',tip:'Compare protein per scoop.',tipZh:'查看每勺的蛋白质含量。'}
  const index=guideIndex(entries,end,[protein])
  assert.equal(index.get('chocolate').logs.length,0)
  assert.equal(index.get('apple').logs.length,0)
  assert.equal(personalReference(index.get('chocolate'),false),undefined)
  const common=foodList(index,'all','chocolate',false)
  assert.match(common,/data-fg-id="chocolate"/)
  assert.doesNotMatch(common,/ai-1|powder/)
  for(const query of ['','powder','巧克力','营养补充剂','custom powder #2']){
    const mine=foodList(index,'frequent',query,false)
    assert.match(mine,/data-fg-id="ai-1"[\s\S]*Chocolate protein powder[\s\S]*2 days/)
    assert.doesNotMatch(mine,/data-fg-id="chocolate"|data-fg-id="apple"/)
  }
  const food=index.get('ai-1')
  const english=foodDetail(food,false)
  assert.match(english,/Supplements[\s\S]*Weekly Yummary[\s\S]*Compare protein per scoop/)
  assert.match(english,/data-fg-day="2028-03-01"[\s\S]*30 g Chocolate Protein/)
  assert.doesNotMatch(english,/dark chocolate|shake|private note|data-fg-grid|USDA/)
  assert.match(foodDetail(food,true),/巧克力味蛋白粉[\s\S]*营养补充剂[\s\S]*查看每勺的蛋白质含量/)
})

test('AI deep links open the linked entries, escape text and restore My foods on return',()=>{
  const control={focus(){},scrollIntoView(){}}
  const root={querySelector:()=>control}
  const dialog={querySelector:selector=>selector==='.food-guide'?root:control,scrollTop:0}
  const entries=[row('QA blend <svg>','2020-01-01')]
  const foods=[{...card(1,'QA protein <img>','测试蛋白粉',entries),tip:'Check <script>',tipZh:'核实 <svg>'}]
  let html='',date=''
  openFoodGuide({dialog,entries,foods,id:'ai-1',modal:(title,markup)=>{html=markup},
    setLanguage(){},onDay:value=>date=value})
  const click=dataset=>root.onclick({target:{closest:()=>({dataset})}})
  assert.match(html,/QA protein &#60;img&#62;[\s\S]*Check &#60;script&#62;[\s\S]*QA blend &#60;svg&#62;/)
  assert.doesNotMatch(html,/<img|<script|<svg>/)
  click({fgLang:'zh'})
  assert.match(html,/核实 &#60;svg&#62;/)
  click({fgDay:'2020-01-01'})
  assert.equal(date,'2020-01-01')
  click({fgBack:''})
  assert.match(html,/data-fg-mode="mine" aria-pressed="true"/)
  assert.match(html,/data-fg-sort="recent" aria-pressed="true"/)
  assert.match(html,/data-fg-id="ai-1"/)
  click({fgLang:'en'})
  assert.doesNotMatch(html,/<img|<script|<svg>/)
})

test('the food guide keeps one height and rounds its approximate amounts',async()=>{
  const {readFileSync}=await import('node:fs')
  assert.match(readFileSync(new URL('../src/web/food-guide.css',import.meta.url),'utf8'),/^dialog:has\(>\.food-guide\)\{[^}]*;height:min\(/m)
  const html=foodDetail(guideIndex([],'2028-02-29').get('tofu'),false,'custom','123.4')
  const amounts=[...html.matchAll(/<dd>([^<]+)<\/dd>/g)].map(match=>match[1])
  assert.match(amounts[0],/^\d+ kcal$/)
  for(const amount of amounts.slice(1))assert.match(amount,/^(?:—|&#60;0\.01|0(?:\.\d\d?)?|[1-9][\d,]*(?:\.\d)?)(?: m?g)?$/)
})
