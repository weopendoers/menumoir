import {available,confirmPassphrase,registerDevice,protectDevice,verifyDevice} from './passkey.mjs'
import {deviceKey} from './device.mjs'

export function faceIDReady(record,keys){
  return !!(keys&&record?.verifier&&record.wrapped&&record.journalSalt===keys.salt)
}
export function lockMinutes(saved,fallback=2){
  const minutes=Number(saved)
  return /^\d+$/.test(saved)&&Number.isSafeInteger(minutes*60000)?minutes:fallback
}

// Focus, pageshow and visibilitychange can arrive in any order. Consume
// each request before the system sheet can generate more focus events.
export function foregroundPrompt(visible){
  let pending
  function run(){
    if(!pending||!visible())return
    const prompt=pending
    pending=null
    prompt()
  }
  return {request(prompt){pending=prompt;run()},run,cancel(){pending=null}}
}

export function lockDue(left,minutes,now){
  return left!==null&&(now<left||now-left>=minutes*60000)
}

const $=id=>document.getElementById(id)
const error=(panel,message='')=>panel.querySelector('.error').textContent=message
export function privacyControls({session,changed,lock,checkTab,summary,manageHistory}){
  const panel=$('privacyPanel'),setup=$('devicePanel'),screen=$('screenLock')
  let verifiedRecord,pending,left=null,timer,expiry,verifying=false
  const visible=()=>$('options').open&&!panel.hidden
  const setting=name=>session().slot+':'+name
  const preview=()=>localStorage.getItem(setting('preview'))!=='show'
  const delay=()=>lockMinutes(localStorage.getItem(setting('delay')))
  const prompt=foregroundPrompt(()=>!document.hidden&&document.hasFocus())

  function render(){
    const {record,keys,remembered}=session()
    const active=!!record?.verifier,ready=faceIDReady(record,keys)
    $('deviceState').textContent=ready?'On':active?'Verify again':'Off'
    $('deviceInfo').textContent=ready?'Face ID starts automatically when you reopen a locked journal. Turning it off requires your passphrase and a fresh system check.':
      active?'Restore Face ID with your journal passphrase and original passkey.':
      'Trust this browser and unlock with Face ID. Your system may allow a device passcode or another screen lock.'
    $('configureDevice').hidden=ready
    $('configureDevice').textContent=active?'Restore Face ID':'Set up Face ID'
    $('disableDevice').hidden=!active
    $('autoLock').hidden=$('lockDelay').disabled=!ready
    if(ready)$('lockDelay').value=String(delay())
    $('hidePreview').checked=preview()
    $('lockNote').textContent=ready?'Face ID stays on.':remembered?'Locking clears device trust. You’ll need your passphrase next time.':'You’ll need your passphrase to reopen.'
  }
  const details=$('dataRoutes')
  function refreshSummary(){
    if(visible()&&details.open)summary()
  }
  details.ontoggle=refreshSummary
  function hide(){
    details.open=false
    $('routeList').replaceChildren()
    $('privacyError').textContent=''
  }
  $('privacyChats').onclick=async()=>{
    $('privacyError').textContent=''
    try{await manageHistory(()=>visible()&&!screen.open&&!document.hidden,refreshSummary)}
    catch(e){$('privacyError').textContent=e.message}
  }
  function show(){
    render()
    error(panel)
    const current=session().keys
    void available().then(ok=>{
      if(ok||!visible()||current!==session().keys||session().record)return
      $('configureDevice').hidden=true
      $('deviceInfo').textContent='Face ID is unavailable here. Use a compatible device, browser and passkey.'
    })
  }
  $('lockNow').onclick=()=>{
    try{lock()}catch(e){error(panel,e.message)}
  }
  function save(name,value){
    try{localStorage.setItem(setting(name),value);error(panel)}
    catch{render();error(panel,'Could not save this setting. Check browser storage.')}
  }
  $('hidePreview').onchange=e=>save('preview',e.target.checked?'hide':'show')
  const minutes=$('lockDelay')
  minutes.onkeydown=e=>{if(e.key==='Enter')minutes.blur()}
  minutes.onblur=()=>{
    if(minutes.disabled)return
    const value=lockMinutes(minutes.value,null)
    if(value===null){
      minutes.value=String(delay())
      error(panel,'Enter a whole number of minutes, 0 or more. Your previous setting was kept.')
      return
    }
    minutes.value=String(value)
    save('delay',minutes.value)
  }

  function configure(disable){
    pending={...session(),disable}
    $('deviceTitle').textContent=disable?'Turn off Face ID':pending.record?'Restore Face ID':'Set up Face ID'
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
        $('deviceSteps').textContent=record?'Verify with your existing passkey to '+(disable?'turn off':'restore')+' Face ID.':'Create a passkey, then verify it once before Face ID turns on.'
        $('deviceNext').textContent=record?'Verify with Face ID':'Create passkey'
      }else if(job.until<Date.now()){
        throw Error('Confirmation expired. Cancel and start again.')
      }else if(!record&&!job.created){
        job.created=await registerDevice()
        check()
        $('deviceSteps').textContent='Verify your new passkey to finish setup. Face ID is still off.'
        $('deviceNext').textContent='Verify and turn on'
      }else{
        let next
        if(disable)await verifyDevice(slot,record)
        else next=await protectDevice(slot,record||job.created,job.value)
        check()
        if(job.until<Date.now())throw Error('Confirmation expired. Cancel and start again.')
        await deviceKey(slot,disable?'put':'protect',next||keys,record?.revision)
        if(session().keys!==keys||session().slot!==slot)return
        if(disable){
          try{localStorage.removeItem(setting('delay'))}catch{}
        }
        verifiedRecord=next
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

  // Preserve edits and in-flight work when briefly switching apps.
  // Only the update banner can carry a verified session across a reload.
  const cover=on=>document.documentElement.classList.toggle('covered',on)
  function mask(){
    verifiedRecord=null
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
    if(!faceIDReady(record,keys)||screen.open||left!==null)return
    minutes.blur()
    left=Date.now()
    const wait=delay()*60000
    // Longer timeouts overflow browser timers. back() always checks elapsed time.
    if(wait===0)mask()
    else if(wait<=2147483647)timer=setTimeout(mask,wait)
  }
  function back(){
    clearTimeout(timer)
    const {record,keys}=session()
    const expired=faceIDReady(record,keys)&&left!==null&&(screen.open||lockDue(left,delay(),Date.now()))
    left=null
    if(expired){
      mask()
      prompt.request(()=>{
        if(screen.open&&$('resumeForm').hidden&&session().record===record)void resume()
      })
    }else prompt.run()
    if(!screen.open)cover(false)
  }
  window.addEventListener('focus',prompt.run)
  document.addEventListener('visibilitychange',()=>document.hidden?leave():back())
  window.addEventListener('pagehide',leave)
  window.addEventListener('pageshow',()=>{if(!document.hidden)back()})
  screen.oncancel=e=>e.preventDefault()
  $('resumePass').onclick=()=>{
    prompt.cancel()
    $('resumeForm').hidden=false
    $('resumePass').hidden=true
    $('resumeSecret').focus()
  }
  async function resume(pass){
    if(verifying)return
    prompt.cancel()
    verifying=true
    error(screen)
    const {record,slot,keys}=session()
    try{
      if(pass!==undefined)await confirmPassphrase(pass,keys)
      else await verifyDevice(slot,record)
      if(keys!==session().keys||record!==session().record||document.hidden)return
      verifiedRecord=pass===undefined?record:null
      left=null
      screen.close()
      cover(false)
    }catch(e){error(screen,e.message)}
    finally{verifying=false;$('resumeSecret').value=''}
  }
  $('resumeDevice').onclick=()=>resume()
  $('resumeForm').onsubmit=e=>{e.preventDefault();void resume($('resumeSecret').value)}
  function reset(){
    verifiedRecord=null
    prompt.cancel()
    clearTimeout(timer)
    left=null
    pending=null
    $('resumeForm').reset()
    for(const dialog of [screen,setup])dialog.close()
    cover(false)
  }
  function refreshProtection(){
    if(setup.open)setup.close()
    if(visible())render()
    if(session().record)mask()
    else if(screen.open){screen.close();cover(false)}
  }
  function verified(record){verifiedRecord=record}
  function canReload(record){
    return !!record&&record===verifiedRecord&&!document.hidden&&!screen.open&&left===null
  }
  return {show,hide,reset,leave,mask,refreshProtection,prompt,refreshSummary,verified,canReload}
}
