import {journalRecoveryProof} from '../../src/recovery-proof.mjs'

const sites=['https://menumoir-pwa-preview.pages.dev','https://menumoir.weopendoers.org']
const bytes=value=>new TextEncoder().encode(value)
const encode=value=>btoa(String.fromCharCode(...new Uint8Array(value)))
const decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0))
const random=size=>encode(crypto.getRandomValues(new Uint8Array(size)))
const hex=value=>Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('')
const version=/^[A-Za-z0-9+/]{22}==$/
const rawKey=/^[A-Za-z0-9+/]{43}=$/
const accountId=/^[a-f0-9]{64}$/
const revisionId=/^[a-f0-9-]{36}$/
const answerLimit=5
const windowSeconds=900
const reply=(body,status=200)=>Response.json(body,{status,headers:{
  'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'
}})
const deny=()=>reply({error:'denied'},403)
const conflict=()=>reply({error:'changed'},409)
const unavailable=()=>reply({error:'unavailable'},503)
const expired=()=>reply({error:'expired'},401)
const publicQuestions=rows=>rows.map(({id,question})=>({id,question}))
const validMaterial=(salt,raw)=>version.test(salt)&&typeof raw==='string'&&rawKey.test(raw)&&encode(decode(salt))===salt&&encode(decode(raw))===raw
const cleanAnswer=value=>typeof value==='string'&&value.length<=400?value.normalize('NFKC').trim():''
// Capitals and extra spaces do not matter. New answers are stored in this form.
const collapse=value=>value.replace(/\s+/g,' ')
const fold=value=>collapse(value).toLowerCase()
// Answers saved before this rule kept their capitals, and only a one-way check
// of them exists. Try the usual ways to write the same words, the typed one first.
// Saving three questions costs three checks, so this may cost no more.
function spellings(value){
  const lower=fold(value)
  const first=text=>text.replace(/^\p{L}/u,c=>c.toUpperCase())
  return [...new Set([value,lower,lower.split(' ').map(first).join(' '),first(lower)])].slice(0,3)
}
const now=()=>Math.floor(Date.now()/1000)

async function secrets(root){
  if(!accountId.test(root))throw Error()
  const derive=async(label)=>crypto.subtle.digest('SHA-256',bytes('Menumoir recovery v2 '+label+' '+root))
  const hmac=await crypto.subtle.importKey('raw',await derive('proof'),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
  const box=await crypto.subtle.importKey('raw',await derive('wrap'),'AES-GCM',false,['encrypt','decrypt'])
  const message=(...details)=>bytes(JSON.stringify(details))
  return {
    sign:async(...details)=>encode(await crypto.subtle.sign('HMAC',hmac,message(...details))),
    verify:(proof,...details)=>crypto.subtle.verify('HMAC',hmac,decode(proof),message(...details)),
    async seal(account,salt,raw){
      const iv=crypto.getRandomValues(new Uint8Array(12))
      return encode(iv)+'.'+encode(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:message(account,salt)},box,bytes(raw)))
    },
    async open(account,salt,capsule){
      const [iv,data]=capsule.split('.')
      return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:message(account,salt)},box,decode(data)))
    },
    async answer(value,salt){
      const peppered=await crypto.subtle.sign('HMAC',hmac,message('answer',value))
      const key=await crypto.subtle.importKey('raw',peppered,'PBKDF2',false,['deriveBits'])
      return encode(await crypto.subtle.deriveBits({name:'PBKDF2',salt:decode(salt),hash:'SHA-256',iterations:100000},key,256))
    }
  }
}

export function recoveryOrigin(request){
  const origin=new URL(request.url).origin
  return sites.includes(origin)&&request.headers.get('Origin')===origin?origin:null
}

export async function recoveryIdentity(secret,origin,permissionId,time=now(),generation=0){
  const account=hex(await crypto.subtle.digest('SHA-256',bytes('Menumoir Drive '+permissionId)))
  const box=await secrets(secret)
  const stamp=[account,time+600,random(18)]
  if(generation)stamp.push(generation)
  return {recoveryAccount:account,recoverySession:[...stamp,await box.sign('session',origin,...stamp)].join('.')}
}

async function verifiedSession(box,origin,token,account,time,generation){
  if(typeof token!=='string'||token.length>240)return false
  const parts=token.split('.'),proof=parts.pop()
  const [id,expires,nonce,issuer]=parts
  if((issuer??'0')!==String(generation)||parts.length!==(generation?4:3))return false
  return id===account&&Number(expires)>time&&Number(expires)<=time+605&&
    /^[A-Za-z0-9+/]{24}$/.test(nonce)&&rawKey.test(proof)&&
    box.verify(proof,'session',origin,id,Number(expires),nonce,...(generation?[generation]:[]))
}

const recoveryGeneration='COALESCE((SELECT generation FROM password_recovery_generations WHERE account=?),0)'
export async function eraseAccountRecovery(db,account,generation){
  await db.batch([
    db.prepare(`INSERT INTO password_recovery_generations(account,generation) VALUES (?,?)
      ON CONFLICT(account) DO UPDATE SET generation=excluded.generation
      WHERE password_recovery_generations.generation<excluded.generation`).bind(account,generation),
    db.prepare(`DELETE FROM password_recovery WHERE account=? AND ${recoveryGeneration}=?`).bind(account,account,generation)
  ])
}

async function verifier(box,answer){
  const salt=random(16)
  return {salt,folded:true,check:await box.sign('answer verifier',await box.answer(fold(answer),salt))}
}
async function matches(box,{salt,check,folded},answer){
  for(const value of folded?[fold(answer)]:spellings(answer))
    if(await box.verify(check,'answer verifier',await box.answer(value,salt)))return true
  return false
}

async function questionsFrom(box,inputs,previous){
  if(!Array.isArray(inputs)||inputs.length>3)return null
  const result=[]
  for(const item of inputs){
    const question=typeof item?.question==='string'?item.question.trim():''
    if(!question||question.length>160||result.some(row=>row.question.toLowerCase()===question.toLowerCase()))return null
    const old=previous.find(row=>row.id===item.id)
    const answer=cleanAnswer(item.answer)
    if(item.answer==null&&old?.question===question){
      if(result.some(row=>row.id===old.id))return null
      result.push(old)
    }else{
      if(!answer)return null
      result.push({id:crypto.randomUUID(),question,...await verifier(box,answer)})
    }
  }
  return result
}

export async function passwordRecovery(request,env,{origin=recoveryOrigin(request),time=now()}={}){
  if(request.method!=='POST'||!origin||request.headers.get('Content-Type')!=='application/json'||
    Number(request.headers.get('Content-Length'))>12000)return deny()
  if(!env.PASSWORD_RECOVERY_DB||!accountId.test(env.PASSWORD_RECOVERY_SECRET))return unavailable()
  try{
    const body=await request.text()
    if(body.length>12000)return deny()
    const data=JSON.parse(body)
    const {action,account,storage,version:salt,session,raw,revision,proof}=data
    if(typeof salt!=='string'||!version.test(salt)||encode(decode(salt))!==salt||typeof account!=='string'||!accountId.test(account)||
      !['local','drive'].includes(storage))return deny()
    const journal=storage+':'+salt
    const box=await secrets(env.PASSWORD_RECOVERY_SECRET)
    const db=env.PASSWORD_RECOVERY_DB
    const read=sql=>db.prepare(sql)
    const {generation}=await read(`SELECT ${recoveryGeneration} AS generation`).bind(account).first()
    const row=await read('SELECT * FROM password_recovery WHERE account=? AND version=?').bind(account,journal).first()
    const questions=row?JSON.parse(row.questions):[]
    if(['questions','answer','redeem'].includes(action)){
      if(!await verifiedSession(box,origin,session,account,time,generation))return expired()
      if(!row||!questions.length)return reply({questions:[]},action==='questions'?200:404)
      if(action==='questions')return reply({questions:publicQuestions(questions),revision:row.revision,
        retryAt:row.cooldown>time&&row.attempts>=answerLimit?row.cooldown:undefined})
      if(revision!==row.revision)return conflict()
      if(action==='redeem'){
        if(typeof data.capability!=='string'||!rawKey.test(data.capability))return deny()
        const cap=await box.sign('capability',origin,session,account,journal,revision,data.capability)
        // Consume and obtain the exact committed capsule in one statement.
        const used=await read(`UPDATE password_recovery SET capability=NULL, expires=0
          WHERE account=? AND version=? AND revision=? AND capability=? AND expires>?
          RETURNING capsule`).bind(account,journal,revision,cap,time).first()
        return used?reply({material:{salt,raw:await box.open(account,journal,used.capsule)}}):expired()
      }
      const question=questions.find(q=>q.id===data.question)
      const answer=cleanAnswer(data.answer)
      if(!question||!answer)return deny()
      // Reserve a slot before hashing. Concurrent requests and all questions
      // use the same counter, even across hosts and sign-in sessions.
      const reserved=await read(`UPDATE password_recovery SET
        attempts=CASE WHEN cooldown<=? THEN 1 ELSE attempts+1 END,
        cooldown=CASE WHEN cooldown<=? THEN ? ELSE cooldown END
        WHERE account=? AND version=? AND revision=? AND (cooldown<=? OR attempts<?)
        RETURNING cooldown`).bind(time,time,time+windowSeconds,account,journal,revision,time,answerLimit).first()
      if(!reserved)return reply({error:'cooldown',retryAt:row.cooldown>time?row.cooldown:time+windowSeconds},429)
      if(!await matches(box,question,answer))return reply({error:'answer'},422)
      const capability=random(32)
      const proof=await box.sign('capability',origin,session,account,journal,revision,capability)
      // The right answer is known now, so an older check can move to the new form.
      if(!question.folded)Object.assign(question,await verifier(box,answer))
      const issued=await read(`UPDATE password_recovery SET capability=?, expires=?, questions=?
        WHERE account=? AND version=? AND revision=? RETURNING revision`)
        .bind(proof,time+90,JSON.stringify(questions),account,journal,revision).first()
      return issued?reply({capability}):conflict()
    }

    if(!['owner','save','rotate','delete','cancel-enrollment'].includes(action)||typeof proof!=='string'||!rawKey.test(proof))return deny()
    const owner=await box.sign('owner',account,journal,proof)
    if(row&&!await box.verify(row.owner,'owner',account,journal,proof))return deny()
    if(action==='owner'){
      let attempt
      if(!row&&storage==='local'&&session&&await verifiedSession(box,origin,session,account,time,generation)){
        const id=crypto.randomUUID()
        attempt=id+'.'+await box.sign('enrollment',owner,id)
      }
      return reply({questions:publicQuestions(questions),revision:row?.revision??null,attempt})
    }
    // A timed-out save may still be waiting to insert. Only a receipt issued
    // for this journal can retire that attempt. It cannot retire the journal.
    let retiredAttempt=journal
    if(action==='cancel-enrollment'||action==='save'&&data.attempt!==undefined){
      const [id,signature,...extra]=typeof data.attempt==='string'?data.attempt.split('.'):[]
      if(storage!=='local'||!revisionId.test(id)||!rawKey.test(signature)||extra.length||
        !await box.verify(signature,'enrollment',owner,id))return deny()
      retiredAttempt='attempt:'+id
      if(action==='cancel-enrollment'){
        await read('INSERT OR IGNORE INTO password_recovery_retired(account,version) VALUES (?,?)')
          .bind(account,retiredAttempt).run()
        return reply({cancelled:true})
      }
    }
    if(action==='delete'){
      if(storage!=='local')return deny()
      if(!row)return reply({deleted:true})
      await db.batch([
        read(`INSERT OR IGNORE INTO password_recovery_retired(account,version)
          WITH RECURSIVE versions(version) AS (
            SELECT version FROM password_recovery WHERE account=? AND version=? AND owner=?
            UNION
            SELECT prior.version FROM password_recovery prior JOIN versions ON prior.successor=versions.version
              WHERE prior.account=?
          ) SELECT ?,version FROM versions`).bind(account,journal,owner,account,account),
        read(`DELETE FROM password_recovery WHERE account=? AND version IN (
          SELECT version FROM password_recovery_retired WHERE account=?)`).bind(account,account)
      ])
      return reply({deleted:true})
    }
    if(action==='rotate'){
      const next=data.next
      if(!row)return reply({questions:[]})
      if(!next||typeof next.salt!=='string'||!version.test(next.salt)||encode(decode(next.salt))!==next.salt||
        next.salt===salt||typeof next.proof!=='string'||!rawKey.test(next.proof))return deny()
      const nextJournal=storage+':'+next.salt
      if(row.successor===nextJournal){
        const latest=await read('SELECT owner, questions FROM password_recovery WHERE account=? AND version=?')
          .bind(account,nextJournal).first()
        return latest&&await box.verify(latest.owner,'owner',account,nextJournal,next.proof)?
          reply({questions:publicQuestions(JSON.parse(latest.questions))}):conflict()
      }
      if(row.successor||revision!==row.revision)return conflict()
      if(questions.length&&(!validMaterial(next.salt,next.raw)||next.proof!==await journalRecoveryProof(account,storage,next)))return deny()
      const nextOwner=await box.sign('owner',account,nextJournal,next.proof)
      const nextCapsule=questions.length?await box.seal(account,nextJournal,next.raw):null
      const nextRevision=crypto.randomUUID()
      // D1 batches commit atomically. Keep a tombstone for the original
      // version so an old owner proof cannot re-enroll it.
      const [inserted]=await db.batch([
        read(`INSERT OR IGNORE INTO password_recovery(account,version,revision,owner,questions,capsule,attempts,cooldown)
          SELECT account,?,?,?,questions,?,attempts,cooldown FROM password_recovery
          WHERE account=? AND version=? AND revision=? AND successor IS NULL`)
          .bind(nextJournal,nextRevision,nextOwner,nextCapsule,account,journal,row.revision),
        read(`UPDATE password_recovery SET successor=?, revision=?, questions='[]', capsule=NULL, capability=NULL, expires=0
          WHERE account=? AND version=? AND revision=? AND EXISTS(
            SELECT 1 FROM password_recovery WHERE account=? AND version=? AND revision=?)`)
          .bind(nextJournal,crypto.randomUUID(),account,journal,row.revision,account,nextJournal,nextRevision)
      ])
      return inserted.meta.changes===1?reply({questions:publicQuestions(questions)}):conflict()
    }
    if(row?.successor)return conflict()
    if(!row&&!await verifiedSession(box,origin,session,account,time,generation))return expired()
    if(revision!==(row?.revision??null)||revision!==null&&!revisionId.test(revision))return conflict()
    const prepared=await questionsFrom(box,data.questions,questions)
    if(!prepared)return reply({error:'questions'},400)
    const rev=crypto.randomUUID()
    if(prepared.length&&(!validMaterial(salt,raw)||proof!==await journalRecoveryProof(account,storage,{salt,raw})))return deny()
    const capsule=prepared.length?await box.seal(account,journal,raw):null
    const serialized=JSON.stringify(prepared)
    const saved=row?await read(`UPDATE password_recovery SET revision=?, questions=?, capsule=?, capability=NULL, expires=0
      WHERE account=? AND version=? AND revision=? AND owner=? RETURNING revision`)
      .bind(rev,serialized,capsule,account,journal,revision,owner).first():
      prepared.length?await read(`INSERT OR IGNORE INTO password_recovery(account,version,revision,owner,questions,capsule)
        SELECT ?,?,?,?,?,? WHERE ${recoveryGeneration}=?
          AND NOT EXISTS (SELECT 1 FROM password_recovery_retired WHERE account=? AND version IN (?,?))
        RETURNING revision`).bind(account,journal,rev,owner,serialized,capsule,account,generation,account,journal,retiredAttempt).first():{revision:null}
    return saved?reply({revision:saved.revision,questions:publicQuestions(prepared)}):conflict()
  }catch{return unavailable()}
}
