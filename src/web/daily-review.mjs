import {nutrients} from './nutrients.mjs'
import {guide} from './nutrient-guide.mjs'
import {total,completeNutrient} from './ui.mjs'

const priority = ['fiber','protein','kcal','potassium','calcium','iron','magnesium','vitaminD','vitaminC']
const foodSuggestions = {
  protein:'If this repeats, include a protein source such as beans, tofu, eggs or fish in a meal.',
  fiber:'If this repeats, add beans, whole grains or fruit to a meal.',
  potassium:'If this repeats, consider foods such as beans, potatoes or yogurt.',
  calcium:'If this repeats, try a calcium-rich food such as yogurt, fortified soy drink or calcium-set tofu.',
  iron:'If this repeats, try iron-rich foods such as lentils, beans or meat.',
  magnesium:'If this repeats, consider nuts, seeds or beans.',
  vitaminD:'If this repeats, look for vitamin D on fortified food labels or include oily fish.',
  vitaminC:'If this repeats, add fruit or vegetables such as oranges, bell peppers or broccoli.',
  saturatedFat:'Try swapping some butter or fatty meat for unsaturated oils, beans or fish.',
  transFat:'Compare labels and choose a lower-trans-fat option where available.',
  addedSugar:'Compare added-sugar labels or try an unsweetened version.',
  cholesterol:'Review this alongside saturated fat and your overall eating pattern.',
  caffeine:'Check serving sizes and consider a lower-caffeine option, especially later in the day.',
}

function tip(key,direction,meal) {
  const description = meal ? meal.name+' '+meal.notes : ''
  if(key==='sodium'){
    if(/\b(?:sauce|dressing|marinade|soy sauce|pickles?)\b/i.test(description))
      return 'Check the sodium in the sauce, dressing or seasoning and try using less next time.'
    if(/\b(?:broth|ramen|soup|stock)\b/i.test(description))
      return 'Check the sodium in the broth or seasoning and consider a lower-sodium version.'
    return 'Compare sodium per serving on labels or use less salty seasoning next time.'
  }
  if(key==='kcal')
    return direction==='low'?'Check whether all meals and portions were logged. Compare several days before adjusting intake.':
      'Check portions and compare several days against your energy goal.'
  return foodSuggestions[key] || 'Compare several days and check serving estimates before changing your diet.'
}

export function reviewMeals(rows, goals, limit=3) {
  const checks = Object.entries(nutrients).flatMap(([key,nutrient])=>{
    const goal = goals[key] ?? nutrient.reference
    if(goal==null || nutrient.kind==='flexible') return []
    const value = total(rows,key)
    const recorded = rows.filter(meal=>meal.nutrients[key]!=null)
    const partial = !completeNutrient(rows,key)
    const [low,high] = Array.isArray(goal) ? goal : [goal,goal]
    const ceiling = nutrient.limit || nutrient.kind==='minimize'
    const customEnergy = key==='kcal' && Object.hasOwn(goals,key)
    const isHigh = value!=null && value>high && (ceiling || Array.isArray(goal) || (customEnergy && !partial && value>high*1.2))
    const isLow = value!=null && !partial && !ceiling && value<low && (Array.isArray(goal) || value<low*0.8)
    return [{key,goal,value,recorded,partial,low,high,isHigh,isLow,ceiling}]
  })
  const exceeds = checks.filter(c=>c.isHigh).sort((a,b)=>
    Number(!!b.ceiling)-Number(!!a.ceiling) || b.value/(b.high||1)-a.value/(a.high||1))
  const shortfalls = checks.filter(c=>c.isLow).sort((a,b)=>{
    const rank = key => priority.includes(key) ? priority.indexOf(key) : priority.length
    return rank(a.key)-rank(b.key) || a.value/a.low-b.value/b.low
  })
  const findings = [...exceeds,...shortfalls].slice(0,limit).map(check=>{
    const {key,value,recorded,partial,isHigh,ceiling,goal,high,low}=check
    const meal = isHigh ? recorded.reduce((a,b)=>a.nutrients[key]>=b.nutrients[key]?a:b) : null
    return {key,value,partial,meal,mealValue:meal?.nutrients[key],bound:isHigh?high:low,
      direction:isHigh?'high':'low',ceiling:Boolean(ceiling),
      comparison:isHigh?(ceiling?'above the limit':Array.isArray(goal)?'above the range':'above your goal'):
        Array.isArray(goal)?'below the range':Object.hasOwn(goals,key)?'below your goal':'below the reference',
      tip:tip(key,isHigh?'high':'low',meal)}
  })
  return {findings,omitted:exceeds.length+shortfalls.length-findings.length,
    gaps:checks.filter(c=>c.partial).length, anyData:rows.some(meal=>Object.keys(meal.nutrients).length>0)}
}

const nutrientWords = {
  kcal:/\b(?:calories?|kcal|weight (?:loss|gain)|lose weight|gain weight)\b|热量|卡路里|减重|减肥|增重/i,
  protein:/\b(?:proteins?|muscle)\b|蛋白|增肌/i,
  fiber:/\b(?:fib(?:er|re)|bowel regularity)\b|纤维|排便/i,
  sodium:/\b(?:salt|sodium|blood pressure)\b|盐|钠|血压/i,
  addedSugar:/\b(?:added sugars?|sugar|sweets?|sweetened)\b|糖/i,
  saturatedFat:/\b(?:saturated fat|ldl)\b|饱和脂肪/i,
}
const foodHabits = [
  ['Vegetables',/\b(?:vegetables?|veggies?|greens)\b|蔬菜|青菜/i,/\b(?:broccoli|carrots?|spinach|kale|cabbage|lettuce|bok choy|vegetables?|veggies?|greens|cauliflower|zucchini|cucumbers?)\b|西兰花|胡萝卜|菠菜|卷心菜|白菜|生菜|蔬菜|青菜|黄瓜/i],
  ['Fruit',/\bfruits?\b|水果/i,/\b(?:fruits?|apples?|bananas?|berries|oranges?|pears?|mango(?:es)?|grapes?|blueberries|strawberries)\b|水果|苹果|香蕉|葡萄|橙子|梨|芒果|草莓|蓝莓/i],
  ['Whole grains',/\b(?:whole grains?|oats?|oatmeal|brown rice)\b|全谷|燕麦|糙米/i,/\b(?:whole[- ]grain|whole wheat|oats?|oatmeal|brown rice|quinoa|barley)\b|全谷|全麦|燕麦|糙米|藜麦|大麦/i],
  ['Beans, lentils or tofu',/\b(?:beans?|lentils?|legumes?|chickpeas?)\b|豆类|扁豆|鹰嘴豆/i,/\b(?:beans?|lentils?|legumes?|chickpeas?|edamame|tofu)\b|豆类|扁豆|鹰嘴豆|毛豆|豆腐/i],
]

export function goalFocus(note) {
  const words=note.toLowerCase().replace(/[^a-z0-9]+/g,' ')
  const keys=Object.entries(nutrients).filter(([key,nutrient])=>{
    if(nutrientWords[key])return nutrientWords[key].test(note)
    const name=nutrient.name.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
    const chinese=guide[key][0].split('（')[0]
    return (name.length>3&&new RegExp('\\b'+name+'\\b').test(words))||note.includes(chinese)
  }).map(([key])=>key)
  return {
    keys,
    habits:foodHabits.filter(([,goal])=>goal.test(note)).map(([name])=>name),
    timing:/\b(?:regular meals?|meal timing|late[- ]night|eat earlier|eating window)\b|规律饮食|规律进餐|定时|夜宵|吃得早/i.test(note),
  }
}

export function goalSuggestion(focus,days) {
  const unmeasured=focus.keys.find(key=>!days.some(day=>Object.hasOwn(day.values,key)))
  if(unmeasured)return `For your goal, record ${nutrients[unmeasured].name.toLowerCase()} from labels or serving estimates when available.`
  if(focus.habits.length)return 'For your food goal, name the relevant foods and portions in the meal log so you can track how often they appear.'
  if(focus.timing)return 'For your timing goal, record each meal at the time you ate it.'
  return ''
}

export function mealHabits(rows) {
  return foodHabits.filter(([, ,food])=>rows.some(meal=>food.test(meal.name+' '+meal.notes))).map(([name])=>name)
}

export function goalProgress(focus, days) {
  const lines=focus.keys.map(key=>{
    const withData=days.filter(day=>Object.hasOwn(day.values,key))
    if(!withData.length)return nutrients[key].name+' has no logged values.'
    const flagged=withData.filter(day=>day.flags.some(flag=>flag.key===key)).length
    const assessed=withData.filter(day=>day.complete.includes(key)||day.flags.some(flag=>flag.key===key)).length
    if(!assessed)return nutrients[key].name+' is only partially logged.'
    if(days.length===1 && flagged){
      const flag=withData[0].flags.find(flag=>flag.key===key)
      return `${nutrients[key].name} was ${flag.comparison}.`
    }
    if(days.length===1)return `${nutrients[key].name} logged at ${withData[0].values[key].toLocaleString('en-US',{maximumFractionDigits:1})} ${nutrients[key].unit}.`
    return `${nutrients[key].name} flagged on ${flagged} of ${assessed} assessed ${assessed===1?'day':'days'}.`
  })
  lines.push(...focus.habits.map(name=>{
    const count=days.filter(day=>day.habits.includes(name)).length
    return `${name} mentioned on ${count} of ${days.length} logged ${days.length===1?'day':'days'}.`
  }))
  if(focus.timing)lines.push('Use the first and last logged meal times to check your timing goal.')
  return lines.slice(0,3).join(' ') || 'Set a daily target or log a measurable food habit to track progress toward this goal.'
}

export function reviewDay(rows, goals) {
  const {findings,gaps}=reviewMeals(rows,goals,Infinity)
  const values=Object.fromEntries(Object.keys(nutrients).flatMap(key=>{
    const value=total(rows,key)
    return value==null?[]:[[key,value]]
  }))
  const hours=rows.map(row=>row.local.slice(11,16)).sort()
  return {
    count:rows.length,first:hours[0],last:hours.at(-1),habits:mealHabits(rows),values,gaps,
    complete:Object.keys(values).filter(key=>completeNutrient(rows,key)),
    flags:findings.map(({meal,...flag})=>({...flag,meal:meal?.name})),
  }
}
