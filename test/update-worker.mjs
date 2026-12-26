import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import vm from 'node:vm'
import {requestChoice} from '../src/updates.mjs'

// Run the generated worker in separate lifetimes over one persistent cache
// store. Real response streams and MessagePorts exercise the wire protocol.
export const scope='https://example.org/preview/'
const prefix='menumoir-pwa:'+scope+':'
export function installation(site,{onList}={}){
  const stores=new Map(),requests=[],windows=[],notifications=[]
  let now=Date.now(),listeners,offline=false,full=false,claimed=false,skipped=0
  const caches={
    async open(name){
      if(!stores.has(name))stores.set(name,new Map())
      const cache=stores.get(name)
      return {
        async put(url,response){
          if(full)throw Error('QuotaExceededError')
          cache.set(url,{body:await response.bytes(),headers:response.headers})
        },
        async match(url){
          const item=cache.get(url)
          if(item)return new Response(item.body,{headers:item.headers})
        }
      }
    },
    async keys(){return [...stores.keys()]},
    async delete(name){return stores.delete(name)}
  }
  const source={id:'app',type:'window',frameType:'top-level',url:scope}
  const worker={postMessage(data,ports){listeners.message({source,ports,data,waitUntil(){}})}}
  function boot(build=site){
    listeners={}
    const self={skipWaiting:async()=>{skipped++},location:new URL(scope),registration:{scope},clients:{
      claim:async()=>{claimed=true},
      matchAll:async options=>{
        onList?.(windows,options)
        return windows.map((client,id)=>({
          postMessage:value=>notifications.push(value),...(typeof client==='string'?{id,url:scope+client}:client)
        }))
      }
    },addEventListener:(type,fn)=>listeners[type]=fn}
    const fetch=async(url,options)=>{
      const path=url.split('?')[0].slice(scope.length)
      requests.push({url,path,options})
      if(offline||!Object.hasOwn(site,path))throw Error('offline')
      return new Response(site[path])
    }
    vm.runInNewContext(build['sw.js'],{self,URL,Request,Response,Headers,AbortSignal,crypto,btoa,TextEncoder,TextDecoder,
      Date:{now:()=>now},caches,fetch,CryptoKey,setTimeout:(f,ms)=>setTimeout(f,ms).unref()})
  }
  boot()
  async function cycle(){
    for(const name of ['install','activate']){
      let task
      listeners[name]({waitUntil:promise=>task=promise})
      await task
    }
  }
  function serve(path,options={}){
    let response
    const url=new URL(path,scope).href
    listeners.fetch({clientId:options.clientId,replacesClientId:options.replacesClientId,resultingClientId:options.resultingClientId,
      request:{url,method:options.method||'GET',headers:new Headers(options.headers),mode:options.mode||'navigate',destination:options.destination},
      respondWith:promise=>response=promise})
    return response
  }
  const send=(action='status',state,extra={})=>requestChoice(worker,action,state,extra)
  function corrupt(release,path='app.mjs'){
    stores.get(prefix+'app-'+release.hash).set(scope+path,{body:'tampered'})
  }
  function verifyRequests(){
    for(const {url,path,options} of requests){
      assert(url.startsWith(scope))
      assert.equal(options.credentials,'omit')
      assert.equal(options.cache,'no-store')
      assert.equal(options.mode,'same-origin')
      assert.equal(options.referrerPolicy,'no-referrer')
      if(path!=='release.txt')assert.equal(options.integrity,'sha256-'+createHash('sha256').update(site[path]).digest('base64'))
    }
  }
  return {boot,cycle,serve,send,corrupt,verifyRequests,windows,requests,stores,notifications,source,worker,
claimed:()=>claimed,skipped:()=>skipped,online:value=>offline=!value,full:value=>full=value,advance:ms=>now+=ms,release:files=>site=files}
}
