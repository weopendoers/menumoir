import {retrieve,release} from './background.mjs'
import {streamChat} from './chat-stream.mjs'
import {endpoint,requestBody,estimate,validateKey} from './api.mjs'

// The key lives only in this closure and is never part of journal state.
export function openAI(request=fetch,{backgroundByDefault=false,backgroundSetting}={}){
  let key='',usage='',background=backgroundByDefault
  // A configured journal owns its preference independently of key rotation.
  const useRecovery=()=>backgroundSetting?.()??background
  function clear(){key='';usage='';background=backgroundByDefault}
  function configure(value){key=validateKey(value);usage=''}
  const chat=(input,options)=>streamChat(request,key,input,{...options,background:useRecovery()&&!options.temporary},'openai')
  async function run(input,{useBackground=useRecovery()}={}){
    if(!key)throw Error('Add a dedicated project key under Settings → AI.')
    const payload=requestBody(input),credential=key
    if(useBackground)Object.assign(payload,{background:true,store:true})
    let response
    try{
      response=await request(endpoint,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal:AbortSignal.timeout(100000)})
    }catch{throw Error('No response was available from OpenAI. Check your connection and key. Review API usage before retrying.')}
    let body=response.status===200?await response.json():null
    if(payload.background&&body){
      const {id}=body
      try{
        if(body.status!=='completed')body=await retrieve(request,credential,id)
      }finally{void release(request,credential,id)}
    }
    const u=body?.usage
    usage=Number.isFinite(u?.input_tokens)&&Number.isFinite(u?.output_tokens)?
      payload.model+' · '+u.input_tokens+' input tokens · '+u.output_tokens+' output tokens'+
      (u.output_tokens_details?.reasoning_tokens?' (including '+u.output_tokens_details.reasoning_tokens+' reasoning)':''):''
    return {...estimate(response.status,body,input.summary===true,input.targets===true,!!input.meal,input),usage}
  }
  return {chat,run,configure,clear,setBackground:on=>background=on===true,background:useRecovery,ready:()=>!!key,usage:()=>usage}
}
