export const reviewGroups={
  food:'Food Log',report:'Manual Yummary',targets:'Daily targets',test:'API test',
  reformat:'Reformat reply',retry:'Retry original request'
}

export function showReviewSettings(panel,prefs,protectedHere,refresh){
  const list=panel.querySelector('[data-reviews]')
  const status=panel.querySelector('[role=status]')
  status.textContent=protectedHere?'Maximum Privacy is on. Each AI request, including Chat, requires a review.':''
  list.replaceChildren()
  for(const [id,label] of Object.entries(reviewGroups)){
    const row=document.createElement('div'),name=document.createElement('strong'),detail=document.createElement('small')
    const saved=prefs?.read(id)
    name.textContent=label
    detail.textContent=saved?'Skip review · '+saved.label:'Ask every time'
    row.append(name,detail)
    if(saved){
      const reset=document.createElement('button')
      reset.type='button'
      reset.className='link'
      reset.textContent='Ask again'
      reset.setAttribute('aria-label','Ask again for '+label)
      reset.onclick=()=>{
        try{prefs.restore(id)}catch(error){status.textContent=error.message;return}
        reset.remove()
        detail.textContent='Ask every time'
        status.textContent='Reviews restored for '+label+'.'
        name.tabIndex=-1
        name.focus()
        refresh()
      }
      row.append(reset)
    }
    list.append(row)
  }
}
