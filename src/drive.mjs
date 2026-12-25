import {chatPurpose,mergeChats} from './chat-merge.mjs'
import {driveNames,visibleDrive} from './drive-folder.mjs'
import {eraseDrive} from './drive-deletion.mjs'
import {parseAccess,openAccess,accessFromMaterial,openReplica,prepareAccess} from './protection.mjs'
import {material,importMaterial} from './core.mjs'
import {followUpRevisionCount,historyExtends,mergeHistory,openJournalFile,sameHistory,seal,unseal} from './core.mjs'
import {checkEnvelope,journalLimit} from './api.mjs'

const base='https://www.googleapis.com/drive/v3/files'
const upload='https://www.googleapis.com/upload/drive/v3/files'
const tailLimit=256*1024
const tailRevisions=128
const about='https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)'
const temporary=message=>Object.assign(Error(message),{retryable:true})
const invalid=()=>Error('Connect Google Drive to sync. Local changes are safe on this device.')
const idPath=id=>{
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]+$/.test(id))throw Error('Invalid Drive file ID.')
  return '/'+id
}

// Every change file is an ordinary v1 journal. Include all ancestors so an
// older reader can authenticate and validate it before merging other files.
function pendingRevisions(merged,visible,baseline,tail){
  const index=events=>new Map(events.map(event=>[event.rev,event]))
  const covered=(revisions,event)=>{
    const saved=revisions.get(event.rev)
    return saved&&(!event.value?.followUp||saved.value?.followUp)
  }
  const visibleIndex=index(visible),baselineIndex=index(baseline)
  // Trim earlier changes only when this writer's confirmed checkpoint covers them.
  const include=new Set(tail.filter(event=>!covered(baselineIndex,event)).map(event=>event.rev))
  for(let i=merged.length-1;i>=0;i--){
    const event=merged[i]
    if(include.has(event.rev)||!covered(visibleIndex,event)){
      include.add(event.rev)
      for(const parent of event.parents)include.add(parent)
      if(include.size>tailRevisions)return null
    }
  }
  return merged.filter(event=>include.has(event.rev))
}

// Each installation owns its checkpoint and changes file. Devices never overwrite each other.
// A previously seen file anchors a journal to a particular Google account.
export function drive(request=fetch,renew){
  let client=scopedDrive(request,renew,0)
  function reset(generation){
    client.disconnect()
    if(!Number.isSafeInteger(generation)||generation<0)throw invalid()
    client=scopedDrive(request,renew,generation)
  }
  return {
    ...Object.fromEntries(Object.keys(client).map(method=>[method,(...args)=>client[method](...args)])),
    authorize(token,seconds,ticket,generation=0){reset(generation);client.authorize(token,seconds,ticket)},
    resume(saved){reset(saved?.generation??0);client.resume(saved)}
  }
}

// A fresh authorization gets its own namespace and cache. Work started on a
// disconnected client cannot continue using a later authorization or namespace.
// Generation zero retains the original v1 file names and format.
function scopedDrive(request,renew,driveGeneration){
  const {namespace:name,reference,keys:keyFile,access:accessName}=driveNames(driveGeneration)
  let ticket,renewing,authorization=0
  let token='',expires=0,replicas=new Map()
  const active=()=>!!token&&Date.now()<expires
  const available=()=>active()||!!(ticket&&renew)
  function disconnect(){authorization++;token='';ticket=renewing=null;expires=0;replicas.clear()}
  function authorize(value,seconds,session){
    if(!value||!Number.isFinite(Number(seconds))||seconds<60)throw invalid()
    token=value;ticket=session
    expires=Date.now()+(Number(seconds)-30)*1000
  }
  async function ensure(force=false){
    if(!(ticket&&renew)){if(active()&&!force)return;throw invalid()}
    if(!force&&active()&&expires>Date.now()+60000)return
    if(!renewing){
      const before=authorization,session=ticket
      renewing=Promise.resolve().then(()=>renew(session)).then(grant=>{
        if(before!==authorization||!grant.token||!(grant.seconds>=60))throw invalid()
        if((grant.generation??0)!==driveGeneration)throw Object.assign(invalid(),{revoked:true})
        token=grant.token
        ticket=grant.ticket||ticket
        expires=Date.now()+(grant.seconds-30)*1000
      }).catch(error=>{
        if(before===authorization&&error.revoked)disconnect()
        throw error
      }).finally(()=>{if(before===authorization)renewing=null})
    }
    return renewing
  }
  async function call(url,options={},retry=true,timeout=20000,pinned){
    const before=authorization
    if(pinned)pinned.check()
    else await ensure()
    if(before!==authorization)throw invalid()
    const bearer=token
    let response
    try{
      response=await request(url,{...options,redirect:'error',credentials:'omit',cache:'no-store',
        signal:AbortSignal.timeout(timeout),headers:{...options.headers,Authorization:'Bearer '+bearer}})
    }catch{throw temporary('Drive could not be reached. Retry when online.')}
    if(before!==authorization||token!==bearer)throw invalid()
    pinned?.check()
    if(response.status===401){
      if(!pinned&&ticket&&renew&&retry){await ensure(true);return call(url,options,false,timeout)}
      disconnect();throw invalid()
    }
    if(response.status===403)throw Error('Drive access denied. Check the app permission and quota.')
    if(response.status===429)throw temporary('Drive rate limit reached. Try again later.')
    if([408,412].includes(response.status)||response.status>=500)
      throw temporary('Google Drive returned '+response.status+'. Retry sync.')
    if(response.status===404&&pinned?.allowMissing)return response
    if(!response.ok)throw Error('Google Drive returned '+response.status+'. Retry sync.')
    return response
  }
  async function query(spaces,filter,fields='id,name,version,size,mimeType,parents,shared,ownedByMe,appProperties',pinned){
    const files=[]
    const tokens=new Set()
    let pageToken
    do{
      const q=new URLSearchParams({spaces,
        fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'100'})
      if(filter)q.set('q',filter)
      if(pageToken)q.set('pageToken',pageToken)
      const page=await (await call(base+'?'+q,{},true,20000,pinned)).json()
      if(!Array.isArray(page?.files)||page.files.some(file=>!file||typeof file!=='object')||page.incompleteSearch||
        page.nextPageToken!=null&&(typeof page.nextPageToken!=='string'||tokens.has(page.nextPageToken)))
        throw Error('Drive returned an incomplete journal list.')
      files.push(...page.files)
      pageToken=page.nextPageToken
      if(pageToken)tokens.add(pageToken)
    }while(pageToken)
    return files
  }
  const list=filename=>query('appDataFolder',"trashed = false and name = '"+filename+"'")
  const readText=async id=>(await call(base+idPath(id)+'?alt=media',{},true,180000)).text()
  async function create(fields){
    const result=await call(base+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fields)})
    const {id}=await result.json()
    idPath(id)
    return id
  }
  async function uploadFile(fields,data){
    const boundary='menumoir_'+crypto.randomUUID()
    const body=['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(fields),
      '--'+boundary,'Content-Type: '+fields.mimeType,'',data,'--'+boundary+'--',''].join('\r\n')
    const result=await call(upload+'?uploadType=multipart&fields=id,version',{
      method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})
    const saved=await result.json()
    idPath(saved.id)
    return saved
  }
  async function move(id,from,to){
    const params=new URLSearchParams({addParents:to,removeParents:from,fields:'id,parents'})
    await call(base+idPath(id)+'?'+params,{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{}'})
  }
  const visible=visibleDrive({namespace:name,reference,query,create,move,upload:async(...args)=>(await uploadFile(...args)).id,readText})
  // This cheap foreground check cannot approve writes or replace the full
  // inventory. Always check links, ownership and permissions during a sync.
  async function journalChanged(count){
    const files=await query('drive',"appProperties has { key='menumoir' and value='"+name+"' } and "+
      "appProperties has { key='role' and value='journal' } and trashed = false",'id,version')
    return files.length!==count||files.some(file=>!file.version||replicas.get(file.id)?.version!==file.version)
  }
  async function inventory(){
    const [layout,legacy]=await Promise.all([visible.scan(),list(name)])
    return {layout,files:[...layout.journals,...legacy]}
  }
  async function verifyIdentity(pinned){
    const before=authorization
    const {user}=await (await call(about,{},true,20000,pinned)).json()
    if(typeof user?.permissionId!=='string'||!user.permissionId)throw Error('Google did not identify this account. Reconnect to continue.')
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('Menumoir Drive '+user.permissionId))
    const id=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
    if(before!==authorization)throw invalid()
    pinned?.check()
    return {id,label:user.emailAddress||'Account '+id.slice(0,6)}
  }
  const identity=()=>verifyIdentity()
  async function account(){
    const info=await identity()
    const {files,layout}=await inventory()
    return {...info,visibleCount:layout.journals.length,files,name,count:files.length}
  }
  async function erase({account,check=()=>{}}){
    const before=authorization
    await ensure()
    const bearer=token
    const guard=()=>{
      check()
      if(before!==authorization||!active()||token!==bearer)throw invalid()
    }
    const pinned={check:guard}
    const verifyAccount=async()=>{
      const info=await verifyIdentity(pinned)
      if(info.id!==account)throw Error('Reconnect the original Google account to delete this journal.')
    }
    const item=async(id,method)=>{
      const url=base+idPath(id)+(method==='GET'?'?fields=id':'')
      const response=await call(url,{method},false,20000,{...pinned,allowMissing:true})
      return response.status!==404
    }
    return eraseDrive({query:space=>query(space,undefined,undefined,pinned),remove:id=>item(id,'DELETE'),
      exists:id=>item(id,'GET'),verifyAccount,check:guard})
  }
  function grant(){
    return available()?{token,until:expires,...(ticket?{ticket}:{}),...(driveGeneration?{generation:driveGeneration}:{})}:null
  }
  function resume(saved){
    // Revalidate remembered refresh grants before using a Drive bearer again.
    if(saved?.ticket&&renew)ticket=saved.ticket
    else if(saved?.token&&saved.until>Date.now()){token=saved.token;expires=saved.until;ticket=saved.ticket}
  }
  async function describe(){
    const {layout}=await inventory()
    return {name:layout.journals[0]?.name||'Journal.enc',count:layout.journals.length}
  }
  async function readVersion(id,filename){
    const response=await call(base+idPath(id)+'?alt=media',{},true,180000)
    const data=await response.text()
    if(filename===accessName)parseAccess(data)
    else checkEnvelope(data,filename===name?journalLimit:3500000)
    return {data,etag:response.headers.get('etag')}
  }
  const read=async(id,filename=name)=>(await readVersion(id,filename)).data
  // A failed session is reconciled by the next inventory and merge, never by
  // blindly repeating the upload.
  async function largeUpload(id,fields,data,etag){
    const endpoint=upload+(id?idPath(id):'')
    const start=await call(endpoint+'?uploadType=resumable&fields=id,version',{
      method:id?'PATCH':'POST',body:JSON.stringify(id?{}:fields),
      headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/json',
        'X-Upload-Content-Length':String(data.length),...(etag?{'If-Match':etag}:{})}})
    const location=start.headers.get('Location')
    if(!location||!location.startsWith(upload+'?')&&!location.startsWith(endpoint+'?'))
      throw Error('Drive upload session unavailable. Sync again.')
    const response=await call(location,{method:'PUT',body:data,
      headers:{'Content-Type':'application/json'}},false,180000)
    return response.json()
  }
  async function write(id,writer,data,filename=name,etag,fields){
    if(filename===accessName)parseAccess(data)
    else checkEnvelope(data,filename===name?journalLimit:3500000)
    let saved
    if(filename===name&&data.length>3500000){
      if(!id&&!fields)throw Error('Missing journal folder.')
      saved=await largeUpload(id,fields,data,etag)
    }else if(id){
      const result=await call(upload+idPath(id)+'?uploadType=media&fields=id,version',{
        method:'PATCH',headers:{'Content-Type':'application/json',...(etag?{'If-Match':etag}:{})},body:data})
      saved=await result.json()
    }else{
      if(!fields&&filename!==keyFile&&filename!==accessName)throw Error('Missing journal folder.')
      const appProperties={writer,menumoir:name,role:filename===keyFile?'credentials':'access'}
      saved=await uploadFile(fields||{name:filename,parents:['appDataFolder'],appProperties,mimeType:'application/json'},data)
    }
    const mismatch=()=>Error('Drive write could not be verified. Sync again.')
    if(!saved.id||(id&&saved.id!==id))throw mismatch()
    const verified=await readVersion(saved.id,filename)
    if(verified.data!==data)throw mismatch()
    // Reuse only the exact ciphertext we just verified. A later inventory
    // must still match the version returned by the write.
    const tag=verified.etag
    if(filename===name&&writer&&saved.version&&tag)
      replicas.set(saved.id,{version:saved.version,data,etag:tag})
    else replicas.delete(saved.id)
    return saved.id
  }
  // One separately encrypted file for API keys. No secrets enter journal events,
  // conflict text, journal exports, OAuth requests or nutrition prompts.
  const purpose='Menumoir:credentials:v1'
  const credentials=async(keys,update)=>(await credentialSnapshot(keys,update)).values
  async function credentialSnapshot(keys,update){
    const files=await list(keyFile)
    if(files.length>1)throw Error('Multiple encrypted key files found. No keys were changed.')
    const file=files[0]
    let values={},etag,data
    if(file){
      if(Number(file.size)>16000)throw Error('Invalid encrypted key file.')
      const response=await call(base+idPath(file.id)+'?alt=media')
      etag=response.headers.get('etag')
      data=await response.text()
      checkEnvelope(data)
      const saved=await unseal(data,keys,purpose)
      for(const id of ['openai','gemini']){
        if(saved[id]&&typeof saved[id]==='string')values[id]=saved[id]
      }
    }
    if(update){
      if(!['openai','gemini'].includes(update.provider))throw Error('Unknown provider.')
      if(update.key)values[update.provider]=update.key
      else delete values[update.provider]
      if(file||update.key){
        data=await seal(values,keys,purpose)
        await write(file?.id,'keys',data,keyFile,etag)
      }
    }
    // Identify the encrypted file revision across reloads. Never fingerprint a
    // plaintext key, and never send this identifier to the model or a relay.
    const digest=data&&await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
    return {values,revision:digest&&btoa(String.fromCharCode(...new Uint8Array(digest)))}
  }
  async function accessFile(){
    const files=await list(accessName)
    if(files.length>1)throw Error('Conflicting protection settings. No changes made.')
    if(!files.length)return {}
    const file=files[0]
    if(Number(file.size)>64000)throw Error('Invalid protection file size.')
    const response=await call(base+idPath(file.id)+'?alt=media')
    return {file,record:parseAccess(await response.text()),etag:response.headers.get('etag')}
  }
  async function identify(expected,anchor){
    const info=await account()
    const {file,record,etag}=await accessFile()
    const has=id=>info.files.some(f=>f.id===id)
    if(!expected||info.id!==expected||!info.count||anchor&&!has(anchor)||
      record&&(record.account!==info.id||!has(record.anchor)))throw Error('Reconnect the original Google account for this journal.')
    return {info,file,record,etag}
  }
  async function protection(expected,anchor){
    const {record}=await identify(expected,anchor)
    return {enabled:!!record?.recovery,salt:record?.salt}
  }
  async function recoverySalt(expected,anchor){
    const {info,record}=await identify(expected,anchor)
    if(record)return record.salt
    return JSON.parse(await read(anchor||info.files[0].id)).salt
  }
  function chatFiles(layout){
    const writers=new Set()
    for(const f of layout.chats){
      const writer=f.appProperties?.writer
      if(!writer||writers.has(writer)||!layout.root||f.parents?.[0]!==layout.root.id||
        f.ownedByMe!==true||f.shared!==false||f.mimeType!=='application/json'||Number(f.size)>3500000)
        throw Error('Check the private chat files in your Menumoir folder.')
      writers.add(writer)
    }
    return layout.chats
  }
  async function syncChats({keys,writer,anchor,folder,history,check}){
    const {layout,files}=await inventory()
    if(!anchor||!writer||!folder||layout.root?.id!==folder||!files.some(f=>f.id===anchor))
      throw Error('Sync the original Drive journal before syncing chats.')
    const remote=[]
    let own
    for(const f of chatFiles(layout)){
      check()
      // Reuse only ciphertext for a version still present in this inventory.
      let cached=replicas.get(f.id)
      if(!cached||!f.version||cached.version!==f.version){
        const response=await call(base+idPath(f.id)+'?alt=media')
        const data=await response.text()
        checkEnvelope(data)
        cached={data,version:f.version,etag:response.headers.get('etag')}
        replicas.set(f.id,cached)
      }
      const value=await unseal(cached.data,keys,chatPurpose)
      remote.push(value)
      if(f.appProperties.writer===writer)own={id:f.id,etag:cached.etag,value}
    }
    const merged=mergeChats(history,...remote)
    const serialized=JSON.stringify(merged)
    const same=value=>JSON.stringify(value)===serialized
    // A read-only device needs no file. Refresh this writer's copy after
    // remote removals so that its older ciphertext is eventually replaced.
    const needsUpload=own?!same(own.value):!remote.some(same)&&!same(mergeChats())
    if(needsUpload){
      const data=await seal(merged,keys,chatPurpose)
      const {record}=await accessFile()
      if(record&&record.salt!==keys.salt)throw Error('Unlock again with the latest Password.')
      check()
      await write(own?.id,writer,data,'Chats.enc',own?.etag,visible.chatSnapshot(layout,writer))
    }
    check()
    return merged
  }
  async function plan(info,access){
    const keyFiles=await list(keyFile)
    if(keyFiles.length>1)throw Error('Conflicting key files. No changes made.')
    const changes=[]
    const inspectFile=async(file,filename,tag)=>{
      const response=await call(base+idPath(file.id)+'?alt=media',{},true,Number(file.size)>3500000?180000:20000)
      const data=await response.text()
      checkEnvelope(data)
      const opened=await openReplica(data,access,tag)
      if(JSON.parse(data).salt===access.keys.salt)return
      const updated=await seal(tag?opened:opened.events,access.keys,tag)
      checkEnvelope(updated)
      changes.push({id:file.id,filename,updated,original:data,etag:response.headers.get('etag')})
    }
    for(const file of info.files)await inspectFile(file,name)
    if(keyFiles.length)await inspectFile(keyFiles[0],keyFile,purpose)
    for(const file of chatFiles(await visible.scan()))await inspectFile(file,'Chats.enc',chatPurpose)
    return changes
  }
  async function finish(changes,access,check){
    for(const row of changes){
      check()
      if((await accessFile()).record?.history!==access.record.history||await read(row.id)!==row.original)
        throw Error('Drive changed during update. Reconnect with your new Password to finish.')
      check()
      await write(row.id,null,row.updated,row.filename,row.etag)
    }
  }
  async function unlock({account,anchor,pass,proof,recover,recoveryMaterial,check}){
    if(proof||recover)throw Error('Legacy Google recovery is unavailable. Update and set up Password recovery.')
    const {info,record}=await identify(account,anchor)
    if(!record&&recoveryMaterial){
      const remote=await inspect(await importMaterial(recoveryMaterial),anchor)
      check()
      return {...remote,history:[]}
    }
    if(!record)throw Error('Journal protection settings are unavailable.')
    const access=await (recoveryMaterial?accessFromMaterial(record,recoveryMaterial):openAccess(record,pass))
    const changes=await plan(info,access)
    await finish(changes,{...access,record},check)
    const remote=await inspect(access.keys,anchor)
    return {...remote,history:access.history,enabled:!!record.recovery}
  }
  async function protect({account,anchor,currentPass,oldProof,recover,recoveryMaterial,nextMaterial,newPass,proof,keys,check}){
    if(proof||oldProof||recover||!newPass)throw Error('Use a new Password. Legacy Google recovery is unavailable.')
    const {info,file,record,etag}=await identify(account,anchor)
    if(!anchor||record&&record.salt!==keys.salt)throw Error('Reconnect and unlock with the latest Password.')
    const prior=record?
      await (recoveryMaterial?accessFromMaterial(record,recoveryMaterial):openAccess(record,currentPass)):
      {current:recoveryMaterial||await material(currentPass,keys.salt),history:[]}
    // Prove the old key against the actual journal before committing any change.
    await openJournalFile(await read(anchor),prior.keys||await importMaterial(prior.current))
    const access=await prepareAccess(account,record?.anchor||anchor,prior,newPass,nextMaterial)
    const changes=await plan(info,access)
    const latest=await accessFile()
    if(latest.file?.id!==file?.id||latest.record?.history!==record?.history)throw Error('Protection settings changed. Reopen before saving.')
    check()
    // Commit the encrypted transition first. A fresh login can finish after any interruption.
    try{
      await write(file?.id,'access',JSON.stringify(access.record),accessName,etag)
      const saved=await accessFile()
      if(saved.record?.history!==access.record.history)throw Error()
      await finish(changes,access,check)
      await inspect(access.keys,anchor)
    }catch{
      throw Error('Update interrupted. Keep both unlock credentials and all site data. Lock, reconnect Drive and try the new Password first. If the change did not reach Drive, use the previous unlock method.')
    }
    return access.keys
  }
  async function inspect(secret,anchor){
    const [{record},{layout,files}]=await Promise.all([accessFile(),inventory()])
    if(record&&(!secret||typeof secret!=='string'&&secret.salt!==record.salt))
      throw Error('Password changed. Lock, reconnect and enter the new Password.')
    if(anchor&&!files.some(f=>f.id===anchor)){
      disconnect()
      throw Error('This Drive account does not contain the linked journal. Reconnect the original account.')
    }
    let keys,encryptedBytes=0,readChanges=false
    const histories=new Map()
    for(const file of files){
      if(Number(file.size)>journalLimit)throw Error('Drive snapshot exceeds the size limit.')
      let cached=replicas.get(file.id)
      if(!cached||!file.version||file.version!==cached.version){
        const response=await call(base+idPath(file.id)+'?alt=media',{},true,Number(file.size)>3500000?180000:20000)
        const data=await response.text()
        checkEnvelope(data)
        cached={version:file.version,data,etag:response.headers.get('etag')}
        replicas.set(file.id,cached)
        if(file.appProperties?.changes)readChanges=true
      }
      // Always authenticate the first snapshot with the supplied passphrase.
      const opened=await openJournalFile(cached.data,keys||secret)
      keys=opened.keys
      if(record&&keys.salt!==record.salt)throw Error('Use the new Password to finish the update.')
      file.revisions=opened.events.length
      file.followUps=followUpRevisionCount(opened.events)
      file.etag=cached.etag
      histories.set(file.id,opened.events)
      encryptedBytes+=cached.data.length
    }
    // If a writer consolidated while we were reading, the new changes file
    // may already omit revisions from the snapshot we saw. Retry as a unit.
    if(readChanges&&await journalChanged(layout.journals.length)){
      replicas.clear()
      throw temporary('Drive changed while reading. Sync again.')
    }
    const visibleEvents=mergeHistory([],layout.journals.flatMap(f=>histories.get(f.id)))
    const legacy=files.slice(layout.journals.length)
    const events=legacy.length?mergeHistory(visibleEvents,legacy.flatMap(f=>histories.get(f.id))):visibleEvents
    return {events,visibleEvents,histories,encryptedBytes,keys,files,layout,recovery:!!record?.recovery}
  }
  async function sync({events,keys,pass,anchor,writer,check,expected}){
    const remote=await inspect(pass||keys,anchor)
    if(expected&&!sameHistory(remote.events,expected))
      throw Error('Drive changed. Review your transfer again.')
    const merged=mergeHistory(remote.events,events)
    const key=remote.keys||keys
    check()
    const {layout}=remote
    const {journals}=layout
    const migrating=!journals.length&&remote.files.length>0
    const {visibleEvents,histories}=remote
    const legacyChanged=historyExtends(visibleEvents,remote.events)
    // Keep the v1 repair for older full replicas with complementary gaps in
    // follow-up data. A journal already using change files is complete as a union.
    const fullCopies=journals.filter(f=>f.revisions===merged.length)
    const followUps=followUpRevisionCount(merged)
    const followUpRepair=fullCopies.length>1&&!journals.some(f=>f.appProperties?.changes)&&
      fullCopies.every(f=>f.followUps<followUps)
    const needsUpload=!journals.length||historyExtends(visibleEvents,merged)||followUpRepair
    let own,data,useTail=false
    if(needsUpload){
      const replica=id=>journals.filter(f=>f.appProperties?.writer===id).sort((a,b)=>a.id.localeCompare(b.id))[0]
      const baseline=replica(writer)
      const tail=replica(writer+'-tail')
      if(journals.length&&!legacyChanged&&!expected&&!followUpRepair&&(!tail||tail.etag)){
        const delta=pendingRevisions(merged,visibleEvents,histories.get(baseline?.id)||[],histories.get(tail?.id)||[])
        if(delta){
          const encrypted=await seal(delta,key)
          if(encrypted.length<=tailLimit){
            own=tail
            data=encrypted
            useTail=true
          }
        }
      }
      if(!data){
        own=baseline
        data=await seal(merged,key)
      }
      checkEnvelope(data)
      // Keep the merged journal exportable as a single v1 backup. The network
      // payloads give a cheap upper bound for all but near-capacity journals.
      if(useTail&&remote.encryptedBytes+data.length>journalLimit)checkEnvelope(await seal(merged,key))
    }
    const existing=!!layout.root
    await visible.prepare(layout,check)
    if(migrating)await saveBackup(layout,remote.events,key,'before migration',check)
    if(needsUpload){
      const {record}=await accessFile()
      if(record&&record.salt!==key.salt)throw Error('Unlock again with the latest Password.')
      check()
      const fields=useTail?visible.changes(layout,writer):visible.snapshot(layout,writer)
      const id=await write(own?.id,writer,data,name,own?.etag,fields)
      if(!own)journals.push({id,name:fields.name})
    }
    if(journals.some(f=>!layout.linked.has(f.id))){
      // Do not confirm migration until a fresh discovery can find the copies.
      const verified=await visible.scan()
      if(verified.root?.id!==layout.root.id||verified.bin?.id!==layout.bin.id||!verified.hasGuide||
        journals.some(f=>!verified.journals.some(v=>v.id===f.id)))
        throw Error('Drive has not confirmed the new folder yet. Try Sync now.')
      layout.parent=verified.parent
      for(const file of journals)await visible.remember(verified,file.id,check)
    }
    check()
    if(existing)await visible.organize(layout,check)
    check()
    return {events:merged,keys:key,anchor:anchor||journals[0].id,recovery:remote.recovery,
      verified:{name:journals[0].name,count:journals.length,folder:layout.root.id,folderName:layout.root.name,
        inOpenDoers:!!layout.parent,
        migrated:migrating,at:new Date().toISOString()}}
  }
  async function saveBackup(layout,events,keys,label,check){
    const data=await seal(events,keys)
    const filename='Menumoir '+label+' '+new Date().toISOString().replaceAll(':','-')+'.enc'
    check()
    await write(null,null,data,name,undefined,visible.backup(layout,filename))
    check()
    return filename
  }
  async function backup(events,keys,anchor,check,label='backup'){
    replicas.clear()
    const remote=await inspect(keys,anchor)
    check()
    if(!anchor||!sameHistory(events,remote.events))
      throw Error('Drive changed. Sync again before creating a backup.')
    if(!remote.layout.journals.length)throw Error('Finish syncing the visible journal first.')
    await visible.prepare(remote.layout,check)
    return saveBackup(remote.layout,events,keys,label,check)
  }
  const backupBeforeTransfer=(events,keys,anchor,check,archive=false)=>
    backup(events,keys,anchor,check,archive?'before Yummary transfer':'before meal replacement')
  async function reread(keys,anchor){
    replicas.clear()
    return (await inspect(keys,anchor)).events
  }
  return {journalChanged,syncChats,backup,backupBeforeTransfer,reread,protection,protect,unlock,recoverySalt,active,available,ensure,credentials,credentialSnapshot,authorize,disconnect,inspect,sync,describe,account,identity,erase,grant,resume}
}
