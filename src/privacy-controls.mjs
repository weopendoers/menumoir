import {deviceName} from './device-name.mjs'
import {available,confirmPassphrase,registerDevice,protectDevice,verifyDevice} from './passkey.mjs'
import {deviceKey} from './device.mjs'

export function faceIDReady(record,keys){
  return !!(keys&&record?.verifier&&record.wrapped&&record.journalSalt===keys.salt)
}
export function lockMinutes(saved,fallback=1){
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

// Zero means at once on leaving. An open page waits at least a minute.
export function idleLimit(minutes){
  return Math.max(1,minutes)*60000
}
export function lockDue(left,minutes,now){
  return left!==null&&(now<left||now-left>=minutes*60000)
}

const $=id=>document.getElementById(id)
const error=(panel,message='')=>panel.querySelector('.error').textContent=message
export function privacyControls({session,changed,checkTab,summary,manageHistory,resumed,endWhenSafe}){
  const panel=$('privacyPanel'),setup=$('devicePanel'),screen=$('screenLock')
  let pending,left=null,timer,expiry,verifying=false,check,active=0,idle
  const visible=()=>$('options').open&&!panel.hidden
  const setting=name=>session().slot+':'+name
  const preview=()=>localStorage.getItem(setting('preview'))!=='show'
  const delay=()=>lockMinutes(localStorage.getItem(setting('delay')))
  const strict=()=>localStorage.getItem(setting('endAway'))==='yes'
  let ending=false
  const prompt=foregroundPrompt(()=>!document.hidden&&document.hasFocus())

  function render(){
    const {record,keys}=session()
    const active=!!record?.verifier,ready=faceIDReady(record,keys)
    $('deviceState').textContent=ready?'On':active?'Verify again':'Off'
    $('deviceInfo').textContent=ready?deviceName+' starts automatically when you reopen a locked journal. Turning it off requires your Password or older recovery key and a fresh system check.':
      active?'Restore '+deviceName+' with your Password or older recovery key and original passkey.':
      'Unlock with '+deviceName+' instead of typing your Password. This device may also accept its own passcode, PIN or password.'
    $('configureDevice').hidden=ready
    $('configureDevice').textContent=active?'Restore '+deviceName:'Set up '+deviceName
    $('disableDevice').hidden=!active
    $('endAway').checked=strict()
    minutes.value=String(delay())
    $('hidePreview').checked=preview()
  }
  const details=$('dataRoutes')
  function refreshSummary(){
    if(visible()&&details.open)summary()
  }
  details.ontoggle=refreshSummary
  function hide(){
    for(const group of panel.querySelectorAll('details[open]'))group.open=false
    for(const list of details.querySelectorAll('dl'))list.replaceChildren()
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
      $('deviceState').textContent='Unavailable'
      $('deviceInfo').textContent=deviceName+' is unavailable here. Use a compatible device, browser and passkey.'
    })
  }
  function save(name,value){
    try{localStorage.setItem(setting(name),value);error(panel)}
    catch{render();error(panel,'Could not save this setting. Check browser storage.')}
  }
  $('hidePreview').onchange=e=>save('preview',e.target.checked?'hide':'show')
  $('endAway').onchange=e=>{
    if(e.target.checked&&!confirm('End the session after time away? Unsaved edits and temporary chats will be discarded. Save your work before leaving.')){
      e.target.checked=false
      return
    }
    save('endAway',e.target.checked?'yes':'no')
    render()
  }
  const minutes=$('lockDelay')
  minutes.onkeydown=e=>{if(e.key==='Enter')minutes.blur()}
  minutes.onblur=()=>{
    const value=lockMinutes(minutes.value,null)
    if(value===null){
      minutes.value=String(delay())
      error(panel,'Enter a whole number of minutes, 0 or more. Your previous setting was kept.')
      return
    }
    minutes.value=String(value)
    save('delay',minutes.value)
    watch()
  }

  function configure(disable){
    pending={...session(),disable}
    $('deviceTitle').textContent=disable?'Turn off '+deviceName:pending.record?'Restore '+deviceName:'Set up '+deviceName
    $('deviceSteps').textContent=disable?'Confirm your Password or older recovery key, then verify with your device. Next time you open the journal, enter your Password or older recovery key.':
      'Confirm your Password or older recovery key, then let this device check that it is you with '+deviceName+'. Keep your Password written down somewhere safe.'
    $('deviceSecret').hidden=false
    $('devicePass').required=true
    $('deviceNext').textContent='Confirm Password or recovery key'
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
        $('deviceSteps').textContent=record?'Verify with your existing passkey to '+(disable?'turn off':'restore')+' '+deviceName+'.':'Next, this device saves a passkey, which lets it open your journal after checking that it is you. Your password manager may sync it.'
        $('deviceNext').textContent=record?'Verify with '+deviceName:'Create passkey'
      }else if(job.until<Date.now()){
        throw Error('Confirmation expired. Cancel and start again.')
      }else if(!record&&!job.created){
        job.created=await registerDevice()
        check()
        $('deviceSteps').textContent='Confirm once more to finish. '+deviceName+' is still off.'
        $('deviceNext').textContent='Verify and turn on'
      }else{
        let next
        if(disable)await verifyDevice(slot,record)
        else next=await protectDevice(slot,record||job.created,job.value)
        check()
        if(job.until<Date.now())throw Error('Confirmation expired. Cancel and start again.')
        await deviceKey(slot,disable?'forget':'protect',next,record?.revision)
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

  // Preserve edits and in-flight work when briefly switching apps.
  const cover=on=>document.documentElement.classList.toggle('covered',on)
  function mask(hint){
    clearTimeout(timer)
    cover(true)
    const device=!!session().record
    if(!screen.open){
      if(setup.open&&!pending?.busy)setup.close()
      $('resumeForm').reset()
      $('resumeForm').hidden=device
      $('resumePass').hidden=!device
      hint??=device?'Use '+deviceName+' to return to your journal.':'Enter your Password to return to your journal.'
      error(screen)
      screen.showModal()
    }
    if(hint)$('resumeHint').textContent=hint
    // Face ID can be turned on or off elsewhere while this screen is open.
    $('resumeDevice').hidden=!device
    if(!device){
      $('resumeForm').hidden=false
      $('resumePass').hidden=true
    }
  }
  // Browsers may suspend the timer. Recheck elapsed time before uncovering.
  // Do not interrupt a local transaction, or permit an unlock during teardown.
  function expire(){
    if(!session().keys)return
    clearTimeout(timer)
    if(!ending&&!strict())return mask()
    prompt.cancel()
    const {keep}=session()
    mask(keep)
    if(keep)return
    ending=true
    $('resumeHint').hidden=$('resumeDevice').hidden=$('resumePass').hidden=$('resumeForm').hidden=true
    error(screen,'Ending this session after pending work finishes…')
    if(!endWhenSafe())timer=setTimeout(expire,500)
  }
  function leave(){
    if(!session().keys)return
    clearTimeout(idle)
    $('resumeSecret').value=''
    if(setup.open&&!pending?.busy)setup.close()
    if(preview()||strict())cover(true)
    if(screen.open||left!==null)return
    minutes.blur()
    left=Date.now()
    const wait=delay()*60000
    // Longer timeouts overflow browser timers. back() always checks elapsed time.
    if(wait===0)expire()
    else if(wait<=2147483647)timer=setTimeout(expire,wait)
  }
  function back(){
    clearTimeout(timer)
    const {record,keys}=session()
    if(ending||keys&&strict()&&lockDue(left,delay(),Date.now())){
      expire()
      return
    }
    const expired=keys&&left!==null&&(screen.open||lockDue(left,delay(),Date.now()))
    left=null
    if(expired){
      mask()
      prompt.request(()=>{
        if(screen.open&&$('resumeForm').hidden&&session().record===record)void resume()
      })
    }else prompt.run()
    if(!screen.open)cover(false)
    start()
  }
  // Lock an open page that nobody uses. Work stays in memory behind the lock.
  function idleDue(){return lockDue(active,idleLimit(delay())/60000,Date.now())}
  function watch(){
    clearTimeout(idle)
    if(!session().keys||document.hidden||screen.open)return
    if(idleDue())return mask()
    idle=setTimeout(watch,Math.min(active+idleLimit(delay())-Date.now(),2147483647))
  }
  // A computer that slept can report a tap before its overdue timer runs.
  function used(){
    if(!session().keys||screen.open)return
    if(idleDue())watch()
    else active=Date.now()
  }
  function start(){
    active=Date.now()
    watch()
  }
  for(const name of ['pointerdown','pointermove','keydown','input','wheel','touchmove','scroll'])
    window.addEventListener(name,used,{capture:true,passive:true})
  window.addEventListener('focus',prompt.run)
  document.addEventListener('visibilitychange',()=>document.hidden?leave():back())
  window.addEventListener('pagehide',leave)
  window.addEventListener('pageshow',()=>{if(!document.hidden)back()})
  screen.oncancel=e=>e.preventDefault()
  $('resumePass').onclick=()=>{
    prompt.cancel()
    // Choosing the Password ends a running device check. That is not a failure.
    check?.abort()
    error(screen)
    $('resumeForm').hidden=false
    $('resumePass').hidden=true
    $('resumeSecret').focus()
  }
  async function resume(pass){
    if(verifying||ending)return
    prompt.cancel()
    verifying=true
    error(screen)
    const {record,slot,keys}=session(),current=check=new AbortController()
    let wrong=false
    try{
      if(pass!==undefined)await confirmPassphrase(pass,keys)
      else await verifyDevice(slot,record,undefined,current.signal)
      if(current.signal.aborted)return
      if(ending||keys!==session().keys||record!==session().record||document.hidden)return
      left=null
      screen.close()
      cover(false)
      start()
      resumed()
    }catch(e){
      if(current.signal.aborted)return
      error(screen,e.message)
      wrong=e.wrongPassword
      if(wrong)$('resumeSecret').focus()
    }finally{
      verifying=false
      // Keep a mistyped Password so it can be corrected, and one being typed now.
      if(!wrong&&!current.signal.aborted)$('resumeSecret').value=''
    }
  }
  $('resumeDevice').onclick=()=>resume()
  $('resumeForm').onsubmit=e=>{e.preventDefault();void resume($('resumeSecret').value)}
  function reset(){
    ending=false
    $('resumeHint').hidden=$('resumeDevice').hidden=false
    prompt.cancel()
    clearTimeout(timer)
    clearTimeout(idle)
    left=null
    pending=null
    $('resumeForm').reset()
    for(const dialog of [screen,setup])dialog.close()
    cover(false)
  }
  function refreshProtection(){
    if(ending)return
    if(setup.open)setup.close()
    if(visible())render()
    // Turning Face ID off elsewhere must not uncover a locked journal.
    if(session().record||screen.open)mask()
  }
  // Never turn a covered or expiring session into a new unlocked document.
  function canContinue(){
    return !document.hidden&&document.hasFocus()&&!strict()&&!ending&&!verifying&&left===null&&!screen.open&&!setup.open
  }
  // A refresh may keep the journal open only while it would not be locked.
  // Returns when that permission ends.
  function refreshUntil(){
    if(!session().keys||strict()||ending||screen.open||!delay()||lockDue(left,delay(),Date.now())||idleDue())return
    return (left??active)+delay()*60000
  }
  return {show,hide,reset,leave,mask,start,refreshProtection,prompt,refreshSummary,canContinue,refreshUntil}
}
