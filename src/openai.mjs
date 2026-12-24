import {openAIUsage,usageLabel} from './token-usage.mjs'
import {activityScope} from './activity-scope.mjs'
import {retrieve,release} from './background.mjs'
import {streamChat} from './chat-stream.mjs'
import {endpoint,requestBody,estimate,validateKey} from './api.mjs'

// The key lives only in this closure and is never part of journal state.
export function openAI(request=fetch,{backgroundByDefault=false,backgroundSetting}={}){
  let version=0,key='',usage='',background=backgroundByDefault
  // A configured journal owns its preference independently of key rotation.
  const useRecovery=()=>backgroundSetting?.()??background
  function clear(){version++;key='';usage='';background=backgroundByDefault}
  function configure(value){validateKey(value);if(key!==value)version++;key=value;usage=''}
  const chat=(input,options)=>streamChat(request,key,input,{...options,background:useRecovery()&&!options.temporary},'openai')
  async function run(input,{useBackground=useRecovery(),onUsage,onDispatch}={}){
    if(!key)throw Error('Add a dedicated project key under Settings → AI.')
    const payload=requestBody(input),credential=key,log=useBackground?activityScope():undefined
    if(useBackground)Object.assign(payload,{background:true,store:true})
    let response
    try{
      const pending=request(endpoint,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal:AbortSignal.timeout(100000)})
      onDispatch?.()
      response=await pending
    }catch{throw Error('No response was available from OpenAI. Check your connection and key. Review API usage before retrying.')}
    let body=await response.json().catch(()=>null)
    if(payload.background&&body&&response.ok){
      const {id}=body
      try{
        if(['queued','in_progress'].includes(body.status))body=await retrieve(request,credential,id,undefined,onUsage,log)
      }finally{void release(request,credential,id,false,log)}
    }
    const tokens=openAIUsage(body?.usage)
    if(tokens)onUsage?.(tokens)
    usage=usageLabel(payload.model,tokens)
    return {...estimate(response.status,body,input.summary===true,input.targets===true,!!input.meal,input),usage}
  }
  return {credentialVersion:()=>version,chat,run,configure,clear,setBackground:on=>background=on===true,background:useRecovery,ready:()=>!!key,usage:()=>usage}
}
