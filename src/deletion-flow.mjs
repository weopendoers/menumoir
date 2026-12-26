// Shared by both entry routes. The deletion ticket can only resume the
// confirmed operation. Ordinary Drive grants never enter this checkpoint.
export const deletionKey='menumoir:pending-deletion:v1'
const nextPhase={begin:'server',server:'browser'}
const changed=()=>Error('Deletion changed in another tab. Reopen the deletion status.')

export function pendingDeletion(storage){
  const value=storage.getItem(deletionKey)
  if(!value)return null
  const job=JSON.parse(value)
  if(!job||typeof job.slot!=='string'||typeof job.id!=='string'||
    !['data','account'].includes(job.kind)||!['begin','server','browser'].includes(job.phase))
    throw Error('Could not read the pending deletion.')
  return job
}

export function startDeletion(storage,{slot,account,drive,kind,plans,localRecovery=false,driveStays=false},id=crypto.randomUUID()){
  if(pendingDeletion(storage))throw Error('Finish the pending deletion first.')
  const job={id,slot,account,drive,kind,plans,localRecovery,...(driveStays&&{driveStays}),phase:drive?'begin':'browser'}
  storage.setItem(deletionKey,JSON.stringify(job))
  return job
}

export const deletionApplies=(job,slot,account)=>!!job&&
  (job.slot===slot||!!job.account&&job.account===account)

export async function finishDeletion(storage,job,steps){
  const check=()=>{
    const pending=pendingDeletion(storage)
    if(pending?.id!==job.id||pending.phase!==job.phase)throw changed()
  }
  check()
  while(job.phase!=='browser'){
    const result=await steps[job.phase](job,check)
    check()
    const phase=result?.finished?'browser':nextPhase[job.phase]
    const receipt=result?.receipt??job.receipt
    job={...job,phase,...(receipt&&{receipt}),...(result?.deletionTicket&&{deletionTicket:result.deletionTicket})}
    storage.setItem(deletionKey,JSON.stringify(job))
  }
  await steps.browser(job,check)
  check()
  storage.removeItem(deletionKey)
  return job
}
