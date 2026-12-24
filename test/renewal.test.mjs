import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../functions/oauth/session.js'
import {drive} from '../src/drive.mjs'
import {keepGrant,takeGrant} from '../src/accounts.mjs'
import {gemini,geminiBody} from '../src/gemini.mjs'
const origin='https://menumoir-pwa-preview.pages.dev'
const env={GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'dummy-private'}
const auth={code:'fiction',verifier:'d'.repeat(64)}
const request=(body,from=origin)=>new Request(origin+'/oauth/session',{method:'POST',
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
  await assert.rejects(api.describe(),/offline/)
  assert(api.available())
  await Promise.all([api.describe(),api.describe()])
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

test('only explicit legacy ticket recovery uses Google identity and tickets stay bound to their origin',async()=>{
  const domain='https://menumoir.weopendoers.org'
  const at=(site,data)=>new Request(site+'/oauth/session',{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(data)})
  const verify=(site,id)=>async(url,options)=>{
    if(url.includes('/about?')){
      assert.equal(options.headers.Authorization,'Bearer dummy')
      return Response.json({user:{permissionId:id}})
    }
    if(options.body.get('grant_type')==='authorization_code')assert.equal(options.body.get('redirect_uri'),site+'/oauth-return')
    else assert.equal(options.body.get('refresh_token'),'sample')
    return Response.json({access_token:'dummy',scope:'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',refresh_token:'sample',expires_in:3600})
  }
  const obtain=async(site,id,legacyRecovery=true)=>{
    const send=verify(site,id)
    const first=await (await session(at(site,{...auth,legacyRecovery:true}),env,send)).json()
    assert.equal(first.recovery,undefined)
    const old=await (await session(at(site,{ticket:first.ticket,recovery:true}),env,send)).json()
    assert.equal(old.recovery,undefined)
    return (await session(at(site,{ticket:first.ticket,account:'ignored',legacyRecovery}),env,send)).json()
  }
  const left=await obtain(origin,'owner'),right=await obtain(domain,'owner')
  assert.equal(left.recovery.length,44)
  assert.equal(left.recovery,right.recovery)
  assert.notEqual(left.recovery,(await obtain(domain,'other')).recovery)
  assert.equal((await obtain(domain,'owner',false)).recovery,undefined)
  assert.equal((await session(at(domain,{ticket:left.ticket}),env,verify(domain,'owner'))).status,401)
})

test('Google recovery is account-bound and only a fresh code can request it',async()=>{
  const appData='https://www.googleapis.com/auth/drive.appdata'
  const syncScope=appData+' https://www.googleapis.com/auth/drive.file'
  const send=(id,scope)=>async(url,{body,headers})=>{
    if(url.includes('/about?')){
      assert.equal(headers.Authorization,'Bearer synthetic')
      return Response.json({user:{permissionId:id}})
    }
    return Response.json({access_token:'synthetic',scope,expires_in:3600,refresh_token:'synthetic refresh'})
  }
  const recoveryOnly=await (await session(request({...auth,recoveryOnly:true}),env,send('owner',appData))).json()
  assert(recoveryOnly.journalRecovery&&recoveryOnly.recoveryAccount)
  assert(!recoveryOnly.ticket&&!recoveryOnly.recovery)
  const driveGrant=await (await session(request({...auth,googleRecovery:true}),env,send('owner',syncScope))).json()
  assert(driveGrant.ticket)
  assert.equal(driveGrant.journalRecovery,recoveryOnly.journalRecovery)
  assert.equal(driveGrant.recoveryAccount,recoveryOnly.recoveryAccount)
  const another=await (await session(request({...auth,recoveryOnly:true}),env,send('other',appData))).json()
  assert.notEqual(another.journalRecovery,recoveryOnly.journalRecovery)
  assert.equal((await session(request({...auth,recoveryOnly:true}),env,send('owner',syncScope))).status,403)
  assert.equal((await session(request({ticket:driveGrant.ticket,recoveryOnly:true}),env,send('owner',appData))).status,401)
  const renewed=await (await session(request({ticket:driveGrant.ticket,googleRecovery:true}),env,send('owner',syncScope))).json()
  assert(!renewed.journalRecovery&&!renewed.recoveryAccount)
})

test('handoff targets only the fixed app routes and uses the exact registered gateway on exchange',async()=>{
  const {onRequest}=await import('../functions/oauth-return.js')
  const domain='https://menumoir.weopendoers.org'
  for(const [route,path] of [['r','/'],['v','/vip/']]){
    const state='mm3'+route+'1'.repeat(64)
    const request=new Request(origin+'/oauth-return?state='+state+'&code=fake&next=https://example.com')
    const out=onRequest({request})
    assert.equal(out.status,303)
    const target=new URL(out.headers.get('location'))
    assert.equal(target.origin+target.pathname,domain+path)
    assert.equal(target.search,'')
    assert.equal(new URLSearchParams(target.hash.slice(1)).get('mmreturn'),state)
    assert.equal(out.headers.get('Cache-Control'),'no-store')
  }
  const req=new Request(domain+'/oauth/session',{method:'POST',headers:{Origin:domain,'Content-Type':'application/json'},body:JSON.stringify({...auth,relay:true})})
  const res=await session(req,env,async(url,{body})=>{
    assert.equal(body.get('redirect_uri'),origin+'/oauth-return')
    return Response.json({access_token:'dummy',scope:'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',refresh_token:'sample',expires_in:3600})
  })
  assert.equal(res.status,200)
})

test('Drive authorization requires exactly the two narrow scopes in either order',async()=>{
  const file='https://www.googleapis.com/auth/drive.file',app='https://www.googleapis.com/auth/drive.appdata'
  const authorize=scope=>session(request(auth),env,async()=>Response.json({access_token:'short',expires_in:3600,refresh_token:'fixture',scope}))
  for(const scope of [undefined,file,app,app+' '+file+' https://www.googleapis.com/auth/drive'])
    assert.equal((await authorize(scope)).status,403)
  assert.equal((await authorize(file+' '+app)).status,200)
})
