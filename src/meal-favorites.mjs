import {change,heads} from './core.mjs'
import {mealKey} from './meal-search.mjs'

// Each star has an independent record so offline changes to different foods
// merge. As with Overview, a v1 reader sees only an inactive schedule head.
const markerId=/^fa701701-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export function favoriteMealSource({id,value}){
  const source=value?.data?.favoriteMealV1
  if(markerId.test(id)&&value?.type==='setting'&&value.kind==='schedule'&&
    typeof source==='string'&&/^[0-9a-f-]{36}$/.test(source))return source
}

export function starMeal(sourceId){
  const random=crypto.randomUUID()
  const id='fa701701-'+random.slice(9,14)+'5'+random.slice(15)
  const marker=change([],id,{type:'setting',kind:'schedule',data:{favoriteMealV1:sourceId}})
  return [marker,change([marker],id,null)]
}

export function favoriteMeals(events,entries){
  const history=events.filter(row=>markerId.test(row.id))
  const sources=new Map()
  for(const row of history){
    const source=favoriteMealSource(row)
    if(source)sources.set(row.rev,source)
  }
  const stars=new Map()
  for(const head of heads(history)){
    // An unstar adds one more inactive child. Removing every observed star
    // also handles two offline writers starring the same variant.
    if(head.value!==null||head.parents.length!==1)continue
    const id=sources.get(head.parents[0])
    if(!id)continue
    if(!stars.has(id))stars.set(id,[])
    stars.get(id).push(head)
  }
  const byVariant=new Map(),foods=[]
  for(const meal of entries){
    if(!stars.has(meal.id)||meal.needsEstimate)continue
    const key=mealKey(meal)
    if(!byVariant.has(key)){
      foods.push(meal)
      byVariant.set(key,[])
    }
    byVariant.get(key).push(...stars.get(meal.id))
  }
  return {foods,byVariant}
}

export function unstarMeals(stars){
  return stars.map(head=>change([head],head.id,null))
}
