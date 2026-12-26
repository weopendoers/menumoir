import {addDays,today} from './web/ui.mjs'

// Read a whole search such as "Dec 23", "12/23" or "23 décembre 2026" as a
// date. Numbers follow the visitor's usual order. The other order is used only
// when theirs is impossible, so an ambiguous date never matches two days.
const english='en-US'
const months=Array.from({length:12},(_,i)=>new Date(Date.UTC(2024,i,15)))
const clean=text=>text.normalize('NFKC').toLowerCase().replaceAll('.','').trim()
const conventions=new Map()

function convention(locale){
  if(conventions.has(locale))return conventions.get(locale)
  const numeric=new Intl.DateTimeFormat(locale,{timeZone:'UTC',day:'numeric',month:'numeric',year:'numeric'}).formatToParts(months[0])
  const names=months.map(date=>{
    const found=new Set()
    for(const tag of [locale,english])for(const month of ['long','short'])for(const day of [undefined,'numeric']){
      const part=new Intl.DateTimeFormat(tag,{timeZone:'UTC',month,day}).formatToParts(date).find(p=>p.type==='month')
      found.add(clean(part.value))
    }
    return [...found].filter(name=>/^\p{L}/u.test(name))
  })
  const at=type=>numeric.findIndex(part=>part.type===type)
  const result={names,dayFirst:at('day')<at('month'),dots:numeric.some(part=>part.type==='literal'&&part.value.includes('.'))}
  conventions.set(locale,result)
  return result
}

function dateMatch(year,month,day){
  // A leap year accepts February 29 when no year was given.
  if(!(month>=1&&month<=12)||day!==undefined&&!(day>=1&&day<=new Date(Date.UTC(year??2024,month,0)).getUTCDate()))return null
  const two=n=>String(n).padStart(2,'0')
  const rest='-'+two(month)+(day===undefined?'':'-'+two(day))
  return date=>(year===undefined||date.startsWith(year+'-'))&&date.slice(4,day===undefined?7:10)===rest
}
const fullYear=text=>text===undefined?undefined:Number(text.length===2?'20'+text:text)

function numericDate(q,{dayFirst,dots}){
  const cjk=q.match(/^(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(?:(\d{1,2})\s*[日号]?)?$/)
  if(cjk)return dateMatch(fullYear(cjk[1]),Number(cjk[2]),cjk[3]&&Number(cjk[3]))
  const iso=q.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/)
  if(iso)return dateMatch(Number(iso[1]),Number(iso[3]),Number(iso[4]))
  const parts=q.match(dots?/^(\d{1,2})([/.])(\d{1,2})(?:\2(\d{4}|\d{2})?)?$/:/^(\d{1,2})(\/)(\d{1,2})(?:\/(\d{4}|\d{2}))?$/)
  if(!parts)return null
  const [first,second,year]=[Number(parts[1]),Number(parts[3]),fullYear(parts[4])]
  const [month,day]=dayFirst?[second,first]:[first,second]
  return dateMatch(year,month,day)||dateMatch(year,day,month)
}

function namedDate(q,{names}){
  const words=clean(q).replace(/[,،]/g,' ').split(/\s+/).filter(word=>!['of','de','del','the'].includes(word))
  const text=words.filter(word=>/^\p{L}/u.test(word))
  const numbers=words.filter(word=>!text.includes(word)).map(word=>word.match(/^(\d{1,4})(?:st|nd|rd|th|er|º|ª)?$/)?.[1])
  if(text.length!==1||numbers.length>2||numbers.includes(undefined))return null
  const [word]=text
  const found=names.flatMap((list,i)=>list.some(name=>name===word||word.length>2&&name.startsWith(word))?[i+1]:[])
  const exact=names.findIndex(list=>list.includes(word))+1
  const month=exact||(found.length===1?found[0]:0)
  if(!month)return null
  const years=numbers.filter(n=>n.length===4),days=numbers.filter(n=>n.length<3)
  if(years.length>1||days.length>1||years.length+days.length!==numbers.length)return null
  // Short words such as "may" or "mar" also start food names. Use them only with a number.
  if(!numbers.length&&(!exact||word.length<4))return null
  return dateMatch(fullYear(years[0]),month,days[0]&&Number(days[0]))
}

// Today and yesterday, in English and the visitor's language.
function relativeDay(q,locale,now){
  const word=clean(q)
  const back=[0,1].find(days=>[locale,english].some(tag=>
    clean(new Intl.RelativeTimeFormat(tag,{numeric:'auto'}).format(-days,'day'))===word))
  if(back===undefined)return null
  const wanted=addDays(now,-back)
  return date=>date.startsWith(wanted)
}

// A weekday such as "Wed", "Wednesdays" or "mercredi", in English and the visitor's language.
// Very short names, such as "Do" or a single character, also mean other things.
const weekdays=new Map()
export function weekdaySearch(q,locale=globalThis.navigator?.language||english){
  if(!weekdays.has(locale))weekdays.set(locale,Array.from({length:7},(_,day)=>{
    const names=[locale,english].flatMap(tag=>['long','short'].map(weekday=>
      clean(new Intl.DateTimeFormat(tag,{timeZone:'UTC',weekday}).format(Date.UTC(2023,0,1+day)))))
    return names.filter(name=>name.length>(/[a-z]/.test(name)?2:1))
  }))
  const word=clean(q),stem=word.replace(/s$/,'')
  const list=weekdays.get(locale)
  let day=list.findIndex(names=>names.includes(word))
  // English plurals and longer short forms: Sundays, Tues, Weds, Thurs.
  if(day<0)day=list.findIndex(names=>names.slice(-2).includes(stem)||stem==='thur'&&names.includes('thu'))
  return day<0?null:date=>new Date(date.slice(0,10)).getUTCDay()===day
}

export function dateSearch(q,locale=globalThis.navigator?.language||english,now=today()){
  const rules=convention(locale)
  return relativeDay(q,locale,now)||numericDate(q.normalize('NFKC').trim(),rules)||namedDate(q,rules)
}
