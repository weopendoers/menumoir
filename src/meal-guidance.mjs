const limits={quick:0,balanced:1,detailed:2}
export const validGuidanceMode=value=>typeof value==='string'&&Object.hasOwn(limits,value)
function questionLimit(mode='balanced'){
  if(!validGuidanceMode(mode))throw Error('Choose a meal guidance mode.')
  return limits[mode]
}

const string={type:'string'}
const question={
  type:'object',additionalProperties:false,required:['question','choices','photo'],
  properties:{question:string,choices:{type:'array',maxItems:4,items:string},photo:string}
}

export function guidance(mode){
  const limit=questionLimit(mode)
  const ask=limit===0?'Do not ask optional questions or suggest photos.':
    (limit===1?'Ask at most one optional question, only if the answer would materially change the estimate. ':
      'Ask up to two useful questions. Also consider preparation, ingredients, labels and portion details. ')+
    'Prioritize the largest uncertainty, such as personal share of a shared dish, different amounts eaten of separate items, or drink additions. Avoid generic portion questions for a uniform meal. The reviewer can already scale the entire estimate to 25%, 50%, 75%, 150% or 200% locally. Skip what is already known. For clear meals return no questions. '+
    'Each question (max 160 characters) should offer up to four concrete quick choices (40 characters each) when useful. '+
    'If a photo would help, use photo to suggest exactly what to photograph and why (max 180 characters), e.g. the Nutrition Facts panel for sugar per serving, a side view for fillings or leftovers for portion eaten. Otherwise use an empty string. Never request identifying details.'
  return {
    properties:{
      mode:{type:'string',enum:['estimate','clarify']},change:string,
      assumptions:{type:'array',maxItems:5,items:string},
      ...(limit?{questions:{type:'array',maxItems:limit,items:question}}:{})
    },
    instructions:'Use mode estimate with empty change. For unrelated input set food false. If a meal is plausible but cannot be identified well enough to estimate, use clarify with just one short English question in change (max 160 characters), all amounts null and empty lists. '+
      'Otherwise give the best available estimate now. In English list up to five key assumptions or uncertainties (150 characters each), distinguishing guesses from observed facts. Use plain text. '+ask+' '
  }
}

export function comparison(afterPhotos=0,total,previous=0){
  if(!Number.isInteger(afterPhotos)||afterPhotos<0||afterPhotos>0&&(afterPhotos>=total||afterPhotos>total-previous))
    throw Error('Select a before photo and at least one new after photo.')
  if(!afterPhotos)return ''
  return `The last ${afterPhotos} image(s) show leftovers after eating. Compare them with the earlier before-meal evidence. Estimate only what was eaten, item by item, accounting for the user's reported share. Never count leftovers or another view as extra food. Preserve separate additions, drinks and items outside the comparison. State in notes whether the comparison was usable and how it affected portions. Describe any uncertainty. `
}

// Optional guidance is display-only. Discard malformed suggestions without losing
// a usable estimate or asking the user to pay again for an older response.
const plain=(value,max)=>typeof value==='string'&&!!value.trim()&&value.length<=max&&!/[<>\u0000-\u001f]/.test(value)
function list(values,max,length){
  if(!Array.isArray(values))return []
  return [...new Set(values.slice(0,max).filter(v=>plain(v,length)).map(v=>v.trim()))]
}

export function readGuidance(out,mode){
  const limit=questionLimit(mode)
  const assumptions=list(out.assumptions,5,150),questions=[]
  for(const item of Array.isArray(out.questions)?out.questions.slice(0,limit):[]){
    if(!plain(item?.question,160))continue
    questions.push({question:item.question.trim(),choices:list(item.choices,4,40),
      photo:plain(item.photo,180)?item.photo.trim():''})
  }
  return {assumptions,questions}
}

export function clarification(out){
  if(!plain(out.change,160)||!out.amounts||typeof out.amounts!=='object'||Array.isArray(out.amounts)||
    Object.values(out.amounts).some(value=>value!==null))throw Error('Invalid meal clarification.')
  return {mode:'clarify',change:out.change.trim()}
}
