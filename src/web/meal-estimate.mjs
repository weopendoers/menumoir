import {referenceControl} from './meal-picker.mjs'
import {modelFields,bindModel,modelLabel} from './ai-features.mjs'
import {applyUpdate,mealContext} from '../meal-follow-up.mjs'
import {answerText,questionList} from './meal-guidance.mjs'
import {sentRequest} from './meal-dismissal.mjs'
import {historyView} from './meal-review.mjs'
import {nutrients as N} from './nutrients.mjs'
import {maxPhotos,maxJpegBytes,maxMealDescription} from './photo-limits.mjs'
import {$,amount,esc,icon} from './ui.mjs'

// Sent and kept in the history when earlier photos are the only evidence.
const fromEarlierPhotos='Estimate the whole meal again from the earlier photos. Nothing was added.'
const compressed=new WeakSet(),leftovers=new WeakSet()
// Only before/reference photos are eligible for reuse. A comparison must
// never silently turn an earlier leftover into a new full serving.
export function photoGroups(files,after=leftovers){
  return {before:files.filter(f=>!after.has(f)),after:files.filter(f=>after.has(f))}
}
export function withAnswer(text,questions,button){
  const prefix=questions[button.dataset.answer].question+' '
  const answer=answerText(questions,button)
  const lines=text.split('\n')
  const row=lines.findIndex(line=>questions[button.dataset.answer].choices.some(choice=>line===prefix+choice))
  if(row>=0)lines[row]=answer
  else lines.push(answer)
  return lines.join('\n').trimStart()
}
export function mealPhoto(blob,index){
  const file=new File([blob],'Photo '+(index+1)+'.jpg',{type:'image/jpeg',lastModified:blob.lastModified??Date.now()})
  compressed.add(file)
  return file
}
export function descriptionOf(entry,hasPhotos=false){
  const notes=entry.notes||''
  const prefix='Meal description: '
  if(notes.startsWith(prefix)){
    const text=notes.slice(prefix.length)
    return text.split(text.includes('\n\n')?'\n\n':'\n')[0].slice(0,maxMealDescription)
  }
  // Don't turn an earlier AI guess into a user-reported description.
  if(!entry.followUp?.turns?.length&&hasPhotos&&entry.source==='photo'&&!entry.needsEstimate)return ''
  return (entry.needsEstimate?notes:[entry.name,notes].filter(Boolean).join('\n')).slice(0,maxMealDescription)
}
const unreadable=file=>'Could not open '+(file.name?'“'+file.name+'”':'a photo')+'. Remove it and choose a JPEG or PNG.'
export async function photoJpeg(file,edge=1600){
  if(edge===1600&&compressed.has(file))return file
  const bitmap=await createImageBitmap(file).catch(()=>{throw Error(unreadable(file))})
  const canvas=document.createElement('canvas')
  try{
    const ratio=Math.min(1,edge/Math.max(bitmap.width,bitmap.height))
    canvas.width=Math.max(1,Math.round(bitmap.width*ratio))
    canvas.height=Math.max(1,Math.round(bitmap.height*ratio))
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
  }finally{bitmap.close()}
  const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88))
  if(!jpeg)throw Error('Could not read a photo. Try a JPEG.')
  if(jpeg.size>maxJpegBytes)throw Error('A converted photo is larger than 4 MB. Choose a smaller image.')
  return jpeg
}
export function estimateDialog({api,featureModel,dialog,modal,editor,meal,toast,writeDraft,clearDraft,keyHint,draftMessage,timestamp,
  availability,connect,logOptions,mountLogPicker,resumeDraft}){
// Recheck the mounted form when connectivity or settings change. The form owns its input.
let watchingConnection=false
function watchConnection(){
  if(watchingConnection)return
  watchingConnection=true
  const recheck=()=>dialog.querySelector('form.upload')?.dispatchEvent(new Event('mealavailability'))
  window.addEventListener('online',recheck)
  window.addEventListener('offline',recheck)
  document.querySelector('#options')?.addEventListener('close',recheck)
}

function photoDialog({files=[],time=null,description='',draft=null,entry=null,overrides={},
  pendingId=entry?.id??crypto.randomUUID(),follow=null,references=entry?.references||[],flow={},logging=false}={}){
  files=[...files]
  const showEntry=flow.editor||editor
  const priorEntry=flow.priorEntry||entry
  const referenceIds=()=>JSON.stringify(references.map(({id,version})=>({id,version})))
  const initial=flow.initial??{files:[...files],references:referenceIds(),include:follow?.include,protect:follow?.protect}
  let savedDescription=flow.savedDescription??(follow?'':description.trim())
  let {failed=false,clarified}=flow
  let estimating=false,sending=false,savingDraft=false,draftTaken=false
  watchConnection()
  const fixed=entry?.followUp?.fixed||[]
  modal(follow?'Follow up':logging?'Log food':'Estimate a meal',`
  ${logging?logOptions():''}
  ${follow?`<div class="meal-context"><strong>${esc(entry.name)}</strong> · ${amount(entry.nutrients.kcal)} kcal
    <p>${esc(entry.notes)}</p>${historyView(entry.followUp)}</div>`:''}
  <form class="upload">
  <div class="estimate-availability" hidden><p role="status"></p>
    <button type="button" class="primary" id="connect-meal">Connect AI</button></div>
  ${logging&&!draft?resumeDraft():''}
  <p class="meal-question" role="status" tabindex="-1"></p>
  <label class="meal-description">${follow?'What changed?':'Describe your meal'}<textarea name="description" rows="3" maxlength="${maxMealDescription}" placeholder="${follow?'I also had an egg, or I only ate half the rice…':'Example: a bowl of oats with banana and a spoon of peanut butter'}">${esc(description)}</textarea></label>
  ${follow&&entry.questions?.length?`<div class="meal-prompts">${questionList(entry.questions)}</div>`:''}
  <div class="meal-chips meal-photos">
    <label class="outline">${icon('Camera',17)}Choose photos<input type="file" accept="image/*" multiple aria-label="Choose photos"></label>
  </div>
  <ul class="photo-list" aria-label="Selected photos" hidden></ul>
  ${follow?`
    ${follow.files.length?`<label class="meal-check"><input type="checkbox" name="previousPhotos" ${follow.include?'checked':''}>Include earlier photos (${follow.files.length}) for context</label>`:''}
    ${fixed.length?`<label class="meal-check"><input type="checkbox" name="protect" ${follow.protect===false?'':'checked'}>Keep manual values on corrections (${fixed.map(k=>N[k].name).join(', ')}). Additions still increase totals.</label>`:''}
    `:''}
  ${!follow&&entry?.followUp?.turns?.length?'<p class="estimate-notice">Saving a new estimate clears earlier follow-ups.</p>':''}
  <p class="photo-count" role="status" aria-live="polite"></p><p role="alert" hidden></p>
  <div class="actions">
    <button type="submit" class="primary" aria-describedby="estimate-sharing" disabled>${icon('Sparkles')}${follow?'Update estimate':'Estimate nutrients'}</button>
    ${entry?'<button type="button" class="outline" id="back-entry">Back to entry</button>':
    '<button type="button" class="outline" id="save-pending" hidden>Review pending entry</button>'}
    <p id="estimate-sharing" class="meal-sharing">${follow?
      'AI sees this meal, replies and photos. <span>AI can err. Credits or quota may apply.</span>':
      'AI sees text and photos. It can be wrong. <span>API credits or quota may apply.</span>'}</p>
  </div>
  <div class="estimate-extras">
    <button type="button" class="outline reference-open" title="Reference past meals"></button>
    <button type="button" class="outline meal-leftovers" title="Add leftover photos" aria-describedby="leftover-hint">${icon('ImagePlus',17)}Leftovers</button>
    <input name="after" type="file" accept="image/*" multiple hidden>
  </div>
  <p id="leftover-hint" class="photo-hint" hidden>Up to ${maxPhotos} photos total. Leftover photos aren’t cached.</p>
  <section class="meal-references" hidden></section>
  <div class="meal-tools">
    ${follow?'':`<button type="button" class="link" id="save-draft" hidden>Save text draft</button>
    <button type="button" class="link" id="discard-draft" ${draft?'':'hidden'}>Clear saved draft</button>`}
    <button type="button" class="link" id="scan-settings" hidden>${icon('Settings2')}Analysis settings</button>
    <p class="hint meal-model" hidden></p>
  </div></form>`)
  const form=$('dialog form')
  if(logging)mountLogPicker()
  const input=form.querySelector('input[type=file]')
  const notes=form.elements.description
  notes.value=description
  const hasNewInput=()=>estimating||notes.value.trim()!==savedDescription||
    files.length!==initial.files.length||files.some((file,i)=>file!==initial.files[i])||
    Boolean(follow?.include)!==Boolean(initial.include)||(follow?.protect!==false)!==(initial.protect!==false)
  const changed=()=>flow.entryChanged||hasNewInput()||referenceIds()!==initial.references
  const backToEntry=entry&&(()=>meal.leave(()=>showEntry({...priorEntry,draft,references}),{check:hasNewInput,
    detail:sending?waitingNotice().detail:follow?'Only this follow-up will be lost. The meal and its amounts stay.':
      'Only these new details will be lost. The meal stays.'}))
  const waitingNotice=()=>sentRequest(follow?'the updated estimate and this follow-up. The meal and its amounts stay':
    entry?'the new estimate and these details. The meal stays':'the estimate and anything you have not saved')
  const watch=()=>meal.track(changed,()=>savingDraft,{back:backToEntry,...(sending?waitingNotice():{})})
  watch()
  for(const button of form.querySelectorAll('[data-answer]'))button.onclick=()=>{
    const next=withAnswer(notes.value,entry.questions,button)
    if(next.length>maxMealDescription)return showError('Shorten the description to add this answer.')
    notes.value=next
    update(false)
    notes.focus()
    notes.setSelectionRange(next.length,next.length)
  }
  if(follow){
    notes.focus({preventScroll:true})
    notes.setSelectionRange(notes.value.length,notes.value.length)
    if(entry.questions?.length)notes.scrollIntoView({block:'nearest'})
    if(form.elements.previousPhotos)form.elements.previousPhotos.onchange=()=>{follow.include=form.elements.previousPhotos.checked;update(false)}
    if(form.elements.protect)form.elements.protect.onchange=()=>{follow.protect=form.elements.protect.checked}
  }
  const analyze=form.querySelector('[type=submit]')
  if(failed&&!clarified)analyze.textContent=follow?'Retry update':'Retry estimate'
  const settingsButton=form.querySelector('#scan-settings')
  const availabilityBox=form.querySelector('.estimate-availability')
  const connectionMessage=form.querySelector('.estimate-availability p')
  const connectButton=form.querySelector('#connect-meal')
  connectButton.onclick=()=>{
    document.querySelector('#options').addEventListener('close',()=>{
      if(dialog.open&&form.isConnected)notes.focus({preventScroll:true})
    },{once:true})
    connect()
  }
  const sharing=form.querySelector('.meal-sharing')
  const model=form.querySelector('.meal-model')
  const saveDraft=form.querySelector('#save-draft')
  const savePending=form.querySelector('#save-pending')
  const backEntry=form.querySelector('#back-entry')
  const discard=form.querySelector('#discard-draft')
  if(backEntry)backEntry.onclick=backToEntry
  // The description names the meal and stays in its notes when it says more.
  const describedEntry=()=>{
    const text=notes.value.trim(),name=text.split(/[.!?\n]/)[0].trim().slice(0,120)
    return {...(time??timestamp()),id:pendingId,draft,references,name,notes:text,
      photoDraft:{files:photoGroups(files).before,description:text}}
  }
  if(savePending)savePending.onclick=()=>{
    if(savingDraft||estimating||savePending.disabled)return
    const described=describedEntry()
    showEntry({...described,name:described.name||(described.photoDraft.files.length?'Meal photo':'Pending meal'),needsEstimate:true},true)
  }
  form.addEventListener('manualentry',()=>{
    if(savingDraft)return
    if(estimating||!notes.value.trim()&&!files.length)return meal.leave(()=>editor())
    const described=describedEntry()
    showEntry({...described,notes:described.notes===described.name?'':described.notes},true)
  })
  const list=form.querySelector('ul')
  const status=form.querySelector('.photo-count')
  const alert=form.querySelector('[role=alert]')
  const showError=message=>{alert.textContent=message;alert.hidden=!message}
  const renderAvailability=()=>{
    const state=availability(),ready=state==='ready'
    availabilityBox.hidden=ready
    connectButton.hidden=state!=='disconnected'
    const message=state==='sample'?'AI estimates are off in the sample.':
      state==='offline'?'You’re offline. Reconnect to estimate this meal.':
      state==='disconnected'?'Set up AI to estimate nutrients from text or photos.':''
    const fallback=entry?'You can return to the entry to edit nutrients.':
      state==='sample'?'Try a pending entry or log a past meal. Sample edits last until reload.':
      'You can save a text draft or log a pending entry.'
    const detail=ready?'':message+' '+fallback
    if(connectionMessage.textContent!==detail)connectionMessage.textContent=detail
    sharing.hidden=settingsButton.hidden=model.hidden=!ready
    if(ready)model.textContent=modelLabel(featureModel('food'))
    analyze.hidden=!ready
    return ready
  }
  const update=(photosChanged=true,preserveFeedback=false)=>{
    const {before,after}=photoGroups(files)
    if(photosChanged)list.innerHTML=files.map((file,index)=>`<li><span>${leftovers.has(file)?'After':after.length?'Before':'Meal'} · ${esc(file.name)}</span><button type="button" class="link" data-index="${index}" aria-label="Remove ${esc(file.name)}">Remove</button></li>`).join('')
    if(photosChanged)for(const [i,file] of files.entries()){
      const image=document.createElement('img'),url=URL.createObjectURL(file)
      image.alt=''
      image.onload=()=>URL.revokeObjectURL(url)
      image.onerror=()=>{
        URL.revokeObjectURL(url)
        if(image.isConnected)showError(unreadable(file))
      }
      image.src=url
      list.children[i].prepend(image)
    }
    list.hidden=!files.length
    form.querySelector('#leftover-hint').hidden=!files.length
    const missingCorrection=entry?.assumptions?.some(item=>notes.value.trim()==='Correction to “'+item+'” —')
    const ready=renderAvailability()
    analyze.disabled=!ready||!files.length&&(missingCorrection||!notes.value.trim()&&!(follow&&(references.length||follow.include)))
    if(saveDraft){
      saveDraft.hidden=!notes.value.trim()&&!draft
      saveDraft.disabled=!notes.value.trim()
    }
    if(discard)discard.hidden=!draft
    if(savePending){
      savePending.hidden=ready&&!failed&&!draftTaken
      savePending.disabled=!notes.value.trim()&&!before.length
      savePending.className=ready?'outline':'primary'
    }
    if(!preserveFeedback)status.textContent=files.length?`${files.length} of ${maxPhotos} photos selected`:
      flow.photoUnavailable?'No meal photo is available here. Use the description or choose a photo.':''
    const tooMany=follow?.include&&files.length+follow.files.length>maxPhotos
    const missingBefore=files.length&&!before.length&&!follow?.include
    const sameEvidence=clarified&&clarified.refs===referenceIds()&&clarified.text===notes.value.trim()&&clarified.include===follow?.include&&
      clarified.files.length===files.length&&files.every((file,i)=>file===clarified.files[i])
    if(tooMany||missingBefore||sameEvidence)analyze.disabled=true
    if(!preserveFeedback)showError(tooMany?'Choose up to eight photos in total or uncheck earlier photos.':
      missingBefore?'Choose a before photo or include earlier meal photos to compare leftovers.':'')
  }
  form.addEventListener('mealavailability',()=>{
    if(!savingDraft&&!estimating)update(false,true)
  })
  form.querySelector('.meal-leftovers').onclick=()=>form.elements.after.click()
  referenceControl(form.querySelector('.meal-references'),{
    toggle:form.querySelector('.reference-open'),dialog,api,exclude:entry?.id,references,
    change(next){
      const changed=references.some((entry,i)=>entry.id!==next[i]?.id&&notes.value.includes('#'+(i+1)))
      references=next
      update(false)
      if(changed)showError('Check the reference numbers in your description before sending.')
    }})
  update()
  if(clarified)form.querySelector('.meal-question').textContent=clarified.question
  notes.oninput=()=>{
    if(notes.value.trim())time??=timestamp()
    update(false)
  }
  for(const picker of [input,form.elements.after])picker.onchange=()=>{
    const selected=Array.from(picker.files)
    picker.value=''
    if(!selected.length)return
    if(files.length+selected.length>maxPhotos){
      showError(`Select up to ${maxPhotos} photos per meal.`)
      return
    }
    // Some file pickers ignore the image filter. An unknown type is checked when it opens.
    const other=selected.find(file=>file.type&&!file.type.startsWith('image/'))
    if(other){
      showError('“'+other.name+'” is not a photo. Choose an image such as a JPEG or PNG.')
      return
    }
    if(selected.some(file=>file.size>25000000)){
      showError('Choose photos smaller than 25 MB each.')
      return
    }
    time??=timestamp()
    if(picker===form.elements.after)for(const file of selected)leftovers.add(file)
    files.push(...selected)
    update()
  }
  list.onclick=event=>{
    const button=event.target.closest('button')
    if(!button || button.disabled)return
    const index=Number(button.dataset.index)
    files.splice(index,1)
    if(!files.length&&!notes.value.trim()&&!entry&&!draft)time=null
    update()
    const next=list.querySelectorAll('button')[index]||input
    next.focus()
  }
  if(discard)discard.onclick=async()=>{
    if(savingDraft)return
    savingDraft=true
    for(const field of form.elements)field.disabled=true
    try{
      await clearDraft(draft)
      draft=null
      savedDescription=''
      if(form.isConnected){
        showError('')
        status.textContent='Saved draft cleared.'
      }
    }catch(error){
      if(form.isConnected)showError(error.message)
    }finally{
      savingDraft=false
      if(form.isConnected){
        for(const field of form.elements)field.disabled=false
        update(false,true)
        notes.focus({preventScroll:true})
      }
    }
  }
  if(saveDraft)saveDraft.onclick=async()=>{
    if(savingDraft||estimating||saveDraft.disabled)return
    savingDraft=true
    const description=notes.value.trim()
    try{
      for(const field of form.elements)field.disabled=true
      draft=await writeDraft(description,time??timestamp(),draft,entry?.version?entry:null)
      savedDescription=description
      if(!form.isConnected)return
      form.querySelector('[data-do=resume-draft]')?.remove()
      showError('')
      status.textContent=draftMessage()
    }catch(error){
      if(form.isConnected){
        draftTaken=error.status===409&&!!resumeDraft()
        if(draftTaken){
          // The saved draft holds other text. Never replace or clear it from here.
          draft=null
          savedDescription=''
        }
        showError(!draftTaken?error.message:'Another text draft is already saved. It was not changed. '+
          (entry?'Copy this text if you want to keep it.':'To keep this text too, choose Review pending entry, then Save as pending.'))
      }
    }finally{
      savingDraft=false
      if(form.isConnected){
        for(const field of form.elements)field.disabled=false
        update(false,true)
      }
    }
  }
  settingsButton.onclick=()=>{
    if(savingDraft||estimating)return
    const description=notes.value
    photoSettings(()=>photoDialog({files,time,description,draft,entry,overrides,pendingId,follow,references,logging,
      flow:{...flow,initial,savedDescription,failed,clarified}}),watch)
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(estimating||savingDraft)return
    update(false)
    if(analyze.disabled)return
    estimating=true
    for(const control of form.elements)control.disabled=true
    showError('')
    form.querySelector('.meal-question + button')?.remove()
    status.textContent='Estimating nutrients…'
    try{
      const upload=new FormData()
      const description=notes.value.trim()
      if(references.length){
        upload.append('references',referenceIds())
        if(entry?.id)upload.append('exclude',entry.id)
      }
      const earlier=follow?.include?follow.files:[]
      const request=description||(earlier.length&&!files.length&&!references.length?fromEarlierPhotos:'')
      if(request)upload.append('description',request)
      const current=follow?.protect===false?{...entry,followUp:{...entry.followUp,fixed:[]}}:entry
      if(follow)upload.append('meal',JSON.stringify(mealContext({...current,previousPhotos:earlier.length})))
      const {before,after}=photoGroups(files)
      if(after.length)upload.append('afterPhotos',String(after.length))
      const prepared=[]
      for(const file of [...earlier,...before,...after]){
        const jpeg=await photoJpeg(file)
        if(!leftovers.has(file))prepared.push(mealPhoto(jpeg,prepared.length))
        if(!dialog.open||!form.isConnected)return
        upload.append('photos',jpeg,'food.jpg')
      }
      if(availability()!=='ready'){
        for(const control of form.elements)control.disabled=false
        update(false)
        return
      }
      upload.append('settings',JSON.stringify(featureModel('food')))
      sending=true
      watch()
      const result=await api('photo',upload).finally(()=>{
        // The answer or its error replaces any open question about leaving.
        if(dialog.open&&form.isConnected)meal.dismissPrompt()
      })
      if(dialog.open&&form.isConnected){
        if(result.mode==='clarify'){
          for(const control of form.elements)control.disabled=false
          failed=true
          clarified={refs:referenceIds(),text:description,files:[...files],include:follow?.include,
            question:result.change+' Add details, photos or a reference and try again.'}
          update(false)
          const question=form.querySelector('.meal-question')
          question.textContent=clarified.question
          const prompt='AI asked “'+result.change+'”\n'
          if(description.length+prompt.length+1<maxMealDescription&&!description.includes(prompt.trim())){
            const answer=document.createElement('button')
            answer.type='button'
            answer.className='link'
            answer.textContent='Answer in text'
            answer.onclick=()=>{
              notes.value=[notes.value.trim(),prompt].filter(Boolean).join('\n')
              answer.remove()
              notes.focus()
              notes.setSelectionRange(notes.value.length,notes.value.length)
              clarified.text=notes.value.trim()
              update(false)
            }
            question.after(answer)
            notes.addEventListener('input',()=>answer.remove(),{once:true})
          }
          question.focus()
          return
        }
        if(result.provider)toast('Estimated with '+result.provider)
        if(follow){
          // A reference-only turn needs a readable history label, without
          // storing selected entries or inventing a user description.
          const text=request||(!files.length?'Reassess using the selected references.':'')
          const updated=applyUpdate(current,result,text,files.length)
          const all=[...follow.files,...prepared.slice(earlier.length)].slice(-maxPhotos)
          showEntry({...current,...updated,previous:{...priorEntry,references},references,referenceUse:result.referenceUse,usage:result.usage,questions:[],assumptions:[],
            source:all.length||entry.source==='photo'?'photo':'text',photoDraft:{files:all}},true)
          return
        }
        const reported=description?'Meal description: '+description+'\n\n':''
        const original=entry?.needsEstimate&&entry.notes&&entry.notes!==description?entry.notes+'\n\n':''
        const {local,zone,offset}=time??timestamp()
        const {questions=[],assumptions=[]}=result
        showEntry({local,zone,offset,references,referenceUse:result.referenceUse,questions,assumptions,usage:result.usage,name:result.name,id:pendingId,version:entry?.version,
          draft,needsEstimate:false,photoDraft:{files:prepared,description},
          followUp:Object.keys(overrides).length?{fixed:Object.keys(overrides)}:undefined,
          nutrients:{...result.nutrients,...(entry?.needsEstimate?entry.nutrients:{}),...overrides},
          notes:(reported+original+result.notes).slice(0,4000),
          source:files.length?'photo':'text'},true)
      }
    }catch(err){
      if(!dialog.open||!form.isConnected)return
      for(const control of form.elements)control.disabled=false
      if(err.name==='ReviewCanceled'){
        update(false)
        status.textContent=err.message
        analyze.focus()
        return
      }
      failed=true
      analyze.textContent=follow?'Retry update':'Retry estimate'
      update(false)
      if(availability()!=='ready')return
      showError(sending||err.name==='Error'?(err.message||'Could not reach meal analysis.'):'Could not prepare the update. Check the meal details and photos.')
    }finally{
      estimating=sending=false
      if(dialog.open&&form.isConnected)watch()
    }
  }
}
async function photoSettings(back,watch){
  modal('Analysis settings','<p role="status">Loading settings…</p>')
  watch()
  const loading=$('dialog [role=status]')
  let config
  try{
    config=await api('ai-features')
    config.guidance=await api('meal-mode')
  }catch(error){
    if(dialog.open && loading.isConnected){
      loading.textContent=error.message
      const button=document.createElement('button')
      button.textContent='Back to meal'
      button.onclick=back
      loading.after(button)
    }
    return
  }
  if(!dialog.open || !loading.isConnected)return
  const {defaults,overrides}=config
  modal('Analysis settings',`
    <p>Choose a model for estimates and follow-ups. ${esc(keyHint)}</p>
    <p>Defaults · ${esc(modelLabel(defaults))}</p>
    <p>Meal guidance · ${esc(config.guidance.mode)}. Change it in Settings → AI → Meal guidance.</p>
    <form class="photo-settings">
      ${modelFields('Food logging',config,overrides.food)}
      <p role="alert"></p>
      <div class="footer">
        <button type="button" class="link" id="scan-back">Back to meal</button>
        <button type="button" class="link" id="restore-scan">Restore defaults</button>
        <button type="submit" class="primary">${icon('Check')}Save settings</button>
      </div>
    </form>`)
  watch()
  const form=$('dialog form')
  $('#scan-back').onclick=back
  const read=bindModel(form,config,overrides.food)
  $('#restore-scan').onclick=()=>{
    const model=form.querySelector('[data-model]')
    model.value=''
    model.onchange()
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    const submit=form.querySelector('[type=submit]')
    submit.disabled=true
    try{
      await api('ai-features',{previous:config,overrides:{food:read()}})
      if(dialog.open && form.isConnected) back()
      toast('Analysis settings saved')
    }catch(error){
      form.querySelector('[role=alert]').textContent=error.message
      submit.disabled=false
    }
  }
}
return photoDialog
}
