// A scoped proof lets the owner check or revoke recovery without sharing
// the journal key. The same journal version may exist in two storage modes.
export async function journalRecoveryProof(account,storage,{salt,raw}){
  const decoded=Uint8Array.from(atob(raw),c=>c.charCodeAt(0))
  const key=await crypto.subtle.importKey('raw',decoded,{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const context=new TextEncoder().encode(JSON.stringify(['Menumoir recovery owner v2',account,storage,salt]))
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,context))))
}
