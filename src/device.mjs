// Read and conditionally replace in one transaction. A normal trust, lock or
// recovery operation must never downgrade a passkey enrolled by another tab.
export function deviceUpdate(record,action,keys,revision){
  if(action==='delete'){
    if(revision&&record?.revision!==revision)throw Error('Device protection changed. Reopen your journal.')
    if(!record?.verifier)return
    const {id,input,verifier}=record
    return {id,input,verifier,revision:crypto.randomUUID()}
  }
  if(record?.revision!==revision)throw Error('Device protection changed. Reopen your journal.')
  if(action==='protect'&&keys?.verifier&&keys.wrapped&&keys.revision&&!keys.key)return keys
  // Disabling device verification must not leave an automatically usable key.
  if(action==='forget'&&record?.verifier&&revision)return
  throw Error('Invalid device key.')
}
export function deviceKey(slot,action,keys,revision){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('menumoir-device-v1',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('trusted')
    let failed=false
    open.onerror=open.onblocked=()=>{failed=true;reject(Error('Device storage unavailable.'))}
    open.onsuccess=()=>{
      const db=open.result
      if(failed)return db.close()
      try{
        const tx=db.transaction('trusted',action==='get'?'readonly':'readwrite')
        const table=tx.objectStore('trusted')
        const op=table.get(slot)
        if(action!=='get')op.onsuccess=()=>{
          try{
            const next=deviceUpdate(op.result,action,keys,revision)
            if(next)table.put(next,slot)
            else table.delete(slot)
          }catch(error){tx.abort();reject(error)}
        }
        tx.oncomplete=()=>resolve(op.result)
        tx.onabort=()=>reject(Error('Could not update trusted device.'))
      }catch(error){reject(error)}finally{db.close()}
    }
  })
}
