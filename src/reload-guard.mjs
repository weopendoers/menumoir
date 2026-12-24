// Manual AI operations can outlive their dialogs and bypass the journal write queue.
// Count the whole operation, including the reservation and final report save.
export function trackRequests(api){
  let active=0
  function request(path,data){
    if(!data||!['photo','suggest-targets','health-reports'].includes(path.split('?')[0]))return api(path,data)
    return track(path,data)
  }
  async function track(path,data){
    active++
    try{return await api(path,data)}
    finally{active--}
  }
  return {request,running:()=>active>0}
}

// Read live state on every call. Never save a draft or submit a request to unblock an update.
export function reloadReason(doc,{busy,writing,syncing,ai,transfer,targets,chat}){
  if(doc.hidden)return 'Return to Menumoir and try the update again.'
  if(busy||writing)return 'Wait for the current action to finish saving, then try again.'
  if(syncing)return 'Wait for Drive sync to finish, then try again.'
  if(ai)return 'Wait for the AI request or Yummary report to finish, then try again.'
  if(transfer)return 'Finish the transfer or close Settings to discard the transfer code before updating.'
  if(targets)return 'Open Goal → Edit daily targets and finish saving your changes before updating.'
  for(const dialog of doc.querySelectorAll('dialog[open]')){
    if(dialog.id==='install'||dialog.id==='options'&&!doc.getElementById('offlineSettings').hidden)continue
    if(dialog.id==='screenLock')return 'Unlock Menumoir and try the update again.'
    if(dialog.querySelector('.photo-list li'))return 'Finish the meal or remove the selected photos before updating.'
    return 'Finish or cancel the open dialog before updating. Save any edits first.'
  }
  for(const field of doc.querySelectorAll('input[type=password], input[type=file], #inviteCode')){
    if(field.value&&!field.closest('dialog:not([open]), #welcome[hidden]'))return 'Finish or clear the pending sign-in, key or file selection before updating.'
  }
  const goal=doc.getElementById('goal-note')
  if(goal&&goal.elements.note.value!==goal.dataset.saved?.replace(/\r\n?/g,'\n'))
    return 'Save your changes in Goal or restore the saved text before updating.'
  if(chat?.busy)return 'Wait for Chat to finish sending, saving or syncing, then try again.'
  if(chat?.draft)return 'Return to Chat. Copy any text you want to keep, then clear the draft and remove selected photos.'
  if(chat?.temporary)return 'Copy anything you want to keep from the temporary chat, then choose New chat before updating.'
  if(chat?.unsaved)return 'This chat was not saved. Copy what you need, then choose New chat before updating.'
  return ''
}
