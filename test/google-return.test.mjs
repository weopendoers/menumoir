import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {begin} from '../src/offline-auth.mjs'
import {onRequest} from '../functions/oauth-return.js'
import {session} from '../functions/oauth/session.js'

const site='https://menumoir.weopendoers.org',legacy='https://menumoir-pwa-preview.pages.dev'
const key='menumoir-oauth-v2',appData='https://www.googleapis.com/auth/drive.appdata'
const env={GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'fixture'}
let page=0
async function signIn(path,context={}){
  const storage=new Map(),views=[]
  let query
  globalThis.location={origin:site,pathname:path,hash:'#daily',assign:url=>{query=new URL(url).searchParams}}
  globalThis.history={replaceState:(_,unused,url)=>views.push(url)}
  globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  navigator.onLine=true
  await begin(env.GOOGLE_CLIENT_ID,context)
  const state=query.get('state')
  assert.equal(query.get('redirect_uri'),site+'/oauth-return')
  assert.equal(state.slice(0,4),path==='/'?'mm3r':'mm3v')
  assert.equal(query.get('access_type'),context.recoveryOnly?'online':'offline')
  assert.equal(query.get('scope'),context.recoveryOnly?appData:appData+' https://www.googleapis.com/auth/drive.file')
  const pending=JSON.parse(storage.get(key))
  assert.equal(query.get('code_challenge_method'),'S256')
  assert.equal(query.get('code_challenge'),createHash('sha256').update(pending.verifier).digest('base64url'))
  async function finish(params={}){
    const request=new Request(site+'/oauth-return?'+new URLSearchParams({state,code:'fixture/+',next:'https://example.org',...params}))
    const response=onRequest({request})
    assert.equal(response.status,303)
    const dest=new URL(response.headers.get('location'))
    assert.equal(dest.origin+dest.pathname+dest.search,site+path)
    globalThis.location=dest
    const {returning}=await import('../src/offline-auth.mjs?return='+ ++page)
    assert.deepEqual(views,[path])
    return returning
  }
  return {query,finish,storage,pending,views}
}

for(const path of ['/','/vip/'])test('Google returns directly to '+path+' and exchanges with the same URI',async()=>{
  for(const context of [{},{recoveryOnly:true,passwordRecovery:true},{deletionId:'fixture'}]){
    const {query,finish,views,storage}=await signIn(path,context)
    const returning=await finish(),grant=returning()
    assert(!Object.hasOwn(grant,'relay'))
    assert.equal(grant.vip,path==='/vip/')
    assert.equal(grant.code,'fixture/+')
    for(const [name,value] of Object.entries(context))assert.equal(grant[name],value)
    assert.deepEqual(views,[path,'#daily'])
    assert.equal(returning(),undefined)
    assert.equal(storage.size,0)
    const req=new Request(site+'/oauth/session',{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(grant)})
    let redirect
    const response=await session(req,{...env,PASSWORD_RECOVERY_SECRET:'1'.repeat(64)},async(url,{body})=>{
      if(url.includes('/about?'))return Response.json({user:{permissionId:'fixture'}})
      redirect=body.get('redirect_uri')
      return Response.json({access_token:'sample',expires_in:3600,scope:query.get('scope'),refresh_token:'sample'})
    })
    assert.equal(redirect,query.get('redirect_uri'))
    assert.equal(response.status,200)
  }
})

test('the former host cannot begin a new same-tab sign-in',async()=>{
  globalThis.location=new URL(legacy+'/vip/')
  await assert.rejects(begin(env.GOOGLE_CLIENT_ID,{}),/official Menumoir address/)
})

test('cancelled, mismatched and expired returns never give the app a usable code',async()=>{
  for(const reason of ['cancel','mismatch','expired']){
    const {finish,pending,storage}=await signIn('/')
    if(reason==='expired')storage.set(key,JSON.stringify({...pending,until:0}))
    const returning=await finish(reason==='cancel'?{error:'access_denied'}:reason==='mismatch'?{state:'mm3r'+'0'.repeat(64)}:{})
    assert.throws(returning,/canceled or took too long\. Nothing was changed/)
    assert.equal(returning(),undefined)
    assert.equal(storage.size,0)
  }
})

test('the callback never forwards other hosts, paths, methods or malformed route markers',()=>{
  const state='mm3r'+'0'.repeat(64)
  for(const [url,method,status=404] of [[legacy+'/oauth-return'],['https://example.org/oauth-return'],
    [site+'/other'],[site+'/oauth-return','POST'],[site+'/oauth-return?state=invalid','GET',400]]){
    const request=new Request(url+(url.includes('?')?'':'?state='+state)+'&code=fiction',{method})
    const result=onRequest({request})
    assert.equal(result.status,status)
    assert.equal(result.headers.get('Location'),null)
    assert.equal(result.headers.get('Cache-Control'),'no-store')
    assert.equal(result.headers.get('Referrer-Policy'),'no-referrer')
    assert.equal(result.body,null)
  }
})
