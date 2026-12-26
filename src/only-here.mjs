import {savedMeals} from './journal.mjs'

// Drive confirms a journal as a whole. Until the next confirmation, remember the
// random revision IDs of later saves, so the count also holds after reopening.
export function waitingRevisions(waiting=[],events,confirmed){
  const done=new Set(confirmed.map(event=>event.rev))
  return [...new Set([...waiting,...events.map(event=>event.rev)])].filter(rev=>!done.has(rev))
}

// Count a meal only if Drive has no version of it. Anything else is a change.
export function onlyHere(events,waiting){
  const pending=new Set(waiting),known=new Set(),touched=new Map()
  for(const {rev,id,value} of events){
    if(pending.has(rev))touched.set(id,value?.type==='setting')
    else known.add(id)
  }
  const saved=savedMeals(events)
  let meals=0,changes=false
  for(const [id,setting] of touched){
    if(setting||known.has(id))changes=true
    else if(saved.has(id))meals++
  }
  return {meals,changes}
}

export function onlyHereText({meals,changes,locked},drive=true){
  if(!meals&&!changes&&!locked)return ''
  // While the journal is locked, only the fact is known, not the number.
  const what=locked?'Some meals or changes':[meals&&meals+(meals===1?' meal':' meals'),changes&&(meals?'other changes':'Some changes')].filter(Boolean).join(' and ')
  const one=meals===1&&!changes
  // Without Drive, a downloaded backup can hold them too.
  return what+(one?' is ':' are ')+(drive?
    'only in this browser. Do not clear browser data until '+(one?'it is':'they are')+' synced.':
    'not in Google Drive. Do not clear browser data without an encrypted backup.')
}
