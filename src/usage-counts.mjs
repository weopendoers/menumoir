import {createCounts} from './counts.mjs'
import {maximumSuffix} from './maximum-privacy.mjs'
import {deletionKey} from './deletion-flow.mjs'

// Only the personal journal loads this module. The sample shares the disabled markup.
export function usageCounts({active,restricted},w=globalThis){
  const $=id=>w.document.getElementById(id)
  const counts=createCounts({product:'menumoir',allowed:()=>active()&&!restricted()},w)
  const box=$('countsEnabled'),status=$('countsStatus')
  function refresh(){
    const blocked=restricted()
    if(blocked&&counts.optedIn())counts.clear()
    box.checked=counts.optedIn()
    const available=!counts.clearFailed()&&counts.canEnable()
    box.disabled=!box.checked&&!available
    $('countsState').textContent=box.checked?(available?'On':'Paused'):'Off'
    status.textContent=counts.clearFailed()?'Sharing paused here. Check browser storage and turn this off again.':
      blocked?'Off while any journal here uses Maximum Privacy.':
      available?'':box.checked?'Paused here. You can still turn off sharing for this browser.':
      'Sharing is unavailable on this page or with your browser settings.'
  }
  box.onchange=()=>{
    const on=box.checked
    const saved=counts.setEnabled(on)
    refresh()
    if(on&&!saved)status.textContent='Could not turn on sharing. Check browser storage and privacy settings.'
  }
  $('usageCounts').ontoggle=refresh
  w.addEventListener('storage',event=>{
    if(event.key===deletionKey&&event.newValue)counts.clear()
    if(!event.key||event.key.endsWith(maximumSuffix)||$('options').open)refresh()
  })
  return {
    start(){refresh();counts.start()},
    record:counts.record,clear:counts.clear,refresh
  }
}
