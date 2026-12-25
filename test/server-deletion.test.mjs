import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {deleteAccountData} from '../functions/oauth/delete.js'
import {accountHash,driveAccountHash,envelope} from '../functions/oauth/deletion-auth.js'
import {membership} from '../functions/oauth/member.js'
import {session} from '../functions/oauth/session.js'
import {codeHash} from '../vip/invitations.mjs'
import {handle} from '../vip/worker.mjs'
import {fixtureDB} from './memory-db.mjs'

const main='https://menumoir.weopendoers.org'
const preview='https://menumoir-pwa-preview.pages.dev'
const worker='https://fixture.example.org'
const scope='https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file'
const visible=(id,role,mimeType,owner=true)=>({id,mimeType,ownedByMe:owner,
  appProperties:{menumoir:'Menumoir PWA v1.enc',role}})
const hash=text=>createHash('sha256').update(text).digest('hex')
const period='b'.repeat(64)
const invite='F'.repeat(32)
const inviteHash=await codeHash(invite)

function fixture(){
  const env={DB:fixtureDB(),MEMBERSHIP_SERVICE:worker,MEMBERSHIP_SECRET:'a'.repeat(64),
    GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'fictional'}
  const issued=new Set(),revoked=new Set(),calls=[]
  const driveFiles=new Map(),faults={}
  const send=async(url,options)=>{
    const target=new URL(url),{pathname}=target
    calls.push(pathname)
    if(target.origin===worker){
      if(pathname==='/api/deletion/complete'&&faults.complete)return Response.json({error:'retry'},{status:503})
      return handle(new Request(url,options),env,()=>assert.fail('No provider call expected'))
    }
    if(target.origin==='https://oauth2.googleapis.com'){
      const refresh=options.body.get('refresh_token')||options.body.get('code')
      if(pathname==='/revoke'){
        const token=options.body.get('token')
        assert(issued.has(token))
        assert(!target.search)
        await faults.beforeRevoke?.()
        if(revoked.has(token))return Response.json({error:'invalid_token'},{status:400})
        for(const grant of issued)if(grant.split(':')[0]===token.split(':')[0])revoked.add(grant)
        return new Response()
      }
      assert.equal(pathname,'/token')
      if(options.body.get('code'))issued.add(refresh)
      if(!issued.has(refresh)||revoked.has(refresh))return Response.json({error:'invalid_grant'},{status:400})
      return Response.json({access_token:refresh,refresh_token:refresh,expires_in:3600,scope})
    }
    assert.equal(target.origin,'https://www.googleapis.com')
    const token=options.headers.Authorization.slice('Bearer '.length),id=token.split(':')[0]
    if(revoked.has(token))return new Response(null,{status:401})
    if(pathname==='/drive/v3/about')return Response.json({user:{permissionId:id}})
    if(pathname==='/drive/v3/files'){
      if(faults.list)return Response.json({incompleteSearch:true,files:[]})
      return Response.json({files:[...driveFiles.values()].filter(row=>row.space===target.searchParams.get('spaces'))})
    }
    assert.match(pathname,/^\/drive\/v3\/files\/[a-zA-Z0-9_-]+$/)
    const file=pathname.split('/').at(-1)
    if(!driveFiles.has(file))return new Response(null,{status:404})
    if(options.method==='DELETE'){
      if(faults.delete)return new Response(null,{status:429})
      driveFiles.delete(file)
      return new Response(null,{status:204})
    }
    return Response.json({id:file})
  }
  const request=(name,data,origin=main)=>new Request(origin+'/oauth/'+name,{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)})
  return {env,calls,driveFiles,faults,revoked,
    async savedPreviewTicket(){
      const refresh='owner:preview'
      issued.add(refresh)
      const box=await envelope(env.GOOGLE_CLIENT_SECRET,preview,env.GOOGLE_CLIENT_ID)
      return box.issue({kind:'session',account:await accountHash('owner'),driveAccount:await driveAccountHash('owner'),generation:0,refresh})
    },
    logIn:(code,opts={})=>session(request('session',{code,verifier:'b'.repeat(64),
      generationAware:opts.aware??true},opts.origin),opts.legacy?{GOOGLE_CLIENT_ID:env.GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET:env.GOOGLE_CLIENT_SECRET}:env,send),
    refresh:(ticket,origin=main)=>session(request('session',{ticket},origin),env,send),
    deletion:(data,origin=main)=>deleteAccountData(request('delete',data,origin),env,send),
    member:(ticket,action,input)=>membership(request('member',{ticket,action,input}),env,send),
    direct:(account,action,generation=0,input={})=>send(worker+'/api/'+action,{method:'POST',
      headers:{'Content-Type':'application/json','X-Member':account,'X-Generation':String(generation),
        Authorization:'Bearer '+env.MEMBERSHIP_SECRET},body:JSON.stringify(input)})
  }
}
const requestDeletion=(operation,action='finalize')=>({action,operationId:operation.operationId,deletionTicket:operation.deletionTicket})
async function begin(f,grant,mode='data',operationId=crypto.randomUUID(),owner='owner'){
  return f.deletion({action:'begin',mode,operationId,ticket:grant.ticket,accountId:await driveAccountHash(owner)})
}
async function cleanWithFreshGrant(f,operation,code='owner:cleanup'){
  const revoked=await (await f.deletion(requestDeletion(operation))).json()
  assert.equal(revoked.step,'reauthorize')
  const login=await f.logIn(code)
  assert.equal(login.status,409)
  const cleanup=await login.json()
  assert.equal(cleanup.operationId,operation.operationId)
  assert.equal(cleanup.token,undefined)
  return cleanup
}

test('legacy tickets upgrade at generation zero and deletion fences stored tickets on both origins',async()=>{
  const f=fixture()
  const legacy=await (await f.logIn('owner:legacy',{legacy:true,aware:false})).json()
  const before=f.calls.length
  assert.equal((await f.logIn('owner:blocked',{origin:preview})).status,401)
  assert.equal(f.calls.length,before)
  const previewTicket=await f.savedPreviewTicket()
  assert.equal((await f.refresh(previewTicket,preview)).status,200)
  const upgraded=await (await f.refresh(legacy.ticket)).json()
  assert.equal(upgraded.generation,0)
  assert.notEqual(upgraded.ticket,legacy.ticket)
  assert.equal((await f.refresh(previewTicket)).status,401)
  const operation=await (await begin(f,legacy)).json()
  assert.equal(operation.state,'pending')
  const googleBefore=f.calls.filter(call=>call==='/token').length
  assert.equal((await f.refresh(upgraded.ticket)).status,401)
  assert.equal((await f.refresh(previewTicket,preview)).status,401)
  assert.equal((await f.refresh(operation.deletionTicket)).status,401)
  assert.equal(f.calls.filter(call=>call==='/token').length,googleBefore)
  assert.equal((await f.refresh(legacy.ticket)).status,401)
  assert.equal((await f.logIn('owner:cached-client',{aware:false})).status,401)
  const interrupted=await f.logIn('owner:explicit-resume')
  assert.equal(interrupted.status,409)
  const resumed=await interrupted.json()
  assert.equal(resumed.error,'deletion_pending')
  assert.equal(resumed.operationId,operation.operationId)
  assert.equal(resumed.token,undefined)
  assert.equal(resumed.ticket,undefined)
  assert.equal((await f.refresh(resumed.deletionTicket)).status,401)
  // The cleanup inventory must include files written up to revocation.
  f.faults.beforeRevoke=()=>{
    if(f.revoked.has('owner:preview'))return
    f.driveFiles.set('late-key',{id:'late-key',name:'Menumoir PWA keys v1.enc',
      mimeType:'application/json',space:'appDataFolder'})
  }
  const cleanup=await cleanWithFreshGrant(f,resumed)
  assert.equal(f.revoked.has('owner:preview'),true)
  assert.equal((await f.deletion(requestDeletion(resumed))).status,401)
  assert(f.driveFiles.has('late-key'))
  const done=await (await f.deletion(requestDeletion(cleanup))).json()
  assert.equal(done.state,'complete')
  assert.equal(f.driveFiles.has('late-key'),false)
  assert.equal((await f.logIn('owner:obsolete-login',{aware:false})).status,401)
  const current=await (await f.logIn('owner:fresh')).json()
  assert.equal(current.generation,1)
  assert.equal((await f.refresh(current.ticket)).status,200)
  assert.equal((await f.refresh(upgraded.ticket)).status,401)
  assert.equal((await f.refresh(legacy.ticket)).status,401)
})

test('same-account operation credentials, data reset, and account deletion are idempotent',async()=>{
  const f=fixture(),db=f.env.DB,id=await accountHash('owner'),otherId=await accountHash('other')
  const owner=await (await f.logIn('owner:first')).json()
  const other=await (await f.logIn('other:first')).json()
  assert.equal((await begin(f,other)).status,401)
  assert.equal((await f.member(owner.ticket,'redeem',{code:invite})).status,409)
  db.prepare('INSERT INTO invitations(code_hash) VALUES (?)').bind(inviteHash).run()
  assert.equal((await f.member(owner.ticket,'redeem',{code:invite})).status,200)

  const unknownClaim='e'.repeat(64),legacyMatch=hash('Yummary:1:'+id+':'+period)
  for(const claim of [unknownClaim,legacyMatch])
    db.prepare('INSERT INTO yummary_claims VALUES (?,unixepoch())').bind(claim).run()
  assert.equal((await (await f.member(owner.ticket,'reserve',{period})).json()).granted,false)
  assert.equal(db.prepare('SELECT account_hash FROM yummary_claim_accounts WHERE claim_hash=?').bind(legacyMatch).first().account_hash,id)
  assert.equal((await (await f.member(other.ticket,'reserve',{period})).json()).granted,true)
  assert.equal((await (await f.member(owner.ticket,'reserve',{period:'c'.repeat(64)})).json()).granted,true)

  f.driveFiles.set('journal',{...visible('journal','journal','application/json'),space:'drive',trashed:true})
  f.driveFiles.set('backup',{...visible('backup','backup','application/json'),space:'drive'})
  f.driveFiles.set('root',{...visible('root','root','application/vnd.google-apps.folder'),space:'drive'})
  f.driveFiles.set('outside',{id:'outside',name:'Unrelated',parents:['root'],space:'drive'})
  f.driveFiles.set('hidden',{id:'hidden',name:'Menumoir PWA keys v1.enc',mimeType:'application/json',space:'appDataFolder'})
  f.driveFiles.set('foreign-hidden',{id:'foreign-hidden',name:'Other data',space:'appDataFolder'})

  const op=await (await begin(f,owner)).json()
  assert.equal((await begin(f,owner,'data',op.operationId)).status,200)
  assert.equal((await begin(f,owner,'account',op.operationId)).status,409)
  assert.equal((await begin(f,owner)).status,409)
  assert.equal((await f.member(owner.ticket,'status')).status,401)
  assert.equal((await f.direct(id,'reserve',0,{period})).status,403)
  assert.equal((await f.deletion({...requestDeletion(op,'status'),deletionTicket:other.ticket})).status,401)
  assert.equal((await f.deletion({...requestDeletion(op,'status'),operationId:crypto.randomUUID()})).status,401)
  assert.equal((await f.deletion(requestDeletion(op,'status'),preview)).status,401)
  assert.equal((await f.deletion(requestDeletion(op,'status'))).status,200)

  const cleanup=await cleanWithFreshGrant(f,op)
  const done=await (await f.deletion(requestDeletion(cleanup))).json()
  assert.equal(done.state,'complete')
  assert.equal(done.legacyYummary,true)
  assert.equal(done.drive.deleted,3)
  assert.equal(done.drive.retainedFolders,1)
  assert.deepEqual([...f.driveFiles.keys()],['root','outside','foreign-hidden'])
  assert.equal((await (await f.deletion(requestDeletion(op))).json()).state,'complete')
  assert.equal((await (await begin(f,owner,'data',op.operationId)).json()).state,'complete')
  assert.equal(db.prepare('SELECT 1 FROM yummary_claims WHERE claim_hash=?').bind(legacyMatch).first(),undefined)
  assert(db.prepare('SELECT 1 FROM yummary_claims WHERE claim_hash=?').bind(unknownClaim).first())
  assert.equal(db.prepare('SELECT count(*) AS n FROM yummary_claim_accounts WHERE account_hash=?').bind(id).first().n,0)
  assert.equal(db.prepare('SELECT count(*) AS n FROM yummary_claim_accounts WHERE account_hash=?').bind(otherId).first().n,1)

  const fresh=await (await f.logIn('owner:after-reset')).json()
  assert.equal((await (await begin(f,fresh,'data',op.operationId)).json()).state,'complete')
  assert.equal((await (await f.member(fresh.ticket,'status')).json()).active,true)
  assert.equal((await (await f.member(fresh.ticket,'reserve',{period})).json()).granted,true)
  const account=await (await begin(f,fresh,'account')).json()
  assert.equal(account.generation,2)
  const accountCleanup=await cleanWithFreshGrant(f,account,'owner:cleanup-account')
  assert.equal((await (await f.deletion(requestDeletion(accountCleanup))).json()).state,'complete')
  assert.equal((await (await f.deletion(requestDeletion(account,'status'))).json()).state,'complete')
  assert.equal((await f.deletion(requestDeletion(op,'status'))).status,401)
  assert.equal(db.prepare('SELECT 1 FROM invitations WHERE account_hash=?').bind(id).first(),undefined)
  assert(db.prepare('SELECT 1 FROM spent_invitations WHERE code_hash=?').bind(inviteHash).first())
  assert.throws(()=>db.prepare('INSERT INTO invitations(code_hash) VALUES (?)').bind(inviteHash).run(),/already spent/)
  assert.equal((await f.member(other.ticket,'redeem',{code:invite})).status,409)
  const restarted=await (await f.logIn('owner:restart')).json()
  assert.equal((await (await f.member(restarted.ticket,'status')).json()).active,false)
  assert.equal(db.prepare('SELECT count(*) AS n FROM yummary_claim_accounts WHERE account_hash=?').bind(id).first().n,0)
})

test('a reservation delayed after its authorization check cannot write after begin',async()=>{
  const f=fixture(),id=await accountHash('owner')
  const owner=await (await f.logIn('owner:first')).json()
  const entered=Promise.withResolvers(),resume=Promise.withResolvers()
  f.env.LIMIT={async limit(){entered.resolve();await resume.promise;return {success:true}}}
  const delayed=f.direct(id,'reserve',0,{period})
  await entered.promise
  const op=await (await begin(f,owner)).json()
  resume.resolve()
  assert.equal((await (await delayed).json()).granted,false)
  assert.equal(f.env.DB.prepare('SELECT count(*) AS n FROM yummary_claims').first().n,0)
  const cleanup=await cleanWithFreshGrant(f,op)
  assert.equal((await (await f.deletion(requestDeletion(cleanup))).json()).state,'complete')
})

test('incomplete inventory, Drive errors and loss after revocation preserve a resumable receipt',async()=>{
  const f=fixture(),owner=await (await f.logIn('owner:first')).json()
  const op=await (await begin(f,owner,'account')).json()
  const cleanup=await cleanWithFreshGrant(f,op)
  f.driveFiles.set('snap',{...visible('snap','journal','application/json'),space:'drive'})
  f.faults.list=true
  assert.equal((await f.deletion(requestDeletion(cleanup))).status,503)
  assert.equal(f.calls.filter(call=>call==='/revoke').length,1)
  f.faults.list=false
  f.faults.delete=true
  const pending=await (await f.deletion(requestDeletion(cleanup))).json()
  assert.equal(pending.step,'reauthorize')
  assert.equal(pending.drive.remaining,1)
  assert.equal(f.calls.filter(call=>call==='/revoke').length,1)

  f.faults.delete=false
  f.faults.complete=true
  const entered=Promise.withResolvers(),resume=Promise.withResolvers()
  f.faults.beforeRevoke=async()=>{entered.resolve();await resume.promise}
  const finalize=f.deletion(requestDeletion(pending))
  await entered.promise
  const concurrent=await (await f.deletion(requestDeletion(pending))).json()
  assert.equal(concurrent.step,'revoke')
  assert.equal(f.calls.filter(call=>call==='/revoke').length,2)
  resume.resolve()
  assert.equal((await finalize).status,503)
  assert.equal(f.revoked.has('owner:first'),true)
  assert.equal((await (await f.deletion(requestDeletion(pending,'status'))).json()).step,'revoke')
  f.faults.complete=false
  const completed=await (await f.deletion(requestDeletion(pending))).json()
  assert.equal(completed.state,'complete')
  assert.equal(f.calls.filter(call=>call==='/revoke').length,3)
  assert(!JSON.stringify(completed).includes('owner:first'))
})

test('only verified reauthentication can resume if Google revoked the cleanup grant before Drive deletion',async()=>{
  const f=fixture(),owner=await (await f.logIn('owner:first')).json()
  f.revoked.add('owner:first')
  assert.equal((await begin(f,owner)).status,401)
  assert.equal(f.env.DB.prepare('SELECT count(*) AS n FROM account_deletions').first().n,0)
  const next=await (await f.logIn('owner:second')).json()
  const op=await (await begin(f,next)).json()
  const cleanup=await cleanWithFreshGrant(f,op)
  f.revoked.add('owner:cleanup')
  const expired=await f.deletion(requestDeletion(cleanup))
  assert.equal(expired.status,401)
  assert.deepEqual(await expired.json(),{error:'deletion_reauthenticate'})
  assert.equal((await f.logIn('other:fresh')).status,200)
  const signIn=await f.logIn('owner:fresh')
  assert.equal(signIn.status,409)
  const recovery=await signIn.json()
  assert.equal(recovery.accountId,await driveAccountHash('owner'))
  assert.equal(recovery.operationId,op.operationId)
  assert.equal((await (await f.deletion(requestDeletion(recovery))).json()).state,'complete')
})
