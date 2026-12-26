import {geminiNames,modelNames,providerFor,requestBody} from './api.mjs'
import {chatPayload} from './chat-stream.mjs'
import {geminiBody} from './gemini.mjs'
import {activityScope} from './activity-scope.mjs'
import {roughCost} from './usage.mjs'
import {formatter} from './response-repair.mjs'

const routes={
  openai:'Direct to OpenAI · api.openai.com',
  gemini:'Direct to Google Gemini · generativelanguage.googleapis.com',
  vip:'Menumoir /oauth/member → OpenDoers VIP service → OpenAI'
}
const recipients={openai:'OpenAI',gemini:'Google Gemini',vip:'OpenAI, through the OpenDoers VIP service'}
function storage(provider,background){
  if(provider==='gemini')return 'Google’s own retention rules apply.'
  return background?'OpenAI stores this request and reply so an interrupted reply can be recovered. Menumoir then asks OpenAI to delete them, which can fail.':
    'Menumoir asks OpenAI not to store this request. OpenAI’s own retention rules still apply.'
}
function retention(provider,background){
  if(provider==='gemini')return 'Gemini retention policies apply. No background recovery.'
  return (background?'OpenAI stores this request and reply for recovery. Deletion is requested after retrieval and can fail.':
    'OpenAI receives store=false. No background recovery.')+' Provider retention policies still apply.'
}
export function delivery(model,api,{temporary=false,phase}={}){
  const provider=api.managed?'vip':providerFor(model)
  const background=provider==='openai'&&!temporary&&phase!=='reformat'&&!!api.background?.()
  return {provider,background,destination:routes[provider],retention:retention(provider,background)}
}
export function scheduleDisclosure(model,api,repair){
  const {provider,destination,retention}=delivery(model,api)
  return destination+'. '+retention+' '+(repair?
    'AI repair is on. '+formatter[provider==='gemini'?'gemini':'openai']+' can receive a malformed reply, then the original request may be repeated once.':
    'Local repair only. No extra AI requests.')
}

// The short form of the same facts, shown above the full text.
export function scheduleSummary(model,api,repair){
  const {provider}=delivery(model,api)
  return 'When this is on, Menumoir writes your summaries with AI by itself while your journal is open. '+
    'It sends your full goal, daily targets, nutrient statistics and meal names to '+recipients[provider]+' without asking each time. '+
    (provider==='vip'?'Each summary uses VIP quota.':'Each summary is a paid request on your API key.')+
    (repair?' Fixing a broken reply can take up to two more.':'')
}

export function dispatchDetail(input,provider,feature,phase){
  const {images,context,history,summary,targets,meal,reformat}=input
  return {provider,feature:phase?'repair':feature==='test'||feature==='chat'?feature:summary?'report':targets?'targets':'meal',
    photos:!!(images?.length||history?.some(row=>row.images?.length)),
    context:!!(context||history?.length||meal||input.references?.length||summary||targets||reformat)}
}

// Rounded up to a cent, so small differences do not suggest precision.
function costNote({count,cost},photos){
  const amount=cost<.01?'less than $0.01':'up to about $'+(Math.ceil(cost*100-1e-9)/100).toFixed(2)
  return 'Rough cost: '+amount+', '+(!count?'at standard prices':
    'going by your last '+(count===1?'request':count+' requests')+' of this kind')+'. The real amount can differ.'+
    (count&&photos?' More photos cost more.':'')
}

// Derive the preview from the same provider builders used at dispatch. The
// VIP Worker rebuilds the provider body from the selected input on its end.
// Neither transport headers nor the membership envelope enter this view.
export function inspection(input,route,{feature,phase,enabled,temporary,drive,records=[]}){
  const chat=feature==='chat',google=route.provider==='gemini'
  const body=chat?chatPayload(input,google):google?geminiBody(input):requestBody(input)
  const messages=google?body.contents:
    typeof body.input==='string'?[{role:'user',content:body.input}]:body.input
  const photos=[]
  const prompt=messages.map(({role,parts,content},index)=>{
    const pieces=parts??content
    const text=typeof pieces==='string'?pieces:pieces.map(part=>{
      if(part.text!==undefined)return part.text
      const src=google?'data:image/jpeg;base64,'+part.inlineData.data:part.image_url
      const earlier=chat?index<messages.length-1:photos.length<input.meal?.previousPhotos
      const after=input.afterPhotos&&photos.length>=input.images.length-input.afterPhotos
      const label='Photo '+(photos.length+1)+' · '+(earlier?'Earlier':after?'Leftovers':'New')
      photos.push({label,src})
      return '['+label+']'
    }).join('\n')
    return role+'\n'+text
  }).join('\n\n')
  const {provider}=route
  const title=phase==='reformat'?'Reformat reply':phase==='retry'?'Retry original request':
    chat?'Chat':feature==='test'?'API test':input.summary?'Yummary · '+feature:
    input.targets?'Daily targets':input.meal?'Meal follow-up':'Meal estimate'
  const count=input.references?.length
  const referenceNotice=count?' '+count+' reference meal'+(count===1?'':'s')+' with names, notes, nutrient amounts and manual field markers. No reference photos or follow-up history.':''
  const context=input.reformat?'The malformed reply may contain private details. No original attachments.':
    chat?(input.context?'Selected journal data':'No journal data')+' and '+(input.history.length?'earlier messages from this chat':'no earlier messages')+'. '+
      (temporary?'Temporary chat.':'Chat history is on.'):
    input.summary?'Goal, daily targets, nutrient statistics and available comparisons. '+
      (feature==='daily'?'Daily meal names, categories and counts. ':feature==='weekly'?
        'Shorter summaries and meal names with days and counts for Food Profile and My foods. ':
        'Shorter summaries, AI food labels and counts. ')+
      'No photos or meal notes. Check usage and sync before repeating a request.'+
      (drive?' Menumoir also reserves a hashed period for this Drive account.':''):
    input.targets?'Sends your goal and a standard nutrient list. Your meals and saved targets stay private. You choose which suggestions to save. For medical needs, follow your clinician’s guidance.':
    input.meal?'Your update, current meal, notes, amounts and recent follow-ups.'+referenceNotice:
    feature==='test'?'Fictional banana only.':count?'Meal description and selected photos.'+referenceNotice:'Meal description and selected photos only.'
  const retry=phase==='retry'?'Final attempt. Earlier calls may already be billed.':
    phase==='reformat'?'An unusable reply can trigger one more paid retry. The first call may already be billed.':
    enabled?'AI repair can use up to two more paid requests. Each has its own review setting.':'No automatic retries.'
  const rough=provider==='vip'?undefined:roughCost(records,{model:input.model,effort:input.effort,feature,phase},{
    // Photos are counted by the provider's token rules, not by the length of their data.
    bytes:new TextEncoder().encode(JSON.stringify(body,(key,value)=>key==='image_url'||key==='inlineData'?'':value)).length,photos:photos.length,
    limit:google?body.generationConfig.maxOutputTokens:body.max_output_tokens})
  // Repeat what the person wrote in readable form. The prompt has the rest.
  const own=input.reformat||input.summary||feature==='test'?'':chat?input.text:input.targets?input.goal:input.description
  return {...route,title,context,retry,prompt,photos,own,rough:rough&&costNote(rough,photos.length),
    recipient:recipients[provider]+' · '+(modelNames[input.model]||geminiNames[input.model]||input.model),
    storage:storage(provider,route.background),model:input.model,effort:input.effort,
    instructions:google?body.systemInstruction?.parts[0].text:body.instructions,
    schema:google?body.generationConfig.responseJsonSchema:body.text?.format.schema,
    cost:provider==='vip'?'Uses the owner’s VIP quota. OpenDoers processes this content.':'Uses your API key. Your provider may charge you.'}
}

let pending
export function cancelReview(){pending?.()}
export async function reviewRequest(view,signal){
  signal?.throwIfAborted()
  if(pending)throw Error('Finish the open AI review first.')
  if(document.hidden||document.getElementById('screenLock')?.open)throw Error('Return to your journal to review this request.')
  const dialog=document.createElement('dialog')
  dialog.className='ai-review'
  dialog.setAttribute('aria-labelledby','reviewTitle')
  const add=(parent,tag,text,cls)=>{
    const el=document.createElement(tag)
    if(cls)el.className=cls
    if(text)el.textContent=text
    parent.append(el)
    return el
  }
  const panel=add(dialog,'section')
  panel.tabIndex=0
  panel.setAttribute('aria-label','Request details')
  add(panel,'small','Review before sending')
  add(panel,'h2',view.title).id='reviewTitle'
  const route=add(panel,'div',null,'ai-route')
  add(route,'strong','To '+view.recipient)
  add(route,'div',view.cost)
  if(view.rough)add(route,'div',view.rough)
  if(view.own)add(panel,'blockquote',view.own,'goal-preview')
  add(panel,'p',view.context)
  if(view.photos.length){
    const list=add(panel,'div',null,'ai-images')
    for(const {src,label} of view.photos){
      const figure=add(list,'figure')
      const image=add(figure,'img')
      image.alt=label
      image.src=src
      add(figure,'figcaption',label)
    }
  }
  add(panel,'p',view.storage)
  add(panel,'p',view.retry)
  // The full outgoing content stays one tap away, grouped in one place.
  const exact=add(panel,'details')
  add(exact,'summary','Show exactly what is sent')
  add(exact,'p',view.destination+' · '+view.model+' · '+view.effort+' reasoning. '+view.retention+' Usage metadata stays in your encrypted journal.')
  for(const [label,text] of [['Message and context',view.prompt],['Instructions',view.instructions],
    ['Response format',JSON.stringify(view.schema,null,2)]]){
    if(!text)continue
    add(exact,'h3',label)
    add(exact,'pre',text)
  }
  const controls=add(dialog,'div',null,'ai-actions')
  let remember
  if(view.rememberLabel){
    const label=add(controls,'label',null,'trust')
    remember=add(label,'input')
    remember.type='checkbox'
    const copy=add(label,'span','Don’t ask again for '+view.rememberLabel)
    add(copy,'small',view.extra?'Across features. Each extra request may cost more.':
      'This journal and provider only. Reset in Settings → AI.')
  }
  const cancel=add(controls,'button','Cancel','outline')
  const send=add(controls,'button','Send','primary')
  cancel.type=send.type='button'
  cancel.autofocus=true
  document.body.append(dialog)
  const approved=await new Promise(resolve=>{
    const stop=()=>finish(false)
    function finish(ok){
      if(pending!==stop)return
      pending=undefined
      signal?.removeEventListener('abort',stop)
      document.removeEventListener('visibilitychange',visibility)
      dialog.close()
      dialog.replaceChildren()
      dialog.remove()
      resolve(ok)
    }
    function visibility(){if(document.hidden)stop()}
    pending=stop
    cancel.onclick=dialog.onclose=stop
    dialog.oncancel=e=>{e.preventDefault();stop()}
    // The second click of a double-click that opened this review is not consent.
    send.onclick=event=>event?.detail>1||finish(!document.hidden&&dialog.open)
    signal?.addEventListener('abort',stop,{once:true})
    document.addEventListener('visibilitychange',visibility)
    try{dialog.showModal()}catch{stop()}
  })
  if(!approved)throw Object.assign(Error('Request canceled before sending.'),{name:'ReviewCanceled',repeat:!!view.extra})
  return remember?.checked===true
}

// A review belongs to one generation. The caller owns a private input snapshot
// and repeats the guard after queued journal writes, immediately before fetch.
export async function prepareSend(input,{api,feature,phase,enabled,automatic,temporary,signal,drive,guard,
  preferences,records,directChat=false,review=reviewRequest,dispatch=detail=>document.dispatchEvent(new CustomEvent('menumoir:ai-dispatch',{detail}))}){
  guard()
  const route=delivery(input.model,api,{temporary,phase})
  signal?.throwIfAborted()
  const choice=automatic?undefined:preferences?.choice(input,feature,phase,route)
  if(!automatic&&!(feature==='chat'&&directChat)&&!choice?.skip){
    const view=inspection(input,route,{feature,phase,enabled,temporary,drive,records:records?.()})
    const remember=await review({...view,rememberLabel:choice?.label,extra:!!phase},signal)
    signal?.throwIfAborted()
    guard()
    if(remember===true)choice?.remember()
  }
  const detail=dispatchDetail(input,route.provider,feature,phase)
  let log
  return {checkReview:choice?.check,useBackground:route.background,onDispatch:()=>{
    log=activityScope()
    dispatch(detail)
  },onResult:ok=>log?.(route.provider+(ok?'Reply':'Incomplete'))}
}
