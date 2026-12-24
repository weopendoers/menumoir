import {cacheLocation,chatLocation} from './privacy-summary.mjs'

const $=id=>document.getElementById(id)
const groups={
  routeList:['Journal','Device access','AI requests','Auto Yummary'],
  storageRoutes:['Drive services','Password recovery','Membership']
}

// Keep controls outside the lists. Sync can refresh the values while a keyboard
// user is on a shortcut. Opening a destination never submits the settings form.
export function privacyShortcuts(go){
  for(const group of document.querySelectorAll('[data-privacy-tools]')){
    for(const id of group.dataset.privacyTools.split(' ')){
      const target=$(id),button=document.createElement('button')
      button.type='button'
      button.className='link'
      if(id==='privacyChats'){
        button.textContent='Chat history'
        button.setAttribute('aria-haspopup','dialog')
        button.onclick=()=>target.click()
      }else if(id==='activityPanel'){
        button.textContent='Review activity'
        button.setAttribute('aria-controls',id)
        button.onclick=()=>{
          target.open=true
          target.querySelector('summary').focus()
        }
      }else{
        button.textContent=target.dataset.title
        button.setAttribute('aria-controls',id)
        button.onclick=()=>go(id)
      }
      group.append(button)
    }
  }
}

export async function renderRoutes(rows,drive,photos,history){
  for(const id of ['routeList','storageRoutes','providerRoutes'])$(id).replaceChildren()
  function row(id,label,value){
    const term=document.createElement('dt'),text=document.createElement('dd')
    term.textContent=label
    text.textContent=value
    $(id).append(term,text)
    return text
  }
  for(const [label,value] of rows){
    const group=Object.keys(groups).find(id=>groups[id].includes(label))
    row(group||'providerRoutes',label,value)
  }
  async function inspect(label,read,format){
    // A late result can only update its original, possibly detached, node.
    const text=row('storageRoutes',label,'Checking…')
    try{text.textContent=format(await read())}
    catch{text.textContent=format(null)}
  }
  await Promise.all([
    inspect('Photo cache',photos,cacheLocation),
    inspect('Chat history',history,settings=>chatLocation(settings,drive))
  ])
}
