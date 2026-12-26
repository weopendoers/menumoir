import {deviceName} from './device-name.mjs'
import {showPasswords} from './show-password.mjs'
import {providerFor} from './api.mjs'
import {showReviewSettings} from './review-settings.mjs'
import {settingsNavigation} from './settings.mjs'
import {privacyShortcuts,renderRoutes} from './transparency.mjs'
import {readBudget} from './usage.mjs'
import {featurePanel,modelLabel} from './web/ai-features.mjs'
import {usagePanel} from './web/usage-panel.mjs'

const $=id=>document.getElementById(id)
const icon=id=>'<svg class="icon" aria-hidden="true"><use href="#'+id+'"/></svg>'

// Use the same panels without connecting the account, device or update controllers.
export function sampleSettings(store,chat){
  showPasswords(document)
  const form=$('preferences')
  for(const item of form.querySelectorAll('[data-icon]'))item.outerHTML=icon(item.dataset.icon)
  form.onsubmit=event=>event.preventDefault()
  function unavailable(event){
    event.preventDefault()
    const message=$('settingsBody').querySelector('.error')
    message.textContent='This action is unavailable in the sample. Open your own journal to use it.'
    message.scrollIntoView({block:'nearest'})
  }
  // Apply these restrictions before adding the interactive navigation and in-memory panels.
  for(const input of form.querySelectorAll('input[type=password],input[type=file]'))input.disabled=true
  for(const control of $('settingsBody').querySelectorAll('button,input[type=checkbox]'))control.onclick=unavailable
  // On phones the settings index and detail pane are never visible together.
  const feedback=$('appSettings').querySelector('[data-open-feedback]')
  const status=document.createElement('div'),note=document.createElement('p')
  status.setAttribute('role','status')
  note.id='sampleFeedbackNote'
  note.className='hint'
  status.append(note)
  $('appSettings').after(status)
  feedback.removeAttribute('aria-haspopup')
  feedback.setAttribute('aria-describedby',note.id)
  feedback.onclick=()=>{
    note.textContent='Feedback is unavailable in the sample. Exit the sample to send feedback from the welcome screen.'
    note.scrollIntoView({block:'nearest'})
  }
  $('logout').onclick=$('lockHere').onclick=()=>{
    $('lockNote').textContent='No account is open. To leave, close Settings and choose Sample → Exit sample.'
    $('lockNote').scrollIntoView({block:'nearest'})
  }
  $('privacyChats').onclick=async()=>{
    $('privacyError').textContent=''
    try{await chat.manageHistory(()=>$('options').open&&!$('privacyPanel').hidden,()=>{})}
    catch(error){$('privacyError').textContent=error.message}
  }
  $('target').onchange=()=>{
    const drive=$('target').value==='drive'
    $('drivePassBox').hidden=$('linkSettings').hidden=!drive
    $('switchHint').textContent=drive?'Google Drive is unavailable in the sample.':'Edits stay in memory until you reload.'
  }
  $('provider').value=providerFor(store.modelSettings().model)
  $('provider').onchange=()=>{
    const provider=$('provider').value
    $('keyBox').hidden=$('aiCost').hidden=provider==='none'
    $('apiKeyLabel').textContent=provider==='gemini'?'Gemini API key':'OpenAI API key'
    $('apiKey').placeholder='Unavailable in the sample'
    settings.status('aiSettings',provider==='none'?'Manual only':'Not connected')
  }
  $('backgroundAI').disabled=$('updateMode').disabled=true
  $('processingStatus').textContent='Connect a personal OpenAI key to enable this option.'
  $('installStatus').textContent='The sample requires a connection.'
  $('appUpdates').hidden=false
  $('foodChoice').onclick=()=>settings.go('featureSettings')
  $('mealMode').onchange=async()=>{
    const field=$('mealMode')
    field.disabled=true
    try{
      await store.api('meal-mode',{mode:field.value,previous:store.mealMode()})
      $('mealModeStatus').textContent='Saved for this visit.'
    }catch(error){$('mealModeStatus').textContent=error.message}
    finally{field.disabled=false;guidance()}
  }
  function guidance(){
    const field=$('mealMode')
    field.value=store.mealMode()
    settings.status('guidanceSettings',field.selectedOptions[0].textContent)
    $('foodModel').textContent='Food logging · '+modelLabel(store.featureModel('food'))
  }
  let panel,budget=readBudget([])
  const settings=settingsNavigation({
    icon,canLeave:()=>panel?.canLeave()??true,
    enter(id){
      if(id==='yourData'){
        $('target').value='local'
        $('target').onchange()
      }
      if(id==='reviewSettings')showReviewSettings($(id),null,false)
      if(id==='featureSettings')panel=featurePanel($(id),{store})
      if(id==='usageSettings')panel=usagePanel($(id),{
        records:()=>[],budget:()=>budget,saveBudget:next=>{budget=next}
      })
    },
    leave(id){
      if(id==='privacyPanel')for(const group of $(id).querySelectorAll('details[open]'))group.open=false
      if(panel){$(id).replaceChildren();panel=null}
    }
  })
  $('dataRoutes').ontoggle=()=>{
    if(!$('dataRoutes').open)return
    void renderRoutes([['Journal','In memory until reload'],['AI requests','Off'],['Drive services','Not connected']],
      false,()=>({meal:false,chat:false}),()=>({limit:0}))
  }
  $('enrollRecovery').disabled=true
  $('recoveryStatus').textContent='Sample only'
  privacyShortcuts(settings.go)
  for(const [id,status] of Object.entries({
    yourData:'In memory',privacyPanel:deviceName+' off',featureSettings:'On demand',
    usageSettings:'$0.00',reviewSettings:'Ask every time',repairSettings:'Local only',processingSettings:'Unavailable',
    photoSettings:'0 MB',offlineSettings:'Online only'
  }))settings.status(id,status)
  $('provider').onchange()
  return id=>{
    guidance()
    note.textContent=$('lockNote').textContent=$('mealModeStatus').textContent=''
    settings.open(id)
  }
}
