const addressName=':address'
// At most two characters of the name, and never all of it.
export function shortAddress(label){
  const [,name,domain]=/^([^@\s]+)@([^@\s]+)$/.exec(label||'')||[]
  if(!domain)return ''
  const letters=[...name]
  return letters.slice(0,Math.min(2,letters.length-1)).join('')+'…@'+domain
}
export const keptAddress=(storage,key)=>storage.getItem(key+addressName)||''

// The legacy slot stays in place, including unuploaded edits. Only a matching
// Drive file ID can claim an older journal without an account identifier.
export function profiles(root,storage){
  const read=key=>JSON.parse(storage.getItem(key)||'null')
  const valid=key=>key===root||typeof key==='string'&&key.startsWith(root+':account:')&&/^[a-f0-9]{64}$/.test(key.slice(root.length+9))
  const previous=()=>{
    const key=storage.getItem(root+':active')
    return valid(key)&&storage.getItem(key)?key:root
  }
  // A new Drive account can share this browser with an older, inactive journal.
  function hasSaved(){
    try{
      for(let i=0;i<storage.length;i++)if(valid(storage.key(i)))return true
      return false
    }catch{return true}
  }
  const slotFor=(id,files)=>{
    if(!/^[a-f0-9]{64}$/.test(id))throw Error('Could not identify this Drive account.')
    const legacy=read(root)
    const matches=s=>s?.anchor&&files.some(f=>f.id===s.anchor)
    return legacy?.account===id||(!legacy?.account&&matches(legacy))?root:root+':account:'+id
  }
  const choose=(id,files)=>{
    const key=slotFor(id,files)
    const saved=read(key)
    // The verified account claims its own copy, also when Drive has other files
    // now. Sync joins them only if the key of this copy opens them.
    if(saved&&(saved.account?saved.account!==id:saved.anchor&&!files.some(f=>f.id===saved.anchor)))
      throw Error('The linked file is missing from Drive. Open your saved copy offline and export a backup.')
    return key
  }
  function remember(key){
    if(!valid(key)||!storage.getItem(key))throw Error('Unknown journal.')
    const from=previous()
    if(from!==key&&storage.getItem(from))storage.setItem(root+':return',from)
    storage.setItem(root+':active',key)
  }
  function back(current){
    // Before unlocking, the last active slot is still the source. After
    // unlocking, the return pointer keeps account-to-account switches reversible.
    return [previous(),storage.getItem(root+':return'),root]
      .find(key=>key!==current&&valid(key)&&storage.getItem(key))
  }
  const saved=key=>valid(key)&&!!storage.getItem(key)
  // Addresses are kept only while two journals need telling apart, and only
  // for a journal that is here and in Drive. Returns whether one may be kept.
  function pruneAddresses(){
    const keys=Array.from({length:storage.length},(_,i)=>storage.key(i))
    const several=keys.filter(saved).length>1
    for(const name of keys)if(name?.endsWith(addressName)){
      const key=name.slice(0,-addressName.length)
      if(valid(key)&&(!several||read(key)?.mode!=='drive'))storage.removeItem(name)
    }
    return several
  }
  function keepAddress(key,label){
    const short=pruneAddresses()&&valid(key)&&read(key)?.mode==='drive'&&shortAddress(label)
    if(short&&storage.getItem(key+addressName)!==short)storage.setItem(key+addressName,short)
  }
  return {pruneAddresses,keepAddress,saved,previous,slotFor,choose,remember,back,hasSaved}
}

// Tell locked journals apart by a shortened address, if one is kept. Without it,
// or when two look the same, add when this browser last checked them in Drive.
export function journalName(storage,key){
  const read=name=>{try{return JSON.parse(storage.getItem(name))}catch{return null}}
  const saved=read(key),proof=read(key+':verification')
  if(saved?.mode!=='drive')return 'journal kept only in this browser'
  const address=keptAddress(storage,key)
  const same=address&&Array.from({length:storage.length},(_,i)=>storage.key(i))
    .some(name=>name!==key+addressName&&name?.endsWith(addressName)&&storage.getItem(name)===address)
  if(address&&!same)return 'Google Drive journal of '+address
  const at=proof?.at&&proof.anchor===saved.anchor&&new Date(proof.at)
  return 'Google Drive journal'+(address&&' of '+address)+(at&&Number.isFinite(at.getTime())?', last synced here '+
    at.toLocaleString([],{dateStyle:'medium',timeStyle:'short'}):'')
}
export const otherAccount=({label,empty,last})=>
  'You chose '+label+'. The journal you used here last ('+last+') belongs to a different Google account.\n\n'+
  (empty?label+' has no Menumoir journal yet. Start a new one there?':'Open the journal of '+label+' instead?')+
  '\n\nYour last journal stays in this browser, unchanged.'

export function joinQuestion({label,there,here,theirPassword}){
  const meals=n=>(n||'no')+(n===1?' meal':' meals')
  return label+' already has a journal with '+meals(there)+'.\n\nJoin it with the '+meals(here)+' here? Both become one journal, in this browser and in Google Drive.'+
    (theirPassword?' The Password you just entered will open it.':'')+' You cannot separate them again.\n\nChoose Cancel to keep them apart or to use another account.'
}

// Unlocking can renew Drive access with a sealed ticket. Bind it to this
// journal and storage slot. The OAuth grant never enters a backup or Drive.
export async function keepGrant(storage,slot,keys,grant,wanted=()=>true){
  const name=slot+':grant'
  if(!grant||!keys||(!grant.ticket&&grant.until<=Date.now()))return storage.removeItem(name)
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=s=>new TextEncoder().encode(s)
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(name)},keys.key,bytes(JSON.stringify(grant)))
  if(wanted())storage.setItem(name,JSON.stringify({iv:[...iv],cipher:[...new Uint8Array(cipher)]}))
}
export async function takeGrant(storage,slot,keys){
  const name=slot+':grant'
  const value=storage.getItem(name)
  if(!value)return
  try{
    const {iv,cipher}=JSON.parse(value)
    const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(iv),additionalData:new TextEncoder().encode(name)},keys.key,new Uint8Array(cipher))
    const grant=JSON.parse(new TextDecoder().decode(clear))
    if(grant.ticket||grant.until>Date.now()&&grant.token)return grant
  }catch{}
  storage.removeItem(name)
}
