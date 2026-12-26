const normalize=text=>text.replace(/\r\n?/g,'\n')

// Unsaved goal text stays in memory when the Goal page is redrawn or closed.
// Remember the saved goal it was based on, so a later save still detects
// changes made on another device. Nothing is written to storage.
export function goalDraft(){
  let draft=null
  const beforeUnload=event=>{
    event.preventDefault()
    event.returnValue=true
  }
  function set(next){
    if(next&&!draft)window.addEventListener('beforeunload',beforeUnload)
    if(!next&&draft)window.removeEventListener('beforeunload',beforeUnload)
    draft=next
  }
  return {
    get:()=>draft,
    change:(note,saved)=>set(normalize(note)===normalize(saved)?null:{note,saved}),
    rebase(saved){if(draft)this.change(draft.note,saved)},
    // Text typed after the request started is still unsaved.
    saved(sent,saved){
      if(draft?.note===sent)set(null)
      else this.rebase(saved)
    },
    clear:()=>set(null)
  }
}
