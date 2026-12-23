import {journalLimit} from '../src/api.mjs'
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {reportEvents} from './archive-events.mjs'
import {prepareArchive} from '../src/transfer.mjs'
import {archivePacket,fingerprint} from '../src/yummary-transfer.mjs'
const [code,email]=process.argv.slice(2)
if(!code||!email?.includes('@'))throw Error('Provide the receiving tab’s public code and destination email.')
const {entries,goalNote,goals,reports}=JSON.parse(readFileSync(0,'utf8'))
const meals=entries.map(({id,nutrients,...row})=>({id,value:{...row,amounts:nutrients}}))
const packet=await archivePacket(await reportEvents(entries,reports),meals,goalNote,goals)
const file=await prepareArchive(code,email,packet)
if(file.length>journalLimit)throw Error('Archive too large.')
const path=join(mkdtempSync(join(tmpdir(),'menumoir-yummary-')),'reports.enc')
writeFileSync(path,file,{flag:'wx',mode:0o600})
console.log({reports:reports.length,meals:entries.length,targets:Object.keys(goals).length,sha256:await fingerprint(packet),path})
