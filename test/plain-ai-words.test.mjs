import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {estimate} from '../src/api.mjs'
import {gemini} from '../src/gemini.mjs'
import {deltas} from '../src/chat-stream.mjs'

const jargon=/model access|VIP quota|request metadata|API credits|HTTP/

test('AI settings explain cost and the usage record without unexplained terms',()=>{
  const files=bundle('')
  for(const page of ['index.html','vip/index.html']){
    const [,hint]=files[page].match(/id="aiCost">([^]*?)<\/p>/)
    assert.doesNotMatch(hint,jargon)
    assert.match(hint,/can cost money.*record of each request, such as its date, model and cost/)
  }
  assert.doesNotMatch(files['web/ai-features.mjs'],/ · unavailable/)
  assert.doesNotMatch(files['web/ai-features.mjs'].match(/data-cost>([^<]*)/)[1],jargon)
})

test('refused and unfinished AI requests say what to do next',async()=>{
  const messages=[]
  for(const status of [401,403,500])try{estimate(status,null)}catch(error){messages.push(error.message)}
  const client=gemini(async()=>new Response('',{status:403}))
  client.configure('AIzaFictionalKey00000000000')
  await client.run({description:'Fictional oats',model:'gemini-3.8-flash',effort:'low'}).catch(error=>messages.push(error.message))
  for(const status of [401,500])
    await deltas(new Response('',{status})).next().catch(error=>messages.push(error.message))
  assert.equal(messages.length,6)
  for(const message of messages){
    assert.doesNotMatch(message,jargon)
    assert.match(message,/choose another model/)
  }
})
