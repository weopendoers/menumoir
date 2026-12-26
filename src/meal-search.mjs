import {dateSearch} from './date-search.mjs'
// Sort once when the journal changes. A local timestamp, not the date of
// the last edit, determines the order for every search and page.
export const newestMealFirst=(a,b)=>b.local.localeCompare(a.local)||a.id.localeCompare(b.id)

export function mealKey({name,notes,nutrients}){
  return JSON.stringify([name,notes,Object.keys(nutrients).sort().map(key=>[key,nutrients[key]])])
}

function* matches(entries,{q,from,to,before,exclude,picker}){
  const dated=q?dateSearch(q):null
  for(const meal of entries){
    if(picker&&(meal.needsEstimate||meal.id===exclude))continue
    const day=meal.local.slice(0,10)
    if(from&&day<from||to&&day>to||before&&day>=before)continue
    if(q&&!dated?.(day)&&![meal.name,meal.notes,meal.zone,meal.local].join(' ').toLowerCase().includes(q))continue
    yield meal
  }
}

// The food log is a timeline. Keep every occurrence and page by whole days.
function logPage(results){
  const entries=[],days=new Set()
  let last
  for(const meal of results){
    const day=meal.local.slice(0,10)
    days.add(day)
    if(days.size>30)return {entries,before:last}
    entries.push(meal)
    last=day
  }
  return {entries,before:null}
}

function pickerPage(results,q,offset){
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('Check the meal search page.')
  const recent=[],others=[],names=new Set(),seen=new Set()
  const initial=!q&&!offset,end=offset+10
  for(const meal of results){
    const key=mealKey(meal)
    if(seen.has(key))continue
    seen.add(key)
    // Keep five different names handy. Show more still includes variants
    // skipped here, while a keyword search always follows timeline order.
    if(!q&&recent.length<5&&!names.has(meal.name)){
      names.add(meal.name)
      recent.push(meal)
    }else others.push(meal)
    if(!q&&recent.length<5)continue
    if(initial?others.length>0:recent.length+others.length>end)break
  }
  if(initial)return {entries:recent,more:others.length>0}
  const all=recent.concat(others)
  return {entries:all.slice(offset,end),more:all.length>end}
}

export function searchMeals(entries,params,picker=false){
  const q=(params.get('q')||'').trim().toLowerCase()
  const results=matches(entries,{q,picker,from:params.get('from'),to:params.get('to'),
    before:params.get('before'),exclude:params.get('exclude')})
  return picker?pickerPage(results,q,Number(params.get('offset'))):logPage(results)
}

// entries are already ordered newest first. Equal day counts retain that
// order, and identical copies on one local day contribute just once.
export function frequentMeals(entries,from,to){
  const groups=new Map()
  for(const meal of matches(entries,{from,to,picker:true})){
    const key=mealKey(meal),day=meal.local.slice(0,10)
    if(!groups.has(key))groups.set(key,{meal,days:0,last:null})
    const group=groups.get(key)
    if(group.last!==day){
      group.days++
      group.last=day
    }
  }
  return Array.from(groups.values()).filter(group=>group.days>=2)
    .sort((a,b)=>b.days-a.days).map(({meal,days})=>({...meal,days}))
}

export function reusePage(entries,params,mode,favorites,frequent){
  const starred=meal=>favorites.byVariant.has(mealKey(meal))
  if(mode==='recent'){
    const page=searchMeals(entries,params,true)
    return {...page,entries:page.entries.map(e=>({...e,favorite:starred(e)}))}
  }
  const offset=Number(params.get('offset'))
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('Check the meal search page.')
  const q=(params.get('q')||'').trim().toLowerCase()
  const foods=mode==='favorites'?favorites.foods:frequent
  const page=[]
  let skipped=0
  for(const meal of matches(foods,{q})){
    if(skipped++<offset)continue
    if(page.length===10)return {entries:page,more:true}
    page.push({...meal,favorite:starred(meal)})
  }
  return {entries:page,more:false}
}
