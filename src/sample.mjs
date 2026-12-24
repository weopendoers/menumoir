try{
  const [{mount},{sampleJournal},{sampleChat},{sampleSettings}]=await Promise.all([
    import('./web/app.mjs'),import('./sample-journal.mjs'),import('./sample-chat.mjs'),import('./sample-settings.mjs')
  ])
  // Use the same views with no account, persistent storage or service clients.
  const store=sampleJournal()
  const chat=sampleChat(store)
  const preferences=sampleSettings(store,chat)
  const backups=()=>preferences('backups')
  const open=mount({...store,chat,preferences,aiEnabled:()=>false,
    download:backups,exportReadable:backups,lock:()=>location.replace('./')})
  await open()
}catch(error){
  const status=document.getElementById('sampleStatus')
  if(status)status.textContent='Couldn’t open the sample. Check your connection and reload.'
  else throw error
}
