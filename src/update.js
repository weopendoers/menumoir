import {requestChoice} from './updates.mjs'
import {appVersion} from './versions.mjs'

const status=document.querySelector('[role=status]'),previous=document.getElementById('previous')
const build=app=>'version '+appVersion(app)+' · Build '+app.build
async function recovery(){
  const service=navigator.serviceWorker
  if(!service?.controller){
    status.textContent='No installed app controls here. Open Menumoir online to install.'
    return
  }
  const state=await requestChoice(service.controller,'status')
  const available=state.previous?.compatibility===state.current.compatibility
  status.textContent='Current '+build(state.current)+'. '+(state.planned?'A change is scheduled.':
    available?'Previous '+build(state.previous)+'. Switching back enables manual checks.':'No compatible previous build saved.')
  previous.hidden=!state.planned&&!available
  if(state.planned)previous.textContent='Cancel version change'
  previous.onclick=async()=>{
    previous.disabled=true
    try{
      await requestChoice(service.controller,state.planned?'cancel':'rollback',state,{hash:state.previous?.hash})
      status.textContent=state.planned?'Version change canceled. Reopen this page to review saved builds.':'Verified. The previous version will open on the next launch.'
      previous.hidden=true
    }catch(e){status.textContent=e.message}
    finally{previous.disabled=false}
  }
}
recovery().catch(e=>{status.textContent=e.message})
