import {createCounts} from './counts.mjs'
import {maximumSuffix} from './maximum-privacy.mjs'
import {deletionKey} from './deletion-flow.mjs'

// Only the personal journal loads this module. The sample shares the disabled markup.
export function usageCounts({active,restricted},w=globalThis){
  const $=id=>w.document.getElementById(id)
  let existing=true
  const counts=createCounts({product:'menumoir',allowed:()=>active()&&!restricted(),
    existing:()=>existing,changed:refresh},w)
  const basic=$('countsBasic'),returns=$('countsEnabled'),status=$('countsStatus'),decline=$('countsDecline')
  function refresh(){
    const blocked=restricted()
    if(blocked&&!counts.clearFailed())counts.clear()
    basic.checked=counts.basic()
    returns.checked=counts.optedIn()
    const available=!counts.clearFailed()&&counts.canEnable()
    decline.hidden=!counts.canDecline()
    const checking=counts.pending()&&available&&!decline.hidden
    basic.disabled=checking||!basic.checked&&!available
    returns.disabled=!returns.checked&&(!basic.checked||!available)
    const paused=basic.checked?!available:returns.checked
    $('countsState').textContent=checking?'Checking…':paused?'Paused':returns.checked?'Both':basic.checked?'Basic':'Off'
    status.textContent=counts.clearFailed()?'Sharing paused here. Check browser storage and turn this off again.':
      blocked?'Off while any journal here uses Maximum Privacy.':
      checking?'Checking whether basic counts apply here…':
      returns.checked&&!basic.checked?'Return visits paused here. You can still turn them off.':
      !basic.checked&&decline.hidden?'Off in this browser.':
      available?'':basic.checked?'Paused here. You can still turn off sharing for this browser.':
      'Sharing is unavailable on this page or with your browser settings.'
  }
  decline.onclick=()=>{counts.clear();refresh()}
  for(const [box,save] of [[basic,counts.setBasic],[returns,counts.setEnabled]])box.onchange=()=>{
    const on=box.checked
    const saved=save(on)
    refresh()
    if(on&&!saved)status.textContent='Could not turn on sharing. Check browser storage and privacy settings.'
  }
  $('usageCounts').ontoggle=refresh
  w.addEventListener('storage',event=>{
    if(event.key===deletionKey&&event.newValue)counts.clear()
    if(!event.key||event.key.endsWith(maximumSuffix)||$('options').open)refresh()
  })
  return {
    canDefault:()=>!restricted()&&counts.canDefault(),
    start(skip){
      // Only successful first-time setup can supply a choice. A previous
      // withdrawal on older versions left no preference to distinguish it.
      existing=skip!==false
      if(skip===true||restricted())counts.clear()
      counts.start()
      refresh()
    },
    record:counts.record,clear:counts.clear,refresh
  }
}
