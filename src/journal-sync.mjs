import {mergeHistory} from './core.mjs'

// Drive works on a snapshot outside the edit queue. Only the local commit
// shares the queue with saves. A session change invalidates outstanding replies.
export function journalSync({serial,history,exchange,commit,failed,updated}){
  let active
  function request(){
    if(active){
      active.requested=true
      return active.promise
    }
    const job=active={requested:false}
    const current=()=>job===active
    const check=()=>{
      if(!current())throw Error('Journal session changed.')
    }
    async function run(){
      try{
        do{
          check()
          job.requested=false
          const result=await exchange(history(),check)
          check()
          await serial(async()=>{
            check()
            const latest=history()
            const next=mergeHistory(latest,result.events)
            // The union can contain local edits and remote edits even when
            // the two histories have the same length.
            const pending=next.length>result.events.length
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

// Only a fresh inventory and merge can retry a journal exchange. Timers,
// visibility events and new local saves share the same retry budget.
export function syncRetries(request,clock=globalThis){
  const delays=[15,30,60,120]
  let attempts=0,timer,paused=false
  function reset(){
    clock.clearTimeout(timer)
    timer=undefined
    attempts=0
    paused=false
  }
  function failed(error){
    if(paused||timer!==undefined)return
    if(!error.retryable||attempts>=delays.length){
      paused=true
      return
    }
    const seconds=delays[attempts++]
    timer=clock.setTimeout(()=>{
      timer=undefined
      request()
    },seconds*1000)
    return seconds
  }
  return {failed,reset,blocked:()=>paused||timer!==undefined}
}
