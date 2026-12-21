import test from 'node:test'
import assert from 'node:assert/strict'
import {openAI} from '../src/openai.mjs'
import {bundle} from '../build.mjs'

test('blocked, unauthorized and limited API calls never retry, use a relay or expose keys',async()=>{
  const key='sk-'+'q'.repeat(30)
  for(const code of [0,401,403,429,503]){
    const calls=[]
    const ai=openAI(async(url,opts)=>{
      calls.push([url,opts])
      if(!code)throw Error('Transport error '+key)
      return new Response(key,{status:code})
    })
    ai.configure(key)
    await assert.rejects(ai.run({description:'Fictional banana'}),error=>!error.message.includes(key))
    assert.equal(calls.length,1)
    const [[url,opts]]=calls
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.cache,'no-store')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.headers.Authorization,'Bearer '+key)
    assert(!opts.body.includes(key))
  }
})

test('the journal page loads only its own scripts and never sends forms',()=>{
  const html=bundle()['index.html']
  assert(html.includes("script-src 'self';"))
  assert(html.includes("form-action 'none';"))
  assert(html.includes("connect-src 'self' https://www.googleapis.com https://api.openai.com https://generativelanguage.googleapis.com;"))
  assert(!html.includes('accounts.google.com'))
  assert(!html.includes('https://script.google.com'))
})
