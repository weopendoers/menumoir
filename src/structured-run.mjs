import {referenceOnly} from './meal-references.mjs'
import {prepareSend} from './ai-review.mjs'
import {providerFor,readResult} from './api.mjs'
import {formatter,repairSource,unusable} from './response-repair.mjs'

function formatInput(input,source){
  const {guidanceMode,includeProfile,weeklyFoods,targetRanges}=input
  const kind=input.targets?'targets':input.summary?'summary':input.meal?'update':'meal'
  return {source,kind,guidanceMode,includeProfile,weeklyFoods,targetRanges,leftovers:!!input.afterPhotos,
    ...(input.references?.length?{withReferences:true,referenceOnly:referenceOnly(input)}:{})}
}

// One journal operation (and at most one report reservation), with a
// separate budget check, usage row and credential check for each generation.
export async function runStructured(input,{api,meter,feature,automatic,enabled,validate,preferences,review,dispatch,drive,beforeSend}){
  input=structuredClone(input)
  const provider=providerFor(input.model),vip=!!api.managed
  const credential=api.credentialVersion?.()
  let recorded=true
  async function send(data,phase){
    const {model,effort}=data
    const guard=()=>{
      validate(phase)
      if(!recorded||credential!==api.credentialVersion?.())
        throw Error('AI access or usage changed. Check usage before trying again.')
    }
    const options=await prepareSend(data,{api,feature,phase,enabled,automatic,drive,guard,preferences,review,dispatch,
      records:()=>meter.state().records})
    // Meal references use a read-only version check, unlike the one-time
    // report reservation. Repeat it on retry and after queued usage writes.
    const validateRequest=()=>{guard();options.checkReview?.()}
    const recheck=data.references?.length&&beforeSend
    if(beforeSend&&(!phase||recheck))await beforeSend()
    return meter.track({model,effort,provider,feature,automatic,vip,phase},async onUsage=>{
      if(recheck){await recheck();validateRequest()}
      let answer
      try{answer=await api.run(data,{...options,onUsage,allowRepair:enabled&&!phase})}
      catch(error){options.onResult(false);throw error}
      options.onResult(true)
      if(phase!=='reformat')return answer
      if(answer.verdict==='unusable'&&answer.result===null)return null
      if(answer.verdict!=='formatted'||!answer.result)throw unusable()
      return {...readResult(answer.result,input),usage:answer.usage}
    },{validate:validateRequest,onUnrecorded:()=>{recorded=false}})
  }
  let source
  try{return await send(input)}
  catch(error){
    source=repairSource(error)
    if(!enabled||!source)throw error
  }
  const reformat=formatInput(input,source)
  const fixed=await send({model:formatter[provider],effort:'low',reformat},'reformat')
  // Never loop, including on a malformed repair or an invalid final answer.
  if(fixed!==null)return fixed
  return send(input,'retry')
}
