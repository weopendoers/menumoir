import {authorizedDrive,publisher,insert,listing,describeFile} from './drive-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {exchange} from '../src/offline-auth.mjs'
import {drive} from '../src/drive.mjs'
import {scheduleConsent} from '../src/ai-privacy.mjs'
import {openAI} from '../src/openai.mjs'
import {derive,mergeHistory,material,importMaterial,change,seal,openJournalFile,sameHistory,summary} from '../src/core.mjs'

const local='2026-12-19T09:15'
const meal={name:'Synthetic oats',local,zone:'UTC',amounts:{kcal:185},notes:'Fictional',source:'manual'}
const pass='Synthetic example only'
const keys=await derive(pass)
const check=()=>{}
const initial=()=>({events:[],keys,writer:crypto.randomUUID(),check})
const food=crypto.randomUUID()
function mock(beforePatch){
  const files=authorizedDrive(),sessions=[],uploads=[],downloads=[]
  let pending
  let fail=0,lostReply=false,onRequest
  function saved(id,body){
    if(files.get(id).appProperties?.role==='journal'){
      uploads.push({id,bytes:body.length})
      if(lostReply){lostReply=false;throw Error('Synthetic lost acknowledgement')}
    }
    return Response.json({id})
  }
  const request=async(url,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer testing')
    assert.equal(opts.cache,'no-store')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    if(fail)return new Response('',{status:fail})
    if(url.includes('/about?'))return Response.json({user:{permissionId:'synthetic-owner'}})
    const u=new URL(url),id=u.pathname.split('/').pop()
    assert.equal(u.origin,'https://www.googleapis.com')
    await onRequest?.(opts.method||'GET',u,opts.body)
    if(u.pathname.startsWith('/drive/v3/files/')&&!files.has(id))return new Response('',{status:404})
    if(opts.method==='DELETE'){files.delete(id);return new Response(null,{status:204})}
    if(opts.method==='PATCH'&&!u.pathname.startsWith('/upload/')&&!u.searchParams.has('addParents')){
      describeFile(files.get(id),JSON.parse(opts.body))
      return Response.json({id})
    }
    if(opts.method){
      assert(!opts.body.includes(meal.name)&&!opts.body.includes(pass))
      if(u.searchParams.get('uploadType')==='resumable'&&opts.method!=='PUT'){
        sessions.push(opts.method)
        pending={id,meta:JSON.parse(opts.body),match:opts.headers['If-Match'],method:opts.method}
        return new Response(null,{headers:{Location:url+'&upload_id=synthetic'}})
      }
      if(opts.method==='PUT'){
        assert.equal(u.searchParams.get('upload_id'),'synthetic')
        if(pending.method==='POST'){
          const {id}=insert(files,JSON.stringify(pending.meta),false)
          files.get(id).contents=opts.body
          return saved(id,opts.body)
        }
        assert.equal(id,pending.id)
        assert.equal(pending.match,'"'+files.get(id).version+'"')
        opts={...opts,method:'PATCH'}
      }
      if(opts.method==='POST'){
        const {id}=insert(files,opts.body,u.searchParams.has('uploadType'))
        return saved(id,opts.body)
      }
      assert.equal(opts.method,'PATCH')
      const file=files.get(id)
      await beforePatch?.(file)
      if(opts.headers['If-Match']&&opts.headers['If-Match']!=='"'+file.version+'"')return new Response('',{status:412})
      if(u.searchParams.has('addParents')){
        assert.equal(file.appProperties.role,'root')
        assert.deepEqual(JSON.parse(opts.body),{})
        if(file.rejectMove||file.parents[0]!==u.searchParams.get('removeParents'))return new Response('',{status:412})
        file.parents=[u.searchParams.get('addParents')]
        if(file.lostMove)throw Error('Lost move reply')
        return Response.json({id,parents:file.parents})
      }
      if(file.rejectWrite)return new Response('',{status:503})
      file.version=String(Number(file.version)+1)
      file.contents=opts.body
      return saved(id,opts.body)
    }
    if(u.searchParams.has('alt')){
      const file=files.get(id)
      if(file.appProperties?.role==='journal')downloads.push({id,bytes:file.contents.length})
      return new Response(file.contents,{headers:{etag:'"'+file.version+'"'}})
    }
    if(id!=='files')return Response.json({id,trashed:!!files.get(id).trashed})
    return Response.json({files:listing(files,u)})
  }
  const client=chooseParent=>{const api=drive(request,undefined,chooseParent);api.authorize('testing',3600);return api}
  return {files,client,sessions,uploads,downloads,fail:n=>{fail=n},on:fn=>{onRequest=fn},loseReply:()=>{lostReply=true}}
}

const changesFile=(m,writer)=>[...m.files.values()].find(f=>f.appProperties?.writer===writer+'-tail')

test('a legacy encrypted recovery copy is left intact and cannot be requested by the new client',async()=>{
  const m=mock(),api=m.client(),journal=initial()
  const materialForFixture=await material(pass,journal.keys.salt)
  const legacyProof=btoa('x'.repeat(32))
  const legacy=await seal(materialForFixture,await importMaterial({salt:materialForFixture.salt,raw:legacyProof}),
    'Menumoir:google-recovery:v1')
  m.files.set('legacy-capsule',{id:'legacy-capsule',version:'1',parents:['appDataFolder'],
    name:'Menumoir recovery v1 '+materialForFixture.salt.replaceAll('+','-').replaceAll('/','_'),contents:legacy})
  await api.sync(journal)
  assert.equal((await api.account()).count,1)
  assert.equal(m.files.get('legacy-capsule').contents,legacy)
  assert.equal(api.recoveryCopy,undefined)
  assert.equal(api.saveRecovery,undefined)
})

test('a synced journal opens with verified recovery material and repairs interrupted Password rotation',async()=>{
  const m=mock(),client=m.client(),A=initial()
  const current=await material(pass,A.keys.salt)
  const recovered=new Map([[current.salt,current]])
  A.events.push(change([],food,meal))
  Object.assign(A,await client.sync(A))
  A.events.push(change(A.events,food,{...meal,notes:'Synced change before rotation'}))
  Object.assign(A,await client.sync(A))
  const account=(await client.account()).id,anchor=A.anchor
  const recover=async api=>{
    const salt=await api.recoverySalt(account,anchor)
    const recoveryMaterial=recovered.get(salt)
    return {...await api.unlock({account,anchor,recoveryMaterial,check}),recoveryMaterial}
  }
  const reopened=await recover(m.client())
  assert.deepEqual(reopened.events,A.events)
  const nextPass='Fictional Drive replacement',nextMaterial=await material(nextPass)
  recovered.set(nextMaterial.salt,nextMaterial)
  const replica=changesFile(m,A.writer)
  replica.rejectWrite=true
  await assert.rejects(client.protect({account,anchor,keys:reopened.keys,recoveryMaterial:reopened.recoveryMaterial,
    nextMaterial,newPass:nextPass,check}),/interrupted/)
  assert.equal(JSON.parse(m.files.get(anchor).contents).salt,nextMaterial.salt)
  assert.equal(JSON.parse(replica.contents).salt,current.salt)
  replica.rejectWrite=false
  const finished=await recover(m.client())
  assert.equal(finished.keys.salt,nextMaterial.salt)
  assert.deepEqual(finished.events,A.events)
  assert.deepEqual((await client.inspect(nextPass,anchor)).events,A.events)
  await assert.rejects(client.inspect(pass,anchor))
  assert.deepEqual(finished.recoveryMaterial,nextMaterial)
})

test('an intervening write to this replica is preserved and merged after a stale upload fails',async()=>{
  const remote=change([],crypto.randomUUID(),meal)
  const m=mock(async file=>{
    if(file.appProperties?.changes&&file.version==='1'){
      const prior=await openJournalFile(file.contents,keys)
      file.contents=await seal([...prior.events,remote],keys)
      file.version='2'
    }
  })
  const a=m.client(),A=initial()
  Object.assign(A,await a.sync(A))
  const first=change([],food,meal)
  A.events=[first]
  await a.sync(A)
  const next=change([],crypto.randomUUID(),{...meal,name:'Test toast'})
  A.events.push(next)
  await assert.rejects(a.sync(A),/412/)
  assert.deepEqual((await m.client().inspect(pass)).events,[first,remote])
  await a.sync(A)
  assert.deepEqual((await m.client().inspect(pass)).events,[first,remote,next])
})

test('two writers merge independent snapshots, edits, offline writes and deletions',async()=>{
  const m=mock(),a=m.client(),b=m.client()
  const A=initial(),B=initial()
  A.events.push(change([],food,meal))
  Object.assign(A,await a.sync(A))
  const info=await b.account()
  assert.equal(info.visibleCount,1)
  assert.equal(info.files[0].name,'Journal.enc')
  assert.equal(A.verified.count,1)
  assert.equal(A.verified.name,'Journal.enc')
  assert(Number.isFinite(Date.parse(A.verified.at)))
  const remote=await b.inspect(pass)
  B.keys=remote.keys
  B.events=remote.events
  B.events.push(change(B.events,food,{...meal,amounts:{kcal:210}}))
  Object.assign(B,await b.sync(B))
  assert.equal([...m.files.values()].filter(f=>f.appProperties.role==='journal'||f.name.includes('keys')).length,2)
  Object.assign(A,await a.sync(A))
  assert.equal(A.verified.count,2)
  assert.equal(summary(A.events,'2026-12-19').total.kcal.value,210)
  A.events.push(change(A.events,food,null))
  m.fail(429)
  await assert.rejects(a.sync(A),/rate limit/)
  m.fail(0)
  await a.sync(A)
  Object.assign(B,await b.sync(B))
  assert.equal(summary(B.events,'2026-12-19').meals.length,0)
  assert.equal([...m.files.values()].filter(f=>f.appProperties.role==='journal'||f.name.includes('keys')).length,3)
})
test('account changes, wrong passwords, expired authorization and corrupt data fail closed',async()=>{
  const m=mock(),a=m.client(),A=initial()
  Object.assign(A,await a.sync(A))
  await assert.rejects(m.client().inspect(pass+' wrong'),/That Password is not correct/)
  const other=mock()
  await assert.rejects(other.client().sync(A),/original account/)
  assert.deepEqual(other.files,authorizedDrive())
  m.fail(401)
  await assert.rejects(a.sync(A),/Connect Google/)
  assert(!a.available())
  m.fail(0)
  const f=m.files.get(A.anchor)
  f.contents='{}'
  await assert.rejects(m.client().sync(A),/Invalid encrypted/)
  assert.equal(f.contents,'{}')
})
test('concurrent edits remain visible for explicit resolution',async()=>{
  const m=mock(),a=m.client(),b=m.client(),A=initial(),B=initial()
  A.events=[change([],food,meal)]
  Object.assign(A,await a.sync(A))
  B.events=[...A.events]
  A.events.push(change(A.events,food,null))
  B.events.push(change(B.events,food,{...meal,notes:'Changed'}))
  await Promise.all([a.sync(A),b.sync(B)])
  const merged=await m.client().inspect(pass)
  assert.equal(summary(merged.events,'2026-12-19').conflicts.length,1)
})
test('dedicated API key stays out of payload, usage is visible and key removal blocks calls',async()=>{
  const key='sk-'+'q'.repeat(28)
  const ai=openAI(async(url,opts)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(opts.headers.Authorization,'Bearer '+key)
    assert(!opts.body.includes(key))
    assert(!opts.body.includes('journal history'))
    assert.equal(JSON.parse(opts.body).store,false)
    return Response.json({status:'completed',usage:{input_tokens:410,output_tokens:222,output_tokens_details:{reasoning_tokens:120}},
      output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({...meal,food:true})}]}]})
  })
  ai.configure(key)
  const answer=await ai.run({description:'Test oats',secret:'journal history'})
  assert.match(answer.usage,/· Details in Usage & cost$/)
  assert.equal(answer.amounts.kcal,185)
  ai.clear()
  assert(!ai.ready())
  assert(!ai.usage())
  await assert.rejects(ai.run({description:'Test oats'}),/Add an OpenAI API key/)
})

test('two devices share encrypted keys separately from backups and propagate removal',async()=>{
  const m=mock(),a=m.client(),b=m.client()
  await a.sync(initial())
  const remote=await b.inspect(pass)
  const openai='sk-'+'a'.repeat(32),gemini='demo'.repeat(10)
  await a.credentialSnapshot(keys,{provider:'openai',key:openai})
  assert.deepEqual((await b.credentialSnapshot(remote.keys)).values,{openai})
  await b.credentialSnapshot(remote.keys,{provider:'gemini',key:gemini})
  assert.deepEqual((await a.credentialSnapshot(keys)).values,{openai,gemini})
  assert.equal((await a.inspect(pass)).files.length,1)
  assert.equal([...m.files.values()].filter(f=>f.appProperties.role==='journal'||f.name.includes('keys')).length,2)
  for(const f of m.files.values())assert(!f.contents.includes(openai)&&!f.contents.includes(gemini))
  await assert.rejects(b.credentialSnapshot(await derive('Different journal')))
  await a.credentialSnapshot(keys,{provider:'openai',key:''})
  assert.deepEqual((await b.credentialSnapshot(remote.keys)).values,{gemini})
})

// Model the v1 access file already present for someone who opted in before the upgrade.
async function seedLegacyRecovery(files,account,anchor,proof){
  const {material,importMaterial,seal}=await import('../src/core.mjs')
  const {salt}=keys,current=await material(pass,salt)
  const context=role=>['Menumoir',role,'v1',account,anchor,salt].join(':')
  const history=await seal([],keys,context('history'))
  const recovery=await seal(current,await importMaterial({salt,raw:proof}),context('recovery'))
  files.set('legacy-access',{id:'legacy-access',version:'1',name:'Menumoir PWA access v1.json',
    parents:['appDataFolder'],contents:JSON.stringify({v:1,account,anchor,salt,history,recovery})})
}

test('legacy account unlock, interrupted rotation, old device repair and recovery revocation',async()=>{
  const m=mock(),a=m.client(),b=m.client(),A=initial()
  A.events.push(change([],food,meal))
  Object.assign(A,await a.sync(A))
  const account=(await a.account()).id
  const common={account,anchor:A.anchor,check}
  const proof=btoa('r'.repeat(32)),secret='fake-provider-value'
  await a.credentialSnapshot(keys,{provider:'openai',key:secret})
  assert.equal((await a.protection(account)).enabled,false)
  await assert.rejects(a.unlock({...common,proof}))
  const next='Fixture fern orbit quartz'
  await assert.rejects(a.protect({...common,keys,currentPass:'wrong-old',newPass:next}))
  await assert.rejects(a.protect({...common,keys,currentPass:pass,proof}),/Legacy Google recovery is unavailable/)
  await assert.rejects(a.protect({...common,keys,currentPass:pass,newPass:next,proof}),/Legacy Google recovery is unavailable/)
  await seedLegacyRecovery(m.files,account,A.anchor,proof)
  assert.equal((await b.protection(account)).enabled,true)
  assert.deepEqual((await a.sync(A)).events,A.events)
  assert.equal((await a.protection(account)).enabled,true)
  await assert.rejects(b.unlock({...common,account:'wrong',proof}))
  await assert.rejects(b.unlock({...common,proof:btoa('z'.repeat(32))}))
  const recovered=await b.unlock({...common,pass})
  assert.deepEqual((await b.unlock({...common,pass})).events,recovered.events)
  assert.equal((await b.credentialSnapshot(recovered.keys)).values.openai,secret)
  const before=m.files.get(A.anchor).contents
  const provider=[...m.files.values()].find(f=>f.name.includes('keys'))
  provider.rejectWrite=true
  await assert.rejects(a.protect({...common,keys,currentPass:pass,newPass:next}),/interrupted/)
  assert.equal((await b.protection(account)).enabled,false)
  assert.equal(JSON.parse(m.files.get('legacy-access').contents).recovery,null)
  let requests=0
  const stale=async()=>{requests++;return proof}
  await assert.rejects(b.unlock({...common,recover:stale}),/Legacy Google recovery is unavailable/)
  await assert.rejects(b.unlock({...common,proof}),/Legacy Google recovery is unavailable/)
  assert.equal(requests,0)
  provider.rejectWrite=false
  await assert.rejects(b.unlock({...common,pass}))
  const after=await b.unlock({...common,pass:next})
  assert.equal((await b.credentialSnapshot(after.keys)).values.openai,secret)
  assert.equal(after.events[0].value.name,meal.name)
  const {openReplica}=await import('../src/protection.mjs')
  assert.deepEqual((await openReplica(before,after)).events,after.events)
  await assert.rejects(a.sync(A),/Password changed/)
  await b.protect({...common,keys:after.keys,currentPass:next,newPass:'second replacement'})
  await assert.rejects(a.unlock({...common,proof}),/Legacy Google recovery is unavailable/)
  const final=await a.unlock({...common,pass:'second replacement'})
  assert.equal((await a.credentialSnapshot(final.keys)).values.openai,secret)
  for(const f of m.files.values())for(const value of [secret,pass,next,proof])assert(!f.contents.includes(value))
})

test('legacy recovery remains closed even when an old tab still holds its encrypted record',async()=>{
  const m=mock(),api=m.client()
  const {anchor}=await api.sync(initial())
  const account=(await api.account()).id,proof=btoa('p'.repeat(32))
  await seedLegacyRecovery(m.files,account,anchor,proof)
  const before=m.files.get('legacy-access').contents
  let requests=0
  const options={account,anchor,keys,newPass:'Fixture willow atlas harbor',check,
    async recover(){requests++;return proof}}
  for(const action of [api.unlock,api.protect]){
    await assert.rejects(action(options),/Legacy Google recovery is unavailable/)
    assert.equal(requests,0)
    assert(m.files.get('legacy-access').contents===before)
  }
  assert.deepEqual((await api.unlock({account,anchor,pass,check})).events,[])
})

test('failed access commit keeps the original opt-in, retry replaces it and rejects a stale recovery prompt',async()=>{
  const m=mock(),a=m.client(),b=m.client(),events=[change([],food,meal)]
  const {anchor}=await a.sync({...initial(),events})
  const {id:account}=await a.account(),proof=btoa('w'.repeat(32))
  await seedLegacyRecovery(m.files,account,anchor,proof)
  const access=m.files.get('legacy-access'),snapshot=m.files.get(anchor).contents
  const newPass='Fixture cherry crane lantern',params={account,anchor,check,keys,newPass,currentPass:pass}
  access.rejectWrite=true
  await assert.rejects(a.protect(params),/Keep both unlock credentials/)
  assert(m.files.get(anchor).contents===snapshot)
  await assert.rejects(b.unlock({...params,proof}),/Legacy Google recovery is unavailable/)
  assert.deepEqual((await b.unlock({...params,pass})).events,events)
  access.rejectWrite=false
  const updated=await a.protect(params)
  const fresh=m.client()
  assert.deepEqual((await fresh.unlock({...params,pass:newPass})).events,events)
  let requests=0
  await assert.rejects(b.protect({...params,keys:updated,recover:()=>{requests++;return proof}}),/Legacy Google recovery is unavailable/)
  assert.equal(requests,0)
  assert(!access.contents.includes(newPass))
  const filename=await fresh.backup(events,updated,anchor,check)
  const file=[...m.files.values()].find(item=>item.name===filename).contents
  const {planRestore}=await import('../src/journal-backup.mjs')
  assert.deepEqual((await planRestore([],file,newPass)).next,events)
  await assert.rejects(planRestore([],file,pass))
})

test('verified replacement preserves settings, history, encrypted backup and separate keys',async()=>{
  const {digest,activeMeals,replacement}=await import('../src/transfer.mjs')
  const {client,files}=mock(),api=client()
  const setting=change([],crypto.randomUUID(),{type:'setting',kind:'goal',data:'Keep'})
  const before=[setting,change([],food,meal)]
  const {anchor}=await api.sync({...initial(),events:before})
  await api.credentialSnapshot(keys,{provider:'gemini',key:'g'.repeat(24)})
  const list=[{id:crypto.randomUUID(),value:{...meal,name:'Synthetic pear'}}]
  const after=replacement(before,list)
  const filename=await api.backupBeforeTransfer(before,keys,anchor,check)
  const backup=[...files.values()].find(f=>f.name===filename)
  assert.ok(backup&&!backup.contents.includes(meal.name))
  const {unseal,combine}=await import('../src/core.mjs')
  assert.deepEqual((await unseal(backup.contents,keys)).events,before)
  await api.sync({...initial(),events:after,expected:before,anchor})
  const latest=await client().reread(keys,anchor)
  assert.equal(await digest(activeMeals(combine(latest,before))),await digest(list))
  assert.deepEqual(latest.find(e=>e.id===setting.id),setting)
  assert.equal((await api.credentialSnapshot(keys)).values.gemini,'g'.repeat(24))
  await assert.rejects(api.backupBeforeTransfer(before,keys,anchor,check),/Drive changed/)
  await assert.rejects(api.sync({...initial(),events:after,expected:before,anchor}),/Drive changed/)
})

test('encrypted Yummary transfers are report-only, match prior settings and survive a fresh Drive read',async()=>{
  const {receiver,prepareArchive}=await import('../src/transfer.mjs')
  const {archivePacket,planArchive}=await import('../src/yummary-transfer.mjs')
  const {reportEvents}=await import('../scripts/archive-events.mjs')
  const {client}=mock(),api=client()
  const address='example@example.org'
  const goals={kcal:2000,fiber:21},goal='Example'
  const before=[change([],food,meal),...Object.entries({goals,goal}).map(([kind,data])=>change([],crypto.randomUUID(),{type:'setting',kind,data}))]
  const {anchor}=await api.sync({...initial(),events:before})
  const report={kind:'daily',from:local.slice(0,10),to:local.slice(0,10),loggedDays:1,calendarDays:1,meals:1,
    generatedAt:'2026-12-20T06:00:00Z',loggedFoods:[],findings:[],analysis:{overview:'Example',patterns:[],nextSteps:[]}}
  const reports=await reportEvents([{...meal,id:food,nutrients:meal.amounts}],[{report,stale:false}])
  const packet=await archivePacket(reports,before.slice(0,1),goal,goals)
  const tab=await receiver(true),file=await prepareArchive(tab.code,address,packet)
  assert(!file.includes('Example'))
  await assert.rejects(tab.read(file,'other@example.org'))
  const received=await tab.read(file,address)
  const plan=await planArchive(before,received)
  assert.equal(plan.added,1)
  await assert.rejects(planArchive(before,{...received,reports:[before[1]]}))
  await assert.rejects(planArchive(before.slice(0,2),received))
  await assert.rejects(planArchive(before.slice(1),received))
  assert.match(await api.backupBeforeTransfer(before,keys,anchor,check,true),/Yummary/)
  await api.sync({...initial(),events:plan.next,expected:before,anchor})
  const fresh=await client().reread(keys,anchor)
  const verified=await planArchive(fresh,received)
  assert.equal(verified.hash,plan.hash)
  assert.equal(verified.added,0)
  assert.deepEqual(fresh.slice(0,before.length),before)
})

test('migration verifies one visible merged copy, keeps hidden history, and separates secrets and backups',async()=>{
  const {seal,unseal}=await import('../src/core.mjs')
  const {files,client}=mock(),a=client(),A=initial()
  const first=change([],food,meal),second=change([],crypto.randomUUID(),{...meal,name:'Synthetic apple'})
  const legacy=async(id,events)=>{
    files.set(id,{id,name:'Menumoir PWA v1.enc',parents:['appDataFolder'],version:'1',
      appProperties:{writer:A.writer},contents:await seal(events,keys)})
  }
  await legacy('legacy',[first])
  await legacy('another',[second])
  const original=files.get('legacy').contents
  files.set('unrelated',{id:'unrelated',name:'Menumoir',contents:'User file',parents:['root']})
  A.anchor='legacy'
  await assert.rejects(a.sync({...A,pass:'incorrect passphrase'}),/That Password is not correct/)
  assert.equal(files.size,4)
  const result=await a.sync(A)
  assert(result.verified.migrated)
  assert.equal(result.anchor,'legacy')
  const byRole=role=>[...files.values()].filter(f=>f.appProperties?.role===role)
  const [root]=byRole('root'),[bin]=byRole('backups'),[guide]=byRole('guide'),[journal]=byRole('journal')
  assert.equal(result.verified.folder,root.id)
  assert.equal(root.name,'Menumoir')
  assert.equal(result.verified.inOpenDoers,true)
  const parent=files.get(root.parents[0])
  assert.equal(parent.name,'OpenDoers')
  assert.deepEqual(parent.parents,['root'])
  assert.equal(bin.name,'Backups')
  assert.equal(guide.name,'README.txt')
  assert.match(guide.contents,/Import/)
  assert.equal(journal.name,'Journal.enc')
  for(const f of [bin,guide,journal])assert.deepEqual(f.parents,[root.id])
  assert.deepEqual((await unseal(journal.contents,pass)).events,[first,second])
  assert.deepEqual(byRole('backup')[0].parents,[bin.id])
  assert.deepEqual((await unseal(byRole('backup')[0].contents,keys)).events,[first,second])
  assert.equal(files.get('legacy').contents,original)
  assert.equal(files.get('unrelated').contents,'User file')
  Object.assign(A,result)
  await a.sync(A)
  assert.equal(byRole('backup').length,1)
  assert.equal(byRole('journal').length,1)
  const prior=journal.contents
  const update=change(A.events,food,{...meal,notes:'New revision'})
  A.events.push(update)
  await a.sync(A)
  assert.equal(journal.contents,prior)
  assert.deepEqual((await unseal(changesFile({files},A.writer).contents,keys)).events,[first,update])
  assert.equal(files.get('legacy').contents,original)
  assert.deepEqual((await client().inspect(pass)).events,A.events)
  const filename=await a.backup(A.events,keys,A.anchor,check)
  assert(byRole('backup').some(f=>f.name===filename))
  await a.credentialSnapshot(keys,{provider:'gemini',key:'fake-provider-key'})
  const info=await a.account()
  await a.protect({account:info.id,anchor:A.anchor,keys,currentPass:pass,newPass:'replacement phrase',check})
  for(const f of files.values()){
    if(/keys v1|access v1/.test(f.name))assert.deepEqual(f.parents,['appDataFolder'])
    if(f.appProperties?.role)assert(!f.contents.includes('fake-provider-key'))
  }
  const unlocked=await client().unlock({account:info.id,anchor:'legacy',pass:'replacement phrase',check})
  assert.deepEqual(unlocked.events,A.events)
  assert.equal((await client().credentialSnapshot(unlocked.keys)).values.gemini,'fake-provider-key')
})

test('a missing folder is named after what is really in Trash, never as an unchanged local copy',async()=>{
  const {files,client}=mock(),a=client(),A=initial()
  Object.assign(A,await a.sync(A))
  const root=files.get(A.verified.folder),parent=files.get(root.parents[0]),journal=files.get(A.anchor)
  const inside=[...files.values()].filter(f=>f.parents?.[0]===root.id)
  // An older folder in Trash with the same marker must not be blamed.
  files.set('old',{...journal,id:'old',trashed:true,explicitlyTrashed:true})
  const trash=(list,explicit)=>{for(const f of list)Object.assign(f,{trashed:true,explicitlyTrashed:explicit})}
  const said=async()=>(await a.sync(A).then(()=>'',error=>error.message))
  trash([root],true)
  trash(inside,false)
  assert.equal(await said(),'The Menumoir folder is in Trash in Google Drive.')
  trash([parent],true)
  trash([root],false)
  assert.equal(await said(),'The OpenDoers folder is in Trash in Google Drive.')
  for(const f of [root,...inside])files.delete(f.id)
  parent.trashed=false
  assert.equal(await said(),'The Menumoir copy in Google Drive is gone. It is not in Trash.')
})

// A folder that was deleted for good takes everything inside along. The hidden
// links and settings of the account stay.
function wipe(files){
  for(const file of [...files.values()])if(file.parents?.[0]!=='appDataFolder'&&file.name!=='OpenDoers')files.delete(file.id)
}
const failed=run=>run.then(()=>assert.fail('It must not go on'),error=>error)
const others=['Rice','Soup'].map(name=>change([],crypto.randomUUID(),{...meal,name}))
async function twoDevices(){
  const m=mock(),A={...initial(),account:''},a=m.client()
  A.account=(await a.identity()).id
  A.events=[change([],food,meal)]
  Object.assign(A,await a.sync(A))
  const B={...initial(),account:A.account,anchor:A.anchor,events:A.events},b=m.client()
  await b.sync(B)
  return {...m,A,a,B,b}
}

test('a folder that is gone for good is made again only after a yes, with every meal, and says so once',async()=>{
  const {files,A,a,client}=await twoDevices(),before=A.anchor
  A.events=[...A.events,others[0]]
  wipe(files)
  const kept=structuredClone(files)
  const error=await failed(a.sync(A))
  assert.deepEqual(error.gone,{all:true,ids:[before]})
  assert(error.missing&&!error.retryable)
  assert.deepEqual(files,kept,'Nothing is written before the person agrees')
  a.acceptGone(error.gone.ids)
  const made=await a.sync(A)
  assert.notEqual(made.anchor,before)
  assert.equal(made.events.length,2)
  const fresh=await client().inspect(pass)
  assert(sameHistory(fresh.events,A.events))
  assert.deepEqual([...files.values()].filter(f=>f.appProperties?.role==='reference').map(f=>f.appProperties.journal),[made.anchor],'The stale link is gone')
  Object.assign(A,made)
  await a.sync(A)
})

test('a device that returns later adds its own meals to the new copy',async()=>{
  const {files,A,a,B,b}=await twoDevices()
  B.events=[...B.events,others[1]]
  wipe(files)
  a.acceptGone((await failed(a.sync(A))).gone.ids)
  Object.assign(A,await a.sync(A))
  Object.assign(B,await b.sync(B))
  assert.equal(B.anchor,A.anchor)
  assert.equal(B.events.length,2)
  assert.equal((await a.sync(A)).events.length,2)
})

test('another account, or a journal with another Password, never takes over a linked one',async()=>{
  const {files,A,a,B,b,client}=await twoDevices()
  B.events=[...B.events,others[1]]
  wipe(files)
  const c=client(),other=await derive('Another fictional one')
  c.acceptGone((await failed(c.account())).gone.ids,{newJournal:true})
  const made=await c.sync({events:[],keys:other,writer:crypto.randomUUID(),check,expected:[]})
  const kept=structuredClone(files)
  const error=await failed(b.sync(B))
  assert(error.other)
  assert.match(error.message,/another journal with its own Password/)
  assert.deepEqual(files,kept)
  // With the new Password, the person can join both.
  const joined=await b.sync({...B,pass:'Another fictional one'})
  assert.equal(joined.events.length,2)
  assert.equal(joined.keys.salt,other.salt)
  assert.equal(joined.anchor,made.anchor)
  await assert.rejects(client().sync({...A,account:'0'.repeat(64)}),/does not contain the linked journal/)
  await assert.rejects(client().sync({...A,account:undefined}),/does not contain the linked journal/)
})

test('an interrupted rebuild goes on, on this device or another',async()=>{
  for(const [method,role] of [['POST','root'],['POST','journal'],['POST','reference'],['DELETE','']]){
    const {files,A,a,B,b,on}=await twoDevices()
    B.events=[...B.events,others[1]]
    A.events=[...A.events,others[0]]
    wipe(files)
    a.acceptGone((await failed(a.sync(A))).gone.ids)
    on((verb,url,body)=>{if(verb===method&&(!role||body?.includes('"role":"'+role+'"')))throw Error('Connection lost')})
    assert.equal((await failed(a.sync(A))).retryable,true,role||method)
    on()
    // The other device may arrive first. It asks too, unless the copy is complete.
    const second=await b.sync(B).catch(async error=>{
      assert(error.gone,role||method)
      b.acceptGone(error.gone.ids)
      return b.sync(B)
    })
    Object.assign(B,second)
    Object.assign(A,await a.sync(A))
    Object.assign(B,await b.sync(B))
    assert.equal(A.events.length,3)
    assert(sameHistory(A.events,B.events))
    assert.equal([...files.values()].filter(f=>f.appProperties?.role==='root').length,1)
  }
})

test('two devices that rebuild at the same moment end with one folder and every meal',async t=>{
  // Two devices do not share the lock that two tabs have.
  Object.defineProperty(navigator,'locks',{value:undefined,configurable:true})
  t.after(()=>delete navigator.locks)
  const {files,A,a,B,b,on}=await twoDevices()
  A.events=[...A.events,others[0]]
  B.events=[...B.events,others[1]]
  wipe(files)
  for(const [api,journal] of [[a,A],[b,B]])api.acceptGone((await failed(api.sync(journal))).gone.ids)
  // Neither sees the other's folder before it makes its own.
  let waiting=0,release
  const both=new Promise(resolve=>{release=resolve})
  on(async(verb,url,body)=>{
    if(verb!=='POST'||!body.includes('"role":"root"'))return
    if(++waiting===2)release()
    await both
  })
  const results=await Promise.allSettled([a.sync(A),b.sync(B)])
  on()
  for(const {status,reason} of results)if(status==='rejected')assert(reason.retryable||/setup changed|Multiple/.test(reason.message),reason.message)
  assert([...files.values()].filter(f=>f.appProperties?.role==='root').length<=1)
  for(let i=0;i<2;i++)for(const [api,journal] of [[a,A],[b,B]]){
    const done=await api.sync(journal).catch(error=>{assert(error.gone);api.acceptGone(error.gone.ids);return api.sync(journal)})
    Object.assign(journal,done)
  }
  assert.equal(A.events.length,3)
  assert(sameHistory(A.events,B.events))
  assert.equal([...files.values()].filter(f=>f.appProperties?.role==='root').length,1)
})

test('only some missing files are replaced, and what Drive still has is kept',async()=>{
  const {files,A,a,B,b,client}=await twoDevices()
  B.events=[...B.events,others[1]]
  Object.assign(B,await b.sync(B))
  // The large first file is gone. The other device's changes are still there.
  files.delete(A.anchor)
  const error=await failed(a.sync(A))
  assert.deepEqual(error.gone,{all:false,ids:[A.anchor]})
  a.acceptGone(error.gone.ids)
  const made=await a.sync(A)
  assert(sameHistory(made.events,B.events))
  assert(sameHistory((await client().inspect(pass)).events,B.events))
})

test('chats return to a new copy with the meals',async()=>{
  const {mergeChats,revise}=await import('../src/chat-merge.mjs')
  const {files,A,a,client}=await twoDevices()
  const history=revise(mergeChats(),{limit:5,chats:[{id:'thread',title:'Synthetic',choice:{prior:0},turns:[{id:'one',at:1,text:'Question',answer:'Answer'}]}]})
  await a.syncChats({...A,folder:A.verified.folder,history})
  wipe(files)
  a.acceptGone((await failed(a.sync(A))).gone.ids)
  Object.assign(A,await a.sync(A))
  await a.syncChats({...A,folder:A.verified.folder,history})
  const read=await client().syncChats({...A,folder:A.verified.folder,history:mergeChats()})
  assert.deepEqual(read.chats.map(chat=>chat.id),['thread'])
})

test('a folder in Trash is put back with every file, and a moved one is never replaced',async()=>{
  const {files,A,a}=await twoDevices()
  const root=files.get(A.verified.folder)
  Object.assign(root,{trashed:true,explicitlyTrashed:true})
  const inside=[...files.values()].filter(f=>f.parents?.[0]===root.id)
  for(const f of inside)Object.assign(f,{trashed:true,explicitlyTrashed:false})
  const error=await failed(a.sync(A))
  assert.deepEqual(error.trash,{what:'Menumoir folder',ids:[root.id]})
  assert.equal(error.gone,undefined)
  await a.putBack(error.trash.ids)
  for(const f of inside)f.trashed=false // Google does this with the folder.
  assert.equal((await a.sync(A)).anchor,A.anchor)
  files.get(A.anchor).parents=['elsewhere']
  const moved=await failed(a.sync(A))
  assert(moved.missing&&!moved.gone&&!moved.trash)
})

test('the Password and API keys follow a new copy, and a changed Password is not overruled',async()=>{
  const {files,A,a,B,b,client}=await twoDevices()
  await a.credentialSnapshot(A.keys,{provider:'gemini',key:'fake-provider-key'})
  const next='A newer fictional one'
  const rekeyed=await a.protect({account:A.account,anchor:A.anchor,currentPass:pass,newPass:next,keys:A.keys,check})
  wipe(files)
  b.acceptGone((await failed(b.sync(B))).gone.ids)
  assert.match((await failed(b.sync(B))).message,/changed on another device/)
  A.keys=rekeyed
  a.acceptGone((await failed(a.sync(A))).gone.ids)
  Object.assign(A,await a.sync(A))
  const later=await client().unlock({account:A.account,anchor:B.anchor,pass:next,check})
  assert.equal(later.anchor,A.anchor)
  assert.equal(later.events.length,1)
  assert.equal((await client().credentialSnapshot(later.keys)).values.gemini,'fake-provider-key')
})

test('a new journal after a lost one sets the old settings aside',async()=>{
  const {files,A,a,client}=await twoDevices()
  await a.credentialSnapshot(A.keys,{provider:'gemini',key:'fake-provider-key'})
  await a.protect({account:A.account,anchor:A.anchor,currentPass:pass,newPass:'A newer fictional one',keys:A.keys,check})
  wipe(files)
  const c=client(),other=await derive('Another fictional one')
  c.acceptGone((await failed(c.account())).gone.ids,{newJournal:true})
  await c.sync({events:[],keys:other,writer:crypto.randomUUID(),check,expected:[]})
  assert.equal((await client().inspect('Another fictional one')).events.length,0)
  assert.deepEqual((await client().credentialSnapshot(other)).values,{})
  assert.equal([...files.values()].filter(f=>/ replaced \d{4}-/.test(f.name)&&f.appProperties.menumoir).length,2,'Delete all personal data still finds them')
})

test('a deleted account is refused before a missing copy can be offered',async()=>{
  const {files,A}=await twoDevices()
  wipe(files)
  const api=drive(async(url)=>{
    if(url.includes('/about?'))return Response.json({user:{permissionId:'synthetic-owner'}})
    const u=new URL(url),id=u.pathname.split('/').pop()
    return id==='files'?Response.json({files:listing(files,u)}):new Response('',{status:404})
  },async()=>{throw Object.assign(Error('Google sign-in ended.'),{revoked:true})})
  api.authorize('testing',3600,'ticket')
  const error=await failed(api.sync(A))
  assert.equal(error.gone,undefined)
  assert(error.revoked)
  assert.equal(api.available(),false)
})

test('missing, moved or shared visible data blocks writes even on a fresh device',async()=>{
  const {files,client}=mock(),a=client(),A=initial()
  Object.assign(A,await a.sync(A))
  const f=files.get(A.anchor),root=files.get(A.verified.folder)
  const count=files.size
  f.trashed=true
  await assert.rejects(client().account(),error=>error.missing&&/^[a-f0-9]{64}$/.test(error.info.id)&&/The Menumoir journal file is in Trash/.test(error.message))
  await assert.rejects(a.sync(A),/The Menumoir journal file is in Trash/)
  f.trashed=false
  f.parents=['another']
  await assert.rejects(a.sync(A),/missing or moved/)
  f.parents=[root.id]
  root.shared=true
  await assert.rejects(a.sync(A),/private/)
  root.shared=false
  files.set('duplicate',{...root,id:'duplicate'})
  await assert.rejects(client().account(),/Multiple/)
  assert.equal(files.size,count+1)
})

test('failed migration readback cannot report success or overwrite a legacy snapshot',async()=>{
  const {seal}=await import('../src/core.mjs')
  const {files,client}=mock(),a=client()
  const data=await seal([change([],food,meal)],keys)
  files.set('old',{id:'old',name:'Menumoir PWA v1.enc',parents:['appDataFolder'],contents:data})
  const insert=files.set.bind(files)
  files.set=(id,file)=>insert(id,file.appProperties?.role==='journal'?{...file,contents:'{}'}:file)
  await assert.rejects(a.sync({...initial(),anchor:'old'}),/Invalid encrypted/)
  assert.equal(files.get('old').contents,data)
  assert(![...files.values()].some(f=>f.appProperties?.journal))
})

test('late legacy writes are copied to the visible journal without touching the hidden file',async()=>{
  const {seal,unseal}=await import('../src/core.mjs')
  const {files,client}=mock(),a=client(),A=initial()
  const old={id:'old',name:'Menumoir PWA v1.enc',parents:['appDataFolder'],version:'1',contents:await seal([],keys)}
  files.set(old.id,old)
  A.anchor=old.id
  Object.assign(A,await a.sync(A))
  const visible=[...files.values()].find(f=>f.appProperties?.role==='journal')
  const changed=[change([],food,meal)]
  const update=await seal(changed,keys)
  old.contents=update
  old.version='2'
  Object.assign(A,await a.sync(A))
  assert.deepEqual(A.events,changed)
  assert.deepEqual((await unseal(visible.contents,keys)).events,changed)
  assert.equal(old.contents,update)
  const version=visible.version
  await a.sync(A)
  assert.equal(visible.version,version)
})

test('encrypted Drive chat replicas merge offline replies, deletions and settings independently of meals',async()=>{
  const {mergeChats,revise,chatPurpose}=await import('../src/chat-merge.mjs')
  const {unseal}=await import('../src/core.mjs')
  const m=mock(),a=m.client(),b=m.client(),A=initial(),B=initial()
  Object.assign(A,await a.sync(A))
  const base={anchor:A.anchor,folder:A.verified.folder}
  const send=(client,state,history,extra)=>client.syncChats({...state,...base,history,...extra})
  const empty=mergeChats()
  const turn=(id,at)=>({id,at,text:'Synthetic question '+id,answer:'Synthetic text',photos:1,images:['private photo']})
  const first=revise(empty,{limit:5,chats:[{id:'thread',title:meal.name,choice:{prior:0},turns:[turn('one',1)]}]})
  await send(a,A,empty)
  assert(![...m.files.values()].some(f=>f.appProperties.role==='chat'))
  await send(a,A,first)
  const file=[...m.files.values()].find(f=>f.name==='Chats.enc')
  assert.equal(file.parents[0],base.folder)
  assert(!file.contents.includes(meal.name))
  await assert.rejects(unseal(file.contents,keys))
  const opened=await unseal(file.contents,keys,chatPurpose)
  assert(!JSON.stringify(opened).includes('private photo'))
  assert.deepEqual(await send(b,B,empty),first)
  const reply=(id,at)=>revise(first,{limit:5,chats:[{...first.chats[0],turns:[turn('one',1),turn(id,at)]}]})
  await Promise.all([send(a,A,reply('left',2)),send(b,B,reply('right',3))])
  const merged=await send(a,A,first)
  assert.deepEqual(merged.chats[0].turns.map(t=>t.id),['one','left','right'])
  assert.equal(merged.chats[0].choice.prior,0)
  assert.equal((await a.inspect(pass)).events.length,0)
  const remove=revise(merged,{limit:0,chats:[]})
  await send(a,A,remove)
  const stale=await send(b,B,first)
  assert.equal(stale.limit,0)
  assert.equal(stale.chats.length,0)
  assert.deepEqual(stale.deleted,['thread'])
  const again=revise(stale,{limit:'all',chats:[]})
  await send(b,B,again)
  assert.equal((await send(a,A,first)).chats.length,0)
  assert.equal((await send(a,A,first)).limit,'all')
  await assert.rejects(send(a,A,empty,{folder:'wrong'}),/original/)
  await assert.rejects(send(b,B,first,{anchor:'unknown'}),/original/)
  file.shared=true
  await assert.rejects(send(a,A,empty),/private/)
  assert.equal((await a.inspect(pass)).events.length,0)
})

test('Drive passphrase rotation includes separate chat files and rejects stale credentials',async()=>{
  const {mergeChats}=await import('../src/chat-merge.mjs')
  const m=mock(),api=m.client(),A=initial()
  Object.assign(A,await api.sync(A))
  const chat={...A,folder:A.verified.folder,history:mergeChats({limit:3,chats:[{id:'legacy',title:'Older chat',choice:{previous:false},turns:[]}]})}
  await api.syncChats(chat)
  const account=(await api.account()).id
  const next=await api.protect({account,anchor:A.anchor,check,keys,currentPass:pass,newPass:'different synthetic pass'})
  await assert.rejects(api.syncChats(chat))
  assert.deepEqual(await api.syncChats({...chat,keys:next,history:mergeChats()}),chat.history)
})

test('personal background estimates recover by ID and request cleanup without a second estimate',async()=>{
  const calls=[]
  const ai=openAI(async(url,opts)=>{
    calls.push(opts.method)
    if(opts.method==='POST'){
      const body=JSON.parse(opts.body)
      assert(body.background&&body.store)
      return Response.json({id:'resp_fake',status:'queued'})
    }
    assert(url.endsWith('/responses/resp_fake'))
    return Response.json({id:'resp_fake',status:'completed',
      output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({...meal,food:true})}]}]})
  })
  ai.configure('sk-'+'x'.repeat(25))
  ai.setBackground(true)
  const reply=await ai.run({description:'Food',model:'gpt-6-luna'})
  assert.equal(reply.amounts.kcal,185)
  assert.deepEqual(calls,['POST','GET','DELETE'])
  ai.clear()
  assert.equal(ai.background(),false)
})

test('a large journal exchanges only recent revisions after the baseline is cached',async t=>{
  const m=mock()
  const a=m.client(),b=m.client(),A=initial(),B=initial()
  A.events=Array.from({length:1000},()=>change([],crypto.randomUUID(),{...meal,notes:'x'.repeat(3900)}))
  Object.assign(A,await a.sync(A))
  const checkpoint=m.files.get(A.anchor)
  const baselineBytes=checkpoint.contents.length
  assert(baselineBytes>5000000)
  await a.inspect(keys,A.anchor)
  Object.assign(B,await b.sync(B))
  m.uploads.length=m.downloads.length=0
  const parent=A.events[0],edit=change(A.events,parent.id,{...meal,amounts:{kcal:0}})
  A.events.push(edit)
  await a.sync(A)
  Object.assign(B,await b.sync(B))
  const tail=changesFile(m,A.writer)
  assert.deepEqual((await openJournalFile(tail.contents,keys)).events,[parent,edit])
  assert.deepEqual(B.events,A.events)
  assert.equal(checkpoint.version,'1')
  assert.deepEqual(m.uploads.map(f=>f.id),[tail.id])
  assert(m.uploads[0].bytes<baselineBytes/500)
  assert.deepEqual(m.downloads.map(f=>f.id),[tail.id,tail.id])
  t.diagnostic(`${baselineBytes} baseline bytes, ${m.uploads[0].bytes} upload bytes, ${m.downloads[1].bytes} peer download bytes`)
  await b.sync(B)
  assert.equal(m.uploads.length,1)
  assert.equal(m.downloads.length,2)
  const current=await m.client().reread(keys,A.anchor)
  assert.deepEqual(current,A.events)
})

test('large consolidation keeps the prior tail and verified v1 backups retain every revision',async()=>{
  const {planRestore}=await import('../src/journal-backup.mjs')
  const m=mock(),api=m.client(),A=initial()
  A.events=Array.from({length:1000},()=>change([],crypto.randomUUID(),{...meal,notes:'x'.repeat(3900)}))
  Object.assign(A,await api.sync(A))
  const parent=A.events[0]
  A.events.push(change(A.events,parent.id,null))
  await api.sync(A)
  const tail=changesFile(m,A.writer),initialTail=tail.contents
  A.events.push(...Array.from({length:128},()=>change([],crypto.randomUUID(),meal)))
  const checkpoint=m.files.get(A.anchor)
  checkpoint.rejectWrite=true
  await assert.rejects(api.sync(A),error=>error.retryable===true)
  assert.equal(tail.contents,initialTail)
  assert.equal((await m.client().reread(keys,A.anchor)).length,1001)
  checkpoint.rejectWrite=false
  await api.sync(A)
  assert.equal(tail.contents,initialTail)
  assert.deepEqual((await openJournalFile(m.files.get(A.anchor).contents,keys)).events,A.events)
  const next=change([],crypto.randomUUID(),meal)
  A.events.push(next)
  const fresh=m.client()
  await fresh.sync(A)
  assert.deepEqual((await openJournalFile(tail.contents,keys)).events,[next])
  assert.equal((await fresh.account()).visibleCount,2)
  assert.deepEqual(await fresh.reread(keys,A.anchor),A.events)
  await fresh.backup(A.events,keys,A.anchor,check)
  const file=[...m.files.values()].find(f=>f.appProperties?.role==='backup')
  const restored=await planRestore([],file.contents,keys)
  assert.deepEqual(restored.next,A.events)
  assert.equal((await planRestore(restored.next,file.contents,keys)).added,0)
  assert.deepEqual(m.sessions,['POST','PATCH','PATCH','POST'])
})

test('lost acknowledgements reconcile both change creation and update without writing again',async()=>{
  const m=mock(),A=initial()
  Object.assign(A,await m.client().sync(A))
  for(let i=0;i<2;i++){
    A.events.push(change([],crypto.randomUUID(),meal))
    m.loseReply()
    await assert.rejects(m.client().sync(A),error=>error.retryable===true)
    const before=m.uploads.length
    assert.deepEqual((await m.client().sync(A)).events,A.events)
    assert.equal(m.uploads.length,before)
    assert.equal((await m.client().account()).visibleCount,2)
  }
  const tail=changesFile(m,A.writer)
  assert([...m.files.values()].some(f=>f.appProperties?.journal===tail.id))
  tail.trashed=true
  await assert.rejects(m.client().sync(A),/The Menumoir journal file is in Trash/)
  assert.equal(m.uploads.length,3)
})

test('follow-up recovery persists even when the checkpoint has the same revision ID',async()=>{
  const m=mock(),a=m.client(),A=initial()
  const parent=change([],food,meal)
  const full=change([parent],food,{...meal,followUp:{original:'Fictional oats',turns:[],fixed:['kcal']}})
  A.events=[parent,{...full,value:meal}]
  Object.assign(A,await a.sync(A))
  A.events=[parent,full]
  await a.sync(A)
  const tail=changesFile(m,A.writer)
  assert.deepEqual((await openJournalFile(tail.contents,keys)).events,A.events)
  const append=change([],crypto.randomUUID(),meal)
  A.events.push(append)
  await a.sync(A)
  assert.deepEqual(await m.client().reread(keys,A.anchor),A.events)
  assert.deepEqual((await openJournalFile(tail.contents,keys)).events,A.events)
})

test('an encrypted delta over the byte limit goes into the writer checkpoint',async()=>{
  const m=mock(),a=m.client(),A=initial()
  Object.assign(A,await a.sync(A))
  A.events=Array.from({length:51},()=>change([],crypto.randomUUID(),{...meal,notes:'x'.repeat(3900)}))
  await a.sync(A)
  assert.equal((await a.account()).visibleCount,1)
  assert(m.files.get(A.anchor).contents.length>256*1024)
  assert.deepEqual(await m.client().reread(keys,A.anchor),A.events)
})

test('offline edit and deletion retain both versions in either arrival order and resolve once',async()=>{
  const start=change([],food,meal),control=change([],crypto.randomUUID(),meal)
  const deleted=change([start],food,null),edited=change([start],food,{...meal,amounts:{kcal:210}})
  for(const order of [[deleted,edited],[edited,deleted]]){
    const m=mock(),a=m.client(),b=m.client(),A=initial(),B=initial()
    A.events=[start,control]
    Object.assign(A,await a.sync(A))
    B.anchor=A.anchor
    A.events=[start,control,order[0]]
    B.events=[start,control,order[1]]
    await a.sync(A)
    await b.sync(B)
    const fresh=m.client(),remote=await fresh.reread(keys,A.anchor)
    const day=summary(remote,'2026-12-19')
    assert.equal(day.conflicts.length,1)
    assert.deepEqual(day.meals.map(event=>event.id),[control.id])
    const resolution=change(remote,food,null)
    assert.deepEqual(new Set(resolution.parents),new Set([deleted.rev,edited.rev]))
    const oldTail=changesFile(m,B.writer).contents
    await a.sync({...A,events:[...remote,resolution]})
    const previousUploads=m.uploads.length
    await b.sync(B)
    assert.equal(m.uploads.length,previousUploads)
    assert.equal(changesFile(m,B.writer).contents,oldTail)
    const reread=await m.client().reread(keys,A.anchor)
    assert(sameHistory(reread,[...remote,resolution]))
    const resolved=summary(reread,'2026-12-19')
    assert.equal(resolved.conflicts.length,0)
    assert.deepEqual(resolved.meals.map(event=>event.id),[control.id])
  }
})

test('Drive only marks network, timeout, stale precondition, rate limit and server failures for retry',async()=>{
  for(const status of [0,400,401,403,404,408,412,429,500,503]){
    const cloud=drive(async()=>{
      if(!status)throw new TypeError('network')
      return new Response(null,{status})
    })
    cloud.authorize('synthetic',3600)
    await assert.rejects(cloud.sync(initial()),error=>
      !!error.retryable===[0,408,412,429,500,503].includes(status))
  }
})

test('a full Drive and a busy Google are temporary, a refusal is not',async()=>{
  const reply=reason=>Response.json({error:{code:403,errors:[{domain:'global',reason}]}},{status:403})
  for(const [reason,text,retryable] of [['storageQuotaExceeded',/^Your Google Drive is full\./,true],
    ['rateLimitExceeded',/busy/,true],['userRateLimitExceeded',/busy/,true],
    ['insufficientFilePermissions',/refused access/,false],['appNotAuthorizedToFile',/refused access/,false],
    ['domainPolicy',/refused access/,false],['dailyLimitExceeded',/refused access/,false],['madeUp',/refused access/,false]]){
    const cloud=drive(async()=>reply(reason))
    cloud.authorize('synthetic',3600)
    await assert.rejects(cloud.sync(initial()),error=>text.test(error.message)&&!!error.retryable===retryable,reason)
  }
})

test('a renewal without an answer is temporary, a refused one is not',async()=>{
  for(const [status,retryable] of [[0,true],[429,true],[500,true],[503,true],[400,false],[401,false],[403,false]]){
    const send=async()=>{
      if(!status)throw new TypeError('network')
      return new Response(null,{status})
    }
    await assert.rejects(exchange({ticket:'synthetic'},send),error=>!!error.retryable===retryable&&!/^network$/.test(error.message),String(status))
  }
})

test('a download that breaks off is temporary',async()=>{
  const {files,client}=mock(),a=client(),A=initial()
  Object.assign(A,await a.sync(A))
  const broken=drive(async(url,options)=>{
    const u=new URL(url)
    if(u.searchParams.get('alt')==='media'){
      return new Response(new ReadableStream({start:stream=>stream.error(Error('cut'))}))
    }
    return Response.json({files:listing(files,u)})
  })
  broken.authorize('synthetic',3600)
  await assert.rejects(broken.sync(A),error=>error.retryable===true)
})

test('Drive preserves old settings outside the current schema across a second writer and backup',async()=>{
  const m=mock(),a=m.client(),b=m.client(),A=initial(),B=initial()
  const legacy={...change([],crypto.randomUUID(),meal),value:{type:'setting',kind:'goals',data:{fiber:-1}}}
  A.events=[legacy,change([],food,meal)]
  Object.assign(A,await a.sync(A))
  const apple=change([],crypto.randomUUID(),{...meal,name:'Synthetic apple'})
  B.events=[apple]
  Object.assign(B,await b.sync(B))
  assert.deepEqual(B.events,[...A.events,apple])
  assert.deepEqual((await a.inspect(pass)).events,B.events)
  const file=await b.backup(B.events,keys,B.anchor,check)
  const {openJournalFile}=await import('../src/core.mjs')
  const data=[...m.files.values()].find(f=>f.name===file).contents
  assert.deepEqual((await openJournalFile(data,keys)).events,B.events)
})

test('independent device unlock keys preserve encrypted Drive sync, offline edits and passphrase rotation',async()=>{
  const {registerDevice,protectDevice,verifyDevice,confirmPassphrase}=await import('../src/passkey.mjs')
  const {deviceUpdate}=await import('../src/device.mjs')
  const {authenticator}=await import('./passkey-fixture.mjs')
  const {openLocal}=await import('../src/local-journal.mjs')
  const {seal,mergeHistory}=await import('../src/core.mjs')
  const m=mock(),phone=m.client(),desktop=m.client(),A=initial(),B=initial()
  const authA=authenticator(3),authB=authenticator(4),slot='same profile on separate devices'
  const enroll=async(auth,secret,active)=>protectDevice(slot,await registerDevice(auth),await confirmPassphrase(secret,active),auth)
  A.events.push(change([],food,meal))
  Object.assign(A,await phone.sync(A))
  const before=m.files.get(A.anchor).contents
  const first=await enroll(authA,pass,A.keys)
  assert.equal(m.files.get(A.anchor).contents,before)
  const remote=await desktop.inspect(pass)
  B.events=remote.events
  const second=await enroll(authB,pass,remote.keys)
  await assert.rejects(verifyDevice(slot,first,authB))
  A.keys=await verifyDevice(slot,first,authA)
  B.keys=await verifyDevice(slot,second,authB)
  A.events.push(change(A.events,crypto.randomUUID(),{...meal,name:'Offline apple',amounts:{kcal:70}}))
  m.fail(503)
  await assert.rejects(phone.sync(A))
  m.fail(0)
  B.events.push(change(B.events,food,{...meal,amounts:{kcal:210}}))
  Object.assign(B,await desktop.sync(B))
  Object.assign(A,await phone.sync(A))
  Object.assign(B,await desktop.sync(B))
  const total=events=>summary(events,'2026-12-19').total.kcal.value
  assert.equal(total(B.events),280)
  assert.equal(total(A.events),280)
  // Turning off verification removes the phone key. Desktop still needs its own credential.
  assert.equal(deviceUpdate(first,'forget',null,first.revision),undefined)
  A.keys=(await phone.inspect(pass)).keys
  B.keys=await verifyDevice(slot,second,authB)
  B.events.push(change(B.events,crypto.randomUUID(),{...meal,name:'Offline tea',amounts:{kcal:10}}))
  const offline=JSON.stringify({blob:await seal(B.events,B.keys)})
  const account=(await phone.account()).id,latest='Fixture shadow ridge clover'
  A.keys=await phone.protect({account,anchor:A.anchor,keys:A.keys,currentPass:pass,newPass:latest,check})
  await assert.rejects(desktop.sync(B),/Password changed/)
  const access=await desktop.unlock({account,anchor:B.anchor,pass:latest,check})
  const saved=await openLocal(offline,access.keys,undefined,access)
  B.events=mergeHistory(access.events,saved.events)
  const marker=deviceUpdate(second,'delete')
  const restored=await protectDevice(slot,marker,await confirmPassphrase(latest,access.keys),authB)
  B.keys=await verifyDevice(slot,restored,authB)
  Object.assign(B,await desktop.sync(B))
  Object.assign(A,await phone.sync(A))
  assert.equal(total(A.events),290)
  assert.equal(total((await m.client().inspect(latest)).events),290)
  for(const file of m.files.values())for(const secret of [first.id,second.id,first.input,second.input,first.wrapped,second.wrapped,latest,'Offline apple','Offline tea'])
    assert(!file.contents.includes(secret))
})

test('encrypted Overview order syncs, concurrent edits survive offline and converge after choosing a version',async()=>{
  const {defaultLayout,overviewState,overviewChanges}=await import('../src/overview.mjs')
  const m=mock(),a=m.client(),b=m.client(),A=initial(),B=initial()
  const first={primary:'fiber',secondary:['fat','kcal','sodium'],additional:['iron','protein']}
  A.events=[change([],food,meal),...overviewChanges([],first)]
  Object.assign(A,await a.sync(A))
  Object.assign(B,await b.sync(B))
  assert.deepEqual(overviewState(B.events).layout,first)
  const second={...first,additional:['protein','iron']}
  A.events.push(...overviewChanges(A.events,second))
  B.events.push(...overviewChanges(B.events,defaultLayout))
  m.fail(503)
  await assert.rejects(b.sync(B))
  m.fail(0)
  Object.assign(A,await a.sync(A))
  Object.assign(B,await b.sync(B))
  Object.assign(A,await a.sync(A))
  assert.deepEqual(overviewState(A.events),overviewState(B.events))
  assert.deepEqual(new Set(overviewState(A.events).conflicts),new Set([second,defaultLayout]))
  assert.equal(summary(A.events,'').conflicts.length,0)
  B.events.push(...overviewChanges(B.events,second))
  await b.sync(B)
  Object.assign(A,await a.sync(A))
  assert.deepEqual(overviewState(A.events).layout,second)
  assert.deepEqual(overviewState(A.events).conflicts,[])
  assert.deepEqual(summary(A.events,'').meals[0].value,meal)
  for(const f of m.files.values())assert.doesNotMatch(f.contents,/overview|secondary|additional/)
})

test('Trends keeps both offline orders until resolved, even after replay and restart',async()=>{
  const {trendChanges,trendState}=await import('../src/overview.mjs')
  const original=['kcal','fiber'],layouts=[['fiber','protein','sodium'],['sodium','protein','fiber']]
  const baseline=[change([],food,meal),...trendChanges([],original)]
  // Replay the very same revisions in both delivery orders.
  const edits=layouts.map(layout=>trendChanges(baseline,layout))
  let conflict
  for(const order of [[0,1],[1,0]]){
    const m=mock(),clients=[m.client(),m.client()],writers=[initial(),initial()]
    const sync=async i=>Object.assign(writers[i],await clients[i].sync(writers[i]))
    writers[0].events=baseline
    await sync(0)
    await sync(1)
    for(const [i,writer] of writers.entries()){
      assert.deepEqual(trendState(writer.events).layout,original)
      writer.events=[...writer.events,...edits[i]]
    }
    for(const i of [...order,order[0]])await sync(i)
    conflict??=trendState(writers[0].events)
    assert.deepEqual(new Set(conflict.conflicts),new Set(layouts))
    for(const writer of writers)assert.deepEqual(trendState(writer.events),conflict)
    const resolution=trendChanges(writers[0].events,layouts[1])
    writers[0].events.push(...resolution)
    await sync(0)
    for(const [i,writer] of writers.entries()){
      const reopened=await m.client().sync({...writer,events:[...baseline,...edits[i]]})
      assert.deepEqual(trendState(reopened.events),{
        layout:layouts[1],conflicts:[],incompatible:false,revisions:[resolution.at(-1).rev]})
      assert.equal(reopened.events.length,baseline.length+edits.flat().length+resolution.length)
      assert.deepEqual(summary(reopened.events,'').meals[0].value,meal)
    }
    for(const file of m.files.values())assert.doesNotMatch(file.contents,/"(trends|sodium|protein|fiber)"/)
  }
})

test('automatic approval follows the encrypted key file across reloads but never a replacement or removal',async()=>{
  const m=mock(),a=m.client(),b=m.client()
  const key='sk-'+'q'.repeat(24)
  const first=await a.credentialSnapshot(keys,{provider:'openai',key})
  const items=new Map()
  const consent=scheduleConsent({getItem:k=>items.get(k),setItem:(k,v)=>items.set(k,v)},'test')
  const route=({revision})=>({provider:'openai',drive:true,background:false,repair:false,connection:revision})
  consent.save('schedule',route(first))
  assert(first.revision)
  assert(![...items.values()].join('').includes(key))
  assert(consent.allows('schedule',route(await b.credentialSnapshot(keys))))
  for(const next of ['sk-'+'r'.repeat(24),'',key]){
    await b.credentialSnapshot(keys,{provider:'openai',key:next})
    const changed=await a.credentialSnapshot(keys)
    assert.equal(changed.values.openai,next||undefined)
    assert(!consent.allows('schedule',route(changed)))
  }
})

test('default folder moves in place after unlock, with safe retry and the same files on both devices',async()=>{
  const {files,client,uploads}=mock(),a=client(),A=initial()
  A.events.push(change([],food,meal))
  Object.assign(A,await a.sync(A))
  await a.backup(A.events,keys,A.anchor,check)
  const root=files.get(A.verified.folder)
  files.delete(root.parents[0])
  delete root.appProperties.publisher
  root.parents=['opaque-root']
  const snapshot=[...files.values()].map(f=>[f.id,f.contents])
  const parents=()=>[...files.values()].filter(f=>f.name==='OpenDoers')
  await assert.rejects(client().sync({...A,pass:'Incorrect example'}),/That Password is not correct/)
  assert.equal(parents().length,0)
  assert.equal((await client().sync(A)).verified.inOpenDoers,false)
  assert.equal(parents().length,0)
  files.set('publisher',publisher())
  root.rejectMove=true
  const first=await client().sync(A)
  assert.equal(first.verified.inOpenDoers,false)
  assert.deepEqual(root.parents,['opaque-root'])
  assert.equal(parents().length,1)
  root.rejectMove=false
  root.lostMove=true
  const second=await client().sync(A)
  assert.equal(second.verified.inOpenDoers,true)
  assert.equal(second.verified.folder,root.id)
  assert.equal(second.anchor,A.anchor)
  assert.deepEqual(root.parents,[parents()[0].id])
  assert.equal((await a.sync(A)).verified.inOpenDoers,true)
  assert.equal(files.size,snapshot.length+1)
  assert.equal(uploads.length,1)
  for(const [id,data] of snapshot)assert.equal(files.get(id).contents,data)
  A.events.push(change(A.events,food,{...meal,notes:'After move'}))
  await a.sync(A)
  assert.deepEqual((await client().inspect(keys,A.anchor)).events,A.events)
})

test('simultaneous upgrades converge on one original journal and retry without creating more parents',async()=>{
  const {files,client}=mock(),A=initial()
  Object.assign(A,await client().sync(A))
  const root=files.get(A.verified.folder)
  delete root.appProperties.publisher
  root.parents=['opaque-root']
  await Promise.all([client().sync(A),client().sync(A)])
  const count=files.size
  const result=await client().sync(A)
  assert.equal(result.verified.inOpenDoers,true)
  assert.equal(result.verified.folder,root.id)
  assert.equal(result.anchor,A.anchor)
  assert.equal(files.size,count)
  assert.equal([...files.values()].filter(f=>f.appProperties?.role==='root').length,1)
})

test('an existing custom location is preserved and unrelated or shared parents are never selected',async()=>{
  const {files,client}=mock(),A=initial()
  const folder=publisher('manual')
  files.set('manual',{...folder,name:'My folder'})
  files.get('publisher').appProperties.opendoers='container'
  Object.assign(A,await client().sync(A))
  const root=files.get(A.verified.folder),parent=files.get(root.parents[0])
  assert.equal(parent.shared,false)
  assert.equal(parent.appProperties.opendoers,'container')
  parent.shared=true
  await assert.rejects(client().sync(A),/OpenDoers folder private/)
  parent.shared=false
  delete root.appProperties.publisher
  const count=files.size
  for(const [name,location] of [['Menumoir','manual'],['My meals','opaque-root']]){
    root.name=name
    root.parents=[location]
    const {verified}=await client().sync(A)
    assert.equal(verified.inOpenDoers,false)
    assert.equal(verified.folder,root.id)
    assert.deepEqual(root.parents,[location])
    assert.equal(files.size,count)
  }
})

test('the first sync makes My Drive / OpenDoers / Menumoir by itself, never on reads',async()=>{
  for(const interactive of [true,false]){
    const {files,client}=mock(),A=initial()
    files.clear()
    const never=()=>client(async()=>assert.fail('Nobody has to choose a folder'))
    const api=never()
    assert.equal((await api.account()).count,0)
    assert.deepEqual((await api.inspect(keys)).events,[])
    assert.equal(files.size,0)
    Object.assign(A,await api.sync({...A,interactive}))
    assert.equal(A.verified.inOpenDoers,true)
    const named=name=>[...files.values()].filter(f=>f.name===name)
    const [parent]=named('OpenDoers'),root=files.get(A.verified.folder)
    assert.deepEqual(parent.parents,['root'])
    assert.equal(parent.shared,false)
    assert.deepEqual([root.name,root.parents,root.appProperties.publisher],['Menumoir',[parent.id],parent.id])
    A.events.push(change([],food,meal))
    assert.equal((await never().sync(A)).verified.folder,root.id)
    await client().backup(A.events,keys,A.anchor,check)
    assert.deepEqual((await client().inspect(keys,A.anchor)).events,A.events)
    assert.deepEqual([named('OpenDoers').length,named('Menumoir').length,named('Backups').length],[1,1,1])
  }
})

test('an OpenDoers folder in Trash or with someone else is never reused for a new journal',async()=>{
  const {files,client}=mock()
  files.get('publisher').trashed=true
  const {verified}=await client().sync(initial())
  assert.notEqual(files.get(verified.folder).parents[0],'publisher')
  assert.equal(files.get('publisher').trashed,true)
  for(const patch of [{shared:true},{ownedByMe:false}]){
    const {files,client}=mock()
    Object.assign(files.get('publisher'),patch)
    await assert.rejects(client().sync(initial()),/OpenDoers folder private/)
    assert.equal(files.size,1)
  }
  files.clear()
  for(const id of ['one','two'])files.set(id,publisher(id))
  await assert.rejects(client().sync(initial()),/Multiple OpenDoers/)
  assert.equal(files.size,2)
})

test('two devices that start at the same moment end with one OpenDoers folder',async t=>{
  t.mock.method(Math,'random',()=>0)
  const {files,client}=mock()
  files.clear()
  const A=initial(),B=initial(),live=name=>[...files.values()].filter(f=>f.name===name&&!f.trashed)
  for(const {status,reason} of await Promise.allSettled([client().sync(A),client().sync(B)]))
    if(status==='rejected')assert.equal(reason.retryable,true,reason.message)
  Object.assign(A,await client().sync(A))
  await client().sync(B)
  assert.deepEqual([live('OpenDoers').length,live('Menumoir').length],[1,1])
  assert.equal(files.get(A.verified.folder).parents[0],live('OpenDoers')[0].id)
})

// An existing journal whose surrounding folder Google no longer shows.
async function withoutAccess(){
  const m=mock(),A=initial()
  Object.assign(A,await m.client().sync(A))
  const folder=m.files.get('publisher')
  m.files.delete(folder.id)
  A.events.push(change([],food,meal))
  return {...m,A,folder,journal:()=>m.files.get(A.anchor).contents}
}

test('wrong, inaccessible or unsafe selections never receive a journal',async()=>{
  for(const patch of [{name:'Other'},{parents:['nested']},{trashed:true},{mimeType:'application/vnd.google-apps.shortcut'},
    {shared:true},{ownedByMe:false},{shared:undefined},{ownedByMe:undefined},{id:'other-account'}]){
    const {files,client,A,folder,journal}=await withoutAccess(),before=journal(),count=files.size
    const problems=[]
    const api=client(async(token,signal,problem)=>{
      if(problems.push(problem)===3)throw Error('Folder selection canceled.')
      const selected={...folder,...patch}
      files.set(selected.id,selected)
      return 'publisher'
    })
    // The step stays open with the reason until the person cancels, unless
    // the folder itself is unsafe.
    await assert.rejects(api.sync(A),/selection canceled|folder private/)
    assert.equal(problems[0],undefined)
    for(const problem of problems.slice(1))assert.match(problem,/not the right folder.*named OpenDoers directly in My Drive/)
    assert.equal(journal(),before)
    assert.equal(files.size,count+1)
  }
})

test('a wrong folder can be corrected in the same step',async()=>{
  const {files,client,A,folder}=await withoutAccess()
  let picks=0
  const api=client(async()=>{
    if(++picks===1)return 'holiday-photos'
    files.set(folder.id,folder)
    return folder.id
  })
  assert.equal((await api.sync(A)).verified.inOpenDoers,true)
  assert.equal(picks,2)
})

test('an account switch aborts selection and ignores a late folder ID',async()=>{
  const {files,client,A,folder,journal}=await withoutAccess(),before=journal()
  const api=client(async(token,signal)=>{
    api.authorize('testing',3600,undefined,1)
    assert.equal(signal.aborted,true)
    files.set(folder.id,folder)
    return folder.id
  })
  await assert.rejects(api.sync(A),/Connect Google Drive/)
  assert.equal(journal(),before)
})

test('a pinned journal blocks moved or revoked parents, then resumes in the same folder',async()=>{
  const {files,client}=mock(),A=initial()
  Object.assign(A,await client().sync(A))
  const root=files.get(A.verified.folder),folder=files.get('publisher')
  files.delete(folder.id)
  A.events.push(change([],food,meal))
  const unchanged=structuredClone(files)
  await assert.rejects(client().sync(A),/OpenDoers/)
  await assert.rejects(client().syncChats({...A,folder:root.id,history:{}}),/OpenDoers/)
  await assert.rejects(client().backup([],keys,A.anchor,check),/OpenDoers/)
  assert.deepEqual(files,unchanged)
  const api=client(async()=>{
    files.set(folder.id,folder)
    return folder.id
  })
  assert.equal((await api.sync(A)).verified.folder,root.id)
  root.parents=['elsewhere']
  await assert.rejects(api.sync(A),/OpenDoers/)
  root.parents=[folder.id]
  assert.deepEqual((await client().inspect(keys,A.anchor)).events,A.events)
})

test('a device that finds another setup under way steps back, then joins the same folder',async t=>{
  t.mock.method(Math,'random',()=>0)
  const {files,client}=mock(),A=initial(),B=initial()
  files.clear()
  let other
  const slow={...A,check(){other??=client().sync(B)}}
  const results=await Promise.allSettled([client().sync(slow)])
  results.push(...await Promise.allSettled([other]))
  for(const {status,reason} of results)if(status==='rejected')assert.equal(reason.retryable,true,reason.message)
  const live=name=>[...files.values()].filter(f=>f.name===name&&!f.trashed)
  const first=await client().sync(A),second=await client().sync(B)
  assert.equal(first.verified.folder,second.verified.folder)
  assert.deepEqual([live('OpenDoers').length,live('Menumoir').length],[1,1])
})

test('legacy journals moved as a unit continue to work with an inaccessible publisher',async()=>{
  for(const parents of [undefined,['private-parent']]){
    const {files,client}=mock(),A=initial()
    Object.assign(A,await client().sync(A))
    const root=files.get(A.verified.folder)
    delete root.appProperties.publisher
    files.delete('publisher')
    root.parents=parents
    A.events.push(change([],food,meal))
    assert.equal((await client().sync(A)).verified.folder,root.id)
    await client().backup(A.events,keys,A.anchor,check)
    assert.deepEqual((await client().inspect(keys,A.anchor)).events,A.events)
    assert.deepEqual(root.parents,parents)
    assert.equal([...files.values()].filter(f=>f.name==='OpenDoers').length,0)
  }
})

test('a protected journal can regain its parent before unlock, rekey and interrupted repair',async()=>{
  const {files,client}=mock(),A=initial(),first=client()
  A.events.push(change([],food,meal))
  Object.assign(A,await first.sync(A))
  const common={account:(await first.account()).id,anchor:A.anchor,check}
  const next='Fixture second password',last='Fixture third password'
  const nextKeys=await first.protect({...common,currentPass:pass,newPass:next,keys})
  const folder=files.get('publisher')
  let chosen=0
  const open=()=>client(async()=>{
    chosen++
    files.set(folder.id,folder)
    return folder.id
  })
  files.delete(folder.id)
  await assert.rejects(open().unlock({...common,pass:'Incorrect Password'}))
  assert.equal(chosen,0)
  const unlocked=await open().unlock({...common,pass:next})
  assert.deepEqual(unlocked.events,A.events)
  assert.equal(chosen,1)
  files.delete(folder.id)
  files.get(A.anchor).rejectWrite=true
  await assert.rejects(open().protect({...common,currentPass:next,newPass:last,keys:nextKeys}),/interrupted/)
  assert.equal(chosen,2)
  files.get(A.anchor).rejectWrite=false
  files.delete(folder.id)
  const unchanged=structuredClone(files)
  await assert.rejects(client(async()=>{throw Error('Canceled')}).unlock({...common,pass:last}),/Canceled/)
  assert.deepEqual(files,unchanged)
  assert.deepEqual((await open().unlock({...common,pass:last})).events,A.events)
  assert.equal(chosen,3)
  assert.deepEqual((await client().inspect(last,A.anchor)).events,A.events)
})

test('background sync defers selection to a manual retry after cancellation or lost access',async()=>{
  const {files,client,A,folder}=await withoutAccess()
  let chosen=0
  const api=client(async()=>{
    if(++chosen===1)throw Error('Canceled')
    files.set(folder.id,folder)
    return folder.id
  })
  const unchanged=structuredClone(files)
  await assert.rejects(api.sync(A),/Canceled/)
  for(let i=0;i<2;i++)await assert.rejects(api.sync({...A,interactive:false}),/Sync now/)
  assert.equal(chosen,1)
  assert.deepEqual(files,unchanged)
  await api.sync(A)
  await api.sync({...A,interactive:false})
  assert.equal(chosen,2)
  assert.deepEqual((await client().inspect(keys,A.anchor)).events,A.events)
})

test('a picker cannot resume a stale backup after the journal layout changed',async()=>{
  for(const change of ['backups','journal','chat','reference']){
    const {files,client}=mock(),A=initial()
    Object.assign(A,await client().sync(A))
    const folder=files.get('publisher')
    files.delete(folder.id)
    const api=client(async()=>{
      files.set(folder.id,folder)
      const target=[...files.values()].find(file=>file.appProperties?.role===change)
      if(change==='backups'){
        target.trashed=true
        files.set('replacement',{...target,id:'replacement',trashed:false})
      }else if(change==='chat'){
        files.set('chat',{id:'chat',parents:[A.verified.folder],version:'1',
          appProperties:{...files.get(A.anchor).appProperties,role:'chat'}})
      }else target.version='2'
      return folder.id
    })
    await assert.rejects(api.backup(A.events,keys,A.anchor,check),/Drive setup changed/)
    assert(![...files.values()].some(file=>file.appProperties?.role==='backup'))
  }
})
