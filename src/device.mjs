// Structured cloning preserves the non-extractable Web Crypto key. Never store the passphrase.
export function deviceKey(slot,action,keys){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('menumoir-device-v1',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('trusted')
    open.onerror=open.onblocked=()=>reject(Error('Device storage unavailable.'))
    open.onsuccess=()=>{
      const db=open.result
      try{
        const tx=db.transaction('trusted',action==='get'?'readonly':'readwrite')
        const table=tx.objectStore('trusted')
        if(action==='put'&&(!keys?.key||keys.key.extractable))throw Error('Invalid device key.')
        const op=action==='get'?table.get(slot):action==='put'?table.put(keys,slot):table.delete(slot)
        tx.oncomplete=()=>resolve(op.result)
        tx.onabort=()=>reject(Error('Could not update trusted device.'))
      }catch(error){reject(error)}finally{db.close()}
    }
  })
}
