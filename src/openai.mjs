import {streamChat} from './chat-stream.mjs'
import {endpoint,requestBody,estimate,validateKey} from './api.mjs'

// The key lives only in this closure and is never part of journal state.
export function openAI(request=fetch){
  let key='',usage=''
  function clear(){key='';usage=''}
  function configure(value){key=validateKey(value);usage=''}
  const chat=(input,options)=>streamChat(request,key,input,options,'openai')
  async function run(input){
    if(!key)throw Error('Add a dedicated project key under Storage and AI.')
    const payload=requestBody(input)
    let response
    try{
      response=await request(endpoint,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal:AbortSignal.timeout(100000)})
    }catch{throw Error('No response was available from OpenAI. Check your connection and key. Review API usage before retrying.')}
    const body=response.status===200?await response.json():null
    const u=body?.usage
    usage=Number.isFinite(u?.input_tokens)&&Number.isFinite(u?.output_tokens)?
      payload.model+' · '+u.input_tokens+' input tokens · '+u.output_tokens+' output tokens'+
      (u.output_tokens_details?.reasoning_tokens?' (including '+u.output_tokens_details.reasoning_tokens+' reasoning)':''):''
    return {...estimate(response.status,body,input.summary===true,input.targets===true),usage}
  }
  return {chat,run,configure,clear,ready:()=>!!key,usage:()=>usage}
}
