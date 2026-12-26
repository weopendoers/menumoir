import {geminiUsage,usageLabel} from './token-usage.mjs'
import {streamChat} from './chat-stream.mjs'
import {requestBody,defaultModel,geminiNames,estimate} from './api.mjs'

export function geminiBody(input){
  if(!Object.hasOwn(geminiNames,input.model))throw Error('Choose a Gemini model.')
  const request=requestBody({...input,model:defaultModel})
  const parts=typeof request.input==='string'?[{text:request.input}]:
    request.input[0].content.map(item=>item.type==='input_text'?{text:item.text}:
      {inlineData:{mimeType:'image/jpeg',data:item.image_url.split(',')[1]}})
  return {
    ...(request.instructions?{systemInstruction:{parts:[{text:request.instructions}]}}:{}),
    contents:[{role:'user',parts}],
    generationConfig:{responseMimeType:'application/json',responseJsonSchema:request.text.format.schema,
      maxOutputTokens:request.max_output_tokens,thinkingConfig:{thinkingLevel:request.reasoning.effort.toUpperCase()}}
  }
}
export function validateGeminiKey(value){
  const start=typeof value==='string'&&!value.startsWith('sk-')
  if(start&&/^[A-Za-z0-9_-]{1,19}$/.test(value))throw Error('This key is too short. Copy the whole key from Google AI Studio and paste it here.')
  if(!start||!/^[A-Za-z0-9_-]{20,450}$/.test(value))throw Error('That doesn’t look like a Google Gemini API key. Copy the whole key from Google AI Studio and paste it here.')
}
export function gemini(request=fetch){
  let version=0,key='',usage=''
  function configure(value){
    validateGeminiKey(value)
    if(key!==value)version++
    key=value;usage=''
  }
  const chat=(input,options)=>streamChat(request,key,input,options,'gemini')
  async function run(input,{onUsage,onDispatch}={}){
    if(!key)throw Error('Add a Gemini API key under Settings → AI.')
    const body=geminiBody(input)
    const url='https://generativelanguage.googleapis.com/v1beta/models/'+input.model+':generateContent'
    let response
    try{
      const pending=request(url,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
        headers:{'x-goog-api-key':key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(100000)})
      onDispatch?.()
      response=await pending
    }catch{throw Error('Could not reach Gemini. Check usage before retrying.')}
    const result=await response.json().catch(()=>null)
    const tokens=geminiUsage(result?.usageMetadata)
    if(tokens)onUsage?.(tokens)
    usage=usageLabel(input.model,tokens)
    if(response.status===429)throw Error('Gemini quota or rate limit reached.')
    if(!response.ok)throw Error('Gemini did not accept this request (error '+response.status+'). Check your key, or choose another model in Settings → AI.')
    const candidate=result?.candidates?.[0]
    if(!candidate||candidate.finishReason!=='STOP')throw Error('Gemini did not complete the response.')
    const text=candidate.content?.parts?.filter(p=>!p.thought).map(p=>p.text).join('')
    try{
      return {...estimate(200,{status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]},input.summary===true,input.targets===true,!!input.meal,input),usage}
    }catch(e){e.message=e.message.replaceAll('OpenAI','Gemini');throw e}
  }
  return {credentialVersion:()=>version,chat,ready:()=>!!key,configure,run,usage:()=>usage,clear:()=>{version++;key=usage=''}}
}
