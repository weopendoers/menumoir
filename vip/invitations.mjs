import {activeGeneration} from './deletion.mjs'

const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')
export function generateCode(){
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  return hex(bytes).toUpperCase().match(/.{4}/g).join('-')
}
export async function codeHash(code){
  if(typeof code!=='string'||code.length>100)return null
  const clean=code.replace(/[\s-]/g,'').toUpperCase()
  if(!/^[0-9A-F]{32}$/.test(clean))return null
  const data=new TextEncoder().encode('Menumoir:invite:v1:'+clean)
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))
}
export async function issue(db,count){
  if(!Number.isInteger(count)||count<1||count>25)throw Error('Invalid count')
  const codes=Array.from({length:count},generateCode)
  const hashes=await Promise.all(codes.map(codeHash))
  await db.batch(hashes.map(hash=>db.prepare('INSERT INTO invitations(code_hash) VALUES (?)').bind(hash)))
  return codes
}
export async function member(db,id){
  return !!await db.prepare('SELECT 1 FROM invitations WHERE account_hash=?').bind(id).first()
}
export async function redeem(db,id,code,generation){
  const hash=await codeHash(code)
  if(!hash)return false
  // The predicate and UNIQUE account constraint are evaluated in one SQLite write.
  const result=await db.prepare(`UPDATE OR IGNORE invitations SET account_hash=?, redeemed_at=unixepoch()
    WHERE code_hash=? AND account_hash IS NULL AND ${activeGeneration}`).bind(id,hash,id,generation,id).run()
  return result.meta.changes===1
}
