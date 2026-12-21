import {createHash} from 'node:crypto'
import {combine} from '../src/core.mjs'
import {reportKinds} from '../src/web/reports.mjs'
import {periodDigest} from '../src/yummary-transfer.mjs'
import {reportContent} from '../src/web/health-summaries.mjs'
const hash=text=>createHash('sha256').update(text).digest('hex')
function stableID(label){
  const hex=hash('Menumoir:Yummary:v1:'+label)
  return [hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-')
}
export async function reportEvents(entries,reports){
  const events=[]
  for(const {report,stale} of reports){
    const {kind,from,to,generatedAt}=report
    if(!reportKinds.includes(kind)||![from,to].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d)))||
        from>to||!Number.isFinite(Date.parse(generatedAt))||typeof stale!=='boolean')throw Error('Invalid period')
    if(!stale&&entries.filter(e=>e.local.slice(0,10)>=from&&e.local.slice(0,10)<=to).length!==report.meals)
      throw Error('Period count mismatch')
    reportContent(report)
    const data={...report,importedMeals:await periodDigest(entries,report),importedStale:stale}
    const identity=hash(JSON.stringify(report))
    const id=stableID('id:'+identity)
    if(events.some(e=>e.id===id))throw Error('Duplicate source version.')
    events.push({id,rev:stableID('rev:'+identity),parents:[],edited:generatedAt,value:{type:'setting',kind:'report',data}})
  }
  if(!events.length)throw Error('No reports found.')
  return combine([],events)
}
