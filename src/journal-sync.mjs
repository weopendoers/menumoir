import {historyExtends,mergeHistory} from './core.mjs'

// Drive works on a snapshot outside the edit queue. Only the local commit
// shares the queue with saves. A session change invalidates outstanding replies.
export function journalSync({serial,history,exchange,commit,failed,updated}){
  let active
  function request(interactive=false){
    if(active){
      active.requested=true
      active.interactive ||= interactive
      return active.promise
    }
    const job=active={requested:false,interactive}
    const current=()=>job===active
    const check=()=>{
      if(!current())throw Error('Journal session changed.')
    }
    async function run(){
      try{
        do{
          check()
          job.requested=false
          const allowSelection=job.interactive
          job.interactive=false
          const result=await exchange(history(),check,allowSelection)
          check()
          await serial(async()=>{
            check()
            const latest=history()
            const next=mergeHistory(latest,result.events)
            // A local completion can arrive while a legacy copy is syncing.
            const pending=historyExtends(result.events,next)
            await commit(next,result,pending)
            if(pending)job.requested=true
          })
        }while(current()&&job.requested)
      }catch(error){
        if(current())failed(error)
      }finally{
        if(current()){
          active=null
          updated()
        }
      }
    }
    job.promise=Promise.resolve().then(run)
    return job.promise
  }
  return {request,running:()=>!!active,cancel:()=>{active=null}}
}

// Only a fresh inventory and merge can retry a journal exchange. Temporary
// failures retry with growing waits until they end. Any other error pauses
// until the person acts, because a retry could do harm.
export function syncRetries(request,clock=globalThis){
  const delays=[15,30,60,120,300,600]
  let attempts=0,timer,paused=false
  function reset(){
    clock.clearTimeout(timer)
    timer=undefined
    attempts=0
    paused=false
  }
  function failed(error){
    if(paused||timer!==undefined)return
    if(!error.retryable){
      paused=true
      return
    }
    const seconds=delays[Math.min(attempts++,delays.length-1)]
    timer=clock.setTimeout(()=>{
      timer=undefined
      request()
    },seconds*1000)
    return seconds
  }
  // A new save or connection ends the wait, but never a pause.
  function wake(){
    clock.clearTimeout(timer)
    timer=undefined
  }
  return {failed,reset,wake,blocked:()=>paused||timer!==undefined}
}

// Between full checks, a visible, caught-up journal only needs a hint that
// another device wrote something. A hint can request a sync, never confirm one.
export function journalWatch({current,changed,refresh,failed}){
  let checking=false
  return async function probe(){
    if(checking)return
    const session=current()
    if(!session)return
    checking=true
    try{
      if(await changed(session)&&current()===session)refresh()
    }catch(error){
      if(current()===session)failed(error)
    }finally{checking=false}
  }
}
