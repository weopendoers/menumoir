import {dateSearch,weekdaySearch} from './date-search.mjs'

// Text matches when it has every word of the search, in any order. A date in
// the search, such as "tofu Dec 23" or "soup yesterday", can match the day instead.
// A weekday matches its days as well as the text.
const fold=text=>text.normalize('NFKC').toLowerCase()
const bare=word=>word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'')
const joining=new Set(['on','in','at','from','for'])

// Find the longest run of words that reads as a date.
function datePart(words,locale,now){
  for(let size=Math.min(words.length,5);size;size--)for(let i=0;i+size<=words.length;i++){
    const onDay=dateSearch(words.slice(i,i+size).join(' '),locale,now)
    if(onDay)return {onDay,rest:words.toSpliced(i,size)}
  }
}
function wordCheck(word,locale){
  const onWeekday=weekdaySearch(word,locale)
  if(onWeekday)return (text,stamp)=>text.includes(word)||onWeekday(stamp)
  // "2 eggs" must not match a meal that only has 12 or 200 in its text.
  if(/^\d+$/.test(word)){
    const number=new RegExp('(?<!\\d)'+word+'(?!\\d)')
    return (text,stamp)=>number.test(text)||word.length===4&&stamp.startsWith(word)
  }
  // Part of a date or a time, such as 2026-12 or 18:45.
  const dated=/^\d{4}-|^\d{1,2}:\d{2}$/.test(word)
  return (text,stamp)=>text.includes(word)||dated&&stamp.includes(word)
}

// Returns a check for one text and its local date or date and time, such as
// "2026-12-23T18:45". Returns null for an empty search.
export function textSearch(query,{locale,now}={}){
  const words=fold(query).split(/\s+/).filter(Boolean)
  if(!words.length)return null
  const checks=list=>list.map(bare).filter(Boolean).map(word=>wordCheck(word,locale))
  const all=checks(words)
  const weekday=words.some(word=>weekdaySearch(bare(word),locale))
  const date=datePart(words,locale,now)??(weekday?{onDay:()=>true,rest:words}:null)
  const others=date&&checks(date.rest.filter(word=>!joining.has(word)))
  const phrase=words.join(' ')
  return (text,stamp='')=>{
    text=fold(text)
    if(all.length?all.every(check=>check(text,stamp)):text.includes(phrase))return true
    return Boolean(date?.onDay(stamp.slice(0,10))&&others.every(check=>check(text,stamp)))
  }
}
