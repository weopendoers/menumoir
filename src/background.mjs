import {openAIUsage} from './token-usage.mjs'
import {endpoint} from './api.mjs'

// Only the personal OpenAI client opts in. Never resubmit a paid generation.
const failed=()=>Error('Could not recover the OpenAI response. Check usage before retrying.')
function resource(request,key,id,method,signal){
  if(typeof id!=='string'||!/^resp_[A-Za-z0-9_-]{1,240}$/.test(id))throw failed()
  const url=endpoint+'/'+id+(method==='POST'?'/cancel':'')
  const timeout=AbortSignal.timeout(15000)
  return request(url,{method,credentials:'omit',redirect:'error',cache:'no-store',
    signal:signal?AbortSignal.any([signal,timeout]):timeout,headers:{Authorization:'Bearer '+key}})
}
function pause(ms,signal){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const stop=()=>{clearTimeout(timer);reject(signal.reason)}
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve()},ms)
    signal?.addEventListener('abort',stop,{once:true})
  })
}
export async function retrieve(request,key,id,signal,onUsage,log){
  try{
    const result=await poll(request,key,id,signal,onUsage)
    log?.('retrieved')
    return result
  }catch(error){log?.('retrieveFailed');throw error}
}
async function poll(request,key,id,signal,onUsage){
  // A frozen page may resume long after the response was completed.
  for(let i=0;i<120;i++){
    if(i)await pause(Math.min(4000,750*i),signal)
    signal?.throwIfAborted()
    let response
    try{response=await resource(request,key,id,'GET',signal)}
    catch{signal?.throwIfAborted();if(i<3)continue;throw failed()}
    if(response.status===429||response.status>=500)continue
    if(!response.ok)throw failed()
    const reply=await response.json().catch(()=>null)
    if(reply?.id!==id)throw failed()
    if(reply.status==='completed')return reply
    if(!['queued','in_progress'].includes(reply.status)){
      const tokens=openAIUsage(reply.usage)
      if(tokens)onUsage?.(tokens)
      throw failed()
    }
  }
  throw failed()
}
export async function release(request,key,id,cancel=false,log){
  if(!id)return
  // A failed cancel should not prevent a separate cleanup attempt.
  if(cancel)try{await resource(request,key,id,'POST')}catch{}
  log?.('deletion')
  let acknowledged=false
  try{
    const response=await resource(request,key,id,'DELETE')
    if(response.ok){
      const result=await response.json()
      acknowledged=result?.id===id&&result.deleted===true
    }
  }catch{}
  log?.(acknowledged?'deleted':'deletionFailed')
  return acknowledged
}
