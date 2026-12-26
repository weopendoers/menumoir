import {checkEnvelope,journalLimit} from './api.mjs'
import {blocks,openLocal} from './local-journal.mjs'

// A copy of a large journal made without its Password. The index naming the
// blocks is encrypted, so the file carries every block saved under its salt.
// Leftover blocks can be among them, hence the larger file limit.
const type='menumoir-journal-blocks-v1'
export const blocksLimit=2*journalLimit
const start='{"type":"menumoir-journal-blocks'
// Also true for a copy cut off inside its first characters.
export const isBlocks=file=>file.startsWith(start)||!!file&&start.startsWith(file)
const damaged=()=>Error('This backup file is damaged or incomplete. Try another copy.')
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
async function digest(text){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}
const total=(index,rows)=>rows.reduce((sum,row)=>sum+row.data.length,index.length)
// Covers the index, count, order and every block, so damage shows before any
// Password is tried. The encryption itself proves who wrote the contents.
const manifest=(index,rows)=>digest(JSON.stringify([type,index,total(index,rows),rows.map(row=>[row.id,row.hash])]))

export async function copyBlocks(snapshot,io=blocks){
  const {blob:index,size}=JSON.parse(snapshot)
  const found=await io.matching(JSON.parse(index).salt)
  if(found.reduce((sum,[,data])=>sum+data.length,0)<size)
    throw Error('Part of this journal is missing from this browser, so a complete copy cannot be made. Check another tab or device where it is still open.')
  const rows=[]
  for(const [id,data] of found.sort(([a],[b])=>a<b?-1:1))rows.push({id,hash:await digest(data),data})
  const file=JSON.stringify({type,count:rows.length,size:total(index,rows),hash:await manifest(index,rows),index,blocks:rows})
  if(file.length>blocksLimit)throw Error('This journal is too large to copy while locked. Check another tab or device where it is still open.')
  return file
}

async function readBlocks(file){
  const {type:kind,count,size,hash,index,blocks:rows,...rest}=JSON.parse(file)
  if(kind!==type||Object.keys(rest).length||!Array.isArray(rows)||rows.length!==count)throw damaged()
  checkEnvelope(index)
  const {salt}=JSON.parse(index)
  let last=''
  for(const row of rows){
    if(Object.keys(row).length!==3||!uuid.test(row.id)||row.id<=last)throw damaged()
    last=row.id
    checkEnvelope(row.data)
    if(JSON.parse(row.data).salt!==salt||await digest(row.data)!==row.hash)throw damaged()
  }
  if(total(index,rows)!==size||await manifest(index,rows)!==hash)throw damaged()
  return {index,rows}
}
export async function openBlocks(file,pass){
  if(file.length>blocksLimit)throw Error('Encrypted file exceeds the size limit.')
  let copy
  try{copy=await readBlocks(file)}catch{throw damaged()}
  const saved=new Map(copy.rows.map(({id,data})=>[id,data]))
  try{
    return await openLocal(JSON.stringify({blob:copy.index,segmented:true}),pass,{read:ids=>ids.map(id=>saved.get(id))})
  }catch(error){
    if(error.wrongPassword||error.outdated)throw error
    throw damaged()
  }
}
