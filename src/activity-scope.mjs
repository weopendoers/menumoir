// One document, one active journal. Hand out only a fixed-event recorder,
// never a reference to the journal or the log contents.
export function activityScope(account){
  let record
  try{
    document.dispatchEvent(new CustomEvent('menumoir:activity-scope',{detail:{account,bind:fn=>{record=fn}}}))
  }catch{}
  return kind=>{
    try{return record?.(kind)}catch{} // A log failure must not block the operation.
  }
}
