import {nutrients} from './web/nutrients.mjs'
import {readBudget,usageRecords} from './usage.mjs'
import {view} from './journal.mjs'

// Restrict exports to the resolved journal view. Exclude drafts, connection
// details, API credentials, deleted records and the private edit history.
export function readableJournal(events,format){
  const {entries,values,reports,conflicts}=view(events)
  if(conflicts.size)throw Error('Resolve conflicting records before exporting, or download an encrypted backup.')
  if(format==='json'){
    const requests=usageRecords(events)
    const {version,...budget}=readBudget(events)
    const aiUsage=requests.length||version?{requests,budget}:undefined
    return JSON.stringify({entries,goals:values.goals||{},goalNote:values.goal||'',
    reportSchedule:values.schedule||null,reports,units:nutrients,aiUsage},null,2)
  }
  if(format!=='csv')throw Error('Unknown export format.')
  const keys=Object.keys(nutrients)
  const columns=['local','zone','offset','name','notes','source','needsEstimate']
  const rows=[columns.concat(keys.map(k=>k+' ('+nutrients[k].unit+')'))]
  for(const entry of entries)rows.push(columns.map(k=>entry[k]).concat(keys.map(k=>entry.nutrients[k])))
  return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n'
}
function cell(value){
  if(typeof value==='number')return String(value)
  let text=String(value??'')
  // Spreadsheet applications can evaluate formulas even in quoted fields.
  if(/^[\s\u0000-\u001f]*[=+@\-＝＋－＠]|^[\t\r\n]/u.test(text))text="'"+text
  return '"'+text.replaceAll('"','""')+'"'
}
