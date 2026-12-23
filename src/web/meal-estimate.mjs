import {applyUpdate,mealContext} from '../meal-follow-up.mjs'
import {historyView} from './meal-review.mjs'
import {nutrients as N} from './nutrients.mjs'
import {maxPhotos,maxJpegBytes,maxMealDescription} from './photo-limits.mjs'
import {$,esc,icon,num} from './ui.mjs'

const compressed=new WeakSet()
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
  if(!entry.followUp?.turns.length&&hasPhotos&&entry.source==='photo'&&!entry.needsEstimate)return ''
  return (entry.needsEstimate?notes:[entry.name,notes].filter(Boolean).join('\n')).slice(0,maxMealDescription)
}
export async function photoJpeg(file,edge=1600){
  if(edge===1600&&compressed.has(file))return file
  const bitmap=await createImageBitmap(file)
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
export function estimateDialog({api,dialog,modal,editor,toast,writeDraft,clearDraft,keyHint,timestamp}){
function photoDialog(files=[],time=null,description='',draft=null,entry=null,overrides={},pendingId=entry?.id??crypto.randomUUID(),follow=null){
  files=[...files]
  let failed=false
  const fixed=entry?.followUp?.fixed||[]
  modal(follow?'Follow up':'Estimate a meal',`
  ${follow?`<div class="meal-context"><strong>${esc(entry.name)}</strong> · ${num(entry.nutrients.kcal)} kcal
    <p>${esc(entry.notes)}</p>${historyView(entry.followUp)}</div>`:''}
  <form class="upload">
  <label class="meal-description">${follow?'What changed?':'Meal description'}<textarea name="description" rows="3" maxlength="${maxMealDescription}" placeholder="${follow?'I also had an egg, or I only ate half the rice…':'What did you eat? Include amounts, sauces, or what you left.'}">${esc(description)}</textarea></label>
  <label class="outline">Choose photos<input type="file" accept="image/*" multiple aria-label="Choose photos"></label>
  <ul class="photo-list" aria-label="Selected photos" hidden></ul>
  ${follow?`
    ${follow.files.length?`<label class="meal-check"><input type="checkbox" name="previousPhotos" ${follow.include?'checked':''}>Include earlier photos (${follow.files.length}) for context</label>`:''}
    ${fixed.length?`<label class="meal-check"><input type="checkbox" name="protect" ${follow.protect===false?'':'checked'}>Keep manual values on corrections (${fixed.map(k=>N[k].name).join(', ')}). Additions still increase totals.</label>`:''}
    <p class="foot">Send this meal, recent follow-ups and selected photos to your AI provider for a paid update. Review before saving.</p>`:
    `<p>Describe the meal, add up to ${maxPhotos} photos, or do both. Estimating sends these details to your selected AI provider for a paid estimate. Review the estimate before saving.</p>
    ${entry&&!entry.needsEstimate?'<p>Review the new name, notes and nutrients before saving changes to this meal.</p>':''}
    ${entry?.followUp?.turns.length?'<p>Reanalyzing starts a new estimate and clears follow-ups when saved.</p>':''}`}
  ${follow?'<p class="meal-question" role="status"></p>':''}
  <p role="status" aria-live="polite"></p><p role="alert" hidden></p>
  <div class="actions"><button type="submit" class="primary" disabled>${icon('Sparkles')}${follow?'Update estimate':'Analyze'}</button>
  ${follow?'':'<button type="button" class="outline" id="save-draft">Save text draft</button>'}
  ${entry?'<button type="button" class="link" id="back-entry">Back to entry</button>':
    '<button type="button" class="outline" id="save-pending" hidden>Save as pending</button>'}
  ${draft&&!follow?'<button type="button" class="link" id="discard-draft">Clear saved draft</button>':''}
  <button type="button" class="link" id="scan-settings">${icon('Settings2')}Analysis settings</button></div></form>`)
  const form=$('dialog form')
  const input=form.querySelector('input')
  const notes=form.elements.description
  if(follow){
    notes.focus({preventScroll:true})
    if(form.elements.previousPhotos)form.elements.previousPhotos.onchange=()=>{follow.include=form.elements.previousPhotos.checked;update(false)}
    if(form.elements.protect)form.elements.protect.onchange=()=>{follow.protect=form.elements.protect.checked}
  }
  const analyze=form.querySelector('[type=submit]')
  const settingsButton=form.querySelector('#scan-settings')
  const saveDraft=form.querySelector('#save-draft')
  const savePending=form.querySelector('#save-pending')
  const backEntry=form.querySelector('#back-entry')
  if(backEntry)backEntry.onclick=()=>editor({...entry,draft})
  if(savePending)savePending.onclick=()=>{
    const text=notes.value.trim()
    editor({...(time??timestamp()),id:pendingId,draft,
      photoDraft:{files,description:text},name:text.split(/[.!?\n]/)[0].slice(0,120),notes:text,needsEstimate:true})
  }
  const list=form.querySelector('ul')
  const status=form.querySelector('[aria-live]')
  const alert=form.querySelector('[role=alert]')
  const showError=message=>{alert.textContent=message;alert.hidden=!message}
  const update=(photosChanged=true)=>{
    if(photosChanged)list.innerHTML=files.map((file,index)=>`<li><span>${esc(file.name)}</span><button type="button" class="link" data-index="${index}" aria-label="Remove ${esc(file.name)}">Remove</button></li>`).join('')
    if(photosChanged)for(const [i,file] of files.entries()){
      if(!compressed.has(file))continue
      const image=document.createElement('img'),url=URL.createObjectURL(file)
      image.alt=''
      image.onload=image.onerror=()=>URL.revokeObjectURL(url)
      image.src=url
      list.children[i].prepend(image)
    }
    list.hidden=!files.length
    analyze.disabled=!files.length&&!notes.value.trim()
    if(saveDraft)saveDraft.disabled=!notes.value.trim()
    if(savePending)savePending.hidden=!failed||analyze.disabled
    status.textContent=files.length?`${files.length} of ${maxPhotos} photos selected`:''
    const tooMany=follow?.include&&files.length+follow.files.length>maxPhotos
    if(tooMany)analyze.disabled=true
    showError(tooMany?'Choose up to eight photos in total or uncheck earlier photos.':'')
  }
  update()
  notes.oninput=()=>{
    if(notes.value.trim())time??=timestamp()
    update(false)
  }
  input.onchange=()=>{
    const selected=Array.from(input.files)
    input.value=''
    if(!selected.length)return
    if(files.length+selected.length>maxPhotos){
      showError(`Select up to ${maxPhotos} photos per meal.`)
      return
    }
    if(selected.some(file=>file.size>25000000)){
      showError('Choose photos smaller than 25 MB each.')
      return
    }
    time??=timestamp()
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
  const discard=form.querySelector('#discard-draft')
  if(discard)discard.onclick=async()=>{
    try{await clearDraft(draft)}catch(error){showError(error.message);return}
    draft=null
    discard.remove()
    status.textContent='Saved draft cleared.'
  }
  if(saveDraft)saveDraft.onclick=async()=>{
    try{
      for(const field of form.elements)field.disabled=true
      draft=await writeDraft(notes.value.trim(),time??timestamp(),draft,entry?.version?entry:null)
      showError('')
      status.textContent='Text draft saved in the encrypted journal.'
    }catch(error){
      showError(error.status===409?'A saved draft already exists or changed. Resume it before saving again.':error.message)
    }finally{for(const field of form.elements)field.disabled=false}
  }
  settingsButton.onclick=()=>{
    const description=notes.value
    photoSettings(()=>photoDialog(files,time,description,draft,entry,overrides,pendingId,follow))
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(analyze.disabled)return
    for(const control of form.elements)control.disabled=true
    showError('')
    status.textContent='Estimating nutrients…'
    let sending=false
    try{
      const upload=new FormData()
      const description=notes.value.trim()
      if(description)upload.append('description',description)
      const earlier=follow?.include?follow.files:[]
      const current=follow?.protect===false?{...entry,followUp:{...entry.followUp,fixed:[]}}:entry
      if(follow)upload.append('meal',JSON.stringify(mealContext({...current,previousPhotos:earlier.length})))
      const prepared=[]
      for(const file of [...earlier,...files]){
        const jpeg=await photoJpeg(file)
        prepared.push(mealPhoto(jpeg,prepared.length))
        if(!dialog.open||!form.isConnected)return
        upload.append('photos',jpeg,'food.jpg')
      }
      sending=true
      const result=await api('photo',upload)
      if(dialog.open&&form.isConnected){
        if(result.provider)toast('Estimated with '+result.provider)
        if(follow){
          if(result.mode==='clarify'){
            for(const control of form.elements)control.disabled=false
            update(false)
            form.querySelector('.meal-question').textContent=result.change+' Edit your update and try again.'
            notes.focus()
            notes.setSelectionRange(notes.value.length,notes.value.length)
            return
          }
          const updated=applyUpdate(current,result,description,files.length)
          const all=[...follow.files,...prepared.slice(earlier.length)].slice(-maxPhotos)
          editor({...current,...updated,previous:entry,usage:result.usage,
            source:all.length||entry.source==='photo'?'photo':'text',photoDraft:{files:all}})
          return
        }
        const reported=description?'Meal description: '+description+'\n\n':''
        const original=entry?.needsEstimate&&entry.notes&&entry.notes!==description?entry.notes+'\n\n':''
        const {local,zone,offset}=time??timestamp()
        editor({local,zone,offset,usage:result.usage,name:result.name,id:pendingId,version:entry?.version,
          draft,needsEstimate:false,photoDraft:{files:prepared,description},
          followUp:Object.keys(overrides).length?{fixed:Object.keys(overrides)}:undefined,
          nutrients:{...result.nutrients,...(entry?.needsEstimate?entry.nutrients:{}),...overrides},
          notes:(reported+original+result.notes).slice(0,4000),
          source:files.length?'photo':'text'})
      }
    }catch(err){
      if(!dialog.open||!form.isConnected)return
      for(const control of form.elements)control.disabled=false
      failed=true
      update()
      showError(follow&&!navigator.onLine?'Offline. Reconnect to update this meal.':
        sending?(err.message||'Could not reach meal analysis.'):'Could not prepare the update. Check the meal details and photos.')
      if(savePending){
        savePending.className='primary'
        analyze.className='outline'
        analyze.before(savePending)
      }
    }
  }
}
async function photoSettings(back){
  modal('Analysis settings','<p role="status">Loading settings…</p>')
  const loading=$('dialog [role=status]')
  let config
  try{
    config=await api('photo-settings')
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
  const {settings,defaults,models,efforts}=config
  const options=(values,selected,labels={})=>values.map(value=>
    `<option value="${esc(value)}"${value===selected?' selected':''}>${esc(labels[value]||value)}</option>`).join('')
  modal('Analysis settings',`
    <p>Set the model used for paid meal estimates. ${esc(keyHint)}</p>
    <form class="photo-settings">
      <div class="pair">
        <label>AI model<select name="model" required ${models.length?'':'disabled'}>${models.includes(settings.model)?'':'<option value="">Choose model</option>'}${options(models,settings.model)}</select></label>
        <label>Reasoning effort<select name="effort">${options(efforts,settings.effort,{
          low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Max',ultra:'Ultra',
        })}</select></label>
      </div>
      <p role="alert"></p>
      <div class="footer">
        <button type="button" class="link" id="scan-back">Back to meal</button>
        <button type="button" class="link" id="restore-scan">Restore defaults</button>
        <button type="submit" class="primary">${icon('Check')}Save settings</button>
      </div>
    </form>`)
  const form=$('dialog form')
  $('#scan-back').onclick=back
  if(!models.length){
    form.querySelector('[role=alert]').textContent='Connect a provider in Settings → AI first.'
    for(const el of form.querySelectorAll('select,#restore-scan,[type=submit]'))el.disabled=true
  }
  $('#restore-scan').onclick=()=>{
    form.elements.model.value=models.includes(defaults.model)?defaults.model:models[0]
    form.elements.effort.value=defaults.effort
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    const submit=form.querySelector('[type=submit]')
    submit.disabled=true
    try{
      const {model,effort}=Object.fromEntries(new FormData(form))
      if(settings.model!==model||settings.effort!==effort){
        await api('photo-settings',{model,effort,previous:settings})
        Object.assign(settings,{model,effort})
      }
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
