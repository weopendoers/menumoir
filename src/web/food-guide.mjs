import {foodCatalog,recognizeFoods,singleFood} from './food-profile.mjs'
import {guide} from './nutrient-guide.mjs'
import {nutrients} from './nutrients.mjs'
import {addDays,esc,icon,num,today} from './ui.mjs'

const keys=['kcal','protein','carbs','fat','fiber','sodium']
const fruit='https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/raw-fruits-poster-text-version-accessible-version'
const vegetable='https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/nutrition-information-raw-vegetables'
// Published rounded values per edible raw portion, in the units in nutrients.mjs.
// Keep the source serving as the denominator even when showing another weight.
const examples={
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

export function guideIndex(entries,end=today()){
  const start=addDays(end,-29)
  const index=new Map(foodCatalog.map(food=>[food.id,{...food,logs:[],days:new Set()}]))
  for(const row of entries){
    const day=row.local.slice(0,10)
    if(row.needsEstimate||day>end)continue
    const ids=recognizeFoods(row.name)
    for(const id of ids){
      const food=index.get(id)
      food.logs.push({row,ids})
      if(day>=start)food.days.add(day)
    }
  }
  for(const food of index.values())food.logs.sort((a,b)=>b.row.local.localeCompare(a.row.local))
  return index
}

export function foodList(index,mode,search,zh){
  const query=search.normalize('NFKC').trim().toLowerCase()
  const aliases=recognizeFoods(query)
  const foods=[...index.values()].filter(food=>{
    if(mode==='frequent'&&!food.days.size||mode==='recent'&&!food.logs.length)return false
    return food.name.toLowerCase().includes(query)||food.zh.includes(query)||aliases.includes(food.id)
  })
  const latest=food=>food.logs[0].row.local.slice(0,10)
  foods.sort((a,b)=>(mode==='frequent'?b.days.size-a.days.size:mode==='recent'?latest(b).localeCompare(latest(a)):0)||
    label(a,zh).localeCompare(label(b,zh),zh?'zh':'en'))
  if(!foods.length)return '<p class="fg-empty" role="status">'+(zh?'未找到食物。试试“全部食物”，或在记录名称中注明食材。':'No matches. Try All foods or include ingredients in your entry names.')+'</p>'
  return foods.map(food=>{
    const subtitle=mode==='recent'?latest(food)+' · '+countText(food.logs.length,zh):
      food.days.size?daysText(food.days.size,zh)+(zh?' · 近 30 天':' · Last 30 days'):
      food.logs.length?(zh?'最近记录于 ':'Last logged ')+latest(food):(zh?'尚无相关记录':'No matching entries')
    return `<button type="button" class="fg-item" data-fg-id="${food.id}"><span><b>${label(food,zh)}</b>
      <small>${subtitle}</small></span>${icon('ChevronRight',17)}</button>`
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
  for(const {row} of food.logs){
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
    const formatted=value==null?'—':(value>0&&value<0.01?'&lt;0.01':num(value))+' '+nutrients[key].unit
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

function pairings(food,index,zh){
  const counts=new Map()
  for(const {ids} of food.logs)for(const id of ids)if(id!==food.id)counts.set(id,(counts.get(id)??0)+1)
  return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([id,n])=>
    label(index.get(id),zh)+' ('+n+')').join(zh?'、':', ')
}

function history(food,index,zh){
  if(!food.logs.length)return `<p>${zh?'还没有匹配的饮食记录。':'No matching entries yet.'}</p>`
  const pairs=pairings(food,index,zh)
  const weights=food.logs.map(({row})=>weighed(row,food.id)).filter(Boolean).sort((a,b)=>a-b)
  const mid=Math.floor(weights.length/2)
  const median=weights.length?(weights[mid]+weights[weights.length-1-mid])/2:null
  return `<p>${zh?'近 30 天记录了 ':'Last 30 days · '}${daysText(food.days.size,zh)} · ${zh?'累计 ':'All time · '}${countText(food.logs.length,zh)}</p>
    ${weights.length?`<p>${zh?'单项记录重量中位数':'Median weight in single-food entries'} · ${num(median)} g (${countText(weights.length,zh)})</p>`:''}
    ${pairs?`<p>${zh?'同条记录出现的食物及次数':'In the same entries'} · ${pairs}</p>`:''}
    <details><summary>${zh?'最近的相关记录':'Recent matching entries'}${icon('ChevronDown',16)}</summary>
      ${food.logs.slice(0,10).map(({row})=>`<button type="button" class="fg-item" data-fg-day="${esc(row.local.slice(0,10))}">
        <span>${esc(row.name)}<small>${esc(row.local.slice(0,16).replace('T',' '))}</small></span>${icon('ChevronRight',16)}</button>`).join('')}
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

export function foodDetail(food,index,zh,portion='serving',custom=''){
  const tip=tips[food.group]
  const ref=referenceFor(food,zh)
  const explain=tip.slice(4).map(key=>`<details><summary>${zh?guide[key][0]:nutrients[key].name}${icon('ChevronDown',15)}</summary>
    <p>${guide[key][zh?2:1]}</p></details>`).join('')
  return `<h3 class="fg-title">${label(food,zh)}${zh?' <small lang="en">'+food.name+'</small>':''}</h3>
    <p>${zh?'比较不同做法时，可留意':'When comparing preparations, check '}${zh?tip[1]+'。':tip[0].toLowerCase()+'.'}</p>
    <h3>${zh?'营养成分与份量':'Nutrition and portions'}</h3>
    ${ref?portions(ref,zh,portion,custom):`<p>${missingPortion(food,zh)}</p>`}
    <h3>${zh?'如何估算':'How to estimate'}</h3><p>${estimateExample(ref,zh)}</p>
    <h3>${zh?'烹调与配料':'Preparation matters'}</h3><p>${tip[zh?3:2]}</p>
    <h3>${zh?'营养素指南':'Nutrient guide'}</h3>${explain}
    <h3>${zh?'你的饮食记录':'In your journal'}</h3>${history(food,index,zh)}
    <p class="guide-sources foot">${zh?'资料来源':'Sources'} · ${sources(ref,zh)}</p>`
}

export function openFoodGuide({modal,dialog,entries,language='en',setLanguage,onDay,id}){
  const index=guideIndex(entries)
  let mode=id&&!index.get(id)?.days.size?'recent':'frequent'
  let search='',portion='serving',custom='',scroll
  function render(focus){
    const zh=language==='zh'
    const food=index.get(id)
    const title=zh?'食物指南':'Food guide'
    const searchTitle=zh?'搜索食物':'Search foods'
    const modes=zh?{frequent:'常吃',recent:'最近',all:'全部食物'}:{frequent:'Frequent',recent:'Recent',all:'All foods'}
    const list=()=>foodList(index,mode,search,zh)
    modal(title,`<section class="food-guide" lang="${zh?'zh-Hans':'en'}">
      <div class="fg-toolbar">${food?`<button type="button" class="link" data-fg-back>${icon('ArrowLeft',16)}${zh?'食物列表':'Food list'}</button>`:''}
        ${choices('lang',{en:'English',zh:'中文'},language,'Language / 语言')}</div>
      ${food?foodDetail(food,index,zh,portion,custom):`
        <label class="search">${icon('Search',18)}
          <input type="search" placeholder="${searchTitle}" aria-label="${searchTitle}" data-fg-search value="${esc(search)}">
        </label>
        ${choices('mode',modes,mode,zh?'浏览食物':'Browse foods')}
        <p>${zh?'根据记录名称识别食物，可能有遗漏或误判。':'Matches come from entry names and may miss or misidentify foods.'}</p>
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
        select('[data-fg-grid]').innerHTML=nutrientGrid(referenceFor(food,zh),el.valueAsNumber,zh)
      }
    }
    root.onclick=event=>{
      const button=event.target.closest('button')
      if(!button)return
      const {fgId,fgBack,fgMode,fgLang,fgPortion,fgDay}=button.dataset
      const position=dialog.scrollTop
      if(fgDay)return onDay(fgDay)
      if(fgId){
        scroll=position
        id=fgId
        portion='serving'
        custom=''
        render('[data-fg-back]')
      }else if(fgBack!=null){
        id=undefined
        render(`[data-fg-id="${food.id}"]`)
        if(scroll==null)dialog.querySelector('[data-fg-id]:focus')?.scrollIntoView({block:'nearest'})
        else dialog.scrollTop=scroll
      }else if(fgMode){
        mode=fgMode
        render('[data-fg-mode].active')
      }else if(fgLang){
        language=fgLang
        setLanguage(language)
        render('[data-fg-lang].active')
        dialog.scrollTop=position
      }else if(fgPortion){
        portion=fgPortion
        if(portion==='custom'&&custom==='')custom=String(referenceFor(food,zh).grams)
        render(portion==='custom'?'[data-fg-weight]':'[data-fg-portion].active')
        dialog.scrollTop=position
        if(portion==='custom')dialog.querySelector('[data-fg-weight]').select()
      }
    }
  }
  render(id?'[data-fg-back]':'[data-fg-mode].active')
}
