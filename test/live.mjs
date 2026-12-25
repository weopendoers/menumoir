import {clientId} from './client.mjs'
import {connect} from './authorize.mjs'
import {drive} from './drive.mjs'
import {openAI} from './openai.mjs'
import {change,derive,summary} from './core.mjs'

function show(text){
  const item=document.createElement('li')
  item.textContent=text
  document.getElementById('results').append(item)
}
function verify(condition,text){
  if(!condition)throw Error(text+' failed.')
  show(text+' passed.')
}
const synthetic='Disposable fictional PWA records 2026'
const blank=writer=>({writer,check(){},events:[]})
async function run(){
  const {token,seconds}=await connect(clientId)
  const a=drive(),b=drive()
  a.authorize(token,seconds);b.authorize(token,seconds)
  show('Authorized.')
  const first=await a.inspect(synthetic)
  const A={...blank('synthetic-A'),keys:first.keys||await derive(synthetic),events:first.events}
  const B=blank('synthetic-B')
  const food=crypto.randomUUID()
  const meal={name:'QA oats',local:'2026-01-01T12:00',amounts:{kcal:185},source:'manual',zone:'UTC',notes:'Synthetic'}
  const read=state=>summary(state.events,'2026-01-01').meals.find(e=>e.id===food)?.value.amounts.kcal
  A.events.push(change(A.events,food,meal))
  Object.assign(A,await a.sync(A))
  show('A saved and read back an encrypted snapshot.')
  Object.assign(B,await b.inspect(synthetic))
  verify(read(B)===185,'B decrypts 185 kcal from Drive')
  B.events.push(change(B.events,food,{...meal,amounts:{kcal:210}}))
  Object.assign(B,await b.sync(B))
  Object.assign(A,await a.sync(A))
  verify(read(A)===210,'A merges B’s edit to 210 kcal')
  A.events.push(change(A.events,food,null))
  Object.assign(A,await a.sync(A))
  Object.assign(B,await b.sync(B))
  verify(read(B)===undefined,'B receives deletion')
  a.disconnect();b.disconnect()
  show('Drive checks complete.')
}
document.querySelector('#drive').onclick=async event=>{
  const button=event.currentTarget
  button.disabled=true
  try{await run()}catch(e){show(e.message)}finally{button.disabled=false}
}
document.querySelector('#ai').onclick=async()=>{
  const ai=openAI()
  ai.configure('sk-'+'x'.repeat(32))
  try{await ai.run({description:'Fictional banana'})}catch(error){
    show(error.message.includes('key and model')?'OpenAI returned an authorization error as expected.':error.message)
  }finally{ai.clear()}
}

document.querySelector('#transport').onclick=async()=>{
  for(const endpoint of ['responses','chat/completions']){
    try{
      const response=await fetch('https://api.openai.com/v1/'+endpoint,{
        method:'POST',redirect:'error',credentials:'omit',
        headers:{'Content-Type':'application/json',Authorization:'Bearer sk-'+'x'.repeat(32)},
        body:'{}'
      })
      show(endpoint+' · HTTP '+response.status)
    }catch(e){show(endpoint+' · '+e.name+' · '+e.message)}
  }
}

document.querySelector('#keys').onclick=async event=>{
  const button=event.currentTarget
  button.disabled=true
  const a=drive(),b=drive()
  try{
    const {token,seconds}=await connect(clientId)
    a.authorize(token,seconds);b.authorize(token,seconds)
    const {name}=await a.account()
    if(name!=='Menumoir PWA QA v1.enc')throw Error('Isolated test storage required.')
    const A=await a.inspect(synthetic),B=await b.inspect(synthetic)
    if(!A.keys||!B.keys)throw Error('Run the replica check first.')
    const fake='sk-'+'x'.repeat(32),other='demo'.repeat(10)
    const before=(await a.credentialSnapshot(A.keys)).values
    if(before.openai&&before.openai!==fake||before.gemini&&before.gemini!==other)throw Error('Unexpected QA state. No writes.')
    await a.credentialSnapshot(A.keys,{provider:'openai',key:fake})
    verify((await b.credentialSnapshot(B.keys)).values.openai===fake,'B restores the encrypted OpenAI placeholder')
    await b.credentialSnapshot(B.keys,{provider:'gemini',key:other})
    const both=(await a.credentialSnapshot(A.keys)).values
    verify(both.openai===fake&&both.gemini===other,'A restores both provider placeholders')
    await b.credentialSnapshot(B.keys,{provider:'gemini',key:''})
    await a.credentialSnapshot(A.keys,{provider:'openai',key:''})
    verify(!Object.keys((await b.credentialSnapshot(B.keys)).values).length,'B sees both keys removed')
  }catch(e){show(e.message)}finally{a.disconnect();b.disconnect();button.disabled=false}
}

// Dedicated synthetic replica, no access to the normal journal namespace.
document.querySelector('#access').onclick=async event=>{
  const button=event.currentTarget
  button.disabled=true
  try{
    const promise=connect(clientId)
    const {drive:fixture}=await import('./recovery-drive.mjs')
    const {token,seconds}=await promise
    const a=fixture(),b=fixture()
    a.authorize(token,seconds);b.authorize(token,seconds)
    const info=await a.account(),pass='Disposable recovery test one'
    if(info.name!=='Menumoir PWA QA recovery v1.enc')throw Error('Expected the isolated recovery fixture.')
    const state=await a.sync({...blank('qa-recovery'),keys:info.count?(await a.inspect(pass)).keys:await derive(pass)})
    const options={account:info.id,anchor:state.anchor,check(){}}
    const newPass='Disposable recovery test two'
    await a.credentialSnapshot(state.keys,{provider:'gemini',key:'x'.repeat(30)})
    await a.protect({...options,currentPass:pass,keys:state.keys,newPass})
    const next=await b.unlock({...options,pass:newPass})
    verify(next.keys.salt!==state.keys.salt,'New journal key verified on a second client')
    verify(!(await a.protection(info.id)).enabled,'Account recovery disabled')
    const final=await a.unlock({...options,pass:newPass})
    verify((await a.credentialSnapshot(final.keys)).values.gemini==='x'.repeat(30),'Rotated key file readback')
    await a.credentialSnapshot(final.keys,{provider:'gemini',key:''})
    await a.protect({...options,keys:final.keys,currentPass:newPass,newPass:pass})
    show('Recovery checks complete.')
  }catch(e){show(e.message)}finally{button.disabled=false}
}
