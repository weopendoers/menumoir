const $=id=>document.getElementById(id)

// The index and the detail pane share the same six sections at both widths.
export function settingsNavigation({icon,enter,leave,canLeave}){
  const dialog=$('options'),body=$('settingsBody'),index=$('settingsIndex'),title=$('settingsTitle')
  const phone=matchMedia('(max-width: 780px)')
  const rows=new Map()
  let selected='',scroll=0
  for(const panel of body.querySelectorAll('[data-category]')){
    const {category,symbol,title}=panel.dataset
    const row=document.createElement('button')
    row.type='button'
    row.setAttribute('aria-controls',panel.id)
    panel.setAttribute('aria-label',title)
    panel.tabIndex=-1
    row.innerHTML=icon(symbol)+'<span></span><small></small>'+icon('ChevronRight')
    row.querySelector('span').textContent=title
    row.onclick=()=>go(panel.id)
    $(category+'Settings').append(row)
    rows.set(panel.id,row)
  }
  function show(id,focus=true){
    const previous=selected
    if(previous)leave(previous)
    if(!selected)scroll=index.scrollTop
    selected=id
    dialog.classList.toggle('detail',!!id)
    title.textContent=id?$(id).dataset.title:''
    for(const [key,row] of rows){
      $(key).hidden=id!==key
      if(id===key)row.setAttribute('aria-current','page')
      else row.removeAttribute('aria-current')
    }
    body.querySelector('.error').textContent=''
    if(id){
      enter(id)
      body.scrollTop=0
      if(focus)$(selected).focus({preventScroll:true})
    }else{
      index.scrollTop=scroll
      if(focus)rows.get(previous)?.focus({preventScroll:true})
    }
  }
  function go(id){
    if(id!==selected&&canLeave(selected))show(id)
  }
  function open(id){
    selected=''
    show(id||(phone.matches?'':'yourData'),false)
    dialog.showModal()
    // Hidden scroll containers ignore scrollTop until the dialog is laid out.
    scroll=index.scrollTop=body.scrollTop=0
    if(selected)$(selected).focus({preventScroll:true})
  }
  function close(){
    if(!canLeave(selected))return false
    dialog.close()
    return true
  }
  $('settingsBack').onclick=()=>go('')
  $('settingsClose').onclick=close
  dialog.oncancel=e=>{
    e.preventDefault()
    if(phone.matches&&selected)go('')
    else close()
  }
  dialog.addEventListener('close',()=>{
    if(dialog.open)return
    if(selected)leave(selected)
    selected=''
  })
  phone.addEventListener('change',()=>{
    if(!dialog.open)return
    if(!phone.matches&&!selected)show('yourData')
    else if(selected&&(index.contains(document.activeElement)||document.activeElement===document.body))$(selected).focus()
  })
  function status(id,value){rows.get(id).querySelector('small').textContent=value}
  return {open,go,close,status}
}
