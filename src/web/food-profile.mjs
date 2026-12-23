// Display labels and aliases are the only recognized vocabulary. Raw journal
// strings, including unmatched names, never become profile labels or AI facts.
const groups = {
  Fruit: [
    ['apple','Apples','苹果','apple'],
    ['banana','Bananas','香蕉','banana'],
    ['blueberry','Blueberries','蓝莓','blueberry'],
    ['strawberry','Strawberries','草莓','strawberry'],
    ['raspberry','Raspberries','覆盆子','raspberry','树莓'],
    ['grape','Grapes','葡萄','grape'],
    ['avocado','Avocado','牛油果','avocados','鳄梨'],
    ['orange','Oranges','橙子','orange','脐橙'],
    ['mango','Mango','芒果','mangoes','mangos'],
    ['pear','Pears','梨','pear'],
    ['watermelon','Watermelon','西瓜'],
    ['kiwi','Kiwi','猕猴桃','kiwis','kiwifruit','奇异果'],
    ['pineapple','Pineapple','菠萝','pineapples','凤梨'],
    ['peach','Peaches','桃子','peach','水蜜桃'],
  ],
  Vegetables: [
    ['broccoli','Broccoli','西兰花','西蓝花'],
    ['spinach','Spinach','菠菜'],
    ['cabbage','Cabbage','卷心菜','大白菜','包菜','甘蓝'],
    ['kale','Kale','羽衣甘蓝'],
    ['carrot','Carrots','胡萝卜','carrot'],
    ['lettuce','Lettuce','生菜','romaine'],
    ['cucumber','Cucumbers','黄瓜','cucumber'],
    ['tomato','Tomatoes','番茄','tomato','西红柿'],
    ['potato','Potatoes','土豆','potato','马铃薯'],
    ['sweetPotato','Sweet potatoes','红薯','sweet potato','地瓜','甘薯'],
    ['bellPepper','Bell peppers','甜椒','bell pepper','彩椒'],
    ['mushroom','Mushrooms','蘑菇','mushroom','香菇'],
    ['onion','Onions','洋葱','onion'],
    ['cauliflower','Cauliflower','花椰菜','菜花'],
    ['zucchini','Zucchini','西葫芦'],
    ['bokChoy','Bok choy','小白菜','bok choi','上海青','青江菜'],
  ],
  Grains: [
    ['rice','Rice','米饭','white rice','白饭','白米饭','大米','炒饭'],
    ['brownRice','Brown rice','糙米','糙米饭'],
    ['oats','Oats','燕麦','oatmeal','rolled oats','steel cut oats','燕麦片','燕麦粥'],
    ['bread','Bread','面包','toast','吐司'],
    ['wholeWheatBread','Whole wheat bread','全麦面包','whole wheat toast','whole grain bread','全麦吐司'],
    ['pasta','Pasta','意大利面','spaghetti','penne','macaroni','意面'],
    ['noodles','Noodles','面条','noodle','ramen','拉面','挂面','米粉'],
    ['quinoa','Quinoa','藜麦'],
    ['tortilla','Tortillas','墨西哥薄饼','tortilla'],
  ],
  'Beans & soy': [
    ['tofu','Tofu','豆腐'],
    ['bean','Beans','豆类','bean','black beans','kidney beans','黑豆','芸豆','红豆'],
    ['lentil','Lentils','扁豆','lentil'],
    ['chickpea','Chickpeas','鹰嘴豆','chickpea','garbanzo beans'],
    ['edamame','Edamame','毛豆'],
  ],
  'Meat, seafood & eggs': [
    ['egg','Eggs','鸡蛋','egg','boiled egg','boiled eggs','水煮蛋','煮鸡蛋','荷包蛋','煎蛋','炒蛋','茶叶蛋'],
    ['chicken','Chicken','鸡肉','chicken breast','chicken thigh','鸡胸肉','鸡胸','鸡腿','鸡翅'],
    ['beef','Beef','牛肉','steak','牛排'],
    ['pork','Pork','猪肉','pork chop','猪排'],
    ['turkey','Turkey','火鸡肉'],
    ['fish','Fish','鱼肉','白鱼','烤鱼'],
    ['salmon','Salmon','三文鱼','鲑鱼'],
    ['tuna','Tuna','金枪鱼','鲔鱼'],
    ['sardine','Sardines','沙丁鱼','sardine'],
    ['shrimp','Shrimp','虾','prawns','prawn','虾仁'],
    ['bacon','Bacon','培根'],
  ],
  Dairy: [
    ['milk','Milk','牛奶','whole milk','skim milk','全脂牛奶','脱脂牛奶'],
    ['yogurt','Yogurt','酸奶','yoghurt'],
    ['greekYogurt','Greek yogurt','希腊酸奶','greek yoghurt','希腊式酸奶'],
    ['cheese','Cheese','奶酪','cheddar','mozzarella','芝士'],
    ['butter','Butter','黄油'],
    ['halfAndHalf','Half and half','半奶半奶油','half & half'],
  ],
  'Nuts & seeds': [
    ['peanut','Peanuts','花生','peanut'],
    ['almond','Almonds','杏仁','almond','巴旦木'],
    ['walnut','Walnuts','核桃','walnut'],
    ['cashew','Cashews','腰果','cashew'],
    ['peanutButter','Peanut butter','花生酱'],
    ['chia','Chia seeds','奇亚籽','chia seed','chia'],
  ],
  Drinks: [
    ['coffee','Coffee','咖啡','espresso','americano','美式咖啡'],
    ['tea','Tea','茶','green tea','black tea','绿茶','红茶','乌龙茶'],
    ['soyMilk','Soy milk','豆浆','soymilk','豆奶'],
    ['almondMilk','Almond milk','杏仁奶','almondmilk','杏仁露'],
    ['oatMilk','Oat milk','燕麦奶','oatmilk'],
    ['orangeJuice','Orange juice','橙汁','鲜榨橙汁'],
    ['soda','Soda','汽水','cola','可乐'],
  ],
  Other: [
    ['oliveOil','Olive oil','橄榄油'],
    ['chocolate','Chocolate','巧克力','milk chocolate','牛奶巧克力'],
    ['pizza','Pizza','披萨','比萨'],
    ['sandwich','Sandwiches','三明治','sandwich'],
    ['soup','Soup','汤'],
    ['salad','Salad','沙拉','salads'],
  ],
}
const aliases = new Map()
export const foodCatalog=Object.entries(groups).flatMap(([group,items])=>items.map(([id,name,zh,...other])=>{
  for(const alias of [name.toLowerCase(),zh,...other])aliases.set(alias,id)
  return {id,name,zh,group}
}))
// Some familiar names contain unrelated food words. Prefer the longest match.
for(const phrase of ['egg roll','egg rolls','egg noodles','egg whites','egg white','egg substitute',
  'rice milk','coconut milk','milk tea','coffee beans','cocoa butter','apple juice','apple sauce',
  'green beans','rice noodles','rice cakes','rice flour','rice vinegar','fish sauce','fish oil',
  'olive oil spray','eggplant','鱼油','鱼露','苹果汁','牛油果油','花生油','葡萄干',
  '豆腐乳','豆腐皮','椰奶','奶茶','蛋白粉','芝士蛋糕'])aliases.set(phrase,null)
// Prepared dishes can establish a mention without isolating a nutrient source.
const mixed=new Set(['炒饭','烤鱼','杏仁露','荷包蛋','煎蛋','炒蛋','茶叶蛋','拉面','ramen'])
const dishes=new Set(['pizza','sandwich','salad','soup'])
const patterns=[...aliases.keys()].sort((a,b)=>b.length-a.length).map(alias=>
  /^[a-z]/.test(alias)?'\\b'+alias+'\\b':alias)
const mentions=new RegExp(patterns.join('|'),'g')
const normalize=name=>String(name??'').normalize('NFKC').toLowerCase().replace(/[-‐–—]/g,' ').replace(/\s+/g,' ').trim()

export function recognizeFoods(name){
  const text=normalize(name)
    .replace(/\b(?:no|without|except|hold the|instead of)\b[^,;+，、]*|(?:不加|没有|不含|去掉|不要)[^,;+，、]*/g,' ')
    .replace(/\b[a-z]+ free\b/g,' ')
  const ids=new Set()
  for(const [alias] of text.matchAll(mentions)){
    const id=aliases.get(alias)
    if(id)ids.add(id)
  }
  return [...ids]
}

// Never split a whole-meal nutrient total between named ingredients. Even one
// recognized food in a longer name may have unknown companions or toppings.
const portion=/^(?:\d+(?:\.\d+)?\s*(?:(?:cups?|g|grams?|kg|ml|oz)\b|个|只|克|杯|毫升)?\s*(?:of )?|one |two |a |an )?(?:(?:large|medium|small) )?/
export function singleFood(name){
  const text=normalize(name).replace(portion,'')
  const id=aliases.get(text)
  return id&&!mixed.has(text)&&!dishes.has(id)?id:null
}

const sourceKeys=['kcal','protein','fat','fiber','sodium']
function countDay(counts,key,day){
  if(!counts.has(key))counts.set(key,new Set())
  counts.get(key).add(day)
}
const byDays=(a,b)=>b.days-a.days||(b.records??0)-(a.records??0)||a.name.localeCompare(b.name,'en')

export function foodProfile(entries,{from,to,previous},{byId,byRow}){
  const current=new Map(),prior=new Map(),earlier=new Set(),groupDays=new Map()
  const counts=new Map(),combos=new Map(),dates=new Set(),priorDates=new Set()
  const sources=Object.fromEntries(sourceKeys.map(key=>[key,{known:0,attributed:0,total:0,items:[]}]))
  const amounts=new Map()
  let meals=0,recognizedMeals=0
  for(const entry of entries){
    const day=entry.local.slice(0,10)
    if(day>to)continue
    const ids=entry.needsEstimate?[]:byRow.get(entry)??[]
    if(day<from){
      for(const id of ids)earlier.add(id)
      if(previous&&day>=previous.from&&day<=previous.to){
        priorDates.add(day)
        for(const id of ids)countDay(prior,id,day)
      }
      continue
    }
    dates.add(day)
    meals++
    if(ids.length)recognizedMeals++
    for(const id of ids){
      countDay(current,id,day)
      countDay(groupDays,byId.get(id).group,day)
      counts.set(id,(counts.get(id)??0)+1)
    }
    if(ids.length>1){
      const key=ids.sort().join(',')
      combos.set(key,(combos.get(key)??0)+1)
    }
    // Attribute totals only to an isolated food, never to a component of a meal.
    const item=ids.length===1&&byId.get(ids[0])
    const isolated=singleFood(entry.name)
    const food=item&&isolated&&singleFood(item.name)===isolated?item.id:null
    if(food&&!amounts.has(food))amounts.set(food,{})
    for(const key of sourceKeys){
      const amount=entry.nutrients?.[key]
      if(!Number.isFinite(amount)||amount<0)continue
      const source=sources[key]
      source.known++
      source.total+=amount
      if(!food)continue
      source.attributed++
      const values=amounts.get(food)
      values[key]=(values[key]??0)+amount
    }
  }
  for(const key of sourceKeys){
    const {total,items}=sources[key]
    for(const [id,values] of amounts){
      const amount=values[key]
      if(amount>0)items.push({id,name:byId.get(id).name,amount,percent:100*amount/total})
    }
    items.sort((a,b)=>b.amount-a.amount||a.id.localeCompare(b.id,'en'))
  }
  const foods=Array.from(current,([id,dates])=>({
    ...byId.get(id),days:dates.size,records:counts.get(id),previousDays:prior.get(id)?.size??0,
    last:[...dates].sort().at(-1),
  })).sort(byDays)
  const groups=Array.from(groupDays,([name,dates])=>({name,days:dates.size})).sort(byDays)
  const combinations=Array.from(combos,([key,records])=>({ids:key.split(','),records}))
    .sort((a,b)=>b.records-a.records||String(a.ids).localeCompare(String(b.ids),'en'))
  const changes=[]
  if(prior.size&&current.size){
    for(const id of new Set([...current.keys(),...prior.keys()])){
      const days=current.get(id)?.size??0,previousDays=prior.get(id)?.size??0
      if(days!==previousDays)changes.push({id,name:byId.get(id).name,days,previousDays})
    }
    changes.sort((a,b)=>Math.abs(b.days-b.previousDays)-Math.abs(a.days-a.previousDays)||a.id.localeCompare(b.id,'en'))
  }
  const newFoods=earlier.size?foods.filter(f=>!earlier.has(f.id)).map(({id,name})=>({id,name})):[]
  return {foods,groups,combinations,sources,changes,newFoods,
    loggedDays:dates.size,previousLoggedDays:priorDates.size,meals,recognizedMeals}
}
