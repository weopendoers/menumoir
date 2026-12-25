import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../functions/oauth/session.js'
import {envelope} from '../functions/oauth/deletion-auth.js'
import {recoveryIdentity} from '../functions/lib/password-recovery.js'
import {drive} from '../src/drive.mjs'
import {keepGrant,takeGrant} from '../src/accounts.mjs'
import {gemini,geminiBody} from '../src/gemini.mjs'
const origin='https://menumoir.weopendoers.org'
const preview='https://menumoir-pwa-preview.pages.dev'
const env={GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'dummy-private'}
const auth={code:'fiction',verifier:'d'.repeat(64)}
const request=(body,from=origin,site=origin)=>new Request(site+'/oauth/session',{method:'POST',
  headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)})

test('PKCE exchange issues a sealed ticket usable only at the configured origin',async()=>{
  const response=await session(request(auth),env,async(url,{body})=>{
    assert.equal(body.get('code_verifier'),auth.verifier)
    assert.equal(body.get('redirect_uri'),origin+'/oauth-return')
    return Response.json({access_token:'short',expires_in:3600,scope:'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',refresh_token:'dummy-refresh'})
  })
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  const grant=await response.json()
  assert(grant.ticket&&!JSON.stringify(grant).includes('dummy'))
  const {ticket}=grant
  let calls=0
  const renew=async(url,{body})=>{
    calls++
    assert.equal(body.get('refresh_token'),'dummy-refresh')
    return Response.json({access_token:'new',expires_in:3600})
  }
  assert.equal((await session(request({ticket},'https://example.org'),env,renew)).status,401)
  assert.equal((await session(request({ticket:ticket+'!'}),env,renew)).status,401)
  assert.deepEqual(await (await session(request({ticket}),env,renew)).json(),{token:'new',ticket,seconds:3600})
  assert.equal(calls,1)
  assert.equal((await session(request({ticket}),env,async()=>Response.json({error:'invalid_grant'},{status:400}))).status,401)
})
test('trusted restart after expiry refreshes once, recovers from transient errors and handles revocation',async()=>{
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
  await keepGrant(storage,'test',{key},{token:'expired',until:1,ticket:'for-renewal'})
  assert(!map.get('test:grant').includes('for-renewal'))
  let calls=0
  const api=drive(async(url,{headers})=>{
    assert.equal(headers.Authorization,'Bearer new')
    return Response.json({files:[]})
  },async ticket=>{
    assert.equal(ticket,'for-renewal')
    if(++calls===1)throw Error('offline')
    if(calls===3)throw Object.assign(Error('revoked'),{revoked:true})
    return {token:'new',seconds:3600}
  })
  api.resume(await takeGrant(storage,'test',{key}))
  await assert.rejects(api.journalChanged(0),/offline/)
  assert(api.available())
  await Promise.all([api.journalChanged(0),api.journalChanged(0)])
  assert.equal(calls,2)
  await assert.rejects(api.ensure(true),/revoked/)
  assert(!api.available())
})
test('Gemini uses structured JSON, images and goals with a header-only key',async()=>{
  const model='gemini-3.8-flash',key='example'.repeat(5)
  const ai=gemini(async(url,options)=>{
    assert(!url.includes(key)&&!options.body.includes(key))
    assert.equal(options.headers['x-goog-api-key'],key)
    const body=JSON.parse(options.body)
    assert.equal(body.contents[0].parts[1].inlineData.data,'/9j/abcd')
    assert(body.generationConfig.responseJsonSchema.properties.food)
    const text=JSON.stringify({food:true,name:'Oats',amounts:{kcal:185},notes:'Test'})
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]})
  })
  ai.configure(key)
  const out=await ai.run({model,description:'Oats',image:'data:image/jpeg;base64,/9j/abcd'})
  assert.equal(out.amounts.kcal,185)
  assert(geminiBody({model,targets:true,goal:'Track fiber'}).generationConfig.responseJsonSchema.properties.targets)
  assert.throws(()=>ai.configure('sk-'+key))
  ai.clear()
  assert(!ai.ready())
})

test('stored tickets on both hosts cannot obtain recovery material and fresh recovery uses scoped sign-in',async()=>{
  const config={...env,PASSWORD_RECOVERY_SECRET:'1'.repeat(64)}
  const appData='https://www.googleapis.com/auth/drive.appdata'
  const syncScope=appData+' https://www.googleapis.com/auth/drive.file'
  const send=(id,scope)=>async(url,{headers})=>{
    if(url.includes('/about?')){
      assert.equal(headers.Authorization,'Bearer synthetic')
      return Response.json({user:{permissionId:id}})
    }
    return Response.json({access_token:'synthetic',scope,expires_in:3600,refresh_token:'synthetic refresh'})
  }
  const old=await (await session(request({...auth,googleRecovery:true}),config,send('owner',syncScope))).json()
  assert(old.ticket)
  assert(!old.journalRecovery&&!old.recovery&&!old.recoverySession)
  const box=await envelope(config.GOOGLE_CLIENT_SECRET,preview,config.GOOGLE_CLIENT_ID)
  const saved=await box.legacy('preview refresh')
  for(const [site,ticket] of [[origin,old.ticket],[preview,saved]]){
    const renewal=request({ticket,legacyRecovery:true,passwordRecovery:true},site,site)
    const retired=await (await session(renewal,config,send('owner',syncScope))).json()
    assert(retired.ticket)
    assert(!retired.recovery&&!retired.recoverySession)
  }
  assert.equal((await session(request({ticket:saved}),config,send('owner',syncScope))).status,401)
  const oldLocal=await (await session(request({...auth,recoveryOnly:true}),config,send('owner',appData))).json()
  assert(!oldLocal.journalRecovery&&!oldLocal.recovery&&!oldLocal.recoverySession)
  const payload={...auth,recoveryOnly:true,passwordRecovery:true}
  const verified=await (await session(request(payload),config,send('owner',appData))).json()
  assert(verified.recoverySession&&verified.recoveryAccount)
  assert(!verified.ticket&&!verified.journalRecovery&&!verified.recovery)
  assert.equal((await session(request(payload),config,send('owner',syncScope))).status,403)
  const prior=await recoveryIdentity(config.PASSWORD_RECOVERY_SECRET,preview,'owner')
  assert.equal(prior.recoveryAccount,verified.recoveryAccount)
  assert.notEqual(prior.recoverySession,verified.recoverySession)
})

test('only the official origin exchanges codes and the caller cannot choose a redirect',async()=>{
  const redirects=[]
  const send=async(url,{body})=>{
    redirects.push(body.getAll('redirect_uri'))
    return Response.json({access_token:'dummy',scope:'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',refresh_token:'sample',expires_in:3600})
  }
  for(const data of [auth,{...auth,passwordRecovery:true,recoveryOnly:true}]){
    assert.equal((await session(request(data,preview,preview),env,send)).status,401)
  }
  assert.equal(redirects.length,0)
  for(const relay of [false,true]){
    const req=request({...auth,relay,redirect_uri:preview+'/oauth-return'})
    assert.equal((await session(req,env,send)).status,200)
  }
  assert.deepEqual(redirects,[[origin+'/oauth-return'],[origin+'/oauth-return']])
})

test('Drive authorization requires exactly the two narrow scopes in either order',async()=>{
  const file='https://www.googleapis.com/auth/drive.file',app='https://www.googleapis.com/auth/drive.appdata'
  const authorize=scope=>session(request(auth),env,async()=>Response.json({access_token:'short',expires_in:3600,refresh_token:'fixture',scope}))
  for(const scope of [undefined,file,app,app+' '+file+' https://www.googleapis.com/auth/drive'])
    assert.equal((await authorize(scope)).status,403)
  assert.equal((await authorize(file+' '+app)).status,200)
})
