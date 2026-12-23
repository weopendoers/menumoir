import {maxPhotos,maxJpegBytes,maxMealDescription} from './photo-limits.mjs'
import {$,esc,icon} from './ui.mjs'

export async function photoJpeg(file){
  const bitmap=await createImageBitmap(file)
  const canvas=document.createElement('canvas')
  try{
    const ratio=Math.min(1,1600/Math.max(bitmap.width,bitmap.height))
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
function photoDialog(files=[],time=null,description='',draft=null,entry=null){
  const pendingId=entry?.id??crypto.randomUUID()
  let failed=false
  modal('Estimate a meal',`<form class="upload">
  <label class="meal-description">Meal description<textarea name="description" rows="3" maxlength="${maxMealDescription}" placeholder="What did you eat? Include amounts, sauces, or what you left.">${esc(description)}</textarea></label>
  <label class="outline">Choose photos<input type="file" accept="image/*" multiple aria-label="Choose photos"></label>
  <ul class="photo-list" aria-label="Selected photos" hidden></ul>
  <p>Describe the meal, add up to ${maxPhotos} photos, or do both. Estimating sends these details to your selected AI provider for a paid estimate. Review the estimate before saving.</p>
  <p role="status" aria-live="polite"></p><p role="alert" hidden></p>
  <div class="actions"><button type="submit" class="primary" disabled>${icon('Sparkles')}Analyze</button>
  <button type="button" class="outline" id="save-draft">Save text draft</button>
  ${entry?'<button type="button" class="link" id="back-entry">Back to entry</button>':
    '<button type="button" class="outline" id="save-pending" hidden>Save as pending</button>'}
  ${draft?'<button type="button" class="link" id="discard-draft">Clear saved draft</button>':''}
  <button type="button" class="link" id="scan-settings">${icon('Settings2')}Analysis settings</button></div></form>`)
  const form=$('dialog form')
  const input=form.querySelector('input')
  const notes=form.elements.description
  const analyze=form.querySelector('[type=submit]')
  const settingsButton=form.querySelector('#scan-settings')
  const saveDraft=form.querySelector('#save-draft')
  const savePending=form.querySelector('#save-pending')
  const backEntry=form.querySelector('#back-entry')
  if(backEntry)backEntry.onclick=()=>editor(entry)
  if(savePending)savePending.onclick=()=>{
    const text=notes.value.trim()
    editor({...(time??timestamp()),id:pendingId,draft,
      name:text.split(/[.!?\n]/)[0].slice(0,120),notes:text,needsEstimate:true})
  }
  const list=form.querySelector('ul')
  const status=form.querySelector('[role=status]')
  const alert=form.querySelector('[role=alert]')
  const showError=message=>{alert.textContent=message;alert.hidden=!message}
  const update=()=>{
    list.innerHTML=files.map((file,index)=>`<li><span>${esc(file.name)}</span><button type="button" class="link" data-index="${index}" aria-label="Remove ${esc(file.name)}">Remove</button></li>`).join('')
    list.hidden=!files.length
    analyze.disabled=!files.length&&!notes.value.trim()
    saveDraft.disabled=!notes.value.trim()
    if(savePending)savePending.hidden=!failed||analyze.disabled
    status.textContent=files.length?`${files.length} of ${maxPhotos} photos selected`:''
    showError('')
  }
  update()
  notes.oninput=()=>{
    if(notes.value.trim())time??=timestamp()
    update()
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
  saveDraft.onclick=async()=>{
    try{
      for(const field of form.elements)field.disabled=true
      draft=await writeDraft(notes.value.trim(),time??timestamp(),draft,entry)
      showError('')
      status.textContent='Text draft saved in the encrypted journal.'
    }catch(error){
      showError(error.status===409?'A saved draft already exists or changed. Resume it before saving again.':error.message)
    }finally{for(const field of form.elements)field.disabled=false}
  }
  settingsButton.onclick=()=>{
    const description=notes.value
    photoSettings(()=>photoDialog(files,time,description,draft,entry))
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
      for(const file of files){
        const jpeg=await photoJpeg(file)
        if(!dialog.open||!form.isConnected)return
        upload.append('photos',jpeg,'food.jpg')
      }
      sending=true
      const result=await api('photo',upload)
      if(dialog.open&&form.isConnected){
        if(result.provider)toast('Estimated with '+result.provider)
        const reported=description?'Meal description: '+description+'\n':''
        const original=entry?.notes?entry.notes+'\n\n':''
        const {local,zone,offset}=time??timestamp()
        editor({local,zone,offset,usage:result.usage,name:result.name,id:pendingId,version:entry?.version,
          draft,needsEstimate:false,nutrients:{...result.nutrients,...entry?.nutrients},
          notes:original?(original+result.notes).slice(0,4000):reported+result.notes.slice(0,4000-reported.length),
          source:files.length?'photo':'text'})
      }
    }catch(err){
      if(!dialog.open||!form.isConnected)return
      for(const control of form.elements)control.disabled=false
      failed=true
      update()
      showError(sending?(err.message||'Could not reach meal analysis.'):'Could not prepare a photo. Try a smaller JPEG.')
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
    form.querySelector('[role=alert]').textContent='Connect a provider in Storage and AI first.'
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
