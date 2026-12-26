import {deviceName,nameDevice} from './device-name.mjs'
import {onlyHere,onlyHereText,waitingRevisions} from './only-here.mjs'
import {driveKeeps,driveLoss,lossAtLogin,lossText,lossWarning,nextStep,repairLabel} from './drive-lost.mjs'
import {maximumState,checkMaximum,restoreChoices,changeMaximum,guardPersonal,maximumSuffix,maximumNotice,pausedNotice,
  changedNotice,protectUpdates,protectSchedule} from './maximum-privacy.mjs'
import {reserveReport,periodId,waitingNote} from './automatic.mjs'
import {folderLink} from './drive-folder.mjs'
import {chooseParent} from './choose-parent.mjs'
import {readableJournal} from './exports.mjs'
import {fingerprint,planArchive} from './yummary-transfer.mjs'
import {activeMeals,digest,receiver,replacement} from './transfer.mjs'
import {checkMembership,manage} from './membership.mjs'
import {exportPortable,planPortable} from './portable.mjs'
import {describeBackup,exportBackup,planRestore,readBackup} from './journal-backup.mjs'
import {markSweep,openLocal,sameJournal,saveLocal,sweepBlocks} from './local-journal.mjs'
import {localCredentials,personalProviders} from './local-credentials.mjs'
import {gemini,validateGeminiKey} from './gemini.mjs'
import {sameTab,begin,returning,exchange,requestDeletion} from './offline-auth.mjs'
import {profiles,keepGrant,takeGrant,journalName,keptAddress,otherAccount,joinQuestion} from './accounts.mjs'
import {dataDeletionUI,unfinished} from './data-deletion-ui.mjs'
import {deletionApplies,deletionKey,finishDeletion,pendingDeletion,startDeletion} from './deletion-flow.mjs'
import {planLocalDeletion,purgeLocalData} from './local-deletion.mjs'
import {clientId} from './client.mjs'
import {drive} from './drive.mjs'
import {openAI} from './openai.mjs'
import {reviewPreferences,reviewPrefix} from './review-preferences.mjs'
import {reviewGroups,showReviewSettings} from './review-settings.mjs'
import {prepareSend,cancelReview,scheduleDisclosure,scheduleSummary,delivery} from './ai-review.mjs'
import {runStructured} from './structured-run.mjs'
import {connect} from './authorize.mjs'
import {setupInstall} from './install.mjs'
import {reloadReason,trackRequests} from './reload-guard.mjs'
import {showPasswords} from './show-password.mjs'
import {canceled,confirmPassphrase,verifyDevice,verifyDeviceMaterial} from './passkey.mjs'
import {recoveryPanel,recoveryRequest} from './password-recovery.mjs'
import {journalRecoveryProof} from './recovery-proof.mjs'
import {readAIPrivacy,checkAIPrivacy,saveAIPrivacy,scheduleConsent} from './ai-privacy.mjs'
import {renderRoutes,privacyShortcuts} from './transparency.mjs'
import {dataRoutes,autoApproved,autoDisclosure} from './privacy-summary.mjs'
import {usageMeter,budgetChanges,BudgetError} from './usage.mjs'
import {usagePanel} from './web/usage-panel.mjs'
import {featurePanel,modelLabel,rememberScheduleField} from './web/ai-features.mjs'
import {settingsNavigation} from './settings.mjs'
import {setupFeedback} from './feedback.mjs'
import {activityPanel} from './privacy-activity.mjs'
import {usageCounts} from './usage-counts.mjs'
import {keepForRefresh,receiveAccess,receiveRefresh} from './reload-access.mjs'
import {faceIDReady,privacyControls} from './privacy-controls.mjs'
import {deviceKey} from './device.mjs'
import {loginSecret,loginUpdates,passphraseSetup} from './journal-passphrase.mjs'
import {journalLimit,defaultModel,availableModels,providerFor,efforts,validateKey} from './api.mjs'
import {mount} from './web/app.mjs'
import {photoCache,rotatePhotos} from './photo-cache.mjs'
import {replicaKeys} from './protection.mjs'
import {chatView} from './chat.mjs'
import {rotateChats} from './chat-history.mjs'
import {journal,savedMeals,view} from './journal.mjs'
import {journalSync,journalWatch,syncRetries} from './journal-sync.mjs'
import {mealConflict} from './web/meal-conflict.mjs'
import {settingConflict} from './web/setting-conflict.mjs'
import {targetRanges} from './target-ranges.mjs'
import { derive, material, importMaterial, seal, unseal, historyExtends, mergeHistory, summary } from './core.mjs'
const $=id=>document.getElementById(id)
const icon=id=>'<svg class="icon" aria-hidden="true"><use href="#'+id+'"/></svg>'
nameDevice(document.body)
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon))
setupFeedback()
const pad=n=>String(n).padStart(2,'0')
const dateKey=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
const nowDay=()=>dateKey(new Date())
const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone
const node=(tag,text,cls='')=>{const el=document.createElement(tag);el.textContent=text;el.className=cls;return el}
const root='menumoir-pwa-v1:'+new URL('./',document.baseURI).pathname
const accounts=profiles(root,localStorage)
const pendingRemoval=()=>pendingDeletion(localStorage)
const retiredKey=profile=>profile+':retired-generation'
const retired=()=>localStorage.getItem(retiredKey(slot))!==null
let slot=accounts.previous(),account='',remembered=false
const newDrive=()=>drive(fetch,ticket=>exchange({ticket}),(token,signal,problem)=>chooseParent(token,signal,clientId,problem))
let cloud=newDrive(),googleRecovery,resetMaterial,recoveryEditor,lastRecoveryStatus,openRecoveryAfterUnlock=false
let aiPrivacy,editingPrivacy
const maximum=()=>maximumState(localStorage,slot)
const reviews=()=>reviewPreferences(localStorage,slot,mode==='drive')
const protectedHere=()=>maximum().enabled
function checkPersonal(api,automatic=false){
  guardPersonal(checkMaximum(localStorage,slot,aiPrivacy),{
    managed:api.managed,automatic,background:aiPrivacy.background,repair:aiPrivacy.repair,
    synced:driveKeys.size>0,drive:mode==='drive'
  })
}
const ai=openAI(fetch,{backgroundSetting:()=>aiPrivacy?.background??false})
const clients={openai:ai,gemini:gemini()}
const deviceCredentials=()=>localCredentials(localStorage,slot)
const personalSources=new Map(),driveKeys=new Set(),unreadableKeys=new Set(),forgottenKeys=new Set()
const driveKeySignal=()=>slot+':drive-key-change'
const driveKeyMarker=()=>localStorage.getItem(driveKeySignal())
const tabId=crypto.randomUUID()
let syncedRevision
const revokeSchedule=()=>scheduleConsent(localStorage,slot).revoke()
const viaInvite=location.pathname==='/vip/'
const membership=()=>cloud.available()&&metadata&&metadata.id===account?metadata.membership:null
const activePlan=()=>!protectedHere()&&mode==='drive'&&membership()?.state.active
const unavailableVIP={managed:true,ready:()=>false,usage:()=>''}
const apiFor=(id,preview=false)=>{
  if(id==='openai'&&(preview?$('useBenefit').checked:aiPrivacy?.personal===false))
    return activePlan()?membership().managed:unavailableVIP
  return clients[id]
}
$('adminLogin').onclick=$('adminSettings').onclick=()=>manage(membership())
$('useBenefit').onchange=()=>{resetKeyForm();keyInfo();saveAIChoice()}
function restoreAIPrivacy(){
  aiPrivacy=readAIPrivacy(localStorage,slot)
  if($('options').open)settingsSummary()
  if($('options').open&&!$('processingSettings').hidden)loadProcessing()
  if($('options').open&&!$('repairSettings').hidden)loadRepair()
  if($('options').open&&!$('aiSettings').hidden){
    $('preferences').querySelector('.error').textContent='AI settings changed in another tab. Close and reopen settings to review them.'
  }
}
const editingAI=()=>$('provider').value
const selectedAI=()=>providerFor(store.modelSettings().model)
const connectedModels=()=>aiPrivacy?.manual?{}:availableModels(apiFor('openai').ready(),apiFor('gemini').ready())
function clearPersonal(id){
  clients[id].clear()
  personalSources.delete(id)
}
function setPersonal(id,value,source){
  const previous=personalSources.get(id)
  if(previous?.kind!==source.kind||previous?.record!==source.record)clearPersonal(id)
  clients[id].configure(value)
  personalSources.set(id,source)
}
function credentialCurrent(id,api,version){
  const source=personalSources.get(id)
  if(version!==api.credentialVersion?.())return false
  if(api.managed)return true
  if(source?.kind==='device')return deviceCredentials().current(id,source.record)
  if(source?.kind==='drive')return driveKeyMarker()===source.record
  return true
}
function refreshKeyStatus(){
  if(!aiPrivacy.manual)provider=apiFor(selectedAI()).ready()?selectedAI():'none'
  if($('options').open){
    if(!$('aiSettings').hidden&&!$('apiKey').value)keyInfo()
    if(!$('processingSettings').hidden)loadProcessing()
    settingsSummary()
  }
}
function restoreKeys({values,revision,marker}){
  if(maximum().keysPaused||driveKeyMarker()!==marker)return
  for(const id of personalProviders){
    const source=personalSources.get(id)
    if(values[id]){
      driveKeys.add(id)
      if(!unreadableKeys.has(id)&&!forgottenKeys.has(id)&&(!source||source.kind==='drive'&&(revision!==syncedRevision||marker!==source.record)))
        setPersonal(id,values[id],{kind:'drive',record:marker})
    }else{
      driveKeys.delete(id)
      if(source?.kind==='drive')clearPersonal(id)
    }
  }
  syncedRevision=revision
  refreshKeyStatus()
}
async function driveCredentialSnapshot(update){
  const current={cloud,slot,keys},marker=driveKeyMarker()
  const result=await cloud.credentialSnapshot(keys,update)
  checkTab()
  if(cloud!==current.cloud||slot!==current.slot||keys!==current.keys||mode!=='drive')
    throw Error('Journal changed. Check API key settings.')
  return {...result,marker}
}
async function readKeys(){
  if(!maximum().keysPaused&&mode==='drive'&&anchor&&cloud.available())
    restoreKeys(await driveCredentialSnapshot())
}
async function restoreDeviceKeys(ids=personalProviders){
  if(protectedHere())return
  const storage=deviceCredentials(),current=keys
  for(const id of ids){
    const record=storage.record(id)
    if(!record)continue
    try{
      const value=await storage.read(id,current,record)
      const revision=await fingerprint(record)
      checkTab()
      if(keys===current&&storage.current(id,record))setPersonal(id,value,{kind:'device',record,revision})
    }catch{unreadableKeys.add(id)}
  }
}
async function useSavedKey(id){
  await restoreDeviceKeys([id])
  if(personalSources.has(id)||!driveKeys.has(id))return
  forgottenKeys.delete(id)
  // Without Drive now, the next sync brings the key back.
  await readKeys().catch(()=>{})
}
function deviceKeysChanged(id){
  const source=personalSources.get(id)
  if(source?.kind==='device'&&!deviceCredentials().current(id,source.record)){
    clearPersonal(id)
    cancelReview()
    forgottenKeys.add(id)
  }
  unreadableKeys.delete(id)
  refreshKeyStatus()
  privacy.refreshSummary()
  void refresh.update()
}
const driveKept=()=>!!(localStorage.getItem(slot+':grant')||sessionStorage.getItem(slot+':grant'))
// Reopening still needs the Password unless this browser is trusted. Only the
// Drive connection is kept, sealed with the journal key.
// The address must belong to the journal on screen, not to one being joined.
function nameJournals(){
  try{accounts.keepAddress(slot,account===metadata?.id?metadata?.label:'')}catch{}
}
async function rememberDrive(){
  nameJournals()
  const current=slot,active=keys
  // A write that finishes late must not bring back a removed connection.
  const wanted=()=>{
    if(!active||active!==keys||current!==slot||mode!=='drive'||!cloud.available()||localStorage.getItem(slot+':logout'))return false
    try{checkTab();return true}catch{return false}
  }
  try{
    const grant=keys&&mode==='drive'?cloud.grant():null
    if(grant)grant.visibleDrive=true
    if(grant&&metadata?.label)grant.label=metadata.label
    if(grant?.ticket){
      await keepGrant(localStorage,slot,keys,grant,wanted)
      sessionStorage.removeItem(current+':grant')
    }else{
      if(grant)localStorage.removeItem(slot+':grant')
      await keepGrant(sessionStorage,slot,keys,grant,wanted)
    }
  }catch{notify('Could not keep Drive connected on this device. Reconnect after reopening.')}
}
function forgetDrive(keepGrant=false){
  if(!keepGrant)try{sessionStorage.removeItem(slot+':grant');localStorage.removeItem(slot+':grant')}catch{}
  continueMerge=false
  cloud.disconnect()
}
let anchor='',writer=crypto.randomUUID()
let connected=false,invalidated=false,lost='',message=''
let syncRequested=false,firstSync=false,syncError=''
let driveLost=null,openHere=false
const retries=syncRetries(()=>void requestSync())
let events=[],keys,mode='local',snapshot='',provider='none',busy=false
let trusted,verified,metadata,previousModel,previousMealMode,deviceRecord,passFallback=false,savedSalt
const activity=activityPanel({storage:localStorage,session:()=>({slot,keys,account,valid:!invalidated&&!!keys})})
const privacy=privacyControls({
  checkTab,summary:showDataRoutes,resumed:()=>activity.record('unlock'),
  endWhenSafe(){
    if(busy||store.working()||lostCopy())return false
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close()
    // Without Face ID, time away in this tab must not lock one in use.
    lock({everywhere:!!deviceRecord})
    refresh.reset()
    return true
  },
  manageHistory:(visible,changed)=>chat.manageHistory(visible,changed),
  session:()=>({slot,keys,record:deviceRecord,keep:lost?lostText():undefined}),
  changed:record=>{
    deviceRecord=record
    remembered=!!record
    privacy.refreshSummary()
    settingsSummary()
    void rememberDrive()
    try{localStorage.setItem(slot+':device-change',crypto.randomUUID())}catch{}
  }
})
function canUseDevice(){
  return !!(deviceRecord?.wrapped&&!localStorage.getItem(slot+':logout')&&deviceRecord.journalSalt===savedSalt&&
    ($('storage').value!=='drive'||!metadata?.protection?.salt||metadata.protection.salt===deviceRecord.journalSalt))
}
let welcomeSetup=false,continueMerge=false
const proofSlot=()=>slot+':verification'
function modelOptions(){
  const id=editingAI(),ready=apiFor(id,true)?.ready()
  const list=availableModels(ready&&id==='openai',ready&&id==='gemini')
  const select=$('aiModel'),model=select.value||previousModel.model
  $('modelSettings').hidden=!ready
  select.replaceChildren(...Object.entries(list).map(([key,label])=>new Option(label,key)))
  if(Object.hasOwn(list,model))select.value=model
  else if(Object.hasOwn(list,previousModel.model))select.value=previousModel.model
}
$('provider').onchange=()=>{
  resetKeyForm()
  keyInfo()
  saveAIChoice()
}
for(const effort of efforts)$('aiEffort').add(new Option(effort[0].toUpperCase()+effort.slice(1),effort))
function locationLink(){
  return mode==='drive'&&anchor&&verified?.anchor===anchor&&!verified.lost?folderLink(verified.folder):''
}
// The latest proof can come from another tab of the same journal.
function currentProof(){
  try{
    const saved=JSON.parse(localStorage.getItem(proofSlot()))
    if(anchor&&saved?.anchor===anchor)return saved
  }catch{}
  return anchor&&verified?.anchor===anchor?verified:null
}
function keepProof(proof){
  verified=proof
  try{localStorage.setItem(proofSlot(),JSON.stringify(verified))}catch{}
}
// Until the first confirmed sync, only the saves since then are certain.
function hereOnly(){
  if(mode==='local'&&!anchor&&keys)return onlyHereText(onlyHere(events,events.map(event=>event.rev)),false)
  const proof=currentProof(),waiting=proof?.waiting
  if(proof?.lost)return lossWarning(proof.lost,keys&&savedMeals(events).size)
  if(!waiting?.length)return ''
  return onlyHereText(keys?onlyHere(events,waiting):{locked:true},(keys?mode:JSON.parse(snapshot||'{}').mode)==='drive')
}
function displayProof(){
  $('onlyHere').textContent=hereOnly()
  if($('options').open&&keys)settingsSummary()
  const drive=mode==='drive'&&$('target').value==='drive'
  const link=locationLink()
  $('driveReport').hidden=!drive
  $('driveBackup').hidden=mode!=='drive'||!link||!cloud.available()
  $('driveFolder').hidden=!drive||!link
  if(link&&drive)$('driveFolder').href=link
  else $('driveFolder').removeAttribute('href')
  $('driveAccount').textContent=drive&&account===metadata?.id&&metadata?.label||'Reconnect to confirm'
  $('migrationNote').hidden=!drive||!verified?.migrated
  if(!drive)return
  const current=status()
  const lost=current.state==='failed'&&driveLost
  $('driveReport').classList.toggle('failed',current.state==='failed'||current.state==='blocked'||!cloud.available())
  $('driveState').textContent=lost?nextStep(lost):current.state==='synced'?'Synced with Google Drive':
    current.state==='pending'&&!cloud.available()?'Saved locally. Sync paused.':current.message
  $('driveLocation').textContent=link?(verified.inOpenDoers?'My Drive / OpenDoers / ':'')+verified.folderName:lost?lost.kind==='trash'?'In Trash':'Not in Google Drive':'Awaiting folder verification'
  $('driveFile').textContent=link?(verified.count===1?verified.name:verified.count+' encrypted journal files'):lost?'':'Sync to verify a visible copy. Existing hidden files are kept.'
  $('driveProof').textContent=link?'Last verified on this device · '+new Date(verified.at).toLocaleString():''
  const repair=cloud.available()?repairLabel(driveLost):''
  $('repairHere').textContent=repair
  $('repairHere').hidden=!repair
  $('verifyDrive').hidden=!cloud.available()||!!repair
}
// Only one journal here can belong to no account. Its place may still be free.
const browserPlaceFree=()=>slot!==root&&!localStorage.getItem(root)
// Someone else may use this browser after a log-out, or connect an empty account.
function canStartHere(){
  return browserPlaceFree()&&!protectedHere()&&(snapshot?!!localStorage.getItem(slot+':logout'):metadata?.count===0)
}
// The other journal and its Drive connection stay as they are.
function useBrowserPlace(){
  forgetDrive(true)
  metadata=null
  slot=root
  $('login').reset()
  $('login').querySelector('.error').textContent=''
  startScreen({skipTrust:true})
  $('storage').value='local'
  storageInfo()
}
function canStartRestore(){
  return !snapshot&&!metadata&&!cloud.available()
}
function recoverySupported(){return !!clientId&&sameTab()}
function recoveryStatus(target=mode){
  try{
    const state=parseRecoveryStatus(localStorage.getItem(slot+':password-recovery:'+target))
    if(state?.version===savedSalt&&state.storage===target)return state
  }catch{}
  if(lastRecoveryStatus?.slot===slot&&lastRecoveryStatus.version===savedSalt&&lastRecoveryStatus.storage===target)
    return lastRecoveryStatus
  return null
}
function parseRecoveryStatus(value){
  try{return JSON.parse(value)}catch{return null}
}
function recoveryAccount(target=mode){
  return target==='drive'?account:recoveryStatus(target)?.account||JSON.parse(snapshot||'{}').recoveryAccount
}
function setGoogleRecovery(grant){
  if(grant.recoverySession)googleRecovery={slot,account:grant.recoveryAccount,session:grant.recoverySession,until:Date.now()+590000}
}
function recoverySession(target){
  const expected=recoveryAccount(target)
  return googleRecovery?.slot===slot&&googleRecovery.until>Date.now()&&
    (!expected||expected===googleRecovery.account)?googleRecovery:null
}
async function beginRecoveryLogin(action,target){
  if(!recoverySupported())throw Error('Open the hosted Menumoir app to use online Password recovery.')
  activity.record('authorization')
  // Editing requires Drive's account, but only a short app-data grant. Never
  // retain answers, Passwords or device material across the sign-in redirect.
  await begin(clientId,{recoveryAction:action,recoveryOnly:target==='local'||action==='edit',target,source:slot,
    salt:savedSalt,expectedAccount:recoveryAccount(target)})
}
function driveControls(){
  const ready=cloud.available()
  const home=$('storage').value==='drive',editing=$('target').value==='drive'
  $('logoutHome').hidden=!ready&&!driveKept()
  $('transfer').hidden=mode!=='drive'||!anchor||!ready
  $('adminLogin').hidden=!home||!membership()?.state.admin
  $('adminSettings').hidden=!membership()?.state.admin
  $('linkDrive').hidden=!home||ready||!clientId
  $('switchHome').hidden=!clientId||(!snapshot&&!ready)
  const fallback=accounts.back(slot)
  $('previousHome').hidden=!fallback
  if(fallback)$('previousHome').textContent=keptAddress(localStorage,fallback)?
    'Open the '+journalName(localStorage,fallback):'Open the other '+journalName(localStorage,fallback)
  const restricted=protectedHere()
  $('switchAccount').hidden=!clientId||restricted
  if(restricted)$('switchHome').hidden=true
  $('target').querySelector('[value=drive]').disabled=restricted
  $('linkSettings').hidden=!editing||ready||!clientId
  $('applyStorage').hidden=$('target').value===mode||editing&&!ready
  const note=!clientId?'Google Drive is awaiting a web client ID from the site operator. You can keep a local journal.':
    ready?'Connected to Google Drive · '+(metadata?.label||'Current account')+'.'+(keys&&cloud.grant()?.ticket?' Stays connected in this browser until you log out.':''):''
  $('linkStatus').textContent=home?note:''
  $('settingsStatus').textContent=editing&&(!clientId||mode!=='drive')?note:''
  const signedOut=localStorage.getItem(slot+':logout')&&!ready&&home
  if(signedOut){
    $('switchHome').hidden=true
    $('greeting').textContent='You’re logged out'
  }
  // The copy in this browser opens with its Password, whatever Google says.
  const needsLink=home&&(!snapshot||signedOut&&!openHere)&&!ready
  $('openHere').hidden=!needsLink||!snapshot
  $('open').disabled=needsLink
  $('open').hidden=needsLink
  $('linkDrive').className=snapshot?'outline':'primary'
  if(home&&ready&&metadata?.count!=null){
    const visible=metadata.visibleCount
    $('linkStatus').textContent+=visible?' Found '+visible+' encrypted journal '+(visible===1?'file':'files')+' in My Drive.':
      metadata.count?' Found a private journal. Unlock to copy it to My Drive and keep the originals.':
      ' No journal found. Your first sync uses My Drive / OpenDoers / Menumoir.'
  }
  if(home&&ready&&membership()?.state.active)$('linkStatus').textContent+=' VIP available. Choose your quota in Settings → AI.'
  if(home&&ready&&membership()?.state.unavailable&&viaInvite)$('linkStatus').textContent+=' VIP unavailable. Reconnect to try again.'
  const device=!needsLink&&canUseDevice()
  $('deviceEntry').hidden=!device
  $('usePass').hidden=passFallback
  if(device&&!passFallback)$('open').hidden=true
  const loss=home&&ready?metadata?.loss:null
  const putBack=!snapshot&&loss?.kind==='trash'
  $('putBack').hidden=!putBack
  if(putBack)$('open').hidden=true
  const create=!snapshot&&(!home||metadata?.count===0||loss?.kind==='gone')
  const owner=home&&ready&&metadata?.label
  $('journalOwner').textContent=owner?create&&!loss?owner+' has no Menumoir journal yet.':'Journal of '+owner:
    snapshot&&fallback?'This browser has more than one journal. This is the '+journalName(localStorage,slot)+'.':''
  $('journalOwner').hidden=!$('journalOwner').textContent
  $('createHint').hidden=!create||needsLink
  $('createHint').textContent='Set a Password to protect your journal. You can set up recovery after creating it.'
  $('recover').hidden=create||!snapshot&&!(home&&ready&&metadata?.count)
  const fresh=canStartRestore(),restorable=fresh||browserPlaceFree()
  $('welcomeIntro').hidden=!fresh
  $('startRestore').hidden=!restorable
  $('restoreStartHint').textContent=restorable?
    'Have your encrypted journal backup (.enc) ready, and the Password or recovery key it had when it was made. First create a new journal in this browser, then review and add the backup.'+(fresh?'':' The journal already here stays unchanged.'):
    'Open this journal, then choose Settings → Backups & export → Import backup. You need the Password or recovery key the backup had when it was made. If you can’t open the journal, choose Forgot password?'
  loginSecret($,!!(needsLink||create||putBack||device&&!passFallback||trusted))
  if(deviceRecord&&!device&&!needsLink)$('storageHint').textContent='Enter your Password, then restore '+deviceName+' in Privacy & Security.'
  $('open').firstChild.textContent=create?loss?'Start a new journal ':'Set a Password ':'Unlock '
  displayProof()
  $('loginNotice').textContent=keys||retired()||pendingRemoval()?'':snapshot&&hereOnly()||(loss?lossAtLogin(loss,!!snapshot):'')
  $('linkDrive').textContent=snapshot&&!signedOut?'Reconnect Google Drive':'Connect Google Drive'
  $('welcomeRestore').hidden=!!pendingRemoval()
  if(!pendingRemoval())return
  for(const id of ['linkDrive','switchHome','openHere','putBack','previousHome','logoutHome','open','deviceEntry','recover','createHint','journalOwner'])$(id).hidden=true
  loginSecret($,true)
  $('storageHint').textContent='You can open or create a journal here when the deletion is finished.'
}
function linkDrive(form,switching=false,callback=null){
  if(busy)return
  if(callback?.deletionId)return retryDeletion(callback)
  // Connecting must not finish a deletion unasked. Show what is left first.
  if(pendingRemoval())return showDeletion(pendingRemoval())
  if(protectedHere()){
    form.querySelector('.error').textContent=maximumNotice
    return
  }
  const output=form.querySelector('.error')
  output.textContent=''
  if(sameTab()&&!callback){
    activity.record('authorization')
    begin(clientId,{switching,merge:(!!keys&&mode==='local'||continueMerge)&&!switching,source:slot}).catch(e=>output.textContent=e.message)
    return
  }
  let popup
  if(!callback)activity.record('authorization')
  try{popup=callback?exchange({code:callback.code,verifier:callback.verifier,passwordRecovery:callback.recoveryAction==='reset'}):connect(clientId)}
  catch(error){output.textContent=error.message;return}
  const hint=form===$('login')?$('linkStatus'):$('settingsStatus')
  hint.textContent=callback?'Connecting to Google Drive…':'Finish Google sign-in in the new window. Allow pop-ups if needed.'
  let selected=false
  let recoveryGrant
  return task(form,async()=>{
    const grant=await popup
    const {token,seconds,ticket,generation=0,deletion}=grant
    if(deletion)throw Error('This account has a deletion in progress. Finish it on the device that requested it, then reconnect.')
    const next=newDrive()
    next.authorize(token,seconds,ticket,generation)
    if(ticket)await next.ensure(true)
    const info=await next.account().catch(error=>{
      const loss=driveLoss(error)
      if(!loss||!error.info)throw error
      if(!loss.ids&&!localStorage.getItem(accounts.slotFor(error.info.id,[]))){
        error.message+=' This browser has no copy of the journal in this Google account.'
        throw error
      }
      // The copy here can still open, and the person decides what comes next.
      return {...error.info,files:[],loss}
    })
    if(callback?.expectedAccount&&callback.expectedAccount!==info.id)
      throw Error('You chose '+info.label+'. This journal belongs to a different Google account. Nothing was changed.')
    if(grant.recoveryAccount&&grant.recoveryAccount!==info.id)throw Error('Google sign-in changed. Sign in again.')
    const profile=accounts.slotFor(info.id,info.files)
    // Ask before the other account's journal is opened, cleared or created.
    // The sign-in page reloads the app, so the callback names the journal left.
    const from=callback?.source||slot
    if(!keys&&!switching&&!callback?.merge&&!callback?.recoveryAction&&profile!==from&&localStorage.getItem(from)&&
      !confirm(otherAccount({label:info.label,empty:!info.count&&!info.loss&&!localStorage.getItem(profile),last:journalName(localStorage,from)}))){
      next.disconnect()
      if(slot!==from){
        slot=from
        startScreen({skipTrust:true})
      }
      throw Error('Nothing was opened. To use your last journal, connect Google Drive again and choose its account.')
    }
    const previous=JSON.parse(localStorage.getItem(profile))
    if(previous&&(previous.generation??0)!==generation){
      if((previous.generation??0)>generation)throw Error('Drive returned an older journal generation. Update the app and reconnect.')
      await retireBrowserCopy(profile,previous,next,info)
      selected=true
      return
    }
    const destination=accounts.choose(info.id,info.files)
    if(callback?.recoveryAction&&callback.salt&&(callback.source!==destination||callback.salt!==savedSalt))
      throw Error('Sign in with the Google account for the journal you were using.')
    if(protectedHere()||maximumState(localStorage,destination).enabled)throw Error(maximumNotice)
    if(info.count)info.protection=await next.protection(info.id)
    if(!callback?.recoveryAction)await checkMembership(next,info,viaInvite||callback?.vip)
    // A deliberate local-to-Drive import uses the current local journal.
    // It must never overwrite another account's existing browser replica.
    if(callback?.merge&&callback.source===slot&&JSON.parse(snapshot||'{}').mode==='local'){
      if(account&&account!==info.id||destination!==slot&&localStorage.getItem(destination))throw Error('Use Switch Google account to open the other saved journal.')
      cloud=next;metadata=info
      startScreen({skipTrust:true})
      setGoogleRecovery(grant)
      const device=await deviceKey(slot,'get').catch(()=>null)
      if(!device||device.verifier||device.salt!==savedSalt||localStorage.getItem(slot+':logout')){
        if(device?.verifier)deviceRecord=device
        continueMerge=true
        $('storageHint').textContent='Connected to '+info.label+'. Unlock this journal to continue. Nothing is copied or joined yet.'
        return
      }
      await resumeTrusted(device)
      preferences('yourData')
      $('target').value='drive'
      switchInfo()
      return
    }
    if(keys&&mode==='local'&&!switching){
      if(account&&account!==info.id||destination!==slot&&localStorage.getItem(destination))
        throw Error('This is a different saved journal. Use Switch Google account instead.')
      cloud=next;metadata=info
      setGoogleRecovery(grant)
      return
    }
    if(keys&&mode==='drive'&&destination===slot){
      cloud=next;metadata=info;account=info.id
      setGoogleRecovery(grant)
      await rememberDrive()
      await synchronize().catch(error=>{
        if(!driveLoss(error))throw error
        syncFailed(error)
      })
      return
    }
    if(keys){
      if(!switching&&!confirm('Switch to '+info.label+'? This closes the current journal. Its encrypted copy will stay on this device.'))return
      $('options').close()
      resetJournal(true)
      refresh.reset()
    }else if(!callback||callback.source===slot)forgetDrive(true)
    slot=destination
    cloud=next
    metadata=info
    account=info.id
    recoveryGrant=grant
    selected=true
  }).finally(()=>{
    if(selected){
      $('login').reset()
      startScreen({selected:true})
      // A retired generation opens a fresh screen without continuing its reset.
      if(recoveryGrant)setGoogleRecovery(recoveryGrant)
    }else driveControls()
  }).then(()=>{
    if(recoveryGrant?.recoverySession&&callback?.recoveryAction==='reset')return showOnlineReset('drive')
  })
}
$('openHere').onclick=()=>{
  openHere=true
  driveControls()
  $('password').focus()
}
$('putBack').onclick=()=>task($('login'),async()=>{
  await returnFromTrash(metadata.loss)
  const info=await cloud.account()
  if(info.count)info.protection=await cloud.protection(info.id)
  metadata=info
  startScreen({selected:true,skipTrust:true})
}).then(driveControls)
// While a browser journal is being connected, only its new account changes.
$('switchHome').onclick=()=>linkDrive($('login'),!continueMerge)
$('switchAccount').onclick=()=>linkDrive($('preferences'),!(mode==='local'&&cloud.available()))
$('previousHome').onclick=()=>{
  const fallback=accounts.back(slot)
  if(!fallback||busy)return
  forgetDrive(true)
  metadata=null
  slot=fallback
  $('login').reset()
  $('login').querySelector('.error').textContent=''
  startScreen()
}
showPasswords(document)
$('lockHere').onclick=()=>{
  if(busy||store.working())return
  if(refresh.unsavedGoal()&&!confirm('Lock the journal and discard your unsaved goal changes?'))return
  if(lock()===false)return
  refresh.reset()
}
$('verifyDrive').onclick=async()=>{
  $('verifyDrive').disabled=true
  try{await requestSync(true)}finally{$('verifyDrive').disabled=false;driveControls()}
}
$('linkDrive').onclick=()=>linkDrive($('login'))
$('linkSettings').onclick=()=>linkDrive($('preferences'))
// Whether the next manual request opens the send review.
function asksFirst(feature){
  const {model}=store.featureModel(feature),route=delivery(model,apiFor(providerFor(model)))
  return !reviews().choice({targets:feature==='targets'},feature,undefined,route)?.skip
}
async function metered(api,input,feature,automatic=false,options){
  input=structuredClone(input)
  const session=autoSession,privacy=aiPrivacy,credential=api.credentialVersion?.()
  const {model,effort}=input,provider=providerFor(model),vip=!!api.managed
  const test=feature==='test'
  function validate(){
    checkTab()
    checkAIPrivacy(localStorage,slot,privacy)
    checkPersonal(api,automatic)
    options?.validate?.()
    if(session!==autoSession||!keys||!test&&aiPrivacy.manual||!api.ready()||api!==apiFor(provider,test)||
        !credentialCurrent(provider,api,credential)||$('screenLock').open||document.hidden)
      throw Error('AI settings changed. Check the provider before sending.')
    if(!navigator.onLine)throw Error('Offline. Reconnect to use AI.')
  }
  const approval=await prepareSend(input,{api,feature,guard:validate,signal:options?.signal,
    preferences:test?reviews():undefined,temporary:options?.temporary,directChat:feature==='chat'&&!protectedHere(),
    records:()=>meter.state().records})
  const result=await meter.track({model,effort,provider,feature,automatic,vip},async onUsage=>{
    try{
      const result=await (options?api.chat(input,{...options,...approval,onUsage,append(delta){
        if(session===autoSession&&credentialCurrent(provider,api,credential))options.append?.(delta)
      }}):api.run(input,{...approval,onUsage}))
      approval.onResult(true)
      return result
    }catch(error){approval.onResult(false);throw error}
  },{queued:test,signal:options?.signal,validate:()=>{validate();approval.checkReview?.()}})
  checkTab()
  checkAIPrivacy(localStorage,slot,privacy)
  if(session!==autoSession||api!==apiFor(provider,test)||!credentialCurrent(provider,api,credential))
    throw Error('AI access changed. Check usage before trying again.')
  return result
}
function chatClient(model){
  const api=apiFor(providerFor(model))
  return {managed:api.managed,chat:(input,options)=>metered(api,input,'chat',false,options)}
}
async function analyze(input,{feature=input.targets?'targets':input.meal?'followUp':'food',automatic=false}={},beforeSend){
  const id=providerFor(input.model)
  if(aiPrivacy.manual||!apiFor(id).ready())throw Error('Enable '+(id==='gemini'?'Gemini':'OpenAI')+' in Settings → AI for this model.')
  if(!navigator.onLine)throw Error('Offline. Save as pending and estimate when you reconnect.')
  const api=apiFor(id),session=autoSession,privacy=aiPrivacy,credential=api.credentialVersion?.()
  const panel=!automatic&&document.querySelector('main + dialog[open] > .caption')
  const schedule=input.summary&&JSON.stringify(store.scheduleNow())
  const result=await runStructured(input,{api,meter,feature,automatic,beforeSend,preferences:reviews(),drive:mode==='drive',enabled:privacy.repair,validate(phase){
    checkTab()
    if(session!==autoSession||!keys||aiPrivacy.manual||api!==apiFor(id)||!api.ready()||!navigator.onLine||
       !credentialCurrent(id,api,credential))
      throw Error('Check your AI settings and connection before trying again.')
    checkAIPrivacy(localStorage,slot,privacy)
    checkPersonal(api,automatic)
    const current=input.summary?store.scheduleNow():store.featureModel(input.targets?'targets':'food')
    if(automatic&&!scheduleAllowed(current))throw Error('Review the automatic schedule again.')
    if(phase&&!aiPrivacy.repair||$('screenLock').open||!automatic&&document.hidden||current.model!==input.model||current.effort!==input.effort||
       schedule&&schedule!==JSON.stringify(current)||panel&&(!panel.isConnected||!panel.closest('dialog[open]')))
      throw Error('Request changed. Check usage before trying again.')
  }})
  checkTab()
  checkAIPrivacy(localStorage,slot,privacy)
  if(session!==autoSession||api!==apiFor(id)||!credentialCurrent(id,api,credential))
    throw Error('AI access changed. Check usage before trying again.')
  return result
}

function notify(text='',ok=false){
  message=text
  $('message').textContent=ok?'':text
}
async function task(form,fn){
  if(busy)return
  busy=true
  const out=form?.querySelector('.error')
  if(out)out.textContent=''
  if(form===$('login'))$('loginUpdate').hidden=true
  const controls=[...document.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')]
  controls.forEach(el=>{if(!el.closest('.member'))el.disabled=true})
  document.body.setAttribute('aria-busy','true')
  try{
    await store.serial(()=>{
      // Account, key and transfer operations may replace the current journal.
      if(background.running()){
        background.cancel()
        syncRequested=true
      }
      return fn()
    })
  }catch(e){
    if(out){
      out.textContent=e.message
      if(form===$('login'))$('loginUpdate').hidden=!e.outdated
      out.scrollIntoView({block:'nearest'})
    }else notify(e.message)
  }
  finally{
    busy=false
    controls.forEach(el=>el.disabled=false)
    document.body.removeAttribute('aria-busy')
    loginChanges.settled(slot)
    if(syncRequested)void requestSync()
  }
}
function readCache(){return localStorage.getItem(slot)||''}
const tabChanged='Journal changed in another tab. Lock and reopen to continue.'
// Clearing browser data removes the saved copy without telling an open page.
// Deleting a journal in another tab closes this one first, so it never gets here.
// A page restored later cannot know the reason, so the person decides.
function lostCopy(){
  if(!keys||!snapshot||retired()||deletionApplies(pendingRemoval(),slot,account))return ''
  const saved=readCache()
  if(!saved)return 'gone'
  if(sameJournal(snapshot,saved))return ''
  try{
    const [mine,other]=[snapshot,saved].map(text=>JSON.parse(text).writer)
    return mine&&other&&mine!==other?'replaced':''
  }catch{return ''}
}
const lostText=()=>lost==='gone'?
  'The saved copy of this journal is gone from this browser. This page may hold the only copy. Keep it open and save the journal again.':
  'Another journal is now saved in this browser instead of this one. This page may hold the only copy. Keep it open and export an encrypted backup first.'
const keepPage=event=>{
  event.preventDefault()
  event.returnValue=true
}
function showLost(kind){
  lost=kind
  $('copyLost').hidden=!lost
  $('copyLost').querySelector('.error').textContent=''
  $('saveAgain').hidden=$('copyLostHint').hidden=lost!=='gone'
  $('lostBackup').hidden=lost!=='replaced'
  if(lost){
    $('copyLostText').textContent=lostText()
    window.addEventListener('beforeunload',keepPage)
  }else window.removeEventListener('beforeunload',keepPage)
}
// Only the person can bring the journal back, and only into an empty place.
async function saveAgain(){
  const journal=keys
  await storageLock(async()=>{
    const check=()=>{
      if(journal!==keys||lostCopy()!=='gone')throw Error('The saved journal changed again. Try again.')
    }
    check()
    restoreChoices(localStorage,slot,aiPrivacy,mode)
    const {blob,segmented,size,...metadata}=JSON.parse(snapshot)
    snapshot=await saveLocal({slot,snapshot:'',storage:localStorage,events,keys,metadata,check})
  })
  invalidated=false
  showLost('')
  restoreAIPrivacy()
  void updatePrivacy.verify()
  try{accounts.remember(slot)}catch{}
  await refreshDevice()
  await rememberDrive()
  if(verified)keepProof(verified)
  notify('Journal saved in this browser again.',true)
  retries.reset()
  void requestSync()
  void refresh.update()
}
function checkTab(){
  if(deletionApplies(pendingRemoval(),slot,account))throw Error('This journal is being deleted.')
  if(retired())throw Error('This browser copy belongs to a deleted journal.')
  if(lostCopy()&&!$('journal').hidden)journalChanged()
  if(lost)throw Error(lostText())
  if(aiPrivacy)checkMaximum(localStorage,slot,aiPrivacy)
  if(invalidated||(keys?!sameJournal(snapshot,readCache()):snapshot!==readCache()))
    throw Error(tabChanged)
}
// Changing the key, storage mode or Drive file needs the exact saved copy.
function checkCopy(){
  checkTab()
  if(snapshot!==readCache())throw Error('Journal changed in another tab. Try again.')
}
const storageLock=run=>navigator.locks?navigator.locks.request(slot+':storage',run):run()
// Call while holding the storage lock. Replace the pointer and history together,
// so a failed save can never leave the pointer ahead of the revisions in memory.
async function joinSaved(){
  const active=keys,saved=readCache()
  const copy=await openLocal(saved,active)
  if(active!==keys)throw Error('Journal session changed.')
  const joined=mergeHistory(copy.events,events),added=historyExtends(events,joined)
  snapshot=saved
  events=joined
  return {saved:copy.events,added}
}
// Runs before each queued action, so edits are checked against current versions.
async function adoptSaved(){
  if(!keys||invalidated||snapshot===readCache())return
  let added=false
  try{
    await storageLock(async()=>{
      checkTab()
      if(snapshot!==readCache())added=(await joinSaved()).added
    })
  }catch{return} // Saving repeats these checks and reports the problem.
  if(!added)return
  showConflicts()
  // The other tab may close before it reaches Drive.
  if(mode==='drive')void requestSync()
}
async function cache(next,newKeys=keys,target=mode,link=anchor,access){
  const appending=keys&&newKeys===keys&&target===mode&&link===anchor&&!access
  const check=appending?checkTab:checkCopy
  check()
  if(keys?mode!==target:snapshot&&JSON.parse(snapshot).mode!==target)revokeSchedule()
  const keyChanged=savedSalt&&savedSalt!==newKeys.salt
  const failedKeys=[]
  const persist=async()=>{
    check()
    let previous=events
    if(snapshot!==readCache()){
      previous=(await joinSaved()).saved
      next=mergeHistory(events,next)
    }
    const checkRotationOwner=keyChanged&&target==='local'?await localRotationGuard(newKeys):null
    const existing=newKeys.salt===savedSalt?JSON.parse(snapshot||'{}').recoveryAccount:undefined
    snapshot=await saveLocal({slot,snapshot,storage:localStorage,events:next,keys:newKeys,
      previous,prior:keys,access,check:()=>{
        check()
        checkRotationOwner?.()
      },
      metadata:{mode:target,anchor:link,writer,account,recoveryAccount:existing,
        generation:cloud.grant()?.generation??JSON.parse(snapshot||'{}').generation??0}})
    if(keyChanged){
      const storage=deviceCredentials()
      for(const id of personalProviders){
        try{
          const record=storage.record(id)
          if(record!==null)storage.forget(id,record)
        }catch{failedKeys.push(id)}
      }
    }
  }
  for(let attempt=1;;attempt++){
    try{await storageLock(persist);break}
    // Without Web Locks, another tab can save between the read and the commit.
    catch(error){if(!appending||attempt===5||snapshot===readCache())throw error}
  }
  const prior=keys
  events=next;keys=newKeys;mode=target;anchor=link
  if(keyChanged){
    clearAIConnections()
    for(const id of failedKeys)unreadableKeys.add(id)
    await activity.open(true)
  }
  savedSalt=keys.salt
  if(keyChanged)try{localStorage.removeItem(slot+':grant');sessionStorage.removeItem(slot+':grant')}catch{}
  if(prior&&prior.salt!==keys.salt&&!deviceRecord&&remembered){
    remembered=false
    try{await deviceKey(slot,'delete')}
    catch{alert('Could not clear the previous device key. It cannot unlock the new copy.')}
  }
  if(deviceRecord&&deviceRecord.journalSalt!==newKeys.salt){
    remembered=false
    if(deviceRecord.wrapped){
      try{
        await deviceKey(slot,'delete',null,deviceRecord.revision)
        deviceRecord=await deviceKey(slot,'get')
        alert('The journal key changed. Restore '+deviceName+' in Privacy & Security with your new Password and existing passkey.')
      }catch{alert('The journal key changed. Reopen with your new Password and check device protection.')}
    }
  }
  if(access?.history||prior&&prior.salt!==keys.salt){
    const earlier=salt=>access?.history?replicaKeys(salt,access):salt===prior?.salt&&prior
    const moved=await rotatePhotos(slot,earlier,keys).catch(()=>false)
    chat.reset()
    void trimPhotos()
    if(!moved)alert('Journal protection changed. Some saved photos could not be kept. Meals and messages stay.')
    try{await rotateChats(slot,prior,keys,access)}
    catch{alert('Journal protection changed. Local chat history could not be re-encrypted. The original encrypted history was left in place.')}
  }
}
function journalChanged(){
  if(!$('journal').hidden){
    const now=lostCopy()
    if(now){
      if(now===lost)return
      invalidated=true
      showLost(now)
      notify()
      return void refresh.sync(status())
    }
    if(lost&&sameJournal(snapshot,readCache())){
      // The same journal is back. Add what only this page still held.
      invalidated=false
      showLost('')
      return void store.serial(()=>cache(events)).then(()=>refresh.update()).catch(error=>notify(error.message))
    }
    if(keys&&sameJournal(snapshot,readCache()))return void store.serial(()=>{}).then(()=>refresh.update())
    invalidated=true
    notify('Another tab changed the journal. Lock and reopen before editing.')
  }
  else if(!$('welcome').hidden){
    // A save elsewhere needs no attention here. Keep what was typed.
    if(sameJournal(snapshot,readCache())){
      const out=$('login').querySelector('.error')
      snapshot=readCache()
      if(out.textContent===tabChanged)out.textContent='This journal was just saved in another tab. Unlock again to continue.'
      return
    }
    $('password').value=''
    startScreen({skipTrust:true})
    $('login').querySelector('.error').textContent='Another tab changed the journal. Check the selected journal and unlock again.'
  }
}
const loginChanges=loginUpdates(journalChanged)
window.addEventListener('storage',e=>{
  if(e.key===slot||e.key===null)loginChanges.changed(slot,busy&&!$('welcome').hidden)
  if(e.key===slot+':password-recovery:'+mode){
    lastRecoveryStatus=null
    if(keys&&$('options').open){showRecoveryStatus();privacy.refreshSummary()}
  }
})
function startScreen({skipTrust=false,selected=false,launch=false,continuation}={}){
  privacy.prompt.cancel()
  if($('protect').open)setupPassphrase.cancel()
  snapshot=readCache()
  const saved=snapshot?JSON.parse(snapshot):{}
  savedSalt=saved.blob&&JSON.parse(saved.blob).salt
  const preferred=protectedHere()?'local':selected?'drive':saved.mode
  account=saved.account||metadata?.id||''
  nameJournals()
  remembered=false
  anchor=saved.anchor||''
  verified=trusted=deviceRecord=null
  passFallback=openHere=false
  $('chatBackupStatus').textContent=$('backupStatus').textContent=''
  try{
    const last=JSON.parse(localStorage.getItem(proofSlot()))
    if(anchor&&last?.anchor===anchor)verified=last
  }catch{}
  writer=saved.writer||crypto.randomUUID()
  $('storage').value=preferred||(clientId?'drive':'local')
  $('welcomeRestore').open=false
  $('greeting').textContent=snapshot?'Unlock your journal':metadata&&metadata.count!==0?'Open your journal':'Set up your journal'
  $('storage').disabled=!!(snapshot||metadata)&&!canStartHere()
  $('open').disabled=false
  storageInfo()
  $('sample').disabled=false
  const removal=pendingRemoval()
  deletionUI.setPending(removal?deletionView(removal):null)
  if(removal){
    $('openHere').hidden=$('putBack').hidden=true
    $('greeting').textContent=unfinished
    $('open').hidden=$('deviceEntry').hidden=$('recover').hidden=true
    return
  }
  if(retired()){
    $('openHere').hidden=$('putBack').hidden=true
    $('greeting').textContent='Clear the old browser copy'
    $('storageHint').textContent='This journal was deleted on another device. Enter its old recovery key or passphrase to clear the remaining encrypted data here.'
    $('open').hidden=$('open').disabled=false
    $('open').firstChild.textContent='Clear old data '
    $('createHint').hidden=$('deviceEntry').hidden=$('recover').hidden=true
    loginSecret($,false)
    return
  }
  if(snapshot){
    const current=snapshot,source=slot
    const stale=()=>source!==slot||current!==snapshot||keys||busy
    deviceKey(slot,'get').then(async record=>{
      if(stale())return
      if(launch&&await reopenAfterRefresh(record,stale))return
      if(!record||stale())return
      if(record.verifier){
        deviceRecord=record
        passFallback=!!$('password').value
        driveControls()
        if(launch&&canUseDevice()&&!passFallback)privacy.prompt.request(()=>{
          if(record===deviceRecord&&!keys&&!busy&&!passFallback&&canUseDevice())unlockWithFaceID(continuation)
        })
        return
      }
      if(skipTrust||localStorage.getItem(slot+':endAway')==='yes'||localStorage.getItem(slot+':logout')||$('password').value||record.salt!==savedSalt)return
      if(selected&&metadata?.protection?.salt&&metadata.protection.salt!==record.salt)return
      task($('login'),()=>resumeTrusted(record))
    }).catch(()=>{})
  }
}
// The person refreshed an open journal before it was due to lock.
async function reopenAfterRefresh(record,stale){
  const claim=afterRefresh,lock=lockMarker()
  afterRefresh=null
  if(!claim)return false
  const device=record?.verifier?record:null
  const allowed=()=>!document.hidden&&lock===lockMarker()&&!localStorage.getItem(slot+':logout')&&
    localStorage.getItem(slot+':endAway')!=='yes'
  const access=allowed()&&await claim({slot,lock,salt:savedSalt,revision:device?.revision??null})
  if(!access||stale()||!allowed())return false
  // The browser may have filled in the Password. It is not needed.
  $('password').value=''
  deviceRecord=device
  driveControls()
  await task($('login'),()=>resumeTrusted(access,()=>{
    if(!allowed())throw Error('Enter your Password to reopen.')
  },false,true))
  return true
}
async function resumeTrusted(record,validate,deviceVerified=false,refreshed=false){
  trusted=record
  try{await openJournal(true,false,validate,{deviceVerified,refreshed})}
  finally{trusted=null;driveControls()}
}
$('usePass').onclick=()=>{
  privacy.prompt.cancel()
  passFallback=true
  driveControls()
  // The person chose the Password, so a canceled device check is no news.
  const out=$('login').querySelector('.error')
  if(out.textContent===canceled)out.textContent=''
  $('password').focus()
}
const lockMarker=()=>localStorage.getItem(slot+':lock')
$('deviceOpen').onclick=()=>unlockWithFaceID()
function updateAccess(){
  if(!keys||busy||invalidated||$('journal').hidden||!remembered||!privacy.canContinue()||
    !faceIDReady(deviceRecord,keys)||!canUseDevice()||accounts.previous()!==slot)return
  checkTab()
  return {key:keys.key,salt:keys.salt,revision:deviceRecord.revision,lock:lockMarker(),slot}
}
function unlockWithFaceID(continuation){
  privacy.prompt.cancel()
  return task($('login'),async()=>{
    const record=deviceRecord,lock=lockMarker()
    if(!canUseDevice())throw Error('Use your Password or older recovery key to reopen.')
    const allowed=()=>privacy.canContinue()&&accounts.previous()===slot&&canUseDevice()&&
      record===deviceRecord&&lock===lockMarker()&&!passFallback
    const continued=continuation&&allowed()?await continuation({slot,revision:record.revision,lock,salt:record.journalSalt}):null
    if(continuation&&(document.hidden||record!==deviceRecord||lock!==lockMarker()||!canUseDevice()||passFallback))
      throw Error('Return to your journal and verify again.')
    const unlocked=continued||await verifyDevice(slot,record)
    const latest=await deviceKey(slot,'get')
    // Recheck after decrypting local blocks, before publishing the session.
    await resumeTrusted(unlocked,()=>{
      if(document.hidden||record!==deviceRecord||latest?.revision!==record.revision||
        lock!==lockMarker()||!canUseDevice()||continued&&!allowed())throw Error('Reopen and verify again.')
    },!continued)
  })
}
function storageInfo(){
  const use=$('storage').value==='drive'
  $('storageHint').textContent=use&&driveKept()?
    'Unlock to open this journal and sync. This browser keeps an encrypted Google Drive connection until you log out.':use?
    'Connect Google Drive to open a synced journal or create one in My Drive / OpenDoers / Menumoir. Menumoir makes the folders for you. Allow file and private app data access for sync. Existing hidden journals are copied after unlock.':
    'Journal entries stay in this browser. Export a backup before switching devices.'
  if($('storage').disabled)$('storageHint').textContent+=' '+(!snapshot&&metadata?.count===0?
    'This browser already has a journal without Google Drive.':'To change where it is kept, unlock it and open Settings → Storage & sync.')
  driveControls()
}
$('storage').onchange=()=>{
  if($('storage').value==='local'&&(snapshot||metadata))useBrowserPlace()
  else storageInfo()
}
async function openJournal(resuming=false,recover=false,validate,{creationMaterial,restore=false,skipCounts,recoveryMaterial,passwordReset,resetAccount,deviceVerified=false,refreshed=false}={}){
  checkTab()
  const marker=lockMarker()
  const reopening=!!snapshot
  const pass=$('password').value
  if(creationMaterial&&reopening)throw Error('A journal already exists. Reopen it first.')
  if(!resuming&&!deviceRecord&&snapshot){
    const current=await deviceKey(slot,'get').catch(()=>null)
    if(current?.verifier)deviceRecord=current
  }
  const target=restore||protectedHere()?'local':$('storage').value
  if(protectedHere()&&snapshot&&JSON.parse(snapshot).mode==='drive'&&
    !confirm('A privacy preference conflicts with this Drive journal. Switch to its local copy without changing Drive files? Review Maximum Privacy after opening.'))
    throw Error('Drive is paused. Reopen to review the local copy.')
  let state,rekeyed=false
  if(recover&&target==='drive'&&!cloud.available())throw Error('Reconnect the original Google Drive account before resetting your Password.')
  const remoteSalt=metadata?.protection?.salt
  if(target==='drive'&&!resuming&&cloud.available()&&(recover||remoteSalt&&savedSalt!==remoteSalt)){
    try{
      const result=await cloud.unlock({account,anchor,pass,recoveryMaterial,
        check:checkTab})
      if(snapshot){
        const saved=await openLocal(snapshot,result.keys,undefined,result)
        result.events=mergeHistory(result.events,saved.events)
      }
      state=result
      anchor=result.anchor
      rekeyed=true
    }catch(error){
      // The copy here also opens with its own Password. Sync then says what differs.
      if(recover||!snapshot)throw error
      state=await openLocal(snapshot,pass).catch(()=>{throw error})
    }
  }else if(snapshot)state=await openLocal(snapshot,recoveryMaterial?await importMaterial(recoveryMaterial):trusted||pass)
  else if(target==='drive'&&!creationMaterial){
    if(metadata?.loss?.kind==='part')cloud.acceptGone(metadata.loss.ids)
    const result=await cloud.inspect(pass)
    if(result.keys){state=result;anchor=result.files[0].id}
  }
  if(!state){
    if(!creationMaterial)throw Error('No journal found. Reconnect and set a Password.')
    state={keys:await importMaterial(creationMaterial),events:[]}
  }
  if(creationMaterial&&target==='drive'){
    if(metadata?.loss?.kind==='gone')cloud.acceptGone(metadata.loss.ids,{newJournal:true})
    const remote=await cloud.sync({events:[],keys:state.keys,writer,check:checkTab,expected:[]})
    anchor=remote.anchor
    delete metadata.loss
    keepProof({...remote.verified,anchor,waiting:[]})
  }
  if(snapshot&&!anchor&&target==='drive'&&cloud.available()&&!account)
    throw Error('Choose a Google account before syncing.')
  checkTab()
  validate?.()
  if(passwordReset){
    const {next,newPass}=passwordReset
    await queueRecoveryRotation(target,resetAccount||recoveryAccount(target),recoveryMaterial,next)
    const rekey=target==='drive'?await cloud.protect({account,anchor,recoveryMaterial,nextMaterial:next,
      newPass,keys:state.keys,check:checkTab}):await importMaterial(next)
    await cache(state.events,rekey,target,anchor,{...state,history:state.history||[]})
    if(metadata&&target==='drive')metadata.protection={enabled:false,salt:rekey.salt}
  }else if(rekeyed||!snapshot||target!==JSON.parse(snapshot).mode){
    await cache(state.events,state.keys,target,anchor,rekeyed?state:undefined)
  }else {events=state.events;keys=state.keys;mode=target}
  restoreAIPrivacy()
  localStorage.removeItem(slot+':logout')
  await restoreDeviceKeys()
  activity.open()
  if(reopening||state.files?.length)activity.record(recover?'recover':'unlock')
  try{accounts.remember(slot)}catch{notify('This browser could not remember your last account.')}
  // Honor a legacy trust only for its original local key. Never persist a
  // new key unless this browser has completed passkey verification.
  // A refresh is not lasting trust.
  remembered=deviceRecord?canUseDevice():!!trusted&&!refreshed
  trusted=null
  if(rekeyed&&!deviceRecord){
    try{await deviceKey(slot,'delete')}
    catch{alert('Could not clear previous device trust. Check browser storage.')}
  }
  if(mode==='drive'){
    if(!cloud.available()){
      let grant
      try{grant=await takeGrant(localStorage,slot,keys)||await takeGrant(sessionStorage,slot,keys)}catch{}
      if(grant?.visibleDrive){
        cloud.resume(grant)
        metadata={id:account,label:grant.label,count:verified?.count,visibleCount:verified?.folder?verified.count:0}
      }
    }
    await rememberDrive()
    connected=false
    notify(cloud.available()?'Checking Google Drive…':'Local copy unlocked. Reconnect Drive in Settings → Storage & sync.',cloud.available())
  }else notify('Saved in this browser.',true)

  const merge=continueMerge&&target==='local'&&cloud.available()
  continueMerge=false
  const onlineDrive=mode==='drive'&&cloud.available()&&navigator.onLine
  if(onlineDrive&&reopening&&!recover&&!rekeyed){
    // Local authentication has succeeded. Defer catch-up reports until
    // other devices' reports arrive, without blocking navigation or saves.
    firstSync=syncRequested=true
  }else if(onlineDrive)await safeSync()
  enter()
  seenLock=marker
  followLock() // Another tab can lock the journal while this one is opening.
  if(!keys)return
  counts.start(skipCounts)
  if(merge){
    preferences('yourData')
    $('target').value='drive'
    switchInfo()
  }
  if(mode==='drive')driveControls()
  if(!creationMaterial&&!recover&&(!!pass||deviceVerified)){
    if(openRecoveryAfterUnlock){
      openRecoveryAfterUnlock=false
      preferences('privacyPanel')
      if(pass){
        startRecoverySettings()
        try{await loadQuestionEditor(await confirmPassphrase(pass,keys))}
        catch(error){recoveryUI.error(error.message)}
      }else startRecoverySettings()
    }else if((JSON.parse(snapshot||'{}').recoveryAccount||metadata?.protection?.enabled||reopening||
        state.files?.length)&&!recoveryStatus()&&!localStorage.getItem(slot+':recovery-offer'))
      void checkRecoverySetup(pass)
  }
  if(recover)await completeRecoveryRotation()
  else void completeRecoveryRotation()
}
const recoveryTag='Menumoir:password-rotation:v1'
const rotationSlot=(salt=savedSalt)=>slot+':password-rotation:'+salt
async function queueRecoveryRotation(storage,linked,current,next){
  const source=slot,active=keys,version=savedSalt
  function check(){
    checkTab()
    if(source!==slot||active!==keys||version!==savedSalt||storage==='local'&&current.salt!==version)
      throw Error('The journal changed. Open it again.')
  }
  check()
  const pending=rotationSlot(current.salt)
  if(localStorage.getItem(pending)!==null){
    // A reset has already authenticated the journal, but it stays locked until the new Password commits.
    await completeRecoveryRotation({storage,linked,current})
    check()
    if(localStorage.getItem(pending)!==null)throw Error('Connect to finish updating online Password recovery before changing your Password again.')
    const owner=recoveryStatus(storage)?.account
    if(linked&&owner&&linked!==owner)throw Error('The recovery account changed. Verify again.')
    linked||=owner
  }
  if(!linked||!recoverySupported())return
  // A verified locked reset can start without a local account record.
  const hadLocalLink=storage==='local'&&!!recoveryAccount(storage)
  const queued=await seal({storage,linked,current,next,hadLocalLink},await importMaterial(next),recoveryTag)
  check()
  localStorage.setItem(rotationSlot(next.salt),queued)
}
function checkRotation(pending,version,storage,linked,status,verified){
  const saved=parseRecoveryStatus(status)
  if(!['local','drive'].includes(storage)||pending.storage!==storage||pending.next?.salt!==version||verified&&pending.next.raw!==verified.raw||
    !pending.current?.salt||pending.current.salt===version||!pending.current.raw||
    !/^[a-f0-9]{64}$/.test(pending.linked)||linked&&linked!==pending.linked||
    saved&&saved.storage===storage&&[version,pending.current.salt].includes(saved.version)&&saved.account!==pending.linked)
    throw Error('Cannot verify Password recovery for this journal. Reopen it and try again.')
}
async function closePendingEnrollment(status,details){
  const saved=parseRecoveryStatus(status)
  if(!saved?.pending||saved.version!==details.version||saved.storage!==details.storage)return
  if(!saved.attempt||saved.account!==details.account)throw Error('Cannot verify the pending recovery setup.')
  const result=await recoveryRequest('cancel-enrollment',{...details,attempt:saved.attempt})
  if(result.cancelled!==true)throw Error('Reconnect to check the pending recovery setup.')
}
async function completeRecoveryRotation(verified){
  const active=keys,source=slot,version=savedSalt
  const queued=localStorage.getItem(rotationSlot())
  if(!queued||!navigator.onLine||!active&&!verified||verified&&verified.current.salt!==version)return
  const currentQueue=()=>active===keys&&source===slot&&version===savedSalt&&queued===localStorage.getItem(rotationSlot())
  try{
    await deletionLock(async()=>{
      if(!currentQueue()||!navigator.onLine)return
      checkTab()
      const key=verified?await importMaterial(verified.current):active
      const pending=await unseal(queued,key,recoveryTag)
      if(!currentQueue())return
      const {storage,linked,current,next}=pending
      const statusKey=source+':password-recovery:'+storage
      const status=localStorage.getItem(statusKey)
      checkRotation(pending,version,verified?.storage??storage,verified?.linked||recoveryAccount(storage),status,verified?.current)
      const details={account:linked,storage,version:current.salt,proof:await journalRecoveryProof(linked,storage,current)}
      await closePendingEnrollment(status,details)
      const prior=await recoveryRequest('owner',details)
      const proof=await journalRecoveryProof(linked,storage,next)
      if(!currentQueue())return
      checkTab()
      const result=prior.revision===null?prior:await recoveryRequest('rotate',{...details,revision:prior.revision,
        next:{salt:next.salt,proof,raw:prior.questions.length?next.raw:undefined}})
      if(!currentQueue())return
      checkTab()
      if(localStorage.getItem(statusKey)!==status)return
      const saved=parseRecoveryStatus(status)
      if(prior.revision===null&&saved?.pending&&saved.version===current.salt){
        // A first enrollment that never reached the service has nothing to rotate.
        localStorage.removeItem(statusKey)
        localStorage.removeItem(rotationSlot())
        showRecoveryStatus()
      }else recordRecovery(linked,result.questions,storage,true)
    })
  }catch{
    if(active===keys&&source===slot)showRecoveryStatus()
  }
}
async function localRotationGuard(next){
  // An interrupted enrollment may have been replaced with a different
  // account since this tab prepared the rotation. Recheck at pointer commit.
  const source=slot,key=rotationSlot(next.salt),queued=localStorage.getItem(key)
  const pending=queued===null?null:await unseal(queued,next,recoveryTag)
  return ()=>{
    const conflict=()=>Error('Password recovery changed in another tab. Try changing your Password again.')
    if(source!==slot||queued!==localStorage.getItem(key))throw conflict()
    const linked=recoveryAccount('local')
    if(!pending){
      if(linked&&recoverySupported())throw conflict()
      return
    }
    if(pending.storage!=='local'||pending.current.salt!==savedSalt||pending.next.salt!==next.salt)throw conflict()
    if((linked||pending.hadLocalLink)&&linked!==pending.linked){
      // Only discard this uncommitted rotation. Keep replacement queues and the active version intact.
      if(snapshot===localStorage.getItem(source)&&queued===localStorage.getItem(key))localStorage.removeItem(key)
      throw conflict()
    }
  }
}
function trackEnrollment(editor){
  checkRecoveryEdit(editor)
  const {storage,version,account}=editor
  // Leave the original journal a deletion path even if the response or the tab disappears.
  const key=slot+':password-recovery:'+storage
  const {attempt}=editor
  if(!attempt)throw Error('Reopen Password recovery and verify Google again before saving questions.')
  const state=recoveryStatus(storage)
  if(state?.pending&&state.attempt!==attempt)
    throw Error('Recovery settings changed. Open Password recovery again.')
  const marker=JSON.stringify({storage,version,account,pending:true,attempt})
  try{
    localStorage.setItem(key,marker)
    if(localStorage.getItem(key)!==marker)throw Error()
  }catch{throw Error('Could not save recovery settings in this browser. Check browser storage and try again.')}
  lastRecoveryStatus=null
  showRecoveryStatus()
}
function recordRecovery(linked,questions,storage=mode,rotated=false){
  const state={version:savedSalt,account:linked,storage,count:questions.length}
  lastRecoveryStatus={...state,slot}
  const key=slot+':password-recovery:'+storage,value=JSON.stringify(state)
  let saved=false
  try{
    localStorage.setItem(key,value)
    saved=localStorage.getItem(key)===value
    if(saved&&rotated)localStorage.removeItem(rotationSlot())
  }catch{}
  showRecoveryStatus()
  if(keys&&$('options').open)privacy.refreshSummary()
  return saved
}
function showRecoveryStatus(){
  const state=recoveryStatus()
  const pending=!!localStorage.getItem(rotationSlot())
  const supported=recoverySupported()
  $('enrollRecovery').disabled=!supported
  $('recoveryStatus').textContent=!supported?'Unavailable here':pending?'Reconnect to finish':
    state?.count?'On · '+state.count+(state.count===1?' question':' questions'):
    state&&!state.pending?'Off':'Check setup'
}
function offerRecovery(reason){
  if(!$('recoveryOffer').open){
    const dialog=$('recoveryOffer')
    dialog.dataset.reason=reason
    $('recoveryOfferInfo').textContent=reason==='migration'?
      'Set up a current recovery method while you can still unlock this journal. Google sign-in alone can no longer reset a Password.':
      'Your journal is ready. You can set up a way to reset your Password now or later in Settings.'
    dialog.showModal()
  }
}
$('recoveryOffer').onclose=()=>{
  if($('recoveryOffer').dataset.reason)try{localStorage.setItem(slot+':recovery-offer','seen')}catch{}
}
$('recoveryOffer').oncancel=e=>{e.preventDefault();$('recoveryOffer').close('skip')}
$('recoveryOfferSkip').onclick=()=>$('recoveryOffer').close('skip')
$('recoveryOfferSetup').onclick=()=>{
  $('recoveryOffer').close('setup')
  preferences('privacyPanel')
  if(recoverySupported())startRecoverySettings()
  else $('configureDevice').click()
}
async function freshDeviceMaterial(){
  const record=deviceRecord,source=slot,lock=lockMarker()
  if(!canUseDevice())throw Error('A protected key for this journal isn’t available on this device.')
  const value=await verifyDeviceMaterial(source,record)
  const latest=await deviceKey(source,'get')
  checkTab()
  if(document.hidden||slot!==source||lock!==lockMarker()||latest?.revision!==record.revision||
    !canUseDevice()||value?.salt!==savedSalt)throw Error('Return to this journal and verify '+deviceName+' again.')
  return value
}
function startRecoverySettings(){
  if(!keys)return
  recoveryEditor=null
  recoveryUI.verify(canUseDevice())
}
// A new browser has no record of this setting. Ask the recovery service before
// saying that nothing is set up. Without an answer, stay quiet until the next unlock.
async function checkRecoverySetup(pass){
  const active=keys,source=slot,storage=mode,linked=recoveryAccount()
  if(!linked||!recoverySupported())return offerRecovery('migration')
  if(!pass||protectedHere()||!navigator.onLine||localStorage.getItem(rotationSlot())!==null)return
  try{
    const current=await confirmPassphrase(pass,active)
    const state=await recoveryRequest('owner',{account:linked,storage,version:current.salt,
      proof:await journalRecoveryProof(linked,storage,current)})
    if(active!==keys||source!==slot||storage!==mode||savedSalt!==current.salt||recoveryStatus())return
    if(state.revision)recordRecovery(linked,state.questions)
    else if(!document.querySelector('dialog[open]'))offerRecovery('migration')
  }catch{}
}
function checkRecoveryEdit(editor){
  checkTab()
  if(localStorage.getItem(rotationSlot())!==null)
    throw Error('Reconnect to finish updating Password recovery before editing questions.')
  const grant=recoverySession(mode)
  if(!editor||editor!==recoveryEditor||!recoveryUI.open||!keys||editor.source!==slot||
    editor.storage!==mode||editor.version!==savedSalt||Date.now()>editor.until||
    editor.account!==(recoveryAccount()||grant?.account)||editor.session&&editor.session!==grant?.session)
    throw Error('The journal or Google sign-in changed. Close this screen and verify again.')
}
async function loadQuestionEditor(current){
  checkTab()
  const grant=recoverySession(mode)
  const editor=recoveryEditor={source:slot,storage:mode,version:current.salt,session:grant?.session,
    account:recoveryAccount()||grant?.account,until:Date.now()+300000}
  // Finish the previous version before treating an empty response as a new enrollment.
  if(localStorage.getItem(rotationSlot())!==null){
    await completeRecoveryRotation()
    editor.account||=recoveryAccount()
  }
  checkRecoveryEdit(editor)
  const {account:linked,storage,version}=editor
  const proof=linked?await journalRecoveryProof(linked,storage,current):undefined
  checkRecoveryEdit(editor)
  return deletionLock(async()=>{
    checkRecoveryEdit(editor)
    let state={questions:[],revision:null}
    if(linked&&recoverySupported()){
      const key=slot+':password-recovery:'+storage
      const before=localStorage.getItem(key)
      const details={account:linked,storage,version,proof}
      await closePendingEnrollment(before,details)
      checkRecoveryEdit(editor)
      state=await recoveryRequest('owner',{...details,session:storage==='local'?grant?.session:undefined})
      checkRecoveryEdit(editor)
      if(before!==localStorage.getItem(key))throw Error('Recovery settings changed. Open Password recovery again.')
      if(state.revision)recordRecovery(linked,state.questions)
      else if(state.revision===null&&recoveryStatus(storage)?.pending){
        // A confirmed absence releases an unacknowledged first attempt. Allow a fresh Google sign-in.
        localStorage.removeItem(key)
        lastRecoveryStatus=null
        editor.account=recoveryAccount()||grant?.account
        showRecoveryStatus()
      }
    }
    Object.assign(editor,{current,proof,revision:state.revision,attempt:state.attempt})
    recoveryUI.edit(state.questions,!!state.revision||!!grant)
  })
}
function finishLocalRecovery(callback){
  let linked=false
  return task($('login'),async()=>{
    if(!['edit','reset'].includes(callback.recoveryAction)||callback.source!==slot||callback.salt!==savedSalt)
      throw Error('The selected journal changed. Start Password recovery again.')
    const grant=await exchange({code:callback.code,verifier:callback.verifier,
      recoveryOnly:true,passwordRecovery:true})
    if(callback.expectedAccount&&callback.expectedAccount!==grant.recoveryAccount)
      throw Error('Use the Google account linked to this journal.')
    setGoogleRecovery(grant)
    linked=true
  }).then(()=>{
    if(!linked)return
    if(callback.recoveryAction==='edit'){
      openRecoveryAfterUnlock=true
      $('linkStatus').textContent='Google verified. Unlock the journal to set up security questions.'
    }else {
      $('storage').value='local'
      storageInfo()
      return showOnlineReset('local')
    }
  })
}
function showOnlineReset(target){
  return task($('login'),async()=>{
    const grant=recoverySession(target)
    if(!grant)throw Error('Sign in with the Google account linked to this journal.')
    const version=target==='local'?savedSalt:await cloud.recoverySalt(account,anchor)
    const details={account:grant.account,session:grant.session,storage:target,version}
    const status=await recoveryRequest('questions',details)
    checkTab()
    const synced=target==='drive'&&{label:metadata.label,copy:!!snapshot}
    if(!status.questions.length&&synced)return recoveryUI.lost(synced)
    if(!status.questions.length)
      throw Error('No security questions are available for this journal. Use an enrolled device or your Password to open it.')
    recoveryEditor={...details,revision:status.revision,target,source:slot}
    recoveryUI.answer(status,synced)
  })
}
function showPasswordReset(value,linked,target){
  resetMaterial={value,linked,target,source:slot,until:Date.now()+120000}
  recoveryUI.close()
  setupPassphrase.start({recovered:true,requireCurrent:false,info:'Verification complete. Choose the Password you’ll use to open this journal.'})
}
let checkedBackup,startingOver
const recoveryUI=recoveryPanel($,{
  choose(action){
    return task($('recoveryForm'),async()=>{
      const target=$('storage').value
      if(action==='google')return beginRecoveryLogin('reset',target)
      const value=await freshDeviceMaterial()
      if(target==='drive'&&!cloud.available()){
        const verified=await importMaterial(value)
        const grant=await takeGrant(localStorage,slot,verified)||await takeGrant(sessionStorage,slot,verified)
        if(!grant?.visibleDrive)throw Error('Connect the original Google Drive account, then try '+deviceName+' again.')
        cloud.resume(grant)
        const info=await cloud.account()
        if(info.id!==account)throw Error('Reconnect the original Google Drive account.')
        metadata=info
      }
      showPasswordReset(value,target==='drive'?account:recoveryStatus(target)?.account,target)
    })
  },
  verify(pass){
    return task($('recoveryForm'),async()=>{
      const current=pass===undefined?await freshDeviceMaterial():await confirmPassphrase(pass,keys)
      await loadQuestionEditor(current)
    })
  },
  answer(question,answer){
    return task($('recoveryForm'),async()=>{
      const attempt=recoveryEditor
      if(!attempt||slot!==attempt.source)throw Error('The selected journal changed. Start Password recovery again.')
      const {target,source,...details}=attempt
      const {capability}=await recoveryRequest('answer',{...details,question,answer})
      const {material:value}=await recoveryRequest('redeem',{...details,capability})
      checkTab()
      showPasswordReset(value,details.account,target)
    })
  },
  save(questions){
    const editor=recoveryEditor
    return task($('recoveryForm'),()=>deletionLock(async()=>{
      checkRecoveryEdit(editor)
      if(!editor.revision&&!editor.session)return beginRecoveryLogin('edit',mode)
      if(!questions.length&&!editor.revision){
        recoveryUI.close()
        return
      }
      const {source,until,current,...details}=editor
      const enrolling=editor.storage==='local'&&!editor.revision
      if(enrolling){
        if(navigator.locks)await navigator.locks.request(slot+':storage',async()=>trackEnrollment(editor))
        else trackEnrollment(editor)
        checkRecoveryEdit(editor)
      }
      let result
      try{
        result=await recoveryRequest('save',{...details,questions,raw:questions.length?current.raw:undefined})
      }catch(error){
        if(enrolling)throw Error(error.message+' Reopen Password recovery to check whether your questions were saved.')
        throw error
      }
      checkRecoveryEdit(editor)
      const saved=recordRecovery(editor.account,result.questions)
      recoveryUI.close()
      $('securityStatus').textContent=!saved?
        'Online recovery settings were updated, but this browser couldn’t save the status. Reopen Password recovery to check it.':
        result.questions.length?'Password recovery updated.':'Online Password recovery turned off.'
    }))
  },
  cancel(){recoveryEditor=checkedBackup=null},
  async download(){
    checkCopy()
    if(startOverBlock()&&!lockedOwner())throw Error('The selected journal changed. Close this screen and try again.')
    const file=await exportBackup(snapshot)
    checkCopy()
    downloadFile(file,'application/octet-stream','enc')
  },
  checkBackup(file,pass){
    return task($('recoveryForm'),async()=>{
      checkCopy()
      let events
      try{
        const text=await readBackup(file)
        if(pass===undefined)return
        events=(await planRestore([],text,pass)).next
      }
      catch(error){
        throw Error(error.message+' Your locked journal is unchanged.')
      }
      if(!recoveryUI.open)return
      recoveryUI.checked(describeBackup(events))
      checkedBackup=events
    })
  },
  deleteSynced(){
    return task($('recoveryForm'),()=>deletionLock(async()=>{
      const id=lockedOwner(),profile=slot,before=snapshot
      function check(){
        checkCopy()
        if(!id||id!==lockedOwner()||profile!==slot||before!==snapshot)
          throw Error('Google verification expired or the journal changed. Nothing was deleted. Choose Forgot password? to try again.')
      }
      check()
      await removeJournal({profile,id,check,drive:true,kind:'data',locked:true})
    }))
  },
  startOver(restore){
    if(busy)return
    const job={restore,events:restore?checkedBackup:[],before:snapshot}
    if(!job.events)return recoveryUI.error('Choose and check the backup again.')
    recoveryUI.close()
    setupPassphrase.start({create:true,restore,replace:true,info:'Use this Password to unlock your '+(restore?'restored':'new')+
      ' journal. The locked journal is erased from this browser when you continue.'})
    startingOver=job
  }
})
// Build and verify the new encrypted journal before erasing the locked one.
const startOverLock=(options,run)=>navigator.locks?navigator.locks.request('menumoir-start-over',options,run):run()
async function replaceLocked(next){
  const {restore,events:content,before}=startingOver
  function check(){
    checkCopy()
    if(before!==snapshot||startOverBlock())throw Error('The locked journal changed. Close this screen and try again.')
  }
  check()
  const fresh=await importMaterial(next)
  await startOverLock({},async()=>{
    const old=JSON.parse(before)
    try{markSweep(JSON.parse(old.blob).salt,fresh.salt)}
    catch{if(old.segmented)throw Error('Browser storage is full. Free some space and try again. Your locked journal is unchanged.')}
    try{
      const built=await saveLocal({slot,snapshot:'',storage:{getItem:()=>null,setItem(){}},events:content,keys:fresh,
        metadata:{mode:'local',anchor:'',writer:crypto.randomUUID(),account:'',generation:0}})
      if(JSON.stringify((await openLocal(built,fresh)).events)!==JSON.stringify(content))
        throw Error('Could not verify the new journal. Your locked journal is unchanged.')
      const plan=await planLocalDeletion({root,slot,locked:true})
      check()
      // Keep the privacy choices. Everything else belonged to the locked journal.
      await purgeLocalData({root,slot,plan,replacement:built,keep:[maximumSuffix.slice(1),'ai-privacy']})
    }finally{
      // Clears the old blocks, or the unused new ones. The next start retries.
      await sweepBlocks().catch(()=>{})
    }
  })
  counts.clear()
  forgetDrive()
  metadata=null
  startScreen({skipTrust:true})
  await openJournal(false,false,undefined,{recoveryMaterial:next})
  if(!restore)return offerRecovery('create')
  localStorage.setItem(slot+':recovery-offer','seen')
  preferences('backups')
  $('backupStatus').textContent='Journal restored and verified. Close Settings to see your nutrient totals, or choose Import chats for a separate chat backup.'
  $('backupStatus').focus()
}
// Erasing without the Password is limited to journals that can be saved first
// and leave nothing behind that needs their key to remove.
function startOverBlock(){
  if(keys||retired()||pendingRemoval())return 'Reopen Menumoir and try again.'
  const saved=JSON.parse(snapshot||'{}')
  if(saved.mode!=='local')return 'Your encrypted files stay in Google Drive. Check another device where this journal is still open.'
  if(recoveryAccount('local')||localStorage.getItem(rotationSlot())!==null)
    return 'Use the linked Google account to reset it.'
  return ''
}
// The account of a locked Drive journal, right after its owner signed in.
function lockedOwner(){
  return !keys&&!retired()&&!pendingRemoval()&&sameTab()&&$('storage').value==='drive'&&cloud.available()&&
    recoverySession('drive')?.account===account&&metadata?.id===account?account:''
}
$('passwordRecovery').oncancel=e=>{if(busy)e.preventDefault()}
$('protect').oncancel=e=>{if(busy)e.preventDefault()}
$('protect').addEventListener('close',()=>{if(!$('protect').open)resetMaterial=startingOver=null})
$('recover').onclick=()=>{
  if(busy)return
  privacy.prompt.cancel()
  const blocked=startOverBlock()
  recoveryUI.choices({face:canUseDevice(),google:recoverySupported(),drive:$('storage').value==='drive',
    linked:!!recoveryAccount('local')||localStorage.getItem(rotationSlot())!==null,fresh:!blocked,blocked})
}
$('enrollRecovery').onclick=startRecoverySettings
$('security').onclick=()=>{
  if(busy)return
  setupPassphrase.start({info:mode==='drive'?'The new Password will unlock this journal and its current synced files.':
    'The new Password will unlock this browser’s journal.'})
}
function setupNewPassphrase(restore=false){
  const offerCounts=!restore&&!accounts.hasSaved()&&counts.canDefault()
  setupPassphrase.start({create:true,restore,offerCounts,info:restore?
    'Set a Password for the restored journal. The backup keeps its original credential.':
    'Use this Password to unlock your journal.'})
}
const setupPassphrase=passphraseSetup($,async({create,restore,recovered,currentPass,newPass,skipCounts})=>{
  let wrongCurrent
  await task($('protection'),async()=>{
    checkTab()
    const next=await material(newPass)
    if(startingOver)return replaceLocked(next)
    if(create){
      if(restore&&!canStartRestore())throw Error('A journal is already selected. Open it to import the backup.')
      await openJournal(false,false,undefined,{creationMaterial:next,restore,skipCounts})
      setupPassphrase.cancel()
      if(restore){
        localStorage.setItem(slot+':recovery-offer','seen')
        preferences('backups',{restore:true})
      }else offerRecovery('create')
      return
    }
    if(recovered){
      const reset=resetMaterial
      if(!reset||slot!==reset.source||reset.target!==$('storage').value||Date.now()>reset.until)
        throw Error('Recovery verification expired. Start again.')
      await openJournal(false,true,undefined,{recoveryMaterial:reset.value,resetAccount:reset.linked,
        passwordReset:{next,newPass}})
    }else{
      if(!keys)throw Error('Unlock the journal before changing your Password.')
      let current
      try{current=await confirmPassphrase(currentPass,keys)}
      catch(error){
        if(!error.wrongPassword)throw error
        wrongCurrent=error.message
        return
      }
      if(mode==='drive'){
        if(!cloud.available()||!anchor)throw Error('Reconnect Google Drive first.')
        await synchronize()
      }
      if(current.salt!==keys.salt)throw Error('The journal changed. Open it with the current Password before changing it.')
      await queueRecoveryRotation(mode,recoveryAccount(),current,next)
      const changed=mode==='drive'?await cloud.protect({account,anchor,recoveryMaterial:current,
        nextMaterial:next,newPass,keys,check:checkCopy}):await importMaterial(next)
      try{await cache(events,changed,mode,anchor)}
      catch(error){
        if(mode!=='drive')throw error
        throw Error('Drive changed, but this browser could not save the new copy. Reconnect and use the new Password.')
      }
      if(metadata&&mode==='drive')metadata.protection={enabled:false,salt:next.salt}
      await rememberDrive()
      await completeRecoveryRotation()
    }
    resetMaterial=null
    setupPassphrase.cancel()
    if(!$('options').open)preferences('privacyPanel')
    $('securityStatus').textContent='Password changed. Export a fresh encrypted backup.'
    privacy.show()
    privacy.refreshSummary()
    settingsSummary()
    void showPhotoSettings()
    $('securityStatus').scrollIntoView({block:'nearest'})
  })
  return {wrongCurrent}
})
$('loginUpdate').onclick=()=>{
  $('password').value='' // It did its job, and a reload never waits for it.
  $('installLink').click()
}
$('login').onsubmit=e=>{
  e.preventDefault()
  if(busy||pendingRemoval())return
  if(retired())return task($('login'),clearRetiredBrowserCopy)
  if(!$('createHint').hidden)return setupNewPassphrase()
  return task($('login'),()=>openJournal().catch(error=>{
    // A correct Password for another journal looks wrong here.
    if(error.wrongPassword&&!$('journalOwner').hidden)
      error.message+=accounts.back(slot)?' You are opening the '+journalName(localStorage,slot)+'.':' Check above that this is the right journal.'
    throw error
  }))
}
$('startRestore').onclick=()=>{
  if(busy)return
  if(!canStartRestore()&&browserPlaceFree())useBrowserPlace()
  if(canStartRestore())setupNewPassphrase(true)
}
async function trimPhotos(){
  if(!keys||invalidated)return
  const current=keys
  try{
    await store.serial(()=>{}) // Another tab may have just saved a meal with photos.
    const cache=photos(),{items}=await cache.inspect()
    if(current!==keys||snapshot!==readCache())return
    const ids=new Set(items.filter(row=>row.kind==='meal').map(row=>row.owner))
    if(ids.size){
      for(const id of savedMeals(events))ids.delete(id)
      if(ids.size)await cache.remove('meal',ids)
    }
    chat.refreshPhotos(items)
  }catch{} // A missing cache must never prevent opening the journal.
}
setInterval(()=>{if(!document.hidden)void trimPhotos()},60000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void trimPhotos()})
function enter(){
  if(document.hidden)privacy.leave()
  else privacy.start()
  void refreshDevice()
  void trimPhotos()
  $('password').value=''
  $('welcome').hidden=true
  $('journal').hidden=false
  // The page was still scrolled to the Password field.
  scrollTo(0,0)
  provider=!aiPrivacy.manual&&apiFor(selectedAI()).ready()?selectedAI():'none'
  showConflicts()
  void refresh()
}
// Invite people to set up AI until they add a meal, connect a provider or decline.
function aiOffer(){
  return !!keys&&!aiPrivacy.manual&&provider==='none'&&localStorage.getItem(slot+':ai-offer')===null&&
    !events.some(({value})=>value?.amounts)
}
function skipAI(){
  try{localStorage.setItem(slot+':ai-offer','seen')}catch{}
}
$('sample').onclick=()=>location.assign(new URL('demo',document.baseURI))
function endSession(){
  sessionStorage.removeItem(slot+':grant')
  sessionStorage.removeItem('menumoir-oauth-v2')
  sessionStorage.removeItem('menumoir-oauth-v2:return')
  resetJournal()
  refresh.reset()
  location.replace(location.pathname)
}
$('saveAgain').onclick=()=>task($('copyLost'),saveAgain)
$('lostBackup').onclick=()=>preferences('backups')
$('logoutHome').onclick=$('logout').onclick=()=>task(keys?$('preferences'):$('login'),async()=>{
  const only=lost?lostText():hereOnly()
  if((keys||only)&&!confirm((only&&only+' ')+(keys&&refresh.unsavedGoal()?'Your unsaved goal changes will be lost. ':'')+'Log out and remove the Google Drive connection and any saved journal key from this browser? Your encrypted records and any encrypted browser API keys stay here.'+(keptAddress(localStorage,slot)?' The shortened address '+keptAddress(localStorage,slot)+' stays too, because the journal stays.':'')+' Restoring '+deviceName+' requires your original passkey. Google stays signed in.'))return
  try{revokeSchedule()}catch{}
  localStorage.setItem(slot+':logout',crypto.randomUUID())
  localStorage.removeItem(slot+':grant')
  try{await deviceKey(slot,'delete')}
  catch{
    alert('Device storage is unavailable. Automatic opening is disabled. Clear site data after backing up your journal to remove any remaining device keys.')
  }
  endSession()
})
window.addEventListener('storage',event=>{
  if(event.key===slot+':logout'&&event.newValue)endSession()
  if(!event.key||event.key===slot+maximumSuffix||event.key===slot+':ai-privacy'){
    if(keys&&!lostCopy()&&aiPrivacy&&maximum().epoch!==aiPrivacy.epoch){
      invalidated=true
      stopSync()
      forgetDrive()
      clearAIConnections()
      notify(changedNotice)
      showMaximum()
      return
    }
    if(!keys&&!busy&&event.key===slot+maximumSuffix)startScreen({skipTrust:true})
  }
  if(keys&&event.key===driveKeySignal()){
    for(const id of personalProviders){
      if(personalSources.get(id)?.kind==='drive')clearPersonal(id)
    }
    syncedRevision=undefined
    cancelReview()
    refreshKeyStatus()
    privacy.refreshSummary()
    void refresh.update()
  }
  if(keys&&event.key)for(const id of personalProviders){
    if(event.key===deviceCredentials().name(id))deviceKeysChanged(id)
  }
  if(keys&&[slot+':ai-privacy',slot+':ai-schedule'].includes(event.key)&&$('autoNotice').open)
    $('autoNotice').close('cancel')
  if(event.key===slot+':ai-privacy'&&keys){
    cancelReview()
    restoreAIPrivacy()
    privacy.refreshSummary()
    void refresh.update()
  }
  if(keys&&event.key?.startsWith(slot+reviewPrefix)&&$('options').open){
    reviewSummary()
    if(!$('reviewSettings').hidden)loadReviews()
  }
  if(event.key===slot+':lock')followLock()
  if(event.key===slot+':device-change'&&event.newValue){
    if(!keys&&!busy)startScreen()
    else void refreshDevice()
  }
})
// Keep in-progress edits in other tabs, but require fresh verification
// when this browser has just enrolled a passkey.
async function refreshDevice(){
  const current=slot
  try{
    const latest=await deviceKey(current,'get')
    if(slot!==current||!keys||deviceRecord?.revision===latest?.revision)return
    deviceRecord=latest?.verifier?latest:null
    remembered=!!latest?.key||canUseDevice()
    privacy.refreshProtection()
    privacy.refreshSummary()
    settingsSummary()
  }catch{notify('Could not check device settings. Lock and reopen this journal.')}
}
window.addEventListener('pagehide',()=>{
  setupPassphrase.leave()
  googleRecovery=resetMaterial=recoveryEditor=lastRecoveryStatus=null
  recoveryUI.close()
})
window.addEventListener('pageshow',event=>{
  if(!event.persisted)return
  if(localStorage.getItem(slot+':logout'))return endSession()
  followLock() // A page restored from history missed the storage event.
  if(snapshot!==readCache())loginChanges.changed(slot,busy&&!$('welcome').hidden)
  if(keys)void refreshDevice()
})
let seenLock=null
function lock({everywhere=true}={}){
  if(busy||store.working())throw Error('Please wait for the current action to finish.')
  if(lost&&!confirm(lostText()+' Lock anyway? Anything that is not saved elsewhere is lost.'))return false
  if(!deviceRecord){
    void deviceKey(slot,'delete').catch(()=>alert('Could not clear device trust. Export a backup before clearing site data.'))
  }
  if(everywhere)try{localStorage.setItem(slot+':lock',crypto.randomUUID())}
  catch{alert('Could not lock other open tabs. Close them to hide your journal.')}
  closeJournal()
}
function closeJournal(){
  $('options').close()
  resetJournal(true)
  startScreen({skipTrust:true})
}
// Another tab locked this journal. Cover it at once. Keep it open behind the
// lock screen only when closing it would lose work.
function followLock(){
  const marker=lockMarker()
  if(!keys||!marker||marker===seenLock)return
  seenLock=marker
  const unsaved=openWork({hidden:false,querySelectorAll:selector=>document.querySelectorAll(selector),getElementById:$})
  cancelReview()
  privacy.mask(unsaved?'You locked this journal in another tab. Open work in this tab is kept. Unlock to continue.':undefined)
  if(unsaved)return
  closeJournal()
  refresh.reset()
}
function resetJournal(keepGrant=false){
  cancelReview()
  activity.close()
  privacy.reset()
  if($('protect').open)setupPassphrase.cancel()
  recoveryUI.close()
  if($('recoveryOffer').open)$('recoveryOffer').close()
  openRecoveryAfterUnlock=false
  deviceRecord=null
  stopSync()
  chat.reset()
  clearAIConnections()
  meter.reset()
  dismissedBudget=''
  $('budgetNotice').hidden=true
  $('budgetNotice').querySelector('span').textContent=''
  usageRefresh=featureView=null
  $('usageSettings').replaceChildren()
  $('featureSettings').replaceChildren()
  if($('autoNotice').open)$('autoNotice').close('cancel')
  attempted.clear()
  autoMessage=autoOffer=''
  nextCheck=0
  clearTransfer()
  trusted=metadata=googleRecovery=resetMaterial=lastRecoveryStatus=null
  remembered=false
  forgetDrive(keepGrant)
  aiPrivacy=editingPrivacy=null
  store.release()
  $('lastUsage').textContent=$('checkResult').textContent=''
  showLost('')
  keys=null;events=[];connected=invalidated=false
  notify();mode='local';$('preferences').reset()
  $('conflicts').replaceChildren()
  $('journal').hidden=true
  $('welcome').hidden=false
  document.title='Menumoir'
  $('login').reset();$('login').querySelector('.error').textContent='';$('loginUpdate').hidden=true
}
async function synchronize(pass,{expected}={}){
  if(protectedHere())throw Error(maximumNotice)
  retries.reset()
  syncError=''
  connected=false
  if(mode==='drive')notify('Drive sync pending.',true)
  if(!navigator.onLine)throw Error('Offline. Reconnect to sync.')
  const run=async()=>{
    checkTab()
    const merged=await cloud.sync({events,keys,pass,writer,anchor,account,check:checkTab,expected})
    checkTab()
    if(historyExtends(events,merged.events)||mode!=='drive'||merged.keys!==keys||anchor!==merged.anchor)
      await cache(merged.events,merged.keys,'drive',merged.anchor)
    recordProof(merged)
  }
  if(navigator.locks)await navigator.locks.request(slot,run)
  else await run()
  connected=true
  if(mode==='drive'&&cloud.available()&&metadata&&(!metadata.membership||metadata.membership.state.unavailable)){
    await checkMembership(cloud,metadata,false)
  }
  await rememberDrive()
  showConflicts()
  notify('Drive verified.',true)
  try{await readKeys()}catch{syncedRevision=undefined;notify('Journal synced. API keys could not sync. Try Sync now.')}
  displayProof()
  chat.sync()
  privacy.refreshSummary()
}
async function safeSync(){
  try{await synchronize()}catch(error){syncFailed(error)}
}
function syncFailed(error){
  connected=false
  if(lost)return // The page already says what to do.
  if(!cloud.available())forgetDrive()
  const loss=driveLoss(error)
  if(loss){
    driveLost=loss
    // Keep this for the locked page. The next confirmed sync replaces it.
    if(anchor)keepProof({...currentProof(),anchor,lost:{kind:loss.kind,...(loss.what?{what:loss.what}:{})}})
  }
  const seconds=canSync()?retries.failed(error):undefined
  const action=seconds?' Retrying in '+(seconds<120?seconds+' seconds.':seconds/60+' minutes.'):
    retries.blocked()?' Automatic retries paused. Choose Sync now after checking the problem.':''
  syncError=loss?lossText(loss,savedMeals(events).size):'Saved locally. Drive sync failed. '+error.message+action
  notify(syncError,!!loss) // The notice with its button already says it.
  showDriveLoss()
}

function recordProof(merged){
  driveLost=null
  if(metadata)delete metadata.loss
  showDriveLoss()
  activity.record('sync')
  if(merged.verified.migrated)activity.record('backup')
  const proof={...merged.verified,anchor:merged.anchor}
  keepProof({...proof,waiting:waitingRevisions(currentProof()?.waiting,events,merged.events)})
}
function stopSync(){
  background.cancel()
  retries.reset()
  firstSync=syncRequested=false
  syncError=''
  driveLost=null
  showDriveLoss()
}
function showDriveLoss(){
  $('driveLost').hidden=!driveLost
  $('driveLostText').textContent=driveLost?lossText(driveLost,savedMeals(events).size):''
  $('driveLostHint').hidden=!['gone','part'].includes(driveLost?.kind)
  $('repairDrive').hidden=!repairLabel(driveLost)
  $('repairDrive').textContent=repairLabel(driveLost)
}
async function returnFromTrash({ids,what}){
  try{await cloud.putBack(ids)}catch(error){
    throw Error(error.retryable?error.message:'Google did not put it back. Open Trash in Google Drive and restore the '+what+' there.')
  }
}
// The only way to a new Drive copy or out of Trash. It starts with the person's press.
async function repairDrive(){
  const loss=driveLost,out=$('driveLost').querySelector('.error')
  if(!repairLabel(loss)||!canSync()||busy)return
  out.textContent=''
  if(loss.kind==='trash'){
    try{await returnFromTrash(loss)}catch(error){
      out.textContent=$('settingsStatus').textContent=error.message
      return
    }
  }else cloud.acceptGone(loss.ids)
  driveLost=null // Answered. An upload that breaks off goes on without asking again.
  showDriveLoss()
  await requestSync(true)
  driveControls()
}
$('repairDrive').onclick=$('repairHere').onclick=repairDrive
function canSync(){
  return keys&&mode==='drive'&&!protectedHere()&&!invalidated&&!retired()&&!deletionApplies(pendingRemoval(),slot,account)&&cloud.available()&&navigator.onLine
}
function requestSync(manual=false){
  syncRequested=false
  if(manual)retries.reset()
  if(retries.blocked())return
  if(!canSync()){
    firstSync=false
    refresh.sync(status())
    displayProof()
    return
  }
  if(busy){syncRequested=true;return}
  connected=false
  syncError=''
  notify('Saved locally. Syncing with Google Drive…',true)
  const pending=background.request(manual)
  privacy.refreshSummary()
  refresh.sync(status())
  displayProof()
  return pending
}

let chatsWaiting=false
// With several journals here, name the open one. Its full address comes from the
// unlocked connection and is never saved.
function openJournalName(){
  if(!keys||!accounts.back(slot))return ''
  if(mode!=='drive')return 'Journal only in this browser'
  if(account===metadata?.id&&metadata?.label)return 'Journal of '+metadata.label
  const address=keptAddress(localStorage,slot)
  return address?'Journal of '+address+', not connected':'Google Drive journal, account not connected'
}
const status=()=>({...syncStatus(),owner:openJournalName()})
function syncStatus(){
  const drive=mode==='drive'
  const folder=locationLink()
  if(invalidated)return {drive,folder,state:'blocked',message:lost?lostText():'Another tab changed the journal. Lock and reopen before editing.'}
  if(drive&&!cloud.available())return {drive,folder,state:'pending',message:'Saved locally. Reconnect Drive in Settings → Storage & sync.'}
  if(drive&&!navigator.onLine)return {drive,folder,state:'offline',message:'Saved locally. Offline. Sync resumes when connected.'}
  if(drive&&syncError)return {drive,folder,state:'failed',message:syncError}
  const state=drive?(background.running()?'syncing':connected?'synced':'pending'):'local'
  if(state==='synced'&&chatsWaiting)return {drive,folder,state:'pending',message:'Your meals are synced. Open Chat to choose which chats to keep.'}
  return {drive,folder,state,message:message||(drive?'Drive sync pending.':'This browser only.')}
}
const savedHere=new Set()
async function save(changes){
  if(!keys)throw Error('Unlock the journal first.')
  const proof=currentProof()
  // Before the save, so an interruption can never leave a meal uncounted.
  if(anchor)keepProof({...proof,anchor,waiting:waitingRevisions(proof?.waiting,changes,[])})
  await cache([...events,...changes])
  for(const {rev} of changes)savedHere.add(rev)
  connected=false
  showConflicts()
  retries.wake()
  if(mode==='drive')void requestSync()
  else notify('Saved in this browser.',true)
}
let usageRefresh,featureView,dismissedBudget=''
function spendingNotice(){
  const {alert,month,budget}=meter.state()
  const key=month+budget.version+alert
  const text=budget.conflict?'Review conflicting budgets in Settings → AI → Usage & cost.':
    alert?'Estimated personal API cost reached '+alert+'% of your monthly budget. See Settings → AI → Usage & cost.':''
  const box=$('budgetNotice')
  box.hidden=!text||dismissedBudget===key
  box.querySelector('span').textContent=text
  box.querySelector('button').onclick=()=>{dismissedBudget=key;box.hidden=true}
}
const displayedConflicts=new WeakMap()
function showConflicts(){
  spendingNotice()
  usageRefresh?.()
  if($('options').open&&aiPrivacy)settingsSummary()
  const {conflicts}=summary(events,nowDay())
  const container=$('conflicts')
  conflicts.forEach((list,index)=>{
    const previous=container.children[index]
    const shown=displayedConflicts.get(previous)
    if(shown?.length===list.length&&list.every((item,i)=>item===shown[i]))return
    const box=node('section','','meal-conflict')
    const kind=list.find(({value})=>value?.type==='setting')?.value.kind
    if(kind)box.dataset.setting=kind
    box.innerHTML=kind?settingConflict(list,targetRanges(events),savedHere):mealConflict(list,savedHere)
    box.querySelectorAll('button').forEach((button,i)=>{
      button.onclick=()=>{
        if(busy||!confirm(button.textContent+' on all your devices? The other version'+(list.length>2?'s':'')+' will no longer be used.'))return
        void store.resolveConflict(list,list[i]).then(refresh).then(()=>refresh.chosen(kind)).catch(error=>notify(error.message))
      }
    })
    displayedConflicts.set(box,list)
    if(previous)previous.replaceWith(box)
    else container.append(box)
  })
  while(container.children.length>conflicts.length)container.lastElementChild.remove()
}
for(const el of document.querySelectorAll('[data-close]'))el.onclick=()=>el.closest('dialog').close()
let storageChatCheck=0,storageChatCount=0
function switchInfo(){
  const review=++storageChatCheck
  storageChatCount=0
  $('driveChatMigration').hidden=true
  $('driveChatSync').checked=false
  const drive=$('target').value==='drive'
  driveControls()
  const keeps=driveKeeps(currentProof()),joining=drive&&mode!=='drive',found=joining&&!anchor&&cloud.available()?metadata?.count:null
  $('drivePassBox').hidden=!joining||found===0
  $('applyStorage').textContent=drive?found===0?'Copy to Google Drive':anchor?'Continue syncing':found?'Merge with Google Drive':'Sync with Google Drive':'Stop Drive sync'
  if(!drive)$('drivePass').value=''
  $('switchHint').textContent=protectedHere()?maximumNotice:drive?mode==='drive'?(cloud.available()?'Syncs when you save, while Google Drive is connected.':'Google Drive is not connected. Connect it to sync.'):
    found===0?metadata.label+' has no Menumoir journal yet. This journal will be copied there.':
    found?metadata.label+' already has a journal. Enter its Password below. You will see what it holds before anything is joined.':
    currentProof()?.lost?.kind==='other'?'Google Drive now holds another journal. Enter its Password below. You will see what it holds before anything is joined.':
    anchor?'Continue syncing this journal with Google Drive. If you changed its Password on another device, enter the new one below.':
    'Connect Google Drive first. You will see what the account holds before anything is joined.':
    mode==='drive'?('Your journal stays in this browser. '+keeps).trim():
    keeps?keeps+' New meals are only in this browser. Clearing browser data erases them.':
    'Clearing site data erases this journal.'
  if(!drive||mode==='drive'||anchor||!keys||protectedHere()||maximum().paused)return
  void chat.migrationCount().then(count=>{
    if(!count||review!==storageChatCheck||!$('options').open||$('target').value!=='drive')return
    storageChatCount=count
    $('driveChatLabel').textContent='Sync '+count+' saved '+(count===1?'chat':'chats')+' with Google Drive'
    $('driveChatMigration').hidden=false
  }).catch(()=>{}) // A failed history check is reported if the merge is attempted.
}
$('target').onchange=switchInfo
function photos(){
  const current=slot,salt=keys.salt,policy=maximum()
  return photoCache(slot,keys,undefined,Date.now,()=>{
    checkMaximum(localStorage,current,policy)
    if(slot!==current||keys?.salt!==salt||invalidated)throw Error('Journal changed. Reopen before using cached photos.')
  },policy.photosPaused)
}
let photoSettings,photoCheck=0
async function showPhotoSettings(){
  const check=++photoCheck
  const current=keys
  photoSettings=null
  $('mealCache').disabled=$('chatCache').disabled=$('clearPhotos').disabled=true
  $('photoUsage').textContent='Checking storage…'
  try{
    const state=await photos().inspect()
    if(current!==keys||check!==photoCheck)return
    photoSettings=state
    $('mealCache').checked=state.meal
    $('chatCache').checked=state.chat
    $('mealCache').disabled=$('chatCache').disabled=maximum().photosPaused
    showUsage(state)
    if(maximum().photosPaused)$('photoUsage').textContent+=' · '+state.items.length+' saved items. '+pausedNotice
  }catch{
    if(current!==keys||check!==photoCheck)return
    settings.status('photoSettings','Unavailable')
    $('photoUsage').textContent='Photo cache unavailable. Check browser storage.'
  }
}
function showUsage({items}){
  const bytes=items.reduce((sum,item)=>sum+item.size,0)
  const amount=bytes?Math.max(0.01,bytes/1e6).toFixed(2):'0'
  settings.status('photoSettings',amount+' MB')
  $('photoUsage').textContent='Storage used · '+amount+' / 70 MB'
  $('clearPhotos').disabled=!bytes
}
async function updatePhotos(control){
  if(!photoSettings||busy)return
  if(control&&!control.checked&&!confirm('Turn off this cache and clear its photos? Meals and messages will stay.')){
    control.checked=true
    return
  }
  if(!control&&!confirm('Clear cached photos for this journal on this device? Meals and messages will stay.'))return
  await task($('preferences'),async()=>{
    const cache=photos()
    const meal=control===$('mealCache')?control.checked:undefined
    const chatPhotos=control===$('chatCache')?control.checked:undefined
    const {state}=control?await cache.configure(meal,chatPhotos):await cache.clear()
    chat.refreshPhotos(state.items)
  })
  await showPhotoSettings()
  control?.focus()
}
$('mealCache').onchange=$('chatCache').onchange=e=>updatePhotos(e.target)
$('clearPhotos').onclick=()=>updatePhotos()
function clearAIConnections(){
  cancelReview()
  autoSession++
  for(const id of personalProviders)clearPersonal(id)
  driveKeys.clear()
  forgottenKeys.clear()
  unreadableKeys.clear()
  syncedRevision=undefined
  provider='none'
  resetKeyForm()
  $('useBenefit').checked=false
}
const resumeOptions={maximumResume:'paused',maximumPhotos:'photosPaused',maximumKeys:'keysPaused'}
function showMaximum(){
  counts.refresh()
  const policy=maximum()
  const {enabled,invalid}=policy
  const pending=Object.values(resumeOptions).some(name=>policy[name])
  const unavailable=invalid||invalidated||enabled&&mode!=='local'
  $('maximumPrivacy').checked=enabled&&!unavailable
  $('maximumPrivacy').disabled=invalidated
  $('maximumResumeBox').hidden=enabled||!pending||unavailable
  for(const [id,name] of Object.entries(resumeOptions)){
    $(id).checked=false
    $(id).closest('div').hidden=!policy[name]
  }
  $('maximumStatus').textContent=invalidated?changedNotice:unavailable?'Protection could not be verified. Turn it on again.':
    enabled?'On · This browser only. New chats are temporary.':
    pending?'Off · The settings below remain paused until you resume them.':
    mode==='drive'?'Off · Confirm a switch to this browser before enabling. Your Drive files will stay in place.':'Off'
}
async function changeProtection(action){
  const error=$('maximumError')
  error.textContent=''
  const previous=maximum()
  showMaximum()
  if(busy)return
  function check(){
    checkTab()
    const state=chat.reloadState()
    if(!keys||document.hidden||$('screenLock').open||!$('options').open||$('privacyPanel').hidden)
      throw Error('Return to Privacy & Security and try again.')
    if(state&&Object.values(state).some(Boolean))throw Error('Finish Chat first. Copy temporary messages, clear drafts and choose New chat before switching.')
    if(recipient)throw Error('Finish the transfer or close Settings to discard the transfer code first.')
    if(autoRunning||manualAI.running()||background.running())throw Error('Wait for AI and sync to finish before switching.')
  }
  try{
    check()
    if(action==='enable'){
      await updatePrivacy.ready()
      check()
    }
    if(action==='enable'&&mode==='drive'&&!confirm('Switch this journal to this browser only and enable Maximum Privacy? This keeps the current local copy and stops Drive sync here. Other devices, Drive files, keys and online Password recovery for the Drive copy remain in place. Export a backup before clearing browser data.'))return
    if(action==='paused'&&!confirm('Resume your previous Chat history settings? Eligible saved chats can sync when connected to Drive.'))return
    if(action==='keysPaused'&&!confirm('Allow encrypted API keys to sync again with Drive? Anyone who can open your synced journal could use them.'))return
    $('maximumStatus').textContent=action==='enable'?'Checking manual updates and local storage…':'Saving privacy choices…'
    await task($('preferences'),async()=>{
      try{
        const apply=()=>changeMaximum({storage:localStorage,slot,action,previous,check,
          manualOnly:updatePrivacy.manualOnly,
          async makeLocal(){
            if(mode==='drive')await cache(events,keys,'local')
            if(mode!=='local'||JSON.parse(readCache()).mode!=='local')throw Error('Could not verify the local journal. Check Storage & sync.')
            const prefs=reviews()
            for(const id of Object.keys(reviewGroups))prefs.restore(id)
            stopSync()
            clearAIConnections()
            connected=false
            forgetDrive()
            metadata=null
            clearTransfer()
            $('target').value='local'
            notify('Saved in this browser.',true)
          }})
        if(navigator.locks)await navigator.locks.request(slot+maximumSuffix,apply)
        else await apply()
        if(action!=='enable')clearAIConnections()
        chat.reset()
        autoStatus('')
        aiPrivacy=editingPrivacy=readAIPrivacy(localStorage,slot)
      }catch(e){
        error.textContent=e.message
        if(previous.epoch!==maximum().epoch){
          invalidated=true
          stopSync()
          forgetDrive()
          clearAIConnections()
        }else aiPrivacy=editingPrivacy=readAIPrivacy(localStorage,slot)
      }finally{
        updatePrivacy.display()
        settingsSummary()
        driveControls()
        refresh.sync(status())
        privacy.refreshSummary()
      }
    })
    void showPhotoSettings()
    if(location.hash==='#chat')void refresh()
  }catch(e){error.textContent=e.message}
  finally{
    showMaximum()
    if($('options').open&&!$('privacyPanel').hidden)$('maximumPrivacy').focus({preventScroll:true})
  }
}
$('maximumPrivacy').onchange=e=>changeProtection(e.target.checked?'enable':'disable')
for(const [id,action] of Object.entries(resumeOptions))$(id).onchange=()=>changeProtection(action)
function showDataRoutes(){
  const {drive,state}=status(),schedule=store.scheduleNow()
  const providers={}
  for(const [id,client] of Object.entries(clients)){
    const api=apiFor(id)
    providers[id]={ready:api.ready(),vip:!!api.managed&&api.ready(),key:client.ready(),source:personalSources.get(id)?.kind,
      device:deviceCredentials().record(id)!==null,devicePaused:protectedHere(),deviceUnreadable:unreadableKeys.has(id),
      synced:driveKeys.has(id),syncUnknown:driveKeys.has(id)&&!syncedRevision}
  }
  const model=chat.model()??store.featureModel('chat').model
  const recoveryCount=recoveryStatus()?.count
  const rows=dataRoutes({drive,state,synced:state==='synced',linked:cloud.available(),renewal:!!cloud.grant()?.ticket,
    member:membership()?.state,trusted:remembered,protectedKey:faceIDReady(deviceRecord,keys),
    recovery:recoveryCount===undefined?undefined:recoveryCount>0,
    providers,primary:providerFor(store.featureModel('food').model),targets:providerFor(store.featureModel('targets').model),
    chat:model&&providerFor(model),
    schedule:{...schedule,provider:providerFor(schedule.model),review:!scheduleAllowed(schedule)},...aiPrivacy})
  void renderRoutes(rows,drive,async()=>({...await photos().inspect(),paused:maximum().photosPaused}),
    async()=>({...await chat.privacy(),paused:maximum().paused}))
}
const settings=settingsNavigation({
  icon,
  enter(id){
    if(id==='privacyPanel'){
      privacy.show()
      showRecoveryStatus()
      $('maximumError').textContent=$('deletionNotice').textContent=''
      showMaximum()
      const linked=!!JSON.parse(snapshot||'{}').account
      $('deleteBrowserCopy').hidden=mode==='drive'||!linked
      $('deleteAccount').hidden=mode!=='drive'&&!linked
      void activity.refresh()
    }
    if(id==='aiSettings')loadAISettings()
    if(id==='guidanceSettings'){
      $('mealModeStatus').textContent=''
      $('mealMode').value=previousMealMode=store.mealMode()
      $('foodModel').textContent='Food logging · '+modelLabel(store.featureModel('food'))
    }
    if(id==='featureSettings')featureView=featurePanel($(id),{store:featureStore(),changed:settingsSummary})
    if(id==='usageSettings')usageRefresh=usagePanel($(id),{
      records:()=>meter.state().records,budget:()=>meter.state().budget,
      saveBudget:(next,previous)=>store.serial(async()=>{
        await save(budgetChanges(events,next,previous))
        nextCheck=0
      })
    })
    if(id==='processingSettings')loadProcessing()
    if(id==='reviewSettings')loadReviews()
    if(id==='repairSettings')loadRepair()
    if(id==='offlineSettings')install($(id))
    if(id==='yourData')loadStorage()
  },
  leave(id){
    if(id==='privacyPanel'){privacy.hide();activity.hide()}
    if(id==='aiSettings'){
      $('apiKey').value=$('aiReason').textContent=''
      keyError('')
      $('setupIntro').hidden=$('finishAISetup').hidden=true
      welcomeSetup=false
    }
    if(id==='backups')$('restoreIntro').hidden=true
    if(id==='featureSettings'){featureView=null;$(id).replaceChildren()}
    if(id==='usageSettings'){usageRefresh=null;$(id).replaceChildren()}
    if(id==='yourData'){
      $('drivePass').value=''
      $('target').value=mode
    }
  },
  canLeave(id){
    if(busy)return false
    if(id==='featureSettings'&&featureView)return featureView.canLeave()
    if(id==='usageSettings'&&usageRefresh)return usageRefresh.canLeave()
    if(id==='aiSettings'&&$('apiKey').value)return confirm('Discard the unused API key?')
    if(id==='yourData'&&$('target').value!==mode)return confirm('Discard the pending storage change?')
    return true
  }
})
privacyShortcuts(settings.go)
function openWork(doc){
  return lost?lostText():reloadReason(doc,{
    busy,writing:store.working(),syncing:background.running(),ai:autoRunning||manualAI.running(),
    transfer:!!recipient,targets:refresh.pendingTargets(),goal:refresh.unsavedGoal(),chat:chat.reloadState()
  })
}
function reloadBlocker(){return openWork(document)}
let updateService
try{updateService=navigator.serviceWorker}catch{}
const updatePrivacy=protectUpdates(localStorage,root,$('updateMode'),updateService)
const counts=usageCounts({
  restricted:updatePrivacy.required,
  active:()=>!!keys&&!invalidated&&!$('screenLock').open&&!pendingRemoval()&&!retired()
})
await updatePrivacy.verify()
protectSchedule($('featureSettings'),protectedHere)
protectSchedule(document.querySelector('main + dialog'),protectedHere)
const continuation=receiveAccess(updateService)
let afterRefresh=receiveRefresh(updateService)
keepForRefresh(updateService,()=>{
  const until=!invalidated&&!lost&&!pendingRemoval()&&privacy.refreshUntil()
  return until&&{key:keys.key,salt:keys.salt,revision:deviceRecord?.revision??null,lock:lockMarker(),slot,until}
})
const install=setupInstall(value=>settings.status('offlineSettings',value),reloadBlocker,updatePrivacy.required,updateAccess)
updatePrivacy.onManual=install.onManual
$('finishAISetup').onclick=settings.close
$('skipAI').onclick=()=>{
  skipAI()
  settings.close()
}
function reviewSummary(){
  const prefs=reviews()
  const count=Object.keys(reviewGroups).filter(id=>prefs.read(id)).length
  settings.status('reviewSettings',count?count+' skipped':'Listed reviews on')
}
function loadReviews(){
  showReviewSettings($('reviewSettings'),reviews(),protectedHere(),reviewSummary)
}
function settingsSummary(){
  reviewSummary()
  const id=selectedAI(),api=apiFor(id)
  const only=hereOnly()
  $('lockNote').textContent=(only&&only+' ')+'Locks this journal in every open tab. Unsaved work in other tabs stays there until you unlock them.'+
    (remembered&&!deviceRecord?' Locking clears device trust. You’ll need your Password or older recovery key next time.':'')+
    (mode==='drive'&&cloud.grant()?.ticket?' Google Drive stays connected for your next unlock. On a shared computer, choose Log out.':'')
  settings.status('yourData',mode==='drive'?'Google Drive':'This browser')
  settings.status('privacyPanel',faceIDReady(deviceRecord,keys)?deviceName:deviceRecord?.verifier?'Restore':deviceName+' off')
  settings.status('aiSettings',aiPrivacy.manual?'Manual only':!api.ready()?'Not connected':
    api.managed?'OpenAI VIP':id==='gemini'?'Gemini':'OpenAI')
  const guidance=store.mealMode(),schedule=store.scheduleNow()
  settings.status('guidanceSettings',guidance[0].toUpperCase()+guidance.slice(1))
  const count=schedule.periods?.length??5
  settings.status('featureSettings',protectedHere()?'On demand':scheduleAllowed(schedule)?count+(count===1?' period':' periods'):schedule.autoAI===false?'On demand':'Review')
  const {cost,records,month,budget}=meter.state()
  const current=records.filter(row=>row.day.startsWith(month))
  const vipOnly=current.length&&current.every(row=>row.vip)
  const partial=current.some(row=>!row.vip&&row.cost==null)
  settings.status('usageSettings',budget.conflict?'Review':vipOnly?'VIP only':partial&&!cost?'Incomplete':
    (cost>0&&cost<.01?'<$0.01':'$'+cost.toFixed(2))+(partial?'*':''))
  settings.status('processingSettings',canProcess()?(aiPrivacy.background?'On':'Off'):'Unavailable')
  settings.status('repairSettings',aiPrivacy.repair?'Local + AI':'Local only')
  let backup
  try{
    const time=Number(localStorage.getItem(slot+':drive-backup'))
    if(mode==='drive'&&time)backup=new Date(time)
  }catch{}
  settings.status('backups',backup?backup.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'')
  if(backup&&!$('backupStatus').textContent)$('backupStatus').textContent='Last manual Drive backup verified here · '+backup.toLocaleString()
}
function loadAISettings(){
  $('aiStatus').textContent=$('checkResult').textContent=''
  previousModel=store.modelSettings()
  editingPrivacy=aiPrivacy
  $('useBenefit').checked=!aiPrivacy.personal
  $('provider').value=aiPrivacy.manual?'none':selectedAI()
  $('aiModel').replaceChildren()
  $('aiEffort').value=previousModel.effort
  resetKeyForm()
  keyInfo()
}
function loadStorage(){
  $('target').value=mode
  switchInfo()
  const saved=JSON.parse(snapshot)
  const bytes=saved.size||saved.blob.length
  $('journalSize').textContent='Encrypted journal · '+(bytes/1048576).toFixed(2)+' MiB'+
    (saved.segmented?' · Stored in IndexedDB':'')+(bytes>=journalLimit*0.8?' · Near capacity. Export a backup now.':'')
}
function preferences(page,{setup=false,restore=false,reason=''}={}){
  settings.status('photoSettings','Checking…')
  void showPhotoSettings()
  $('securityStatus').textContent=''
  welcomeSetup=setup
  $('restoreIntro').hidden=!restore
  $('backupStatus').textContent=''
  $('portableStatus').textContent=''
  $('portable').open=false
  $('readable').open=false
  $('setupIntro').hidden=!welcomeSetup
  $('finishAISetup').hidden=true
  $('target').value=mode
  driveControls()
  settingsSummary()
  settings.open(page)
  $('aiReason').textContent=reason
}
// A background sync redraws the key settings. The result stays for the key and model it tested.
let checked={}
const checking=api=>({api,version:api?.credentialVersion?.(),model:$('aiModel').value})
$('testKey').onclick=()=>task($('preferences'),async()=>{
  const result=$('checkResult')
  result.className=''
  const api=apiFor(editingAI(),true)
  checked=checking(api)
  result.textContent='Checking the selected API…'
  try{
    const test={description:'One medium raw banana, 118 g edible portion.',images:[],model:$('aiModel').value,effort:$('aiEffort').value}
    const reply=await metered(api,test,'test')
    if(!Number.isFinite(reply.amounts.kcal))throw Error('The response did not contain calories.')
    $('aiStatus').textContent=''
    result.textContent=(api.managed?'VIP access works.':'Your key works.')+' The test estimate was '+reply.amounts.kcal+' kcal.'
    $('lastUsage').textContent=api.usage()
  }catch(error){
    // Say it beside the button. Only a canceled check leaves the key unchecked.
    result.className='error'
    result.textContent=error.message
    if(error.name!=='ReviewCanceled')$('aiStatus').textContent=''
  }finally{
    reviewSummary()
    result.scrollIntoView({block:'nearest'}) // It can stand below the visible part.
  }
})
let editKey=false
function keyError(message){
  $('apiKeyError').textContent=message
  $('apiKey').setAttribute('aria-invalid',String(!!message))
}
function resetKeyForm(){
  editKey=false
  $('apiKey').value=''
  keyError('')
  $('sessionKey').checked=true
}
function keyInfo(){
  // Forget can appear where Use key was, so a double-click must not reach it.
  refresh.contentChanged()
  modelOptions()
  const id=editingAI(),api=apiFor(id,true),name=id==='gemini'?'Gemini':'OpenAI'
  const current=checking(api)
  if(Object.keys(current).some(k=>current[k]!==checked[k]))$('checkResult').textContent=''
  $('keyHelp').hidden=!!api&&(api.managed||api.ready())
  $('memberChoice').hidden=id!=='openai'||!activePlan()&&!$('useBenefit').checked
  $('checkBox').hidden=!api?.ready()
  const personal=!!api&&!api.managed
  const device=personal&&deviceCredentials().record(id)!==null
  const source=personalSources.get(id)?.kind
  const hasDrive=personal&&driveKeys.has(id)
  const canSyncKey=mode==='drive'&&!maximum().keysPaused
  $('keyBox').hidden=!personal||api.ready()&&!editKey
  $('editKey').hidden=!personal||!api.ready()
  $('editKey').textContent=editKey?'Cancel replacement':'Replace key'
  $('forget').hidden=!api?.ready()||personal&&source!=='tab'
  $('forgetDeviceKey').hidden=!device
  $('forgetDriveKey').hidden=!hasDrive||!canSyncKey
  $('deviceKeyBox').hidden=protectedHere()
  $('syncKeyBox').hidden=!canSyncKey
  $('lastUsage').textContent=api?.usage()?'Last request · '+api.usage():''
  $('aiCost').hidden=!api
  $('model').textContent=''
  if(!api)return
  if(api===membership()?.managed){
    $('forget').hidden=true
    $('model').textContent='VIP active · OpenAI requests go through Menumoir and use the owner’s quota. Personal keys stay separate.'
    return
  }
  if(api===unavailableVIP){
    $('model').textContent='VIP unavailable. Clear “Use VIP OpenAI quota” to choose a personal key.'
    return
  }
  $('apiKeyLabel').textContent=name+' API key'
  $('apiKey').placeholder=id==='gemini'?'Gemini API key':'sk-…'
  $('forget').textContent='Forget tab key'
  const details=[]
  if(source==='tab')details.push('Using a key in this tab only.')
  if(device)details.push(source==='device'?'Using the encrypted key saved in this browser.':
    protectedHere()?'The encrypted key saved in this browser is paused.':
    unreadableKeys.has(id)?'The encrypted key saved in this browser could not be opened.':
    'An encrypted key is saved in this browser for your next unlock.')
  if(hasDrive)details.push(!syncedRevision?'Drive copy unverified.':
    source==='drive'?'Using the encrypted key synced via Google Drive.':'A separate encrypted key is saved in Google Drive.')
  $('model').textContent=details.join(' ')
}
$('editKey').onclick=()=>{
  if(editKey)resetKeyForm()
  else editKey=true
  keyInfo()
  if(!editKey)return
  // Keep the new key where the current one is saved, unless the person changes it.
  const kind=personalSources.get(editingAI())?.kind
  if(kind==='device'&&!$('deviceKeyBox').hidden)$('deviceKey').checked=true
  else if(kind==='drive'&&!$('syncKeyBox').hidden)$('syncKey').checked=true
  $('apiKey').focus()
}
async function saveModel(){
  const model=$('aiModel').value,effort=$('aiEffort').value
  if(model&&apiFor(editingAI(),true)?.ready()&&(model!==previousModel.model||effort!==previousModel.effort)){
    if(providerFor(model)!==providerFor(previousModel.model))revokeSchedule()
    await store.setModel({model,effort,previous:previousModel})
    previousModel=store.modelSettings()
  }
}
async function changeDriveKey(id,value){
  if(maximum().keysPaused)throw Error(pausedNotice)
  if(mode!=='drive'||!cloud.available()||!anchor)throw Error('Connect and sync Drive before changing a synced key.')
  const run=async()=>{
    checkTab()
    const result=await driveCredentialSnapshot({provider:id,key:value})
    const marker=crypto.randomUUID()
    localStorage.setItem(driveKeySignal(),marker)
    restoreKeys({...result,marker})
    if(value)setPersonal(id,value,{kind:'drive',record:marker})
  }
  if(navigator.locks)await navigator.locks.request(slot+':drive-credentials',run)
  else await run()
}
function changeKey(action){
  const id=editingAI(),api=clients[id],storage=deviceCredentials()
  if(!api||apiFor(id,true)?.managed||busy)return
  const record=storage.record(id)
  if(action==='device'&&!confirm('Remove this encrypted key from this browser? Any separate Drive copy stays in Drive.'))return
  if(action==='drive'&&!confirm('Remove this encrypted key from Drive? Other devices forget it on their next sync. Revoke it with the provider to invalidate all copies.'))return
  const value=action==='connect'?$('apiKey').value.trim():''
  if(action==='connect'){
    // Say what is wrong beside the field, where the key can be corrected.
    try{
      (id==='gemini'?validateGeminiKey:validateKey)(value)
      keyError('')
    }catch(error){
      keyError(error.message)
      $('apiKey').focus()
      return
    }
  }
  const destination=$('deviceKey').checked?'device':$('syncKey').checked?'drive':'tab'
  const current=keys
  task($('preferences'),async()=>{
    checkTab()
    checkAIPrivacy(localStorage,slot,editingPrivacy)
    $('aiStatus').textContent=''
    revokeSchedule()
    if(action==='connect'){
      if(destination==='device'){
        const save=()=>storage.write(id,current,value,record,()=>{
          checkTab()
          checkAIPrivacy(localStorage,slot,editingPrivacy)
          if(keys!==current||protectedHere())throw Error('Journal privacy changed. Review your settings.')
        })
        const encrypted=await (navigator.locks?navigator.locks.request(slot+':storage',save):save())
        const revision=await fingerprint(encrypted)
        checkTab()
        if(!storage.current(id,encrypted))throw Error('The key saved in this browser changed. Review it before continuing.')
        setPersonal(id,value,{kind:'device',record:encrypted,revision})
        unreadableKeys.delete(id)
      }else if(destination==='drive')await changeDriveKey(id,value)
      else setPersonal(id,value,{kind:'tab'})
      forgottenKeys.delete(id)
      modelOptions()
      await saveModel()
      // Use key takes effect even if the user closes Settings.
      aiPrivacy=editingPrivacy=saveAIPrivacy(localStorage,slot,editingPrivacy,{
        ...editingPrivacy,manual:false,personal:id==='openai'?true:editingPrivacy.personal
      })
    }else if(action==='drive')await changeDriveKey(id,'')
    else{
      if(action==='device'){
        const forget=()=>{checkTab();storage.forget(id,record)}
        if(navigator.locks)await navigator.locks.request(slot+':storage',forget)
        else forget()
        unreadableKeys.delete(id)
      }
      if(personalSources.get(id)?.kind===action){
        clearPersonal(id)
        forgottenKeys.add(id)
        // A key saved earlier works again at once, as it would after the next unlock.
        if(action==='tab')await useSavedKey(id)
      }
    }
    resetKeyForm()
    refreshKeyStatus()
    $('setupIntro').hidden=api.ready()||!welcomeSetup
    $('finishAISetup').hidden=!api.ready()||!welcomeSetup
    $('aiStatus').textContent=action==='connect'?'Key added, not checked yet. Tap Test API below to check it.':
      action==='tab'&&api.ready()?'Key removed. Your saved key is in use again.':'Key removed.'
    privacy.refreshSummary()
  }).then(()=>{
    if($('aiSettings').hidden||!$('options').open)return
    if(action==='connect'&&!$('finishAISetup').hidden)$('finishAISetup').focus()
    else if(action==='connect'){if(!$('checkBox').hidden)$('testKey').focus()}
    else $($('keyBox').hidden?'editKey':'apiKey').focus()
  })
}
$('connectKey').onclick=()=>changeKey('connect')
$('apiKey').oninput=()=>keyError('')
$('apiKey').onkeydown=event=>{
  if(event.key!=='Enter'||event.isComposing)return
  event.preventDefault()
  if(event.repeat)return
  changeKey('connect')
}
$('forget').onclick=()=>changeKey('tab')
$('forgetDeviceKey').onclick=()=>changeKey('device')
$('forgetDriveKey').onclick=()=>changeKey('drive')
// Ordinary choices save in their own section. Only Use key, or Return in its field, may submit a credential.
function saveAIChoice(){
  const id=editingAI(),ready=apiFor(id,true)?.ready()
  const control=document.activeElement
  $('aiStatus').textContent=''
  task($('preferences'),async()=>{
    try{
      checkAIPrivacy(localStorage,slot,editingPrivacy)
      if(ready)await saveModel()
      aiPrivacy=editingPrivacy=saveAIPrivacy(localStorage,slot,editingPrivacy,{
        ...editingPrivacy,
        personal:!$('useBenefit').checked,
        manual:id==='none'||(!ready&&editingPrivacy.manual)
      })
      provider=ready?id:'none'
      settingsSummary()
      $('aiStatus').textContent=id==='none'||ready?'Saved':'Connect a key to switch providers.'
    }catch(error){
      loadAISettings()
      throw error
    }
  }).then(()=>control?.focus())
}
$('aiModel').onchange=$('aiEffort').onchange=saveAIChoice
$('foodChoice').onclick=()=>settings.go('featureSettings')
function loadRepair(){
  editingPrivacy=aiPrivacy
  $('repairAI').checked=aiPrivacy.repair
  $('repairAI').disabled=protectedHere()
  $('repairStatus').textContent=protectedHere()?maximumNotice:''
}
$('repairAI').onchange=event=>{
  try{
    aiPrivacy=editingPrivacy=saveAIPrivacy(localStorage,slot,editingPrivacy,{...editingPrivacy,repair:event.target.checked})
    settingsSummary()
    $('repairStatus').textContent=aiPrivacy.repair?'Saved. AI repair is on.':'Saved. Local repair only.'
  }catch(error){
    loadRepair()
    $('repairStatus').textContent=error.message
  }
}
function canProcess(){
  return !protectedHere()&&!aiPrivacy.manual&&apiFor('openai')===ai&&ai.ready()
}
function loadProcessing(){
  editingPrivacy=aiPrivacy
  $('backgroundAI').disabled=!canProcess()
  $('backgroundAI').checked=canProcess()&&aiPrivacy.background
  $('processingStatus').textContent=protectedHere()?maximumNotice:canProcess()?'':'Connect a personal OpenAI key to enable this option.'
}
$('backgroundAI').onchange=()=>{
  const box=$('backgroundAI')
  try{
    if(!canProcess())throw Error('Check the connected provider.')
    aiPrivacy=editingPrivacy=saveAIPrivacy(localStorage,slot,editingPrivacy,{...editingPrivacy,background:box.checked})
    settingsSummary()
    $('processingStatus').textContent='Saved.'
  }catch(error){
    loadProcessing()
    $('processingStatus').textContent=error.message
  }
}
$('mealMode').onchange=event=>{
  const control=event.currentTarget,mode=control.value
  const status=$('mealModeStatus')
  status.textContent='Saving…'
  task($('preferences'),async()=>{
    try{
      await store.setMealMode({mode,previous:previousMealMode})
      status.textContent='Meal guidance saved.'
    }catch(error){
      status.textContent=error.message
    }finally{
      control.value=previousMealMode=store.mealMode()
      settingsSummary()
    }
  }).then(()=>control.focus())
}
$('preferences').onsubmit=e=>e.preventDefault()
async function prepareDriveMerge(pass,linked){
  // A linked journal continues. Only an unlinked one can meet another journal.
  const label=metadata.label,locked=()=>
    Error(label+' already has a journal with its own Password. Enter that Password to see what it holds. Nothing was joined.')
  const salt=metadata.protection?.salt
  if(!anchor&&!pass&&salt&&salt!==keys.salt)throw locked()
  const here=savedMeals(events).size
  const decline=()=>{throw Object.assign(Error('Nothing was joined. Your journal stays in this browser. To use another account, connect Google Drive again.'),{declined:true})}
  const look=()=>cloud.inspect(pass||keys,anchor,linked)
  const remote=await look().catch(async error=>{
    const loss=driveLoss(error)
    if(!pass&&(loss?.kind==='other'||!anchor&&error.locked))throw locked()
    if(!loss?.ids)throw error
    if(!confirm(lossText(loss,here)))decline()
    if(loss.kind==='trash')await returnFromTrash(loss)
    else cloud.acceptGone(loss.ids,{newJournal:!anchor&&loss.kind==='gone'})
    return look()
  })
  // The linked file can make way for a journal with another Password.
  const joins=!anchor||pass&&remote.anchor!==anchor
  if(joins&&remote.files.length&&!confirm(joinQuestion({label,there:savedMeals(remote.events).size,here,theirPassword:!!pass})))decline()
  return {expected:remote.events}
}
$('applyStorage').onclick=()=>task($('preferences'),async()=>{
  const next=$('target').value
  if(next===mode)return
  if(next==='drive'){
    if(protectedHere())throw Error(maximumNotice)
    if(!metadata||!cloud.available())throw Error('Connect Google Drive first.')
    const old=account
    account=metadata.id
    const pass=$('drivePass').value
    const count=$('driveChatSync').checked?storageChatCount:0
    try{
      const reviewed=await prepareDriveMerge(pass,anchor?old:'')
      const merge=()=>synchronize(pass,reviewed)
      if(anchor)await merge()
      else await chat.migrateToDrive(count,merge)
    }catch(error){
      if(mode==='local'){
        account=old
        if(error.declined){forgetDrive();metadata=null;$('drivePass').value=''}
        switchInfo()
      }
      else loadStorage()
      throw error
    }
  }else{
    await cache(events,keys,'local')
    connected=false
    notify('Drive sync paused. Changes stay in this browser.',true)
    stopSync()
    forgetDrive();metadata=null
    for(const id of personalProviders){
      if(personalSources.get(id)?.kind==='drive')clearPersonal(id)
    }
    driveKeys.clear()
    syncedRevision=undefined
  }
  $('drivePass').value=$('backupStatus').textContent=''
  loadStorage()
  void showPhotoSettings()
  refresh.sync(status())
})
$('options').onclose=()=>{
  if($('options').open)return
  clearTransfer()
  $('drivePass').value=$('apiKey').value=''
  if(keys)refresh()
}
function downloadFile(data,type,extension){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([data],{type}))
  link.download='Menumoir-'+nowDay()+'.'+extension
  link.click()
  if(extension==='transfer.enc')activity.record('portableExport')
  else activity.record(extension)
  setTimeout(()=>URL.revokeObjectURL(link.href),20000)
}
function transferAction(container,label,action){
  const button=node('button',label,'outline wide')
  button.type='button'
  button.onclick=action
  $(container).append(button)
}
transferAction('portableSource','Export transfer file',()=>task($('preferences'),async()=>{
  if(!keys)throw Error('Unlock your journal first.')
  checkTab()
  const status=$('portableStatus')
  status.textContent='Preparing encrypted transfer…'
  try{
    const file=await exportPortable(events,keys,chat)
    checkTab()
    downloadFile(file,'application/octet-stream','transfer.enc')
    status.textContent='Check Downloads for your .transfer.enc file before switching.'
  }catch(error){status.textContent=error.message}
}))
if(clientId)transferAction('portableSwitch','Switch Google account',()=>$('switchAccount').click())
else $('portableSwitch').textContent='Google Drive is unavailable on this site. You can transfer between browsers.'
transferAction('portableTarget','Import transfer file',()=>reviewImport('portableFile'))
$('download').onclick=()=>task($('preferences'),async()=>{
  if(!keys)throw Error('Unlock the journal first.')
  const blob=await exportBackup(snapshot,events,keys)
  downloadFile(blob,'application/octet-stream','enc')
})
$('downloadChats').onclick=()=>task($('preferences'),async()=>{
  $('chatBackupStatus').textContent=''
  if(!keys)throw Error('Unlock the journal first.')
  downloadFile(await chat.backup(),'application/octet-stream','chats.enc')
  $('chatBackupStatus').textContent='Check your downloads for the .chats.enc file.'
})
function exportReadable(format){
  if(!confirm('Download unencrypted '+format.toUpperCase()+'? Anyone with this file can read your data.'))return
  try{
    checkTab()
    downloadFile(readableJournal(events,format),format==='csv'?'text/csv;charset=utf-8':'application/json',format)
  }catch(error){
    $('preferences').querySelector('.error').textContent=error.message
  }
}
$('exportCsv').onclick=()=>exportReadable('csv')
$('exportJson').onclick=()=>exportReadable('json')
$('driveBackup').onclick=()=>task($('preferences'),async()=>{
  $('backupStatus').textContent='Syncing and verifying backup…'
  try{
    await synchronize()
    const file=await cloud.backup(events,keys,anchor,checkTab)
    activity.record('backup')
    const verifiedAt=new Date()
    $('backupStatus').textContent='Verified '+verifiedAt.toLocaleString()+' · Backups / '+file
    try{localStorage.setItem(slot+':drive-backup',String(verifiedAt.getTime()));settingsSummary()}catch{}
  }catch(error){
    $('backupStatus').textContent=''
    throw Error('Backup could not be verified. '+error.message)
  }
}).finally(driveControls)
$('import').onclick=()=>$('backup').click()
$('importChats').onclick=()=>reviewImport('chatBackup')
function reviewImport(id){
  if(!maximum().paused)return $(id).click()
  settings.go('privacyPanel')
  $('maximumError').textContent='To import saved chats, turn off Maximum Privacy and resume Chat history here. Then try the import again.'
  $(maximum().enabled?'maximumPrivacy':'maximumResume').focus()
}
let restorePlan,restoreText,restoringChats,transferring
$('backup').onchange=$('chatBackup').onchange=$('portableFile').onchange=async({target})=>{
  const file=target.files[0]
  if(!file)return
  const [kind,status]={portableFile:['transfer',$('portableStatus')],chatBackup:['chats',$('chatBackupStatus')],backup:['journal',$('backupStatus')]}[target.id]
  status.textContent=''
  try{restoreText=await readBackup(file,kind)}
  catch(error){
    target.value=''
    status.textContent='Could not import “'+file.name+'”. '+error.message
    return
  }
  if(!keys||!$('options').open||target.files[0]!==file)return
  restorePlan=undefined
  transferring=kind==='transfer'
  restoringChats=kind==='chats'
  $('restoreFile').textContent='File: '+file.name
  $('restoreTitle').textContent=restoringChats?'Import encrypted chats':'Import encrypted backup'
  if(transferring)$('restoreTitle').textContent='Review account transfer'
  $('restoreFields').hidden=false
  $('restorePass').required=true
  $('restoreSubmit').textContent=transferring?'Review transfer':'Review backup'
  $('restorePreview').textContent=$('restoreForm').querySelector('.error').textContent=''
  $('restore').showModal()
}
$('restore').oncancel=e=>{if(busy)e.preventDefault()}
$('restore').onclose=()=>{
  // A late close event must not clear a file chosen since.
  if($('restore').open)return
  restorePlan=restoreText=undefined
  $('portableFile').value=$('chatBackup').value=$('backup').value=$('restorePass').value=$('restorePreview').textContent=''
}
$('restoreForm').onsubmit=async e=>{
  e.preventDefault()
  if(busy)return
  await task($('restoreForm'),async()=>{
    checkTab()
    if(!restorePlan){
      const data=restoreText,pass=$('restorePass').value
      $('restorePass').value=''
      if(transferring){
        if(!keys)throw Error('Unlock the destination first.')
        const plan=await planPortable(events,keys,chat,data,pass)
        checkTab()
        restorePlan={...plan,before:snapshot,slot,keys}
        const destination=mode==='drive'?'Google Drive · '+(metadata?.label||'saved account')+' (changes will sync)':'This browser only'
        $('restorePass').required=false
        $('restoreFields').hidden=true
        $('restorePreview').textContent='Destination · '+destination+'\n'+plan.message
        $('restoreSubmit').textContent=plan.changed?'Merge transfer':'Verify copies'
        return
      }
      const plan=restoringChats?await chat.review(data,pass):await planRestore(events,data,pass)
      checkTab()
      if(!plan.commit){
        const status=$(restoringChats?'chatBackupStatus':'backupStatus')
        status.textContent=plan.message
        $('restore').close()
        if(!restoringChats){
          $('restoreIntro').hidden=true
          status.focus()
        }
        return
      }
      restorePlan={...plan,before:snapshot}
      $('restorePass').required=false
      $('restoreFields').hidden=true
      $('restorePreview').textContent=plan.message
      $('restoreSubmit').textContent=restoringChats?'Merge chats':'Add to journal'
      return
    }
    if(restorePlan.before!==snapshot)throw Error('Journal changed. Cancel and review the backup again.')
    const save=async next=>{
      await cache(next)
      connected=false
    }
    const read=async()=>(await openLocal(readCache(),keys)).events
    if(transferring){
      const plan=restorePlan
      const check=()=>{
        checkTab()
        if(slot!==plan.slot||keys!==plan.keys||autoRunning||manualAI.running())
          throw Error('Destination changed or AI is busy. Cancel and review the file again.')
      }
      try{
        await plan.commit({check,revoke:revokeSchedule,save,read})
      }finally{
        if(plan.before!==snapshot)showConflicts()
      }
      activity.record('portableImport')
      $('portableStatus').textContent='Journal and chats verified in this browser. '+
        (plan.changed?'Review conflicts and AI settings. ':'')+(mode==='drive'?'Check Drive sync before switching back.':'')
      $('restore').close()
      if(mode==='drive')void requestSync()
      return
    }
    if(restoringChats){
      await restorePlan.commit()
      $('chatBackupStatus').textContent='Chats merged. Check Chat history and review Context before sending.'
      $('restore').close()
      return
    }
    await restorePlan.commit({check:checkTab,save,read})
    showConflicts()
    $('restoreIntro').hidden=true
    $('backupStatus').textContent=restorePlan.done
    $('restore').close()
    $('backupStatus').focus()
    if(mode==='drive')void requestSync()
  })
  if($('restore').open){
    if(restorePlan)$('restoreForm').querySelector('[data-close]').focus()
    else $('restorePass').focus()
  }
}

let recipient,proposal,archiveTransfer=false
function clearTransfer(){
  proposal=recipient=null
  $('transfer').open=false
  $('receipt').textContent=$('recipient').textContent=$('transferFile').value=''
  $('transferBox').hidden=$('replaceMeals').hidden=true
}
async function destination(){
  checkTab()
  if(mode!=='drive'||!anchor||!account||!cloud.available())throw Error('Connect to the destination Drive journal first.')
  const info=await cloud.account()
  if(info.id!==account||!info.files.some(f=>f.id===anchor)||!info.label.includes('@'))throw Error('Reconnect the original Drive account.')
  return info.label
}
$('receive').onclick=()=>startTransfer(false)
$('receiveReports').onclick=()=>startTransfer(true)
function startTransfer(archive){
  return task($('preferences'),async()=>{
  clearTransfer()
  $('transfer').open=true
  await destination()
  archiveTransfer=archive
  recipient=await receiver(archive)
  $('recipient').textContent=recipient.code
  $('chooseTransfer').textContent=archive?'Choose encrypted Yummary':'Choose encrypted transfer'
  $('replaceMeals').textContent=archive?'Confirm Yummary import':'Confirm meal replacement'
  $('transferBox').hidden=false
  })
}
$('chooseTransfer').onclick=()=>$('transferFile').click()
$('transferFile').onchange=()=>task($('preferences'),async()=>{
  proposal=null
  $('replaceMeals').hidden=true
  $('receipt').textContent=''
  const file=$('transferFile').files[0]
  $('transferFile').value=''
  if(!file||!recipient)return
  if(file.size>journalLimit)throw Error('File too large.')
  const label=await destination()
  const incoming=await recipient.read(await file.text(),label)
  await synchronize()
  if(archiveTransfer){
    const plan=await planArchive(events,incoming)
    if(!plan.added){
      const remote=await planArchive(await cloud.reread(keys,anchor),incoming)
      if(remote.added)throw Error('Sync and retry the archive check.')
      $('receipt').textContent='Already verified on Drive · '+remote.count+' reports · '+remote.summary+' · SHA-256 '+remote.hash
      return
    }
    if((await seal(plan.next,keys)).length>journalLimit)throw Error('Journal capacity exceeded.')
    proposal={...plan,label,before:snapshot,packet:incoming}
    $('receipt').textContent=label+' · Add '+plan.added+' of '+plan.count+' reports · '+plan.summary+'. Existing versions stay available. Compare SHA-256 '+plan.hash
    $('replaceMeals').hidden=false
    return
  }
  const old=activeMeals(events)
  const hash=await digest(incoming)
  const days=incoming.map(e=>e.value.local.slice(0,10)).sort()
  if(hash===await digest(old)){
    $('receipt').textContent='Already synced · '+old.length+' meals · SHA-256 '+hash
    return
  }
  const next=replacement(events,incoming)
  if((await seal(next,keys)).length>journalLimit)throw Error('Journal capacity exceeded.')
  proposal={next,label,hash,before:snapshot,count:incoming.length}
  $('receipt').textContent=label+' · Replace '+old.length+' meals with '+incoming.length+' from '+days[0]+' through '+days.at(-1)+'. Compare the sender’s SHA-256 before confirming. '+hash
  $('replaceMeals').hidden=false
})
$('replaceMeals').onclick=()=>task($('preferences'),async()=>{
  const plan=proposal
  if(!plan||plan.before!==snapshot||plan.label!==await destination())throw Error('Review the transfer again.')
  proposal=null
  $('replaceMeals').hidden=true
  $('receipt').textContent='Verifying encrypted backup…'
  const backup=await cloud.backupBeforeTransfer(events,keys,anchor,checkTab,!!plan.packet)
  activity.record('backup')
  $('receipt').textContent='Backup verified. Checking the transfer on Drive…'
  // Write a single new replica. Older offline copies still merge safely.
  const result=await cloud.sync({events:plan.next,expected:events,keys,anchor,writer:crypto.randomUUID(),check:checkTab})
  if(result.events.length!==plan.next.length)throw Error('Drive changed during transfer. Review the synced journal.')
  const remote=await cloud.reread(keys,anchor)
  checkTab()
  if(plan.packet){
    const result=await planArchive(remote,plan.packet)
    if(result.added||result.hash!==plan.hash||remote.length!==plan.next.length||mergeHistory(plan.next,remote).length!==remote.length)
      throw Error('Yummary verification failed. Sync and review before retrying.')
  }else if(await digest(activeMeals(remote))!==plan.hash)throw Error('Drive verification failed. Sync and review before continuing.')
  await cache(remote)
  recordProof(result)
  displayProof()
  recipient=null
  $('recipient').textContent=''
  const contents=plan.packet?' reports · '+plan.summary:' meals'
  $('receipt').textContent='Verified on Drive · '+plan.count+contents+' · SHA-256 '+plan.hash+' · Backup verified · '+backup
})
let autoSession=0,autoRunning=false,autoMessage='',autoOffer='',nextCheck=0
const attempted=new Map()
function autoStatus(message,offer=''){
  autoMessage=message
  autoOffer=offer
  const card=$('autoOffer')
  if(card){
    card.hidden=!offer
    card.querySelector('p').textContent=offer
    card.querySelector('button').onclick=()=>void reviewAuto()
  }
  const label=$('autoStatus')
  if(label){label.hidden=!message;label.textContent=message}
}
function scheduleRoutes(){
  const routes={}
  if(protectedHere())return routes
  for(const model of Object.keys(connectedModels())){
    const id=providerFor(model),api=apiFor(id),repair=aiPrivacy.repair
    const {provider,background}=delivery(model,api)
    const source=personalSources.get(id)
    const connection=api.managed?'vip':source?.kind==='drive'?syncedRevision:tabId+':'+api.credentialVersion()
    if(!connection)continue
    const route={provider,background,repair,connection,drive:mode==='drive',notice:scheduleDisclosure(model,api,repair),summary:scheduleSummary(model,api,repair)}
    if(!api.managed&&source?.kind==='device'){
      if(!deviceCredentials().current(id,source.record))continue
      route.deviceRevision=source.revision
      route.remembered=scheduleConsent(localStorage,slot).remembered(store.scheduleRevision(),route)
    }
    routes[model]=route
  }
  return routes
}
function scheduleAllowed(schedule){
  return !protectedHere()&&autoApproved(schedule)&&scheduleConsent(localStorage,slot).allows(store.scheduleRevision(),scheduleRoutes()[schedule.model])
}
function readyForAI(schedule){
  return !aiPrivacy?.manual&&navigator.onLine&&apiFor(providerFor(schedule.model)).ready()
}
async function reserve(report,schedule,retry){
  checkAIPrivacy(localStorage,slot,aiPrivacy)
  if(mode==='drive'&&(!metadata?.membership||metadata.membership.state.unavailable))throw Error('Reconnect Google Drive to verify your AI settings.')
  if(!readyForAI(schedule))throw Error('Connect your scheduled AI provider in Settings → AI.')
  if(!retry&&!scheduleAllowed(schedule))throw Error('Review the automatic schedule again.')
  const drive=mode==='drive'
  if(drive&&(!connected||!cloud.available()))throw Error('Sync your journal before generating an AI report.')
  const granted=await reserveReport(report,{drive,account,member:membership(),slot,storage:localStorage,locks:navigator.locks,check:checkTab},retry)
  checkTab()
  return granted
}
const meter=usageMeter({history:()=>events,save,serial:fn=>store.serial(fn),session:()=>autoSession,day:nowDay,warn:notify})
const store=journal({history:()=>events,save,adopt:adoptSaved,scheduleRoutes,record:counts.record,
  scheduleSaved(revision,route,remember){
    if(route)checkAIPrivacy(localStorage,slot,aiPrivacy)
    scheduleConsent(localStorage,slot).save(revision,route,remember)
  },
  checkBudget:({model,automatic})=>meter.check({automatic,vip:!!apiFor(providerFor(model)).managed}),
  sync:()=>requestSync(true),status,model:()=>defaultModel,connectedModels,analyze,reserve,deferReports:()=>firstSync})
const background=journalSync({
  history:()=>events,serial:store.serial,
  async exchange(snapshotEvents,guard,interactive){
    const check=()=>{guard();checkTab()}
    const run=async()=>{
      check()
      return cloud.sync({events:snapshotEvents,keys,writer,anchor,account,check,interactive})
    }
    // Fetch the independent key file alongside the journal. Apply it only
    // after the account, session and merged journal have passed their checks.
    check()
    const credentials=!maximum().keysPaused?
      driveCredentialSnapshot().then(credentials=>({credentials}),()=>({keyError:true})):null
    // Never wait for the local edit queue while holding the Drive lock.
    const merged=await (navigator.locks?navigator.locks.request(slot,run):run())
    check()
    if(metadata&&(!metadata.membership||metadata.membership.state.unavailable)){
      await checkMembership(cloud,metadata,firstSync&&viaInvite,guard)
      check()
    }
    if(credentials)Object.assign(merged,await credentials)
    check()
    if(!cloud.available())throw Error('Reconnect Google Drive.')
    return merged
  },
  async commit(next,merged,pending){
    checkTab()
    if(historyExtends(events,next)||anchor!==merged.anchor)await cache(next,keys,'drive',merged.anchor)
    recordProof(merged)
    await rememberDrive()
    checkTab()
    if(merged.keyError)syncedRevision=undefined
    if(merged.credentials)restoreKeys(merged.credentials)
    showConflicts()
    firstSync=false
    retries.reset()
    connected=!pending
    if(pending)notify('Saved locally. Syncing newer changes…',true)
    else if(merged.keyError)notify('Journal synced. API keys could not sync. Try Sync now.')
    else notify('Drive verified.',true)
    if(pending)void refresh.update()
  },
  failed:syncFailed,
  updated(){
    firstSync=false
    driveControls()
    refresh.sync(status())
    if(connected)chat.sync()
    privacy.refreshSummary()
    void refresh.update()
  }
})
function autoCheck(){
  autoStatus(autoMessage,autoOffer)
  if(protectedHere()||autoRunning||!keys||busy||firstSync||background.running()||invalidated||document.hidden||document.querySelector('dialog[open]'))return
  const session=autoSession
  autoRunning=true
  void catchUp(session).catch(error=>{
    if(session!==autoSession)return
    nextCheck=Date.now()+60000
    if(error instanceof BudgetError)return autoStatus(error.message)
    autoStatus('AI summaries paused. Check Drive and your AI settings. Review usage before retrying in Archive.')
  }).finally(()=>{autoRunning=false})
}
// Opens only when someone asks for it on the Yummary page.
async function reviewAuto(){
  const session=autoSession,current=()=>session===autoSession&&keys&&!invalidated
  const dialog=$('autoNotice'),{schedule,reports}=store.automatic()
  const route=scheduleRoutes()[schedule.model]
  if(!route||dialog.open)return
  const accept=$('autoAccept'),choice=$('autoRemember')
  accept.checked=false
  dialog.querySelector('details').open=false
  choice.innerHTML=route.deviceRevision?rememberScheduleField('due'):''
  accept.onchange=()=>{choice.hidden=!accept.checked}
  accept.onchange()
  $('autoState').textContent=(schedule.autoAI?'Paused in this browser until you review it.':'This is off.')+
    ' '+reports.length+(reports.length===1?' summary is':' summaries are')+' due now.'
  $('autoSummary').textContent=route.summary
  $('autoInfo').textContent=schedule.model+' · '+schedule.effort+' thinking. '+
    (schedule.periods?.join(', ')||'Daily, weekly, monthly, quarterly and annual')+' · '+schedule.time+' '+schedule.zone+'. '+
    (schedule.autoAI?'Review this schedule and connection before resuming automatic AI in this browser.':
      'First use covers periods due in the past seven days.')
  $('autoDisclosure').textContent=route.notice+' '+autoDisclosure
  dialog.returnValue='cancel'
  const closed=new Promise(resolve=>dialog.onclose=resolve)
  dialog.showModal()
  await closed
  if(!current()||document.hidden||$('screenLock').open||dialog.returnValue==='cancel')return
  const enabled=dialog.returnValue==='save'&&accept.checked
  const remember=enabled&&choice.querySelector('input')?.checked===true
  try{
    await store.serial(()=>{if(current())return store.autoChoice(enabled,schedule,route,remember)})
  }catch(error){
    if(current())notify(error.message)
    return
  }
  if(!current())return
  autoStatus('')
  nextCheck=0
  // This also starts the check that writes the summaries that are due.
  void refresh()
}
async function catchUp(session){
  const current=()=>session===autoSession&&keys&&!invalidated
  const visible=()=>current()&&!document.hidden&&!document.querySelector('dialog[open]')
  const {schedule,reports,conflicts}=store.automatic()
  const syncing=mode==='drive'&&(!connected||!cloud.available()),ready=readyForAI(schedule)
  const note=waitingNote({schedule,conflicts,due:reports.length,syncing,ready,online:navigator.onLine})
  if(note||schedule.autoAI===false||!reports.length||conflicts||syncing||!ready)return autoStatus(note)
  if(Date.now()<nextCheck)return
  if(!scheduleAllowed(schedule)){
    const route=scheduleRoutes()[schedule.model]
    return autoStatus('',!route?'':schedule.autoAI?'Automatic AI summaries are paused in this browser. Review them to continue.':
      'AI can write these summaries for you by itself. This is off, and each summary '+(route.provider==='vip'?'uses VIP quota.':'costs money.'))
  }
  for(const report of reports){
    if(!visible())break
    const id=periodId(report)
    if(attempted.has(id))continue
    autoStatus('Checking '+report.kind+' summary · '+report.from+'…')
    if(mode==='drive')await requestSync()
    const currentSchedule=store.scheduleNow()
    if(!visible()||busy||!scheduleAllowed(currentSchedule)||!readyForAI(currentSchedule)||mode==='drive'&&!connected)break
    const run=await store.prepareAuto(report)
    if(!current())return
    if(run===false)break
    if(!run){
      if(visible())attempted.set(id,'reserved')
      continue
    }
    attempted.set(id,'reserved')
    autoStatus('Generating '+report.kind+' AI summary · '+report.from+'…')
    try{
      await run()
      if(!current())return
      attempted.delete(id)
      void refresh()
    }catch{
      if(!current())return
      attempted.set(id,'failed')
    }
  }
  if(!current())return
  const missing=store.automatic().reports.map(r=>attempted.get(periodId(r)))
  autoStatus(missing.includes('failed')?'AI summary incomplete. Check usage before retrying in Archive. Local summaries are available.':
    missing.includes('reserved')?'A summary was already requested. Sync for results or check usage before retrying in Archive.':'')
}
const chat=chatView({
  onWaiting(waiting){
    if(chatsWaiting===waiting)return
    chatsWaiting=waiting
    refresh.sync(status())
  },
  profile:()=>({slot,keys,cache:photos(),paused:maximum().paused}),
  drive:()=>mode==='drive',
  driveAnchor:()=>!!anchor,
  async syncHistory(history,guard,approveRemoval){
    const current={slot,account,anchor,keys,writer,folder:verified?.folder,cloud}
    const check=()=>{
      guard()
      if(!keys||slot!==current.slot||account!==current.account||anchor!==current.anchor||keys.salt!==current.keys.salt||
        cloud!==current.cloud||!connected||!cloud.available()||!navigator.onLine||verified?.anchor!==anchor)
        throw Error('Reconnect and sync the journal to resume.')
    }
    const run=()=>{
      check()
      return cloud.syncChats({...current,history,check,approveRemoval})
    }
    const merged=await (navigator.locks?navigator.locks.request(slot,run):run())
    check()
    activity.record('chats')
    return merged
  },
  read:()=>view(events),
  check:checkTab,
  provider(){
    return {...store.featureModel('chat'),names:connectedModels(),clientFor:chatClient}
  }
})
// The schedule editor compares its initial selection with current fields. Show
// an inactive plan without changing the journal's saved schedule or bypassing
// its optimistic concurrency check.
function featureStore(){
  if(!protectedHere())return {...store,api:journalRequest}
  const config=store.featureConfig()
  const previous=config.schedule
  const shown={...previous,autoAI:false}
  return {...store,featureConfig:()=>({...config,schedule:shown}),api(path,data){
    if(path==='report-schedule'&&data.previous===shown)return journalRequest(path,{...data,previous})
    return journalRequest(path,data)
  }}
}
function journalRequest(path,data){
  if(path==='report-schedule'&&data?.autoAI&&protectedHere())return Promise.reject(Error(maximumNotice))
  return store.api(path,data)
}
const manualAI=trackRequests(journalRequest)
const refresh=mount({...store,api:manualAI.request,chat,photos,autoCheck,preferences,aiOffer,skipAI,lock,asksFirst,aiEnabled:(feature='food')=>!aiPrivacy?.manual&&apiFor(providerFor(store.featureModel(feature).model)).ready()})

const deletionUI=dataDeletionUI({onRequest:confirmDeletion,onRetry:()=>retryDeletion()})
let deletionGrant='',deletionRunning=false
function deletionView(job,{working=false,error='',complete=false}={}){
  const remoteDone=complete||job.phase==='browser'
  const offline=job.drive&&!remoteDone&&!navigator.onLine
  const remote=remoteDone?'done':offline?'offline':job.needsSignIn&&!working?'signin':error?'failed':working?'working':'pending'
  const local=complete?'done':job.phase!=='browser'?'pending':error?'failed':working?'working':'pending'
  const reporting=job.receipt?.legacyYummary?
    'Some older report reservations cannot be linked to individual accounts.': ''
  return {scope:{kind:job.kind,drive:job.drive,vip:job.drive||job.localRecovery,driveStays:job.driveStays},steps:{local,drive:remote,vip:remote},
    busy:working,message:error||reporting,
    retry:!complete&&!working&&(job.needsSignIn||job.phase==='begin'&&!deletionGrant?'Sign in and finish deleting':true)}
}
function showDeletion(job,options){
  const view=deletionView(job,options)
  deletionUI.setPending(options?.complete?null:view)
  deletionUI.showStatus(view)
}
// Serialize recovery rotation and deletion across tabs, or at least within this tab.
let deletionTail=Promise.resolve()
function deletionLock(fn){
  if(navigator.locks)return navigator.locks.request(deletionKey,fn)
  const result=deletionTail.then(fn)
  deletionTail=result.catch(()=>{})
  return result
}
async function deleteLocalRecovery(passphrase,active,linked,queued,status,check){
  if(!navigator.onLine)throw Error('Reconnect to remove online Password recovery before deleting this journal.')
  const current=await confirmPassphrase(passphrase,active)
  const versions=[current]
  if(queued!==null){
    // The saved status can still describe the previous Password until rotation is acknowledged.
    const pending=await unseal(queued,active,recoveryTag)
    checkRotation(pending,current.salt,'local',linked,status,current)
    linked=pending.linked
    // Retire the source first so a late rotation cannot create a successor after deletion.
    versions.unshift(pending.current)
  }
  for(const value of versions){
    const proof=await journalRecoveryProof(linked,'local',value)
    check()
    const details={account:linked,storage:'local',version:value.salt,proof}
    await closePendingEnrollment(status,details)
    check()
    const result=await recoveryRequest('delete',details)
    if(result.deleted!==true)throw Error('Could not confirm Password recovery removal. Retry deletion.')
  }
}
// The page message is hidden behind Settings, so answer beside the buttons.
function deletionNotice(text){
  const out=$('deletionNotice')
  out.textContent=text
  if(text)out.scrollIntoView({block:'nearest'})
}
async function confirmDeletion(kind){
  deletionNotice('')
  if(!keys)return deletionNotice('Unlock your journal before deleting it.')
  if(busy||deletionRunning)return deletionNotice('Please wait for the current action to finish.')
  if(pendingRemoval())return retryDeletion()
  const profile=slot,active=keys,before=snapshot,record=JSON.parse(snapshot),id=record.account||account
  const stopped=record.mode!=='drive'&&!!record.account
  const driveStays=kind==='browser'
  if(driveStays&&!stopped)return deletionNotice('Stop Drive sync in Storage & sync first, then try again. Nothing was deleted.')
  const drive=record.mode==='drive'||stopped&&!driveStays
  const linked=drive?null:recoveryAccount('local')
  const queued=drive?null:localStorage.getItem(rotationSlot())
  const status=drive?null:localStorage.getItem(slot+':password-recovery:local')
  const recovery=!!linked||queued!==null
  if(!recovery&&status!==null&&!parseRecoveryStatus(status)){
    deletionNotice('Open Google recovery and check your recovery settings before deleting this journal.')
    return
  }
  function check(){
    checkTab()
    if(active!==keys||profile!==slot||before!==snapshot||before!==localStorage.getItem(slot)||id!==(record.account||account)||
      !drive&&(linked!==recoveryAccount('local')||queued!==localStorage.getItem(rotationSlot())||
        status!==localStorage.getItem(slot+':password-recovery:local')))
      throw Error('The journal or Password recovery changed. Open deletion again.')
  }
  if(kind==='account'&&!drive)return deletionNotice('This journal has no online account. Choose Delete all personal data.')
  if(drive&&!sameTab())
    return deletionNotice(stopped?'This also deletes your files in Google Drive, which works only at menumoir.weopendoers.org. To keep them, choose Delete only from this browser. Nothing was deleted.':
      'Synced data can only be deleted at menumoir.weopendoers.org. Open this journal there, then delete it in Settings. Nothing was deleted.')
  if(drive&&!id)
    return deletionNotice('Reconnect the original Google account in Storage & sync, then try again. Nothing was deleted.')
  const confirmation=await deletionUI.confirm({kind:driveStays?'data':kind,drive,driveStays,vip:drive||!!recovery,localRecovery:recovery,
    onlyHere:driveStays?hereOnly().split('. ')[0]:'',
    driveLost:driveStays&&currentProof()?.lost?lossWarning(currentProof().lost,savedMeals(events).size,''):'',online:navigator.onLine,label:drive?metadata?.label:undefined})
  if(!confirmation)return
  await task({querySelector:()=>$('deletionNotice')},()=>deletionLock(async()=>{
    check()
    if(recovery)await deleteLocalRecovery(confirmation.passphrase,active,linked,queued,status,check)
    await removeJournal({profile,id,check,drive,kind:driveStays?'data':kind,localRecovery:recovery,driveStays})
  }))
}
// One path for unlocked journals and for a locked one after a fresh sign-in.
async function removeJournal({profile,id,check,locked=false,...details}){
  const prepare=async()=>{
    check()
    const related=id?[root,root+':account:'+id].filter(other=>
      other!==profile&&JSON.parse(localStorage.getItem(other))?.account===id):[]
    const plans=[]
    for(const selected of [profile,...related])
      plans.push(await planLocalDeletion({root,slot:selected,keys,locked}))
    // Without the key, saved blocks are cleared after the journal is gone.
    if(locked)for(const {slot} of plans){
      const saved=JSON.parse(localStorage.getItem(slot)||'{}')
      if(saved.segmented)markSweep(JSON.parse(saved.blob).salt)
    }
    check()
    const job=startDeletion(localStorage,{slot:profile,account:id,plans,...details})
    counts.clear()
    deletionGrant=cloud.grant()?.ticket||''
    return job
  }
  const job=await (navigator.locks?navigator.locks.request(profile+':storage',prepare):prepare())
  // Also close journals in older tabs, which recognize the existing logout signal.
  for(const plan of job.plans)localStorage.setItem(plan.slot+':logout',job.id)
  $('options').close()
  resetJournal()
  refresh.reset()
  startScreen({skipTrust:true})
  await runDeletion(job)
}
function checkDeletionReply(reply,job){
  if(reply.operationId!==job.id||reply.mode!==job.kind||
    reply.accountId&&reply.accountId!==job.account)
    throw Error('Connect the Google account selected for this deletion.')
  return reply
}
async function runDeletion(job){
  counts.clear()
  deletionRunning=true
  try{
    if(job.phase!=='browser'&&!navigator.onLine)throw Error('Reconnect when you are ready to finish deletion.')
    if(job.phase==='begin'&&!deletionGrant){
      showDeletion(job,{error:'Sign in to the original Google account to continue.'})
      return
    }
    showDeletion(job,{working:true})
    const finished=await finishDeletion(localStorage,job,{
      async begin(current){
        const reply=checkDeletionReply(await requestDeletion({action:'begin',mode:current.kind,operationId:current.id,
          accountId:current.account,ticket:deletionGrant}),current)
        deletionGrant=''
        if(reply.state!=='complete'&&!reply.deletionTicket)throw Error('Could not confirm the deletion. Reconnect and retry.')
        return {deletionTicket:reply.deletionTicket,finished:reply.state==='complete',receipt:deletionReceipt(reply)}
      },
      async server(current){
        const reply=checkDeletionReply(await requestDeletion({action:'finalize',operationId:current.id,
          deletionTicket:current.deletionTicket}),current)
        if(reply.state!=='complete'){
          const needsSignIn=reply.needsSignIn===true
          localStorage.setItem(deletionKey,JSON.stringify({...current,needsSignIn,
            deletionTicket:reply.deletionTicket||current.deletionTicket}))
          if(needsSignIn)throw Error('Sign in once more with the same Google account to delete the files.')
          throw Error('Drive or account cleanup still needs attention. Retry to continue.')
        }
        return {receipt:deletionReceipt(reply)}
      },
      async browser(current,check){
        showDeletion(current,{working:true})
        for(const plan of current.plans){
          check()
          await purgeLocalData({root,slot:plan.slot,plan})
          localStorage.removeItem(retiredKey(plan.slot))
        }
      }
    })
    slot=accounts.previous()
    startScreen({skipTrust:true})
    showDeletion(finished,{complete:true})
    void startOverLock({ifAvailable:true},lock=>lock&&sweepBlocks()).catch(()=>{})
  }catch(error){
    if(error.reconnect){
      deletionGrant=''
      const pending=pendingRemoval()
      if(pending?.id===job.id)localStorage.setItem(deletionKey,JSON.stringify({...pending,needsSignIn:true}))
    }
    showDeletion(pendingRemoval()||job,{error:error.message})
  }finally{deletionRunning=false}
}
const deletionReceipt=reply=>({legacyYummary:reply.legacyYummary===true||reply.legacyYummaryClaimsMayRemain===true})
function retryDeletion(callback){
  const job=pendingRemoval()
  if(!job||deletionRunning)return
  if(callback?.deletionId&&callback.deletionId!==job.id)return
  if(!callback&&(job.needsSignIn||job.phase==='begin'&&!deletionGrant)&&navigator.onLine){
    return begin(clientId,{deletionId:job.id,source:job.slot}).catch(error=>showDeletion(job,{error:error.message}))
  }
  return deletionLock(async()=>{
    if(pendingRemoval()?.id!==job.id)return
    if(callback?.code){
      try{
        const result=await exchange({code:callback.code,verifier:callback.verifier})
        if(result.deletion){
          const reply=checkDeletionReply(result.deletion,job)
          localStorage.setItem(deletionKey,JSON.stringify({...job,phase:'server',needsSignIn:false,deletionTicket:reply.deletionTicket}))
        }else{
          // Google may return a different account. Keep the job for its own.
          const next=newDrive()
          next.authorize(result.token,result.seconds,result.ticket,result.generation)
          const chosen=await next.identity()
          next.disconnect()
          if(chosen.id!==job.account)
            throw Error('You chose '+chosen.label+'. The files to delete belong to a different Google account. Nothing of '+chosen.label+' was deleted. Connect again and choose the account of the deleted journal.')
          deletionGrant=result.ticket
          localStorage.setItem(deletionKey,JSON.stringify({...job,needsSignIn:false}))
        }
      }catch(error){showDeletion(job,{error:error.message});return}
    }
    await runDeletion(pendingRemoval())
  }).catch(error=>showDeletion(job,{error:error.message}))
}
async function retireBrowserCopy(profile,previous,next,info){
  counts.clear()
  const current=keys&&slot===profile?keys:null
  if(previous.segmented&&!current){
    localStorage.setItem(retiredKey(profile),String(next.grant()?.generation??0))
  }else{
    const plan=await planLocalDeletion({root,slot:profile,keys:current})
    localStorage.setItem(retiredKey(profile),String(next.grant()?.generation??0))
    await purgeLocalData({root,slot:profile,plan})
    localStorage.removeItem(retiredKey(profile))
  }
  $('options').close()
  localStorage.removeItem(profile+':grant') // It belongs to the deleted journal.
  resetJournal(true)
  refresh.reset()
  slot=profile
  cloud=next
  metadata=info
  account=info.id
}
async function clearRetiredBrowserCopy(){
  counts.clear()
  const old=JSON.parse(readCache())
  const secret=old?.segmented?await derive($('password').value,JSON.parse(old.blob).salt):undefined
  const plan=await planLocalDeletion({root,slot,keys:secret})
  await purgeLocalData({root,slot,plan})
  localStorage.removeItem(retiredKey(slot))
  $('password').value=''
  startScreen({skipTrust:true,selected:cloud.available()})
}
window.addEventListener('storage',event=>{
  const job=pendingRemoval()
  if(event.key===deletionKey&&!job&&event.oldValue&&!keys){startScreen({skipTrust:true});return}
  if(event.key!==retiredKey(slot)&&(event.key!==deletionKey||!deletionApplies(job,slot,account)))return
  if(!job&&!retired())return
  $('options').close()
  resetJournal()
  refresh.reset()
  startScreen({skipTrust:true})
})
function pull(){
  if(canSync()&&!background.running())void requestSync()
}
// The person may have restored a folder in the meantime. Looking again never
// makes a new copy by itself.
function pageShown(){
  if(document.hidden)return
  if(driveLost)retries.reset()
  pull()
}
window.addEventListener('online',()=>{retries.wake();pull();void completeRecoveryRotation()})
window.addEventListener('offline',()=>{refresh.sync(status());privacy.refreshSummary()})
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return
  if(lostCopy())journalChanged()
  pageShown()
})
window.addEventListener('focus',()=>driveLost?pageShown():void probe())
const probe=journalWatch({
  current:()=>!document.hidden&&!busy&&connected&&!invalidated&&keys&&mode==='drive'&&
    !protectedHere()&&!background.running()&&!retries.blocked()&&navigator.onLine?cloud:null,
  changed:service=>service.journalChanged(verified?.count),
  refresh:pull,
  failed(error){
    syncFailed(error)
    refresh.sync(status())
    displayProof()
  }
})
void startOverLock({ifAvailable:true},lock=>lock&&sweepBlocks()).catch(()=>{})
let ticks=0
setInterval(()=>{
  if(document.hidden)return
  if(lostCopy())journalChanged()
  if(++ticks%6===0)pull()
  else void probe()
},20000)
try{
  const pending=returning()
  // Come back to the journal whose Password was forgotten, not the last opened.
  if(pending?.recoveryAction&&accounts.saved(pending.source))slot=pending.source
  startScreen({skipTrust:!!pending,launch:!pending,continuation})
  if(pending?.recoveryOnly)finishLocalRecovery(pending)
  else if(pending)linkDrive($('login'),pending.switching,pending)
}catch(e){
  startScreen({skipTrust:true})
  $('login').querySelector('.error').textContent=e.message
}
