import {endpoint} from '../src/api.mjs'
import {chatPayload,deltas} from '../src/chat-stream.mjs'

// Only normalized text and whitelisted token counts cross the membership boundary.
export async function managedChat(request,key,provider){
  const body=chatPayload(await request.json())
  const controller=new AbortController()
  const response=await provider(endpoint,{method:'POST',redirect:'manual',cache:'no-store',
    signal:AbortSignal.any([request.signal,controller.signal,AbortSignal.timeout(100000)]),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const encoder=new TextEncoder()
  const event=data=>encoder.encode('data: '+JSON.stringify(data)+'\n\n')
  let tail='',tokenUsage
  const iterator=deltas(response,false,undefined,value=>{tokenUsage=value})
  const stream=new ReadableStream({
    async pull(out){
      try{
        const {value,done}=await iterator.next()
        if(done){
          out.enqueue(event({type:'response.completed',tokenUsage}))
          out.close()
          return
        }
        if((tail+value).includes(key))throw Error()
        tail=(tail+value).slice(1-key.length)
        out.enqueue(event({type:'response.output_text.delta',delta:value}))
      }catch{
        controller.abort()
        out.enqueue(event({type:'response.failed',tokenUsage}))
        out.close()
      }
    },
    cancel(){controller.abort();return iterator.return()}
  })
  return new Response(stream,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
}
