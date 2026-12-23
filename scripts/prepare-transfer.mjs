import {journalLimit} from '../src/api.mjs'
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {prepare} from '../src/transfer.mjs'
const [, ,code,email]=process.argv
if(!code||!email?.includes('@'))throw Error('Provide the receiving tab’s public code and destination email.')
const {entries}=JSON.parse(readFileSync(0,'utf8'))
const rows=entries.map(({id,name,notes,source,local,zone,offset,nutrients,needsEstimate})=>
  ({id,value:{name,notes,source,local,zone,offset,amounts:nutrients,needsEstimate}}))
const {file,digest}=await prepare(code,email,rows)
if(file.length>journalLimit)throw Error('Transfer too large.')
const path=join(mkdtempSync(join(tmpdir(),'menumoir-transfer-')),'meals.enc')
writeFileSync(path,file,{flag:'wx',mode:0o600})
const days=rows.map(r=>r.value.local.slice(0,10)).sort()
console.log({count:rows.length,from:days[0],through:days.at(-1),digest,path})
