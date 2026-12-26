import {geminiNames,modelNames} from './api.mjs'
// Never forward provider metadata wholesale. Missing fields remain unknown,
// including reasoning, which is already part of the output count.
const count=n=>Number.isSafeInteger(n)&&n>=0

export function normalizeUsage(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return
  const usage={}
  for(const key of ['input','output','reasoning','cached','write','total']){
    const n=value[key]
    if(n==null)continue
    if(!count(n))return
    usage[key]=n
  }
  const {input,output,reasoning,cached=0,write=0,total}=usage
  const minimum=(input??cached+write)+(output??reasoning??0)
  if(!Object.keys(usage).length||reasoning>output||cached+write>input||
    !count(minimum)||minimum>total)return
  if(input!=null&&output!=null){
    if(total!=null&&total!==input+output)return
    usage.total=input+output
  }
  return usage
}

export function openAIUsage(u){
  return normalizeUsage({input:u?.input_tokens,output:u?.output_tokens,
    reasoning:u?.output_tokens_details?.reasoning_tokens,cached:u?.input_tokens_details?.cached_tokens,
    write:u?.input_tokens_details?.cache_write_tokens,total:u?.total_tokens})
}

export function geminiUsage(u){
  if(!u)return
  const {promptTokenCount:input,candidatesTokenCount:visible,thoughtsTokenCount:reasoning,
    cachedContentTokenCount:cached,totalTokenCount:total}=u
  if(visible!=null&&!count(visible))return
  // Gemini reports thoughts separately. Menumoir does not enable tools.
  // With an omitted breakdown the total can still identify all output.
  const output=count(visible)&&count(reasoning)?visible+reasoning:
    count(total)&&count(input)&&!u.toolUsePromptTokenCount?total-input:undefined
  if(visible>output)return
  return normalizeUsage({input,output,reasoning,cached,total})
}

// Token counts are on the Usage & cost screen, next to what they cost.
export function usageLabel(model,tokens){
  if(tokens?.input==null||tokens.output==null)return ''
  return (modelNames[model]||geminiNames[model]||model)+' · Details in Usage & cost'
}
