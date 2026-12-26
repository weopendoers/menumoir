// Add a Show button to each Password field. Text is hidden again as soon as
// the field is submitted, its dialog closes or the page leaves the screen.
export function showPasswords(document){
  const hidden=[]
  for(const input of document.querySelectorAll('input[type=password]:is([autocomplete=current-password],[autocomplete=new-password],#restorePass,#recoveryBackupPass)')){
    const box=document.createElement('div'),button=document.createElement('button')
    box.className='secret'
    button.type='button'
    button.className='link'
    const label=(document.querySelector('label[for="'+input.id+'"]')?.textContent||'Password').trim()
    const show=visible=>{
      input.type=visible?'text':'password'
      button.textContent=visible?'Hide':'Show'
      button.setAttribute('aria-label',(visible?'Hide ':'Show ')+label)
    }
    button.onclick=()=>show(input.type==='password')
    show(false)
    input.before(box)
    box.append(input,button)
    hidden.push(()=>show(false))
  }
  const hide=()=>hidden.forEach(run=>run())
  document.addEventListener('submit',hide,true)
  document.addEventListener('close',hide,true)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hide()})
  return hide
}
