import test from 'node:test'
import assert from 'node:assert/strict'
import {foodCatalog,foodProfile,recognizeFoods,singleFood} from '../src/web/food-profile.mjs'

// Explicit provider assignments keep the counting tests independent of the
// vocabulary used for searching the generic reference catalog.
function cards(rows,assignments){
  const byId=new Map(foodCatalog.map(f=>[f.id,f]))
  const byRow=new Map(rows.map((r,i)=>[r,assignments[i]??[]]))
  return {byId,byRow}
}

const period={from:'2024-03-01',to:'2024-03-31',previous:{from:'2024-02-01',to:'2024-02-29'}}
const meal=(day,name,nutrients={})=>({name,local:day+'T23:55:00',offset:'-08:00',nutrients})

test('canonical names resolve to distinct catalog ids in both languages',()=>{
  assert.equal(new Set(foodCatalog.map(f=>f.id)).size,foodCatalog.length)
  for(const {id,name,zh} of foodCatalog){
    for(const label of [name,zh]){
      assert.deepEqual(recognizeFoods(label),[id])
      assert.equal(singleFood(label),['pizza','sandwich','salad','soup'].includes(id)?null:id)
    }
  }
})

test('longest matching phrases, word boundaries and negation keep distinct foods separate',()=>{
  assert.deepEqual(recognizeFoods('Oatmeal with almond milk, blueberries and walnuts'),['oats','almondMilk','blueberry','walnut'])
  assert.deepEqual(recognizeFoods('燕麦片配杏仁奶、蓝莓和核桃'),['oats','almondMilk','blueberry','walnut'])
  assert.deepEqual(recognizeFoods('Greek yoghurt + peanut butter + whole-wheat toast'),['greekYogurt','peanutButter','wholeWheatBread'])
  assert.deepEqual(recognizeFoods('全麦吐司和花生酱 + 希腊酸奶，不加牛奶'),['wholeWheatBread','peanutButter','greekYogurt'])
  assert.deepEqual(recognizeFoods('oat milk and brown rice without eggs'),['oatMilk','brownRice'])
  assert.deepEqual(recognizeFoods('Steamed eggplant, grapes, pineapple, rice milk, dairy-free soda'),['grape','pineapple','soda'])
  assert.deepEqual(recognizeFoods('Egg-free waffles with fish sauce and green beans'),[])
  assert.deepEqual(recognizeFoods('  ＥＧＧＳ + 鸡蛋 + egg '),['egg'])
  assert.equal(singleFood('2 large eggs'),'egg')
  assert.equal(singleFood('1 cup of rolled oats'),'oats')
  assert.equal(singleFood('2 grapes'),'grape')
  assert.equal(singleFood('200克糙米饭'),'brownRice')
  assert.equal(singleFood('炒饭'),null)
  assert.equal(singleFood('oats and an unknown topping'),null)
})

test('local dates, repeated records, groups, combinations and first sightings use the underlying rows',()=>{
  const rows=[
    meal('2024-01-31','Blueberries'),
    meal('2024-02-01','Milk'),
    meal('2024-02-29','Oats + 牛奶 + banana'),
    meal('2024-03-01','Oats + blueberries, oats'),
    meal('2024-03-01','蓝莓和燕麦'),
    meal('2024-03-02','Blueberries with walnuts and strawberries'),
    meal('2024-03-31','Rolled oats'),
    meal('2024-04-01','Eggs'),
  ]
  const index=cards(rows,[['blueberry'],['milk'],['oats','milk','banana'],['blueberry','oats'],
    ['blueberry','oats'],['blueberry','walnut','strawberry'],['oats'],['egg']])
  const result=foodProfile(rows,period,index)
  assert.deepEqual(result,foodProfile(rows.toReversed(),period,index))
  assert.equal(result.loggedDays,3)
  assert.equal(result.previousLoggedDays,2)
  assert.equal(result.meals,4)
  assert.equal(result.recognizedMeals,4)
  assert.deepEqual(result.foods.map(({id,days,records,last})=>[id,days,records,last]),[
    ['blueberry',2,3,'2024-03-02'],['oats',2,3,'2024-03-31'],
    ['strawberry',1,1,'2024-03-02'],['walnut',1,1,'2024-03-02'],
  ])
  assert.deepEqual(result.combinations,[{ids:['blueberry','oats'],records:2},{ids:['blueberry','strawberry','walnut'],records:1}])
  assert.deepEqual(result.groups,[{name:'Fruit',days:2},{name:'Grains',days:2},{name:'Nuts & seeds',days:1}])
  assert.deepEqual(result.newFoods.map(f=>f.id),['strawberry','walnut'])
  assert.deepEqual(result.changes.find(f=>f.id==='milk'),{id:'milk',name:'Milk',days:0,previousDays:2})
  assert.deepEqual(result.changes.find(f=>f.id==='oats'),{id:'oats',name:'Oats',days:2,previousDays:1})
})

test('nutrient shares use only isolated matches over known amounts, including unassigned and partial records',()=>{
  const day='2024-03-01'
  const rows=[
    meal(day,'Egg',{protein:6,sodium:70,fiber:0}),
    meal(day,'鸡蛋',{protein:6,sodium:65,fiber:0}),
    meal(day,'Milk',{protein:8}),
    meal(day,'Milk + oats',{protein:11}),
    meal(day,'Milk and something else',{protein:6}),
    {...meal(day,'Eggs',{protein:3}),needsEstimate:true},
    {...meal(day,'private place',{protein:null}),notes:'private notes include pizza'},
  ]
  const result=foodProfile(rows,period,cards(rows,[['egg'],['egg'],['milk'],['milk','oats'],['milk'],['egg']]))
  assert.equal(result.recognizedMeals,5)
  assert.equal(result.meals,7)
  assert.deepEqual(result.sources.protein,{known:6,attributed:3,total:40,items:[
    {id:'egg',name:'Eggs',amount:12,percent:30},
    {id:'milk',name:'Milk',amount:8,percent:20},
  ]})
  assert.deepEqual(result.sources.fiber,{known:2,attributed:2,total:0,items:[]})
  assert.deepEqual(result.sources.fat,{known:0,attributed:0,total:0,items:[]})
  assert.equal(result.sources.sodium.items[0].percent,100)
  assert.doesNotMatch(JSON.stringify(result),/private|pizza|something else/i)
  assert.deepEqual(result.newFoods,[])
  assert.deepEqual(result.changes,[])
})

test('a recognized ingredient or dish does not assign mixed preparation totals to one food',()=>{
  const rows=['炒饭','2个茶叶蛋','ramen','salad','fried rice','烤鱼','煎蛋','tomato soup']
    .map(name=>meal('2024-03-01',name,{kcal:400}))
  const result=foodProfile(rows,period,cards(rows,[['rice'],['egg'],['noodles'],['salad'],['rice'],['fish'],['egg'],['tomato']]))
  assert.equal(result.recognizedMeals,rows.length)
  assert.deepEqual(result.sources.kcal,{known:8,attributed:0,total:3200,items:[]})
})

test('absent and unrecognized periods never imply disappearance of all prior foods',()=>{
  const before=meal('2024-02-29','Banana')
  for(const rows of [[],[before],[before,meal('2024-03-01','Other')]]){
    const result=foodProfile(rows,period,cards(rows,[['banana']]))
    assert.deepEqual(result.changes,[])
    assert.deepEqual(result.foods,[])
    assert.deepEqual(result.newFoods,[])
  }
})
