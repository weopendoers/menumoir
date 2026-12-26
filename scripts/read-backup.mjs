// Offline only. No account lookup, provider modules invoked or key export.
import {statSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline/promises'
import {Writable} from 'node:stream'
import {journalLimit,checkEnvelope} from '../src/api.mjs'
import {backupLimit,openBackup} from '../src/journal-backup.mjs'
import {view} from '../src/journal.mjs'
import {readableJournal} from '../src/exports.mjs'
import {readChats} from '../src/chat-backup.mjs'

export async function inspectBackup(kind,file,pass){
  if(kind==='chats'){
    checkEnvelope(file)
    const history=await readChats(file,pass)
    return {
      counts:{chats:history.chats.length,turns:history.chats.reduce((n,c)=>n+c.turns.length,0),deletions:history.deleted.length},
      json:()=>JSON.stringify(history,null,2)
    }
  }
  if(kind!=='journal')throw Error('Choose journal or chats.')
  const {events}=await openBackup(file,pass)
  const {entries,reports,conflicts,unusable}=view(events)
  return {
    counts:{revisions:events.length,meals:entries.length,reports:reports.length,conflicts:conflicts.size,incompatible:unusable.size},
    json:()=>readableJournal(events,'json')
  }
}
async function prompt(){
  if(!process.stdin.isTTY)throw Error('Use an interactive terminal.')
  const output=new Writable({write(_chunk,_encoding,done){done()}})
  const rl=createInterface({input:process.stdin,output,terminal:true,historySize:0})
  rl.once('SIGINT',()=>rl.close())
  try{
    process.stderr.write('Original Password or recovery key (hidden): ')
    return await rl.question('')
  }finally{rl.close();process.stderr.write('\n')}
}
async function main([kind,path,flag,out,...extra]){
  if(!['journal','chats'].includes(kind)||!path||extra.length||
     (flag!==undefined&&(flag!=='--write-json'||!out))){
    console.error('Usage: node scripts/read-backup.mjs journal|chats FILE [--write-json NEW_FILE]')
    process.exitCode=2
    return
  }
  const stat=statSync(path)
  if(!stat.isFile()||stat.size>(kind==='chats'?journalLimit:backupLimit))throw Error()
  if(out)console.error('Warning: this writes private, unencrypted JSON.')
  const file=readFileSync(path,'utf8')
  const result=await inspectBackup(kind,file,await prompt())
  console.log('Verified',kind,JSON.stringify(result.counts))
  if(out)writeFileSync(out,result.json(),{flag:'wx',mode:0o600})
}
if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  main(process.argv.slice(2)).catch(()=>{
    console.error('Unable to finish. Check the file type, Password or recovery key, supported version and size. For JSON, resolve conflicts first and choose a new, writable path.')
    process.exitCode=1
  })
}
