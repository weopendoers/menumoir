import test from 'node:test'
import assert from 'node:assert/strict'
import {membership} from '../src/membership.mjs'
import {exchange} from '../src/offline-auth.mjs'
import {retrieve} from '../src/background.mjs'
import {drive} from '../src/drive.mjs'

const parser=/JSON|Unexpected|undefined|null/
const cut=status=>async()=>new Response(status===200?'{"cut':'',{status})
async function message(run){
  try{await run()}catch(error){return error.message}
  assert.fail('Expected a clear failure')
}

test('an empty or cut-off service reply is explained instead of showing a parser message',async()=>{
  for(const status of [200,403,404,500]){
    const vip=membership({grant:()=>({ticket:'fictional'}),available:()=>true},{},cut(status))
    assert.match(await message(()=>vip.request('redeem',{code:'MADE-UP'})),/^This code could not be checked\./)
    assert.match(await message(()=>vip.request('status')),/^Unable to check VIP membership\./)
    assert.match(await message(()=>vip.request('estimate')),/Check Usage & cost before retrying/)
  }
  assert.equal(await message(()=>exchange({},cut(200))),'Could not verify Google access.')
  assert.doesNotMatch(await message(()=>exchange({code:'fictional'},cut(409))),parser)
  assert.match(await message(()=>retrieve(cut(200),'fictional','resp_fictional')),/^Could not recover the OpenAI response/)
  const api=drive(cut(200))
  api.authorize('fictional-drive-token',3600)
  assert.equal(await message(()=>api.account()),'Google Drive sent an incomplete reply. Try again.')
})

test('a clear answer from the VIP service is still shown as written',async()=>{
  const vip=membership({grant:()=>({ticket:'fictional'}),available:()=>true},{},
    async()=>Response.json({error:'This code was already used.'},{status:409}))
  assert.equal(await message(()=>vip.request('redeem',{code:'MADE-UP'})),'This code was already used.')
})
