import {mealReferences} from './meal-references.mjs'
import {activityScope} from './activity-scope.mjs'
import {malformed,bounded} from './response-repair.mjs'
import {normalizeUsage} from './token-usage.mjs'
import {streamChat} from './chat-stream.mjs'
const $=id=>document.getElementById(id)
export function membership(cloud,info,send=fetch){
  const state={active:false,admin:false,unavailable:false}
  let usage=''
  async function request(action,input={},onUsage,onDispatch){
    const ticket=cloud.grant()?.ticket
    if(!ticket)throw Error('Reconnect your Google account.')
    const log=activityScope(info.id)
    try{
      const result=await submit(action,input,ticket,onUsage,onDispatch)
      log('identity')
      if(action==='reserve')log(result.granted===true?'reserved':'duplicate')
      return result
    }catch(error){
      log('identityFailed')
      if(action==='reserve')log('reservationFailed')
      throw error
    }
  }
  async function submit(action,input,ticket,onUsage,onDispatch){
    let response
    try{
      const pending=send('/oauth/member',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,action,input}),
        signal:AbortSignal.timeout(action==='estimate'?125000:35000)})
      onDispatch?.()
      response=await pending
    }catch{throw Error('Membership service unavailable. Check your connection before retrying.')}
    if(!cloud.available())throw Error('Account disconnected.')
    // An empty or cut-off reply must never show a raw parser message.
    const result=await response.json().catch(()=>null)
    if(action==='estimate'){
      const tokens=normalizeUsage(result?.tokenUsage)
      delete result?.tokenUsage
      if(tokens)onUsage?.(tokens)
      if(response.status===422&&input.allowRepair===true&&bounded(result?.repairText))
        throw malformed(result.repairText)
    }
    if(!response.ok||!result)throw Error(result?.error||(action==='redeem'?'This code could not be checked. Check it for typos, then try again.':
      action==='estimate'?'The VIP service sent no usable reply. Check Usage & cost before retrying.':'Unable to check VIP membership.'))
    return result
  }
  async function status(){
    const result=await request('status')
    state.active=result.active===true
    state.admin=result.admin===true
    state.counts=result.counts
    state.unavailable=false
  }
  const managed={managed:true,
    chat(input,options){
      if(!managed.ready())throw Error('Reconnect your invited Google account.')
      return streamChat(send,cloud.grant()?.ticket,input,options,'vip')
    },ready:()=>state.active&&cloud.available(),usage:()=>usage,
    async run({model,effort,description,images,meal,references,guidanceMode,afterPhotos,targets,targetRanges,goal,summary,prompt,includeProfile,weeklyFoods,reformat},{onUsage,onDispatch,allowRepair}={}){
      if(!state.active)throw Error('Reconnect your invited Google account.')
      const result=await request('estimate',{model,effort,allTargets:targets,description,images,meal,guidanceMode,afterPhotos,targets,targetRanges,goal,summary,prompt,includeProfile,weeklyFoods,reformat,
        references:!targets&&!summary&&!reformat&&references?.length?mealReferences(references):undefined,
        allowRepair:allowRepair||undefined},onUsage,onDispatch)
      usage=result.usage||''
      return result
    }}
  return {state,managed,status,request,label:info.label}
}

function enterInvitation(m){
  const dialog=$('invitation'),form=$('redeem')
  const skip=dialog.querySelector('[data-close]')
  dialog.oncancel=e=>{if(skip.disabled)e.preventDefault()}
  $('invitedAccount').textContent=m.label
  form.reset()
  const error=form.querySelector('.error')
  error.textContent=''
  return new Promise(resolve=>{
    dialog.onclose=()=>{form.reset();form.onsubmit=null;dialog.onclose=null;resolve()}
    form.onsubmit=async event=>{
      event.preventDefault()
      const submit=$('claimInvite')
      submit.disabled=skip.disabled=true
      error.textContent='Checking invitation…'
      try{
        const result=await m.request('redeem',{code:$('inviteCode').value.trim()})
        if(!result.active)throw Error('This invitation could not be applied.')
        m.state.active=true
        if(m.state.admin)await m.status().catch(()=>{})
        dialog.close()
      }catch(e){error.textContent=e.message}
      finally{submit.disabled=skip.disabled=false}
    }
    dialog.showModal()
  })
}
export async function checkMembership(cloud,info,offer,guard=()=>{}){
  if(!cloud.grant()?.ticket||!info||location.hostname==='menumoir-pwa-preview.pages.dev')return
  const m=membership(cloud,info)
  info.membership=m
  try{
    await m.status()
    guard()
    if(offer&&!m.state.active)await enterInvitation(m)
  }catch{m.state.unavailable=true}
}

export function manage(m){
  if(!m?.state.admin)return
  const dialog=$('invitations'),form=$('issue'),message=form.querySelector('.error')
  const output=$('newInvites'),generate=$('issueButton')
  const counts=()=>{
    const {total,used}=m.state.counts
    $('inventory').textContent=(total-used)+' unused · '+used+' redeemed'
  }
  const clear=()=>{output.value='';$('issued').hidden=true;message.textContent='';form.reset()}
  clear()
  generate.hidden=false
  counts()
  dialog.onclose=()=>{clear();form.onsubmit=null;dialog.onclose=null}
  dialog.oncancel=e=>{if(generate.disabled)e.preventDefault()}
  form.onsubmit=async e=>{
    e.preventDefault()
    if(generate.disabled||generate.hidden)return
    const count=Number($('inviteCount').value)
    if(!confirm('Generate '+count+' single-use invitation'+(count===1?'':'s')+'? Anyone who redeems one can use the owner’s OpenAI quota.'))return
    generate.disabled=$('finishInvites').disabled=true
    message.textContent=''
    try{
      const result=await m.request('issue',{count})
      $('issueButton').hidden=true
      output.value=result.codes.join('\n')
      $('issued').hidden=false
      m.state.counts.total+=result.codes.length
      counts()
      output.focus()
      output.select()
    }catch(e){message.textContent=e.message}
    finally{generate.disabled=$('finishInvites').disabled=false}
  }
  $('copyInvites').onclick=async()=>{
    try{await navigator.clipboard.writeText(output.value);$('copyInvites').textContent='Copied'}
    catch{output.focus();output.select()}
  }
  $('copyInvites').textContent='Copy codes'
  dialog.showModal()
  m.status().then(counts).catch(()=>{message.textContent='Could not refresh totals.'})
}
