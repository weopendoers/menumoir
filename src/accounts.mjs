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
    if(saved&&(saved.account&&saved.account!==id||saved.anchor&&!files.some(f=>f.id===saved.anchor)))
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
  return {previous,slotFor,choose,remember,back,hasSaved}
}

// Trusted devices can renew access with a sealed ticket. Bind it to this
// journal and storage slot. The OAuth grant never enters a backup or Drive.
export async function keepGrant(storage,slot,keys,grant){
  const name=slot+':grant'
  if(!grant||!keys||(!grant.ticket&&grant.until<=Date.now()))return storage.removeItem(name)
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=s=>new TextEncoder().encode(s)
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(name)},keys.key,bytes(JSON.stringify(grant)))
  storage.setItem(name,JSON.stringify({iv:[...iv],cipher:[...new Uint8Array(cipher)]}))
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
