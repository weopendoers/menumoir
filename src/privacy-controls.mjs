import {available,confirmPassphrase,registerDevice,protectDevice,verifyDevice} from './passkey.mjs'
import {deviceKey} from './device.mjs'

export function lockDue(left,minutes,now){
  return left!==null&&(now<left||now-left>=minutes*60000)
}

const $=id=>document.getElementById(id)
const error=(panel,message='')=>panel.querySelector('.error').textContent=message
const method='Face ID, a fingerprint or your device screen lock'
export function privacyControls({session,changed,lock,checkTab}){
  const panel=$('privacyPanel'),setup=$('devicePanel'),screen=$('screenLock')
  let pending,left=null,timer,expiry,verifying=false
  const setting=name=>session().slot+':'+name
  const preview=()=>localStorage.getItem(setting('preview'))!=='show'
  const delay=()=>[1,5].find(n=>String(n)===localStorage.getItem(setting('delay')))||0

  function render(){
    const {record,keys,remembered}=session()
    const active=!!record?.verifier,ready=active&&record.journalSalt===keys.salt&&!!record.wrapped
    $('deviceState').textContent=ready?'On':active?'Verify again':'Off'
    $('deviceInfo').textContent=ready?'Use '+method+' to reopen this journal. Turning this off requires your journal passphrase and fresh device verification.':
      active?'Restore trusted access with your journal passphrase and the original passkey.':
      'Trust this browser and use '+method+' each time you reopen this journal. Your biometric data stays on your device.'
    $('configureDevice').hidden=ready
    $('configureDevice').textContent=active?'Restore device unlock':'Set up device unlock'
    $('disableDevice').hidden=!active
    $('lockDelay').disabled=!active
    $('lockDelay').value=String(delay())
    $('delayHint').textContent=active?'Lock when you leave the app or switch tabs. Reopening a closed journal always requires verification.':'Turn on device unlock to lock automatically when you leave.'
    $('hidePreview').checked=preview()
    $('lockNote').textContent=ready?'Device unlock stays on.':remembered?'Locking clears device trust. You’ll need your passphrase next time.':'You’ll need your passphrase to reopen.'
  }
  function show(){
    render()
    error(panel)
    panel.showModal()
    panel.scrollTop=0
    const current=session().keys
    void available().then(ok=>{
      if(ok||!panel.open||current!==session().keys||session().record)return
      $('configureDevice').hidden=true
      $('deviceInfo').textContent='Face ID and fingerprint unlock need a compatible screen lock, browser and passkey. Device unlock is unavailable here.'
    })
  }
  $('privacySettings').onclick=show
  $('lockNow').onclick=()=>{
    try{lock()}catch(e){error(panel,e.message)}
  }
  for(const [id,name,read] of [['lockDelay','delay',el=>el.value],['hidePreview','preview',el=>el.checked?'hide':'show']]){
    $(id).onchange=()=>{
      try{localStorage.setItem(setting(name),read($(id)));error(panel)}
      catch{render();error(panel,'Could not save this setting. Check browser storage.')}
    }
  }

  function configure(disable){
    pending={...session(),disable}
    $('deviceTitle').textContent=disable?'Turn off device unlock':pending.record?'Restore device unlock':'Set up device unlock'
    $('deviceSteps').textContent=disable?'Confirm your journal passphrase, then verify with your device. Anyone using this browser will be able to reopen this journal automatically.':
      'Confirm your passphrase once to protect the saved key. Then verify with your device. Keep your passphrase as a backup. Your password manager may sync the passkey.'
    $('deviceSecret').hidden=false
    $('devicePass').required=true
    $('deviceNext').textContent='Confirm passphrase'
    error(setup)
    setup.showModal()
    $('devicePass').focus()
  }
  $('configureDevice').onclick=()=>configure(false)
  $('disableDevice').onclick=()=>configure(true)
  setup.onclose=()=>{clearTimeout(expiry);pending=null;$('deviceForm').reset()}
  setup.oncancel=e=>{if(pending?.busy)e.preventDefault()}
  $('deviceForm').onsubmit=async event=>{
    event.preventDefault()
    const job=pending
    if(!job||job.busy)return
    const {slot,keys,record,disable}=job
    const check=()=>{
      checkTab()
      if(job!==pending||session().keys!==keys||session().slot!==slot||session().record!==record||!setup.open)
        throw Error('Journal changed. Reopen settings.')
    }
    job.busy=true
    const controls=[...setup.querySelectorAll('button,input')]
    controls.forEach(el=>el.disabled=true)
    error(setup)
    try{
      if(!job.value){
        const value=await confirmPassphrase($('devicePass').value,keys)
        job.value=disable||value
        check()
        job.until=Date.now()+120000
        expiry=setTimeout(()=>{if(job===pending){setup.close();error(panel,'Confirmation expired. Please start again.')}},120000)
        $('devicePass').required=false
        $('deviceSecret').hidden=true
        $('deviceSteps').textContent=record?'Verify with your existing passkey to '+(disable?'turn off':'restore')+' device unlock.':'Create a passkey, then verify it once before device unlock turns on.'
        $('deviceNext').textContent=record?'Verify with device':'Create passkey'
      }else if(job.until<Date.now()){
        throw Error('Confirmation expired. Cancel and start again.')
      }else if(!record&&!job.created){
        job.created=await registerDevice()
        check()
        $('deviceSteps').textContent='Verify your new passkey to finish setup. Device unlock is still off.'
        $('deviceNext').textContent='Verify and turn on'
      }else{
        let next
        if(disable)await verifyDevice(slot,record)
        else next=await protectDevice(slot,record||job.created,job.value)
        check()
        if(job.until<Date.now())throw Error('Confirmation expired. Cancel and start again.')
        await deviceKey(slot,disable?'put':'protect',next||keys,record?.revision)
        if(session().keys!==keys||session().slot!==slot)return
        changed(next)
        setup.close()
        render()
        $(disable?'configureDevice':'disableDevice').focus()
      }
    }catch(e){error(setup,e.message)}
    finally{
      $('devicePass').value=''
      controls.forEach(el=>el.disabled=false)
      job.busy=false
      if(setup.open)$(job.value?'deviceNext':'devicePass').focus()
    }
  }

  // Preserve edits and in-flight work when briefly switching apps. A new
  // document must instead unwrap the journal key from persistent storage.
  const cover=on=>document.documentElement.classList.toggle('covered',on)
  function mask(){
    clearTimeout(timer)
    cover(true)
    if(!screen.open){
      if(setup.open&&!pending?.busy)setup.close()
      $('resumeForm').reset()
      $('resumeForm').hidden=true
      $('resumePass').hidden=false
      error(screen)
      screen.showModal()
    }
  }
  function leave(){
    const {keys,record}=session()
    if(!keys)return
    $('resumeSecret').value=''
    if(setup.open&&!pending?.busy)setup.close()
    if(preview())cover(true)
    if(!record||screen.open||left!==null)return
    left=Date.now()
    if(delay()===0)mask()
    else timer=setTimeout(mask,delay()*60000)
  }
  function back(){
    clearTimeout(timer)
    if(session().record&&lockDue(left,delay(),Date.now()))mask()
    left=null
    if(!screen.open)cover(false)
  }
  document.addEventListener('visibilitychange',()=>document.hidden?leave():back())
  window.addEventListener('pagehide',leave)
  window.addEventListener('pageshow',()=>{if(!document.hidden)back()})
  screen.oncancel=e=>e.preventDefault()
  $('resumePass').onclick=()=>{
    $('resumeForm').hidden=false
    $('resumePass').hidden=true
    $('resumeSecret').focus()
  }
  async function resume(pass){
    if(verifying)return
    verifying=true
    error(screen)
    const {record,slot,keys}=session()
    try{
      if(pass!==undefined)await confirmPassphrase(pass,keys)
      else await verifyDevice(slot,record)
      if(keys!==session().keys||record!==session().record||document.hidden)return
      left=null
      screen.close()
      cover(false)
    }catch(e){error(screen,e.message)}
    finally{verifying=false;$('resumeSecret').value=''}
  }
  $('resumeDevice').onclick=()=>resume()
  $('resumeForm').onsubmit=e=>{e.preventDefault();void resume($('resumeSecret').value)}
  function reset(){
    clearTimeout(timer)
    left=null
    pending=null
    $('resumeForm').reset()
    for(const dialog of [screen,setup,panel])dialog.close()
    cover(false)
  }
  function refreshProtection(){
    if(setup.open)setup.close()
    if(panel.open)render()
    if(session().record)mask()
    else if(screen.open){screen.close();cover(false)}
  }
  return {show,reset,leave,mask,refreshProtection}
}
