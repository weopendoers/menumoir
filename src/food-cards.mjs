// Refs index distinct meal names within one stamped week. Keep this ordering
// independent of locale, sync order, and the device's journal revision IDs.
const groups=['Fruit','Vegetables','Grains','Beans & soy','Meat, seafood & eggs','Dairy',
  'Nuts & seeds','Drinks','Supplements','Mixed dishes','Other']
const maxCards=16,maxNames=64
export const cardSchema={type:'array',maxItems:maxCards,items:{
  type:'object',additionalProperties:false,required:['name','zh','group','tip','tipZh','refs'],
  properties:{name:{type:'string'},zh:{type:'string'},group:{type:'string',enum:groups},
    tip:{type:'string'},tipZh:{type:'string'},refs:{type:'array',items:{type:'integer'}}},
}}

function weeklyGroups(entries,{from,to}){
  const grouped=new Map()
  for(const row of entries){
    const day=row.local.slice(0,10)
    if(day<from||day>to||row.needsEstimate||!row.name?.trim())continue
    const name=row.name.trim()
    if(!grouped.has(name))grouped.set(name,[])
    grouped.get(name).push(row)
  }
  return [...grouped].sort(([a,left],[b,right])=>right.length-left.length||(a<b?-1:a>b?1:0)).slice(0,maxNames)
}

export function weeklyFoods(entries,report){
  return weeklyGroups(entries,report).map(([name,rows],ref)=>{
    const days=Array(7).fill(0)
    for(const row of rows)days[(new Date(row.local.slice(0,10)).getUTCDay()+6)%7]++
    return {ref,name,days}
  })
}

const text=(value,max)=>typeof value==='string'&&!!value.trim()&&value.length<=max&&!/[<>\u0000-\u001f]/.test(value)
const key=name=>name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
export function validCards(cards,limit=maxNames){
  if(!Array.isArray(cards)||cards.length>maxCards)return false
  const seen=new Set()
  return cards.every(card=>{
    if(!card||!text(card.name,80)||!text(card.zh,80)||!groups.includes(card.group)||
      !text(card.tip,220)||!text(card.tipZh,220)||!Array.isArray(card.refs)||!card.refs.length||
      card.refs.length>limit||new Set(card.refs).size!==card.refs.length||
      !card.refs.every(n=>Number.isInteger(n)&&n>=0&&n<limit)||seen.has(key(card.name)))return false
    seen.add(key(card.name))
    return true
  })
}

// Treat the model output as untrusted. Keep the nutrition summary usable
// when an older provider omits the cards or returns invalid source references.
export function weeklyResult(cards,entries,report){
  const groups=weeklyGroups(entries,report)
  if(!validCards(cards,groups.length))return
  const accepted=[]
  let rejected=false
  for(const {name,zh,group,tip,tipZh,refs} of cards){
    const linked=refs.filter(ref=>!flavorOnly(groups[ref][0],name,zh))
    if(linked.length!==refs.length)rejected=true
    if(linked.length)accepted.push({name:name.trim(),zh:zh.trim(),group,tip,tipZh,refs:linked})
  }
  return {cards:accepted,rejected}
}

// A narrow veto for a flavor cut from a product. Never add a food here.
// A separate, explicit mention in the same entry can still support the card.
function flavorOnly(source,name,zh){
  const product=/\b(?:protein|powder|bar|shake|flavou?red|yogurt)\b/
  const modifier=/(?:味|蛋白|奶昔|酸奶)/
  const en=key(name),cn=key(zh)
  const parts=key(source).replace(/[-‐–—]/g,' ').split(/[,，、+;&]|\b(?:with|and|plus)\b/)
    .map(s=>s.trim().replace(/^\d+(?:\.\d+)?\s*(?:g|oz|克)?\s*/,''))
  if(parts.some(part=>part===en||part===cn))return false
  return parts.some(part=>!product.test(en)&&part.startsWith(en+' ')&&product.test(part.slice(en.length))||
    !modifier.test(cn)&&part.startsWith(cn)&&modifier.test(part.slice(cn.length)))
}

export const validWeek=({from,to})=>new Date(from).getUTCDay()===1&&Date.parse(to)-Date.parse(from)===6*86400000

export async function foodIndex(entries,reports,stale){
  const seen=new Set(),byId=new Map(),byRow=new Map(),labels=new Map(),weeks=[]
  const days=new Map()
  for(const row of entries){
    const day=row.local.slice(0,10)
    if(!days.has(day))days.set(day,[])
    days.get(day).push(row)
  }
  // Journal reports are newest first. Never revert to an older interpretation
  // when the latest weekly version was invalidated or omitted a food.
  for(const report of reports){
    const {from,to,analysis}=report
    if(report.kind!=='weekly'||!analysis||seen.has(from))continue
    seen.add(from)
    if(!analysis.foodCards?.length||!validWeek(report)||await stale(report))continue
    const rows=[]
    for(let day=Date.parse(from);day<=Date.parse(to);day+=86400000)
      rows.push(...(days.get(new Date(day).toISOString().slice(0,10))||[]))
    const grouped=weeklyGroups(rows,report)
    if(!validCards(analysis.foodCards,grouped.length))continue
    weeks.push(report)
    for(const {refs,name,zh,group,tip,tipZh} of analysis.foodCards){
      const label=key(name)
      if(!labels.has(label)){
        const id='ai-'+labels.size
        labels.set(label,id)
        byId.set(id,{id,name,zh,group,tip,tipZh})
      }
      const id=labels.get(label)
      for(const ref of refs)for(const row of grouped[ref][1]){
        if(!byRow.has(row))byRow.set(row,[])
        byRow.get(row).push(id)
      }
    }
  }
  return {byId,byRow,weeks}
}

export function foodRevision({weeks},{from,to,previous}){
  return weeks.filter(r=>r.from<=to&&r.to>=(previous?.from??from))
    .map(r=>r.from+'@'+r.generatedAt).sort().join(',')
}

const publicRow=({local,name,nutrients,needsEstimate})=>({local,name,nutrients:{...nutrients},needsEstimate})
export function guideData(entries,{byId,byRow}){
  const foods=new Map([...byId].map(([id,food])=>[id,{...food,logs:[]}]))
  const rows=entries.map(row=>{
    const entry=publicRow(row)
    for(const id of byRow.get(row)??[])foods.get(id).logs.push(entry)
    return entry
  })
  return {entries:rows,foods:[...foods.values()]}
}
