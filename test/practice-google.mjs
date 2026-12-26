// A fictional Google for test/local-first-preview.mjs: accounts, one-time
// codes, tokens that can be revoked and a Drive with a Trash for each account.
// Nothing leaves this process. The app's own sign-in, membership, deletion and
// Password recovery services run against it unchanged.
// Error bodies follow Google's Drive guide "Resolve errors". Google does not
// document these cases, so they are assumptions: a refused refresh token answers
// 400 invalid_grant (RFC 6749), a removed permission ends issued access tokens
// at once, a missing parent answers 404, and files in Trash can still be written.
import {createHash,randomBytes} from 'node:crypto'
import {deleteAccountData} from '../functions/oauth/delete.js'
import {accountHash,driveAccountHash,envelope} from '../functions/oauth/deletion-auth.js'
import {membership} from '../functions/oauth/member.js'
import {onRequest as oauthReturn} from '../functions/oauth-return.js'
import {session} from '../functions/oauth/session.js'
import {passwordRecovery} from '../functions/lib/password-recovery.js'
import {handle} from '../vip/worker.mjs'
import {describeFile,insert,listing} from './drive-fixture.mjs'
import {fixtureDB} from './memory-db.mjs'
import {recoveryDB} from './recovery-db.mjs'

export const site='https://menumoir.weopendoers.org'
export const folderType='application/vnd.google-apps.folder'
const service='https://practice-service.example.org'
const scopes='https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file'
const id=prefix=>prefix+randomBytes(18).toString('base64url')
const top=file=>['root','opaque-root'].includes(file.parents?.[0])

export function driveError(code,reason,message,extra={}){
  return Response.json({error:{errors:[{domain:'global',reason,message,...extra}],code,message}},{status:code})
}
const notFound=file=>driveError(404,'notFound','File not found: '+file+'.')
const unauthorized=()=>driveError(401,'authError','Invalid Credentials',{locationType:'header',location:'Authorization'})
const full=()=>driveError(403,'storageQuotaExceeded',"The user's Drive storage quota has been exceeded.")

export function practiceGoogle({clientId,slowness=6000}){
  const accounts=[
    {id:'first',email:'local-first@example.org',permissionId:'local-first-fixture'},
    {id:'second',email:'second-person@example.org',permissionId:'second-person-fixture'}
  ].map(account=>({...account,files:new Map(),removed:false}))
  const find=name=>accounts.find(account=>account.id===name)
  const codes=new Map(),grants=new Set(),tokens=new Map(),uploads=new Map()
  const calm={full:false,cut:false,silent:false,slow:false,offline:false},trouble={...calm}
  let quiet=new AbortController()
  const env={GOOGLE_CLIENT_ID:clientId,GOOGLE_CLIENT_SECRET:'fictional',MEMBERSHIP_SERVICE:service,
    MEMBERSHIP_SECRET:'a'.repeat(64),PASSWORD_RECOVERY_SECRET:'b'.repeat(64)}

  // ---- Drive ----
  // A child of a trashed folder counts as trashed too.
  function trashed(files,file){
    for(let at=file,steps=0;at&&steps<20;at=files.get(at.parents?.[0]),steps++)if(at.trashed)return true
    return false
  }
  const touch=file=>{file.version=String(Number(file.version)+1);file.saved=Date.now()}
  // The app sees only what it created or what the person picked for it.
  const visible=file=>file&&file.picked!==false
  function erase(files,key){
    files.delete(key)
    for(const file of [...files.values()])if(file.parents?.[0]===key)erase(files,file.id)
  }
  const folder=(name,parent='opaque-root')=>({id:id('folder-'),name,version:'1',ownedByMe:true,shared:false,
    mimeType:folderType,parents:[parent],appProperties:{},contents:'',picked:false})
  function emptyDrive(account){
    account.files.clear()
    const other=folder('Holiday photos')
    account.files.set(other.id,other)
  }
  const describe=(files,file)=>{
    const {contents,picked,saved,...meta}=file
    return {...meta,trashed:trashed(files,file),explicitlyTrashed:!!file.trashed,...(file.mimeType===folderType?{}:{size:String(Buffer.byteLength(contents))})}
  }
  function list(files,url){
    const shown=new Map([...files].filter(([,file])=>visible(file)).map(([key,file])=>[key,{...describe(files,file),contents:''}]))
    // The deletion service lists without a filter, which includes Trash.
    if(url.searchParams.has('q'))return listing(shown,url)
    const hidden=url.searchParams.get('spaces')==='appDataFolder'
    return [...shown.values()].filter(file=>(file.parents?.[0]==='appDataFolder')===hidden)
  }
  const parentMissing=(files,meta)=>{
    const parent=meta.parents?.[0]
    return parent&&!['appDataFolder','root'].includes(parent)&&!visible(files.get(parent))?parent:''
  }
  function add(files,body,multipart){
    const meta=JSON.parse(multipart?body.split('\r\n')[3]:body),missing=parentMissing(files,meta)
    if(missing)return notFound(missing)
    const saved=insert(files,body,multipart),file=files.get(saved.id)
    file.saved=Date.now()
    // Google gives a file without content or type this one.
    file.mimeType??='application/octet-stream'
    return Response.json({...saved,version:'1'})
  }
  function save(file,contents){
    file.contents=contents
    touch(file)
    return Response.json({id:file.id,version:file.version})
  }
  function driveRequest(account,url,{method='GET',headers,body=''}){
    const {files}=account,path=url.pathname,uploading=path.startsWith('/upload/')
    if(path==='/drive/v3/about')
      return Response.json({user:{permissionId:account.permissionId,emailAddress:account.email}})
    if(uploading&&trouble.full)return full()
    if(uploading&&trouble.cut)throw Error('Connection lost')
    if(method==='PUT'){
      const pending=uploads.get(url.searchParams.get('upload_id'))
      if(!uploading||pending?.account!==account)return notFound('upload')
      uploads.delete(url.searchParams.get('upload_id'))
      if(pending.file)return files.has(pending.file)?save(files.get(pending.file),body):notFound(pending.file)
      const {id:created}=insert(files,JSON.stringify(pending.meta),false)
      return save(files.get(created),body)
    }
    const listed=/^\/(?:upload\/)?drive\/v3\/files$/.test(path),key=listed?'':path.split('/').at(-1),file=files.get(key)
    if(listed&&method==='GET')return Response.json({files:list(files,url)})
    if(!listed&&!visible(file))return notFound(key)
    const etag=headers.get('if-match')
    if(etag&&etag!=='"'+file?.version+'"')
      return driveError(412,'conditionNotMet','Precondition Failed',{locationType:'header',location:'If-Match'})
    if(url.searchParams.get('uploadType')==='resumable'){
      const meta=JSON.parse(body||'{}'),missing=listed&&parentMissing(files,meta)
      if(missing)return notFound(missing)
      const upload=id('upload-')
      uploads.set(upload,{account,file:key,meta})
      return new Response(null,{headers:{Location:url.href+'&upload_id='+upload}})
    }
    if(listed)return add(files,body,uploading)
    if(method==='DELETE'){
      erase(files,key)
      return new Response(null,{status:204})
    }
    if(method==='PATCH'){
      if(uploading)return save(file,body)
      if(!url.searchParams.has('addParents')){
        const {explicitlyTrashed,...fields}=JSON.parse(body)
        describeFile(file,fields)
        if(!file.trashed)delete file.trashed
        return Response.json({id:key})
      }
      const parents=[url.searchParams.get('addParents')],missing=parentMissing(files,{parents})
      if(missing)return notFound(missing)
      if(file.parents[0]!==url.searchParams.get('removeParents'))return driveError(412,'conditionNotMet','Precondition Failed')
      file.parents=parents
      touch(file)
      return Response.json({id:key,parents})
    }
    if(url.searchParams.get('alt')!=='media')return Response.json(describe(files,file))
    return new Response(file.contents,{headers:{ETag:'"'+file.version+'"'}})
  }

  // ---- Sign-in ----
  const usable=grant=>grant&&!grant.revoked&&!grant.removed
  function issue(account,{scope=scopes,refresh=id('refresh-'),access}={}){
    const grant={account,scope,refresh,revoked:false,removed:account.removed}
    grants.add(grant)
    return {grant,token:accessToken(grant,access)}
  }
  function accessToken(grant,name=id('access-')){
    tokens.set(name,{grant,until:Date.now()+3600000})
    return name
  }
  function token(form){
    const refused=()=>Response.json({error:'invalid_grant',error_description:'Token has been expired or revoked.'},{status:400})
    let grant
    if(form.get('grant_type')==='authorization_code'){
      const code=codes.get(form.get('code'))
      codes.delete(form.get('code'))
      const proof=createHash('sha256').update(form.get('code_verifier')||'').digest('base64url')
      if(!code||code.until<Date.now()||proof!==code.challenge)return refused()
      grant=issue(code.account,code).grant
    }else grant=[...grants].find(item=>item.refresh&&item.refresh===form.get('refresh_token'))
    if(!usable(grant))return refused()
    return Response.json({access_token:accessToken(grant),expires_in:3599,scope:grant.scope,token_type:'Bearer',
      ...(form.get('grant_type')==='authorization_code'&&grant.refresh?{refresh_token:grant.refresh}:{})})
  }
  function revoke(value){
    const grant=[...grants].find(item=>item.refresh===value)||tokens.get(value)?.grant
    if(!usable(grant))return Response.json({error:'invalid_token'},{status:400})
    // Google withdraws the app's whole permission, not one session.
    for(const item of grants)if(item.account===grant.account)item.revoked=true
    return new Response()
  }
  // Choosing an account on the practice page. A new permission ends the removal.
  function allow(name,query,picked){
    const account=find(name),challenge=query.get('code_challenge')
    if(!account||!challenge)return
    const picker=query.get('trigger_onepick')==='true'
    if(picker){
      const chosen=account.files.get(picked)
      if(!chosen||trashed(account.files,chosen))return
      chosen.picked=true
    }
    account.removed=false
    const code=id('code-')
    codes.set(code,{account,challenge,scope:query.get('scope'),until:Date.now()+600000,
      refresh:query.get('access_type')==='offline'?undefined:null})
    return new URLSearchParams({state:query.get('state'),code,scope:query.get('scope'),...(picker?{picked_file_ids:picked}:{})})
  }

  // ---- Requests from the app and from its services ----
  const pause=(ms,signal)=>new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const timer=setTimeout(resolve,ms)
    signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)},{once:true})
  })
  async function google(url,options={},otherDevice=false){
    const target=new URL(url),{signal}=options
    if(target.origin===service)
      return handle(new Request(url,options),env,()=>{throw Error('No provider in this rehearsal')})
    if(!otherDevice){
      if(trouble.silent)await pause(2**31-1,AbortSignal.any([quiet.signal,...(signal?[signal]:[])]))
      if(trouble.slow)await pause(slowness,signal)
    }
    if(target.origin==='https://oauth2.googleapis.com')
      return target.pathname==='/revoke'?revoke(options.body.get('token')):token(options.body)
    if(target.origin!=='https://www.googleapis.com')throw Error('Unknown address in this rehearsal')
    const headers=new Headers(options.headers),bearer=tokens.get(headers.get('authorization')?.replace(/^Bearer /,''))
    if(!usable(bearer?.grant)||bearer.until<Date.now())return unauthorized()
    return driveRequest(bearer.grant.account,target,{...options,headers})
  }
  const services={
    session:request=>session(request,env,google),
    member:request=>membership(request,env,google).catch(()=>Response.json({error:'VIP service unavailable. Try again later.'},{status:503})),
    delete:request=>deleteAccountData(request,env,google),
    recovery:request=>passwordRecovery(request,env)
  }
  // The services accept only the official address, so hand them that address.
  const run=(name,body)=>services[name](new Request(site+'/oauth/'+name,{method:'POST',
    headers:{Origin:site,'Content-Type':'application/json'},body}))
  const returned=search=>oauthReturn({request:new Request(site+'/oauth-return'+search)})

  async function ticket(account,refresh){
    const box=await envelope(env.GOOGLE_CLIENT_SECRET,site,clientId)
    return box.issue({kind:'session',account:await accountHash(account.permissionId),
      driveAccount:await driveAccountHash(account.permissionId),generation:0,refresh})
  }
  async function forgetServices(account){
    const [member,owner]=[await accountHash(account.permissionId),await driveAccountHash(account.permissionId)]
    env.DB.prepare('DELETE FROM account_deletions WHERE account_hash=?').bind(member).run()
    for(const table of ['password_recovery','password_recovery_generations','password_recovery_retired'])
      env.PASSWORD_RECOVERY_DB.prepare('DELETE FROM '+table+' WHERE account=?').bind(owner).run()
  }

  // ---- Events a tester can cause ----
  const role=(account,name)=>[...account.files.values()].filter(file=>file.appProperties?.role===name)
  const openDoers=account=>[...account.files.values()].filter(file=>file.name==='OpenDoers'&&top(file))
  function putInTrash(list,what){
    const found=list.filter(file=>!file.trashed)
    if(!found.length)return 'Nothing changed. '+(list.length?what+' is already in Trash.':what+' is not in this Drive.')
    for(const file of found){file.trashed=true;touch(file)}
    return what+' is now in Trash.'
  }
  function remove(account,list,what){
    for(const file of list)erase(account.files,file.id)
    return list.length?what+' is deleted for good.':'Nothing changed. It is not in this Drive.'
  }
  const accidents={
    'trash-menumoir':account=>putInTrash(role(account,'root'),'The Menumoir folder'),
    'delete-menumoir':account=>remove(account,role(account,'root'),'The Menumoir folder and everything in it'),
    'delete-journal':account=>remove(account,role(account,'journal').filter(file=>!file.appProperties.changes),'The journal file'),
    'delete-opendoers':account=>remove(account,openDoers(account),'The OpenDoers folder and everything in it'),
    'trash-journal':account=>putInTrash(role(account,'journal').filter(file=>!file.appProperties.changes),'The journal file'),
    'trash-opendoers':account=>putInTrash(openDoers(account),'The OpenDoers folder'),
    restore(account){
      const list=[...account.files.values()].filter(file=>file.trashed)
      for(const file of list){delete file.trashed;touch(file)}
      return list.length?'Everything is back from Trash.':'Nothing changed. Trash is empty.'
    }
  }
  function setTrouble(name,on,account){
    if(name==='removed'){
      account.removed=on
      for(const grant of grants)if(grant.account===account)grant.removed=on
    }else trouble[name]=on
    if(name==='silent'&&!on){
      quiet.abort(Error('Connection lost'))
      quiet=new AbortController()
    }
  }
  function place(files,list){
    if(!list.length)return 'not there'
    if(list.every(file=>file.trashed))return 'in Trash'
    if(list.every(file=>trashed(files,file)))return 'in Trash with the folder it is in'
    return list.some(file=>trashed(files,file))?'there, and another one in Trash':'there'
  }
  function state(){
    const now=[
      trouble.offline&&'This browser has no internet.',
      trouble.silent&&'Google does not answer.',
      trouble.slow&&'Google takes '+slowness/1000+' seconds for every answer.',
      trouble.full&&'Google Drive is full in both accounts.',
      trouble.cut&&'Every upload to Google Drive breaks off.'
    ].filter(Boolean)
    return {trouble:{...trouble},google:now.length?now:['Internet, Google and Drive work normally.'],accounts:accounts.map(account=>{
      const {files}=account,root=role(account,'root'),journals=role(account,'journal').filter(file=>file.parents[0]!=='appDataFolder')
      const hidden=[...files.values()].filter(file=>file.parents[0]==='appDataFolder')
      const saved=Math.max(0,...journals.map(file=>file.saved||0)),mine=[...grants].filter(grant=>grant.account===account)
      const access=account.removed?'removed in the Google account':mine.some(usable)?'allowed':mine.length?'withdrawn':'not given yet'
      return {id:account.id,email:account.email,removed:account.removed,lines:[
        'Menumoir’s access: '+access+'.',
        'OpenDoers folder: '+place(files,openDoers(account))+'.',
        'Menumoir folder: '+place(files,root)+(root.length&&root.every(file=>top(file))?', directly in My Drive':'')+'.',
        'Encrypted journal files: '+(journals.length?journals.length+', '+place(files,journals):'none')+
          (saved?'. Last changed at '+new Date(saved).toLocaleTimeString('en-US'):'')+'.',
        'Encrypted chat files: '+(role(account,'chat').length||'none')+'.',
        'Hidden app data: '+(hidden.length?hidden.length+(hidden.length===1?' item':' items'):'none')+'.'
      ]}
    })}
  }
  function reset(){
    Object.assign(trouble,calm)
    quiet.abort(Error('Connection lost'))
    quiet=new AbortController()
    for(const map of [codes,grants,tokens,uploads])map.clear()
    Object.assign(env,{DB:fixtureDB(),PASSWORD_RECOVERY_DB:recoveryDB()})
    for(const account of accounts){
      account.removed=false
      emptyDrive(account)
    }
  }
  reset()
  return {accounts,find,google,run,returned,issue,ticket,forgetServices,allow,accidents,setTrouble,state,reset,emptyDrive,
    root:account=>role(account,'root').find(file=>!trashed(account.files,file)),
    folders:account=>[...account.files.values()].filter(file=>file.mimeType===folderType&&!trashed(account.files,file)),
    rows:account=>[...account.files.values()].filter(file=>file.parents[0]!=='appDataFolder').map(file=>({...file,trashed:trashed(account.files,file)})),
    newFolder(account){
      const file=folder('OpenDoers')
      account.files.set(file.id,file)
    },
    // Another device has its own connection and its own permission.
    otherDevice(account){
      if(account.removed)return
      const {token:access}=issue(account,{refresh:null})
      return {access,fetch:(url,options)=>google(url,options,true)}
    }}
}
