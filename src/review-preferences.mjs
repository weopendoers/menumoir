import {maximumState} from './maximum-privacy.mjs'

import {reviewGroups} from './review-settings.mjs'
const providers={openai:'OpenAI',gemini:'Gemini',vip:'VIP'}
export const reviewPrefix=':ai-review:'

function group(input,feature,phase){
  if(feature==='chat')return
  if(phase)return phase==='reformat'||phase==='retry'?phase:undefined
  if(feature==='test'||feature==='targets')return feature
  if(input.summary)return 'report'
  if(feature==='food'||feature==='followUp')return 'food'
}

// One local entry per choice. Never store the prompt, credentials or journal content.
export function reviewPreferences(storage,slot,drive){
  const key=id=>slot+reviewPrefix+id
  function read(id){
    const {enabled,epoch}=maximumState(storage,slot)
    if(enabled)return
    try{
      const raw=storage.getItem(key(id))
      if(!raw)return
      const [provider,background,cloud,generation]=JSON.parse(raw)
      if(typeof provider!=='string'||!Object.hasOwn(providers,provider)||typeof background!=='boolean'||typeof cloud!=='boolean'||
         generation!==(epoch??null)||raw!==JSON.stringify([provider,background,cloud,generation]))return
      return {raw,label:providers[provider]+(background?' · Background':'')+(cloud?' · Drive':' · Local')}
    }catch{}
  }
  function choice(input,feature,phase,route){
    const id=group(input,feature,phase)
    const {enabled,epoch}=maximumState(storage,slot)
    if(!id||enabled)return
    const value=JSON.stringify([route.provider,route.background,drive,epoch??null])
    const skip=read(id)?.raw===value
    return {label:reviewGroups[id],skip,
      check(){
        if(skip&&read(id)?.raw!==value)throw Error('Review preference changed. Check usage before trying again.')
      },
      remember(){
        const current=maximumState(storage,slot)
        if(current.enabled||current.epoch!==epoch)throw Error('Privacy changed. Review the request again.')
        try{storage.setItem(key(id),value)}
        catch{throw Error('Could not save this choice. Leave “Don’t ask again” unchecked to send once.')}
      }
    }
  }
  function restore(id){
    try{storage.removeItem(key(id))}
    catch{throw Error('Could not restore the review. Check browser storage and try again.')}
  }
  return {read,choice,restore}
}
