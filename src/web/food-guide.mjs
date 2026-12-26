import {foodCatalog,recognizeFoods,singleFood} from './food-profile.mjs'
import {guide} from './nutrient-guide.mjs'
import {nutrients} from './nutrients.mjs'
import {reportedAmount} from './nutrient-display.mjs'
import {addDays,esc,icon,num,today} from './ui.mjs'

const keys=['kcal','protein','carbs','fat','fiber','sodium']
const fruit='https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/raw-fruits-poster-text-version-accessible-version'
const vegetable='https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/nutrition-information-raw-vegetables'
// Published rounded values per edible raw portion, in the units in nutrients.mjs.
// Keep the source serving as the denominator even when showing another weight.
const examples={
  kiwi:[148,'2 medium kiwis','2 个中等大小的猕猴桃',90,1,20,1,4,0],
  watermelon:[280,'2 cups diced watermelon','2 杯西瓜丁',80,1,21,0,1,0],
  pineapple:[112,'2 pineapple slices, 3 inches across','2 片直径约 8 厘米的菠萝',50,1,13,0,1,10],
  peach:[147,'1 medium peach','1 个中等大小的桃子',60,1,15,0.5,2,0],
  cabbage:[84,'1/12 medium green cabbage','1/12 个中等大小的卷心菜',25,1,5,0,2,20],
  cauliflower:[99,'⅙ medium head','1/6 棵中等大小的花椰菜',25,2,5,0,2,30],
  lettuce:[85,'1½ cups shredded leaf lettuce','1 杯半切丝生菜',15,1,2,0,1,35],
  bellPepper:[148,'1 medium bell pepper','1 个中等大小的甜椒',25,1,6,0,2,40],
  sweetPotato:[130,'1 medium sweet potato','1 个中等大小的红薯',100,2,23,0,4,70],
  onion:[148,'1 medium onion','1 个中等大小的洋葱',45,1,11,0,3,5],
  apple:[242,'1 large apple','1 个大苹果',130,1,34,0,5,0],
  avocado:[30,'⅕ medium California avocado','1/5 个中等大小的加州牛油果',50,1,3,4.5,1,0],
  banana:[126,'1 medium banana','1 根中等大小的香蕉',110,1,30,0,3,0],
  grape:[126,'¾ cup of grapes','3/4 杯葡萄',90,0,23,0,1,15],
  orange:[154,'1 medium orange','1 个中等大小的橙子',80,1,19,0,3,0],
  pear:[166,'1 medium pear','1 个中等大小的梨',100,1,26,0,6,0],
  strawberry:[147,'8 medium strawberries','8 颗中等大小的草莓',50,1,11,0,2,0],
  broccoli:[148,'1 medium stalk','1 株中等大小的西兰花',45,4,8,0.5,3,80],
  carrot:[78,'1 carrot, 7 inches long','1 根约 18 厘米长的胡萝卜',30,1,7,0,2,60],
  cucumber:[99,'⅓ medium cucumber','1/3 根中等大小的黄瓜',10,1,2,0,1,0],
  mushroom:[84,'5 medium mushrooms','5 朵中等大小的蘑菇',20,3,3,0,1,15],
  potato:[148,'1 medium potato','1 个中等大小的土豆',110,3,26,0,2,0],
  tomato:[148,'1 medium tomato','1 个中等大小的番茄',25,1,5,0,1,20],
}

// USDA FoodData Central records use per-100-g amounts. Portion sizes apply
// to these specific preparations, independent of the user's own recipes.
const per100g={
  almond:[170567,143,'1 cup whole almonds','1 杯整粒杏仁',579,21.2,21.6,49.9,12.5,1],
  walnut:[170187,117,'1 cup chopped English walnuts','1 杯切碎的核桃仁',654,15.2,13.7,65.2,6.7,2],
  soda:[175093,258,'Fast-food cola without ice','快餐店可乐，不含冰块',37,0.07,9.6,0.02,0,4],
  soup:[171574,247,'1 cup canned tomato bisque prepared with equal parts water','1 杯用等量水稀释的罐装番茄浓汤',50,0.92,9.6,1,0.2,424],
  salad:[2709824,87,'1 cup lettuce salad with avocado and tomato or carrot, no dressing','1 杯生菜沙拉，含牛油果及番茄或胡萝卜，不加酱',54,1.3,5.5,3.4,2.7,33],
  blueberry:[171711,148,'1 cup raw blueberries','1 杯新鲜蓝莓',57,0.74,14.5,0.33,2.4,1],
  raspberry:[167755,123,'1 cup raw raspberries','1 杯新鲜覆盆子',52,1.2,11.9,0.65,6.5,1],
  mango:[169910,165,'1 cup raw mango pieces','1 杯新鲜芒果块',60,0.82,15,0.38,1.6,1],
  spinach:[168462,30,'1 cup raw spinach','1 杯生菠菜',23,2.9,3.6,0.39,2.2,79],
  kale:[168421,16,'1 cup loosely packed raw kale pieces','1 杯松散的生羽衣甘蓝碎片',35,2.9,4.4,1.5,4.1,53],
  zucchini:[169291,124,'1 cup chopped raw zucchini, skin on','1 杯切碎的带皮生西葫芦',17,1.2,3.1,0.32,1,8],
  bokChoy:[170390,70,'1 cup shredded raw bok choy','1 杯切丝的生小白菜',13,1.5,2.2,0.2,1,65],
  bread:[174925,28,'1 oz toasted white bread','1 盎司烤白面包',290,9,54.5,4,2.9,537],
  wholeWheatBread:[172688,32,'1 slice whole wheat bread','1 片全麦面包',252,12.5,42.7,3.5,6,455],
  brownRice:[169704,202,'1 cup cooked long-grain brown rice','1 杯煮熟的长粒糙米饭',123,2.7,25.6,0.97,1.6,4],
  quinoa:[168917,185,'1 cup cooked quinoa','1 杯煮熟的藜麦',120,4.4,21.3,1.9,2.8,7],
  pasta:[168928,124,'1 loose cup cooked spaghetti, no added salt','1 杯松装的无盐水煮意面',158,5.8,30.9,0.93,1.8,1],
  noodles:[2708352,160,'1 cup cooked noodles','1 杯煮熟的面条',137,4.5,25,2.1,1.2,236],
  tortilla:[175036,28,'1 oz corn tortillas before cooking','1 盎司未烤制的玉米薄饼',218,5.7,44.6,2.9,6.3,45],
  bean:[173735,172,'1 cup boiled black beans without salt','1 杯无盐水煮黑豆',132,8.9,23.7,0.54,8.7,1],
  lentil:[172421,198,'1 cup boiled lentils without salt','1 杯无盐水煮扁豆',116,9,20.1,0.38,7.9,2],
  edamame:[2707436,80,'Cooked edamame','煮熟的毛豆',140,11.5,8.6,7.6,5,127],
  beef:[168673,85,'3 oz braised beef chuck, lean and fat','3 盎司炖牛肩肉，含肥肉',318,27.3,0,22.4,0,66],
  pork:[167838,85,'3 oz braised pork chop, lean only','3 盎司炖猪排的瘦肉部分',195,31,0,6.9,0,58],
  turkey:[171496,85,'3 oz roasted turkey breast, meat only','3 盎司去皮烤火鸡胸肉',147,30.1,0,2.1,0,99],
  fish:[175178,85,'3 oz cooked Pacific cod','3 盎司熟太平洋鳕鱼',84,20.4,0,0.25,0,134],
  tuna:[2706311,85,'Canned tuna','金枪鱼罐头',85,19,0.08,0.94,0,219],
  sardine:[175139,149,'1 cup oil-packed Atlantic sardines, drained, with bones','1 杯沥干的油浸带骨大西洋沙丁鱼',208,24.6,0,11.5,0,307],
  shrimp:[171971,85,'3 oz moist-heat cooked shrimp, may contain additives','3 盎司蒸煮虾，可能含保水剂',119,22.8,1.5,1.7,0,947],
  bacon:[168322,12,'1 slice pan-fried pork bacon','1 片煎培根',468,33.9,1.7,35.1,0,1684],
  yogurt:[170886,170,'6 oz low-fat plain yogurt','6 盎司低脂原味酸奶',63,5.3,7,1.6,0,70],
  greekYogurt:[170903,200,'7 oz low-fat plain Greek yogurt','7 盎司低脂原味希腊酸奶',73,10,3.9,1.9,0,34],
  cheese:[173414,132,'1 cup diced cheddar','1 杯切丁切达奶酪',403,22.9,3.4,33.3,0,653],
  butter:[173410,5,'1 pat salted butter','1 小块含盐黄油',717,0.85,0.06,81.1,0,643],
  halfAndHalf:[171255,30,'1 fl oz half and half','1 液体盎司半奶半奶油',131,3.1,4.3,11.5,0,61],
  peanutButter:[174294,32,'2 tbsp smooth peanut butter','2 汤匙顺滑花生酱',588,21.9,24,49.5,5.7,476],
  peanut:[172430,28,'1 oz raw peanuts','1 盎司生花生',567,25.8,16.1,49.2,8.5,18],
  cashew:[170162,28,'1 oz raw cashews','1 盎司生腰果',553,18.2,30.2,43.9,3.3,12],
  chia:[170554,28,'1 oz dried chia seeds','1 盎司干奇亚籽',486,16.5,42.1,30.7,34.4,16],
  coffee:[171890,240,'8 fl oz brewed black coffee','8 液体盎司现煮黑咖啡',1,0.12,0,0.02,0,2],
  tea:[171911,473,'16 fl oz unsweetened bottled green tea','16 液体盎司无糖即饮绿茶',0,0,0,0,0,7],
  almondMilk:[2705410,100,'Almond milk, unspecified type','杏仁奶，未指定种类',20,0.54,1.5,1.2,0,59],
  oatMilk:[2257046,100,'Plain unsweetened refrigerated oat milk','冷藏无糖原味燕麦奶',48,0.8,5.1,2.7,0,42],
  soyMilk:[2340784,244,'1 cup soy milk','1 杯豆浆',53,3.4,5.2,2.1,0,33],
  orangeJuice:[169098,248,'1 cup raw orange juice','1 杯鲜橙汁',45,0.7,10.4,0.2,0.2,1],
  oliveOil:[171413,14,'1 tbsp olive oil','1 汤匙橄榄油',884,0,0,100,0,2],
  chocolate:[170271,28,'1 oz dark chocolate, 45–59% cacao','1 盎司黑巧克力，可可含量 45–59%',546,4.9,61.2,31.3,7,24],
  pizza:[173292,107,'1 slice of 14-inch regular-crust cheese pizza','1 片 14 英寸普通饼底芝士披萨',266,11.4,33.3,9.7,2.3,598],
  sandwich:[2706983,115,'1 turkey sandwich on wheat bread','1 个小麦面包火鸡三明治',187,13.1,24.6,3.9,2.8,619],
  egg:[173424,50,'1 large hard-boiled egg','1 个大号水煮蛋',155,12.6,1.1,10.6,0,124],
  chicken:[171477,140,'1 cup diced roasted chicken breast, meat only','1 杯切丁烤鸡胸肉，去皮',165,31,0,3.6,0,74],
  rice:[168878,158,'1 cup cooked enriched long-grain white rice','1 杯煮熟的强化长粒白米饭',130,2.7,28.2,0.28,0.4,1],
  milk:[171265,244,'1 cup whole milk with vitamin D','1 杯添加维生素 D 的全脂牛奶',61,3.2,4.8,3.3,0,43],
  tofu:[172475,126,'½ cup raw firm tofu made with calcium sulfate','半杯未烹调的石膏老豆腐',144,17.3,2.8,8.7,2.3,14],
  oats:[173904,81,'1 cup dry regular or quick oats, unfortified','1 杯未强化的普通或快熟干燕麦片',379,13.2,67.7,6.5,10.1,6],
  salmon:[175168,100,'Farmed Atlantic salmon, cooked with dry heat','干热烹制的养殖大西洋鲑鱼',206,22.1,0,12.4,0,61],
  chickpea:[173757,164,'1 cup boiled chickpeas without salt','1 杯无盐水煮鹰嘴豆',164,8.9,27.4,2.6,7.6,7],
}

const tips={
  Fruit:['Carbs and fiber','碳水化合物和膳食纤维','Weigh the edible portion. Check juice, dried fruit and fruit packed in syrup separately.','称可食用部分的重量。果汁、果干和糖水罐头应分别查表。','carbs','fiber'],
  Vegetables:['Fiber and sodium','膳食纤维和钠','Match the weight to the raw or cooked form. Include dressing, oil and salt separately.','确认称重和查表时的生熟状态一致。调味汁、油和盐要单独计算。','fiber','sodium'],
  Grains:['Carbs and fiber','碳水化合物和膳食纤维','Check whether the serving is dry or cooked. For a shared pot, divide the dry amount by the number of equal portions.','确认份量是干重还是熟重。多人分食时，用总干重除以等份数。','carbs','fiber'],
  'Beans & soy':['Protein and fiber','蛋白质和膳食纤维','Check the drained weight and whether the label includes liquid. Use the same preparation for your estimate.','查看沥干重量，确认标签份量是否包含液体。按相同的处理方式估算。','protein','fiber'],
  'Meat, seafood & eggs':['Protein and fat','蛋白质和脂肪','Use the edible weight without bones or shell. Match the cooking method and count added oil separately.','去除骨头或外壳后称重。选择对应的烹调方式，另算额外用油。','protein','fat'],
  Dairy:['Protein and saturated fat','蛋白质和饱和脂肪','Use the serving on your carton. Compare products with the same fat content and check for added sugar.','按包装上的份量计算。比较脂肪含量相同的产品，并查看添加糖。','protein','saturatedFat'],
  'Nuts & seeds':['Fat and protein','脂肪和蛋白质','Weigh a handful or a spoonful once as a reference. Check the label for coatings and salt.','先称一把或一勺作参照。查看标签中裹料和盐的信息。','fat','protein'],
  Drinks:['Total and added sugars','总糖和添加糖','Measure the liquid without ice. Compare the volume with the serving on the label and count mix-ins separately.','量取不含冰块的液体。对照包装上的每份容量，另算添加的配料。','sugar','addedSugar'],
  Other:['Calories and fat','热量和脂肪','Use the exact product label or divide the recipe into equal portions. Include sauces and toppings.','按实际产品标签估算，或将整份食谱平均分配。记得算上酱汁和配料。','kcal','fat'],
}

const label=(food,zh)=>zh?food.zh:food.name
const daysText=(n,zh)=>zh?n+' 天':n+(n===1?' day':' days')
const countText=(n,zh)=>zh?n+' 条记录':n+(n===1?' entry':' entries')

const eligible=(row,end)=>!row.needsEstimate&&row.local.slice(0,10)<=end
const newest=(a,b)=>b.local.localeCompare(a.local)

export function guideIndex(entries,end=today(),foods=[]){
  const start=addDays(end,-29)
  const index=new Map(foodCatalog.map(food=>[food.id,{...food,logs:[]}]))
  // Common food comparisons require an entire single-food name. Only the
  // AI cards from saved weekly reports can populate My foods.
  for(const row of entries){
    if(eligible(row,end))index.get(singleFood(row.name))?.logs.push(row)
  }
  for(const {id,name,zh,group,tip,tipZh,logs} of foods){
    const rows=logs.filter(row=>eligible(row,end))
    if(rows.length&&/^ai-\d+$/.test(id))index.set(id,{id,name,zh,group,tip,tipZh,ai:true,logs:rows})
  }
  for(const food of index.values()){
    food.logs.sort(newest)
    food.days=new Set(food.logs.map(row=>row.local.slice(0,10)).filter(day=>day>=start))
  }
  return index
}

// Browsing splits the report's combined protein group without changing counts.
const categories={
  Fruit:['Fruit','水果','Apple'],
  Vegetables:['Vegetables','蔬菜','Carrot'],
  'Meat, seafood & eggs':['Meat & eggs','肉类与蛋类','Drumstick'],
  Seafood:['Seafood','水产海鲜','Fish'],
  Grains:['Grains','谷物与主食','Wheat'],
  'Beans & soy':['Beans & soy','豆类与豆制品','Sprout'],
  Dairy:['Dairy','乳制品','Droplet'],
  'Nuts & seeds':['Nuts & seeds','坚果与种子','Leaf'],
  Drinks:['Drinks','饮品','Coffee'],
  Other:['Meals & extras','菜肴与其他','Soup'],
}
const seafood=new Set(['fish','salmon','tuna','sardine','shrimp'])
const categoryOf=food=>seafood.has(food.id)?'Seafood':food.group
function categoryGrid(zh){
  const groups=Object.groupBy(foodCatalog,categoryOf)
  return `<div class="fg-categories">${Object.entries(categories).map(([key,[en,cn,symbol]])=>
    `<button type="button" data-fg-category="${esc(key)}">${icon(symbol,22)}
      <span>${zh?cn:en}<small>${groups[key].length}${zh?' 种':' foods'}</small></span>${icon('ChevronRight',15)}</button>`
  ).join('')}</div>`
}
const groupZh=new Map(Object.entries(categories).map(([key,[,cn]])=>[key,cn]))
groupZh.set('Meat, seafood & eggs','肉类、海鲜与蛋类')
groupZh.set('Mixed dishes','混合菜肴')
groupZh.set('Supplements','营养补充剂')
const groupLabel=(food,zh)=>zh?groupZh.get(food.group)??food.group:food.group
const normalize=text=>text.normalize('NFKC').trim().toLowerCase()
export function foodList(index,mode,search,zh,category='',hasEntries=false){
  const query=normalize(search)
  const common=mode==='all'
  if(common&&!query&&!category)return categoryGrid(zh)
  const aliases=common?recognizeFoods(query):[]
  const foods=[...index.values()].filter(food=>{
    if(common?food.ai:!food.ai)return false
    if(mode==='frequent'&&!food.days.size)return false
    if(common&&category&&category!==categoryOf(food))return false
    if(!query||normalize(food.name).includes(query)||normalize(food.zh).includes(query))return true
    if(food.ai)return [food.group,groupLabel(food,true)].some(title=>normalize(title).includes(query))||
      food.logs.some(row=>normalize(row.name).includes(query))
    return aliases.includes(food.id)||categories[categoryOf(food)].slice(0,2).some(title=>
      normalize(title)===query||!aliases.length&&normalize(title).includes(query))
  })
  const latest=food=>food.logs[0].local.slice(0,10)
  foods.sort((a,b)=>(mode==='frequent'?b.days.size-a.days.size:mode==='recent'?latest(b).localeCompare(latest(a)):0)||
    label(a,zh).localeCompare(label(b,zh),zh?'zh':'en'))
  if(!foods.length){
    if(hasEntries&&query)return ''
    let message
    if(query)message=zh?'指南中未找到匹配的食物，请换个关键词。':'No matches in the guide. Try another food name.'
    else if(mode==='frequent'&&[...index.values()].some(food=>food.ai))
      message=zh?'近 30 天内没有 AI 食物卡片。选择“最近”查看更早的记录。':'No AI foods in the last 30 days. Choose Recent for earlier entries.'
    else message=zh?'还没有 AI 食物卡片。可在 Yummary → Archive → Weekly 中生成或更新 AI 周报。可能会消耗 API 额度或 VIP 配额。':
      'No AI food cards yet. Generate or update a weekly AI report in Yummary → Archive → Weekly.'
    return '<p class="fg-empty" role="status">'+message+'</p>'
  }
  return foods.map(food=>{
    const subtitle=common?referenceFor(food,zh).title:mode==='recent'?latest(food)+' · '+countText(food.logs.length,zh):
      daysText(food.days.size,zh)+(zh?' · 近 30 天':' · Last 30 days')
    return `<button type="button" class="fg-item" data-fg-id="${esc(food.id)}"><span><b>${esc(label(food,zh))}</b>
      <small>${food.ai?esc(groupLabel(food,zh))+' · ':''}${esc(subtitle)}</small></span>${icon('ChevronRight',17)}</button>`
  }).join('')
}

// Only a separate food with an explicit gram weight supports rescaling its
// journal nutrients. Never infer edible weight from a meal name or a calorie total.
function weighed(row,id){
  const match=/^(\d+(?:\.\d+)?)\s*(?:g(?:rams?)?\b|克)/i.exec(row.name.trim())
  return match&&singleFood(row.name)===id&&Number(match[1])>=0.01&&Number(match[1])<=10000?Number(match[1]):null
}

export function referenceFor(food,zh){
  if(per100g[food.id]){
    const [fdc,grams,en,cn,...values]=per100g[food.id]
    return {grams,basis:100,title:zh?cn:en,values,citation:'USDA FoodData Central · '+fdc,
      source:`https://fdc.nal.usda.gov/food-details/${fdc}/nutrients`,
      table:`https://tools.myfooddata.com/nutrition-facts/${fdc}/100g/1`}
  }
  const spec=examples[food.id]
  if(spec){
    const [grams,en,cn,...values]=spec
    const raw=food.group==='Fruit'
    return {grams,title:(zh?'生重 · ':'Raw · ')+(zh?cn:en),values,source:raw?fruit:vegetable,
      citation:raw?'FDA · Raw fruits':'FDA · Raw vegetables'}
  }
}

export function personalReference(food,zh){
  for(const row of food.logs){
    const grams=weighed(row,food.id)
    if(grams&&keys.some(key=>row.nutrients[key]!=null))return {grams,title:row.name,
      values:keys.map(key=>row.nutrients[key]),citation:(zh?'个人记录 · ':'Journal entry · ')+row.local.slice(0,10)}
  }
}

export function scalePortion(reference,grams){
  if(!Number.isFinite(grams)||grams<0.01||grams>10000)return null
  return reference.values.map(value=>value==null?null:value*grams/(reference.basis??reference.grams))
}

function nutrientGrid(reference,grams,zh){
  const values=scalePortion(reference,grams)
  if(!values)return '<p role="alert">'+(zh?'请输入 0.01 到 10,000 克的重量。':'Enter a weight from 0.01 to 10,000 g.')+'</p>'
  return '<dl class="fg-grid">'+keys.map((key,i)=>{
    const value=values[i]
    const formatted=value==null?'—':esc(reportedAmount(value,nutrients[key].unit))+' '+nutrients[key].unit
    return `<div><dt>${zh?guide[key][0]:nutrients[key].name}</dt><dd>${formatted}</dd></div>`
  }).join('')+'</dl>'
}

function choices(name,options,chosen,caption){
  return `<div class="seg" role="group" aria-label="${caption}">${Object.entries(options).map(([value,text])=>
    `<button type="button" data-fg-${name}="${value}" aria-pressed="${value===chosen}" class="${value===chosen?'active':''}">${text}</button>`
  ).join('')}</div>`
}

function portions(ref,zh,portion,custom){
  const options={serving:zh?'一份':'Serving',...(ref.grams!==100?{hundred:'100 g'}:{}),custom:zh?'自定义':'Custom'}
  const grams=portion==='custom'?Number(custom):portion==='hundred'?100:ref.grams
  return `<div class="fg-panel">
    <b>${esc(ref.title)} · ${num(ref.grams)} g</b>
    <p>${ref.source?(zh?'按来源数据折算，数值为近似值。':'Approximate amounts scaled from rounded reference values.'):
      (zh?'按你的单项记录估算。横线表示未知。':'Estimate based on your own single-food entry. A dash means unknown.')}</p>
    ${choices('portion',options,portion,zh?'份量':'Portion')}
    <label class="fg-weight"${portion==='custom'?'':' hidden'}>${zh?'可食用重量（克）':'Edible weight (g)'}
      <input type="number" inputmode="decimal" min="0.01" max="10000" step="any" value="${esc(custom)}" data-fg-weight>
    </label>
    <div data-fg-grid aria-live="polite" aria-atomic="true">${nutrientGrid(ref,grams,zh)}</div>
  </div>`
}

function entryLink(row){
  return `<button type="button" class="fg-item" data-fg-day="${esc(row.local.slice(0,10))}">
    <span>${esc(row.name)}<small>${esc(row.local.slice(0,16).replace('T',' '))}</small></span>${icon('ChevronRight',16)}</button>`
}

function journalMatches(entries,search,zh){
  const query=normalize(search)
  const rows=[]
  for(const row of entries){
    if(!query||normalize(row.name).includes(query))rows.push(row)
    if(rows.length===10)break
  }
  if(!rows.length)return ''
  return `<details class="fg-records"${query?' open':''}><summary>${zh?'近期饮食记录':'Recent journal entries'}${icon('ChevronDown',16)}</summary>
    ${rows.map(entryLink).join('')}</details>`
}

function history(food,zh){
  if(!food.logs.length)return `<p>${zh?'还没有单独记录该食物。':'No standalone entries for this food yet.'}</p>`
  const weights=food.ai?[]:food.logs.map(row=>weighed(row,food.id)).filter(Boolean).sort((a,b)=>a-b)
  const mid=Math.floor(weights.length/2)
  const median=weights.length?(weights[mid]+weights[weights.length-1-mid])/2:null
  const rows=food.logs.slice(0,10).map(entryLink).join('')
  const frequency=zh?'近 30 天记录了 '+daysText(food.days.size,true):daysText(food.days.size,false)+' in the last 30 days'
  return `<p>${frequency} · ${zh?'共关联 ':''}${countText(food.logs.length,zh)}${zh?'':' linked'}</p>
    ${weights.length?`<p>${zh?'单项记录重量中位数':'Median weight in single-food entries'} · ${num(median)} g (${countText(weights.length,zh)})</p>`:''}
    <details${food.ai?' open':''}><summary>${zh?'最近的相关记录':'Recent matching entries'}${icon('ChevronDown',16)}</summary>
      ${rows}
    </details>`
}

function sources(ref,zh){
  const link=(url,title)=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${title}</a>`
  if(!ref)return zh?'仅提供估算方法，未收录该食物的标准数值。请参考对应产品的营养标签。':'Use the matching product label. This guide has no reference values for this food yet.'
  return ref.source?link(ref.source,ref.citation)+(ref.table?' · '+link(ref.table,'MyFoodData'):''):esc(ref.citation)
}

function estimateExample(ref,zh){
  if(!ref||ref.grams<0.02)return zh?
    '用实际份量除以标签上每份的重量或体积，再乘以每份营养数值。':
    'Divide the amount you ate by the serving size on the label, then multiply each listed value by that number.'
  const half=ref.grams/2
  const energy=scalePortion(ref,half)[0]
  if(energy>=1)return zh?
    `以 ${num(ref.grams)} 克为一份，半份约 ${num(half)} 克，热量约 ${num(Math.round(energy))} 千卡。其他营养成分也减半。`:
    `Half of the ${num(ref.grams)} g example weighs about ${num(half)} g and provides roughly ${num(Math.round(energy))} kcal. Halve the other values too.`
  return zh?`半份约为 ${num(half)} 克，各项营养数值也减半。`:
    `Half of the example weighs about ${num(half)} g. Halve each nutrient value for that amount.`
}

function missingPortion(food,zh){
  const gap=zh?'没有可按克换算的参考数据。':'No weight-based values available. '
  if(singleFood(food.name)!==food.id)return gap+(zh?'请按食谱和实际份量估算。':'Use your recipe and the portion you ate.')
  return gap+(zh?`单独记录时，在名称前写明重量（如“100克${food.zh}”）并填写相应营养数值，即可按比例估算。`:
    `To scale an entry, log this food separately with the weight first (e.g. “100 g ${food.name.toLowerCase()}”) and include its nutrient amounts.`)
}

export function foodDetail(food,zh,portion='serving',custom='',basis='reference'){
  const title=`<h3 class="fg-title">${esc(label(food,zh))}${zh?' <small lang="en">'+esc(food.name)+'</small>':''}</h3>`
  if(food.ai)return `${title}
    <p class="fg-source">${esc(groupLabel(food,zh))} · ${zh?'Yummary AI 周报':'Weekly Yummary · AI'}</p>
    <section class="fg-panel">
      <h3>${zh?'营养提示':'Nutrition tip'}</h3>
      <p>${esc(zh?food.tipZh:food.tip)}</p>
      <p class="foot">${zh?'AI 可能出错。请对照原始记录与食品标签核实。':'AI can make mistakes. Check the original entries and product label.'}</p>
    </section>
    <h3>${zh?'你的饮食记录':'In your journal'}</h3>${history(food,zh)}`

  const tip=tips[food.group]
  const personal=personalReference(food,zh)
  const ref=basis==='personal'?personal:referenceFor(food,zh)
  const explain=tip.slice(4).map(key=>`<details><summary>${zh?guide[key][0]:nutrients[key].name}${icon('ChevronDown',15)}</summary>
    <p>${guide[key][zh?2:1]}</p></details>`).join('')
  return `${title}
    <p>${zh?'比较不同做法时，可留意':'When comparing preparations, check '}${zh?tip[1]+'。':tip[0].toLowerCase()+'.'}</p>
    <h3>${zh?'营养成分与份量':'Nutrition and portions'}</h3>
    ${personal?choices('basis',zh?{reference:'参考数据',personal:'我的记录'}:{reference:'Reference',personal:'My entry'},basis,zh?'数据来源':'Data source'):''}
    ${ref?portions(ref,zh,portion,custom):`<p>${missingPortion(food,zh)}</p>`}
    <h3>${zh?'如何估算':'How to estimate'}</h3><p>${estimateExample(ref,zh)}</p>
    <h3>${zh?'烹调与配料':'Preparation matters'}</h3><p>${tip[zh?3:2]}</p>
    <h3>${zh?'营养素指南':'Nutrient guide'}</h3>${explain}
    <h3>${zh?'你的饮食记录':'In your journal'}</h3>${history(food,zh)}
    <p class="guide-sources foot">${zh?'资料来源':'Sources'} · ${sources(ref,zh)}</p>`
}

export function openFoodGuide({modal,dialog,entries,foods=[],language='en',setLanguage,onDay,id}){
  const end=today()
  const index=guideIndex(entries,end,foods)
  let logged
  let mode=index.get(id)?.ai?'mine':'all'
  let sort=id&&!index.get(id)?.days.size?'recent':'frequent'
  let category='',categoryScroll=0
  let search='',portion='serving',custom='',basis='reference',scroll
  function render(focus){
    const zh=language==='zh'
    const food=index.get(id)
    const reference=()=>basis==='personal'?personalReference(food,zh):referenceFor(food,zh)
    const title=zh?'食物指南':'Food guide'
    const common=mode==='all'
    const section=category&&categories[category][zh?1:0]
    const searchTitle=section?(zh?'搜索'+section:'Search '+section.toLowerCase()):(zh?'搜索食物或分类':'Search foods or categories')
    const modes=zh?{all:'常见食物',mine:'我的食物'}:{all:'Common foods',mine:'My foods'}
    function list(){
      if(common)return foodList(index,'all',search,zh,category)
      logged??=entries.filter(row=>eligible(row,end)).sort(newest)
      const matches=journalMatches(logged,search,zh)
      return matches+foodList(index,sort,search,zh,'',Boolean(matches))
    }
    modal(title,`<section class="food-guide" lang="${zh?'zh-Hans':'en'}">
      <div class="fg-toolbar">${food?`<button type="button" class="link" data-fg-back>${icon('ArrowLeft',16)}${section||(zh?'食物列表':'Food list')}</button>`:
        `<button type="button" class="link" data-do="guide">${icon('CircleHelp',16)}${zh?'营养素指南':'Nutrient guide'}</button>`}
        ${choices('lang',{en:'English',zh:'中文'},language,'Language / 语言')}</div>
      ${food?foodDetail(food,zh,portion,custom,basis):`
        ${choices('mode',modes,mode,zh?'浏览食物':'Browse foods')}
        ${section?`<div class="fg-section"><button type="button" class="link" data-fg-up>${icon('ArrowLeft',16)}${zh?'所有分类':'All categories'}</button>
          <h3>${section}</h3></div>`:''}
        <label class="search">${icon('Search',18)}
          <input type="search" placeholder="${!section&&!zh?'Food or category':searchTitle}" aria-label="${searchTitle}" data-fg-search value="${esc(search)}">
        </label>
        ${common?'':`${choices('sort',zh?{frequent:'常吃',recent:'最近'}:{frequent:'Frequent',recent:'Recent'},sort,zh?'排序':'Sort foods')}
          <p class="fg-source">${zh?'AI 在生成周报时整理食物卡片。仅统计关联的饮食记录。':'Weekly Yummary creates these cards with AI. Counts cover linked entries only.'}</p>`}
        <div data-fg-list>${list()}</div>`}
    </section>`)
    dialog.querySelector('h2').lang=zh?'zh-Hans':'en'
    const root=dialog.querySelector('.food-guide')
    const select=selector=>root.querySelector(selector)
    const target=select(focus)??select('[data-fg-mode].active')
    target?.focus({preventScroll:true})
    root.oninput=event=>{
      const el=event.target
      if(el.hasAttribute('data-fg-search')){
        search=el.value
        select('[data-fg-list]').innerHTML=list()
      }
      if(el.hasAttribute('data-fg-weight')){
        custom=el.value
        select('[data-fg-grid]').innerHTML=nutrientGrid(reference(),el.valueAsNumber,zh)
      }
    }
    root.onclick=event=>{
      const button=event.target.closest('button')
      if(!button)return
      const {fgId,fgBack,fgMode,fgLang,fgPortion,fgDay,fgBasis,fgCategory,fgUp,fgSort}=button.dataset
      const position=dialog.scrollTop
      if(fgDay)return onDay(fgDay)
      if(fgId){
        scroll=position
        id=fgId
        basis='reference'
        portion='serving'
        custom=''
        render('[data-fg-back]')
      }else if(fgBack!=null){
        id=undefined
        render(`[data-fg-id="${food.id}"]`)
        if(scroll==null)dialog.querySelector('[data-fg-id]:focus')?.scrollIntoView({block:'nearest'})
        else dialog.scrollTop=scroll
      }else if(fgCategory){
        categoryScroll=position
        category=fgCategory
        render('[data-fg-up]')
      }else if(fgUp!=null){
        const previous=category
        category=search=''
        render(`[data-fg-category="${previous}"]`)
        dialog.scrollTop=categoryScroll
      }else if(fgSort){
        sort=fgSort
        render('[data-fg-sort].active')
      }else if(fgMode){
        mode=fgMode
        category=search=''
        render('[data-fg-mode].active')
      }else if(fgLang){
        language=fgLang
        setLanguage(language)
        render('[data-fg-lang].active')
        dialog.scrollTop=position
      }else if(fgBasis){
        basis=fgBasis
        portion='serving'
        custom=''
        render('[data-fg-basis].active')
        dialog.scrollTop=position
      }else if(fgPortion){
        portion=fgPortion
        if(portion==='custom'&&custom==='')custom=String(reference().grams)
        render(portion==='custom'?'[data-fg-weight]':'[data-fg-portion].active')
        dialog.scrollTop=position
        if(portion==='custom')dialog.querySelector('[data-fg-weight]').select()
      }
    }
  }
  render(id?'[data-fg-back]':'[data-fg-mode].active')
}
