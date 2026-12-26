// What happened to the journal in Google Drive, and what the person can do.
// Nothing here acts alone. A lost folder can also be a moved one, another
// account, or data that the person removed on purpose.
export function driveLoss(error){
  const {trash,gone}=error
  const kind=error.other?'other':trash?'trash':gone?gone.all?'gone':'part':error.missing?'missing':''
  return kind?{kind,...(trash?{what:trash.what}:{}),...(trash||gone?{ids:(trash||gone).ids}:{})}:null
}
const lead=({kind,what})=>({
  gone:'Your Drive copy is gone.',
  part:'Some Menumoir files in Google Drive are gone.',
  trash:'The '+what+' is in Trash in Google Drive.',
  other:'Google Drive now holds another journal with its own Password.',
  missing:'A Menumoir folder or file is missing or moved in Google Drive.'
})[kind]
export const nextStep=({kind})=>({
  gone:'Make a new copy in Google Drive?',
  part:'Add what is missing to Google Drive again?',
  trash:'Put it back from Trash? Everything in it comes back.',
  other:'To join both, stop Drive sync, choose Google Drive again and enter that Password.',
  missing:'Move it back to its place, then choose Sync now.'
})[kind]
export const repairLabel=loss=>({gone:'Make a new copy',part:'Add what is missing',trash:'Put it back from Trash'})[loss?.kind]||''
export function lossText(loss,meals){
  const safe=meals?(meals===1?'Your 1 meal is':'Your '+meals+' meals are')+' safe in this browser.':'Your journal is safe in this browser.'
  return lead(loss)+' '+safe+' '+nextStep(loss)
}
// Before the journal is open. Only this browser is known here, never what
// another device or a backup file holds.
export function lossAtLogin(loss,saved){
  if(saved)return lead(loss)+' Your journal is safe in this browser. Unlock it to go on.'
  const here=lead(loss).slice(0,-1)+', and this device has no copy. '
  const devices='Open Menumoir on your other devices first. One of them may still have your meals. '
  return here+({
    gone:devices+'If you have a backup file, start a new journal and import it there.',
    part:devices+'Or enter your Password to open what is left.',
    trash:'Put it back to open your journal.'
  })[loss.kind]
}
// Drive no longer confirms any meal, so all of them count. While the journal is
// locked, `meals` is unknown and no number is shown.
export function lossWarning(loss,meals,advice=' Do not clear browser data.'){
  const all=meals===1?'your 1 meal is':meals?'your '+meals+' meals are':'your journal is'
  const what=['part','missing'].includes(loss.kind)?'some meals may be only in this browser':all+' only in this browser'
  const text=loss.kind==='trash'?'Until it is put back, '+what:what[0].toUpperCase()+what.slice(1)
  return lead(loss)+' '+text+'.'+advice
}
// What Google Drive holds for a journal that no longer syncs. A lost copy has
// its own warning.
export function driveKeeps(proof){
  const at=new Date(proof?.lost?NaN:proof?.at)
  return Number.isFinite(at.getTime())?'Google Drive keeps your meals up to '+at.toLocaleString([],{dateStyle:'medium',timeStyle:'short'})+'.':''
}
