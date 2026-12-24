import {seal,unseal} from './core.mjs'

export const personalProviders=['openai','gemini']
const scope='Menumoir:device-credential:v1:'
const unreadable=()=>Error('The key saved in this browser could not be opened. Enter it again or remove the saved copy.')
const changed=()=>Error('The key saved in this browser changed. Review it before continuing.')

export function localCredentials(storage,slot){
  function name(provider){
    if(!personalProviders.includes(provider))throw Error('Choose a personal AI provider.')
    return slot+':device-credential:'+provider
  }
  const purpose=provider=>scope+JSON.stringify([slot,provider])
  const record=provider=>storage.getItem(name(provider))
  const current=(provider,expected)=>record(provider)===expected
  async function read(provider,keys,saved=record(provider)){
    if(saved===null)return
    try{
      if(saved.length>2048)throw unreadable()
      const value=await unseal(saved,keys,purpose(provider))
      if(typeof value!=='string'||!value.length||value.length>453)throw unreadable()
      return value
    }catch{throw unreadable()}
  }
  async function write(provider,keys,value,expected,check){
    if(typeof value!=='string'||!value.length||value.length>453)throw unreadable()
    const encrypted=await seal(value,keys,purpose(provider))
    check()
    if(!current(provider,expected))throw changed()
    try{storage.setItem(name(provider),encrypted)}
    catch{throw Error('Could not save the encrypted key in this browser. Check browser storage or choose session only.')}
    return encrypted
  }
  function forget(provider,expected){
    if(!current(provider,expected))throw changed()
    try{storage.removeItem(name(provider))}
    catch{throw Error('Could not remove the encrypted key. Check browser storage and try again.')}
  }
  return {name,record,current,read,write,forget}
}
