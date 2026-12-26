import test from 'node:test'
import assert from 'node:assert/strict'
import {profiles,keepGrant,takeGrant} from '../src/accounts.mjs'
import {derive,seal,unseal} from '../src/core.mjs'
import {drive} from '../src/drive.mjs'
const a='a'.repeat(64),b='b'.repeat(64)
function storage(){
  const values=new Map()
  return {get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
}
test('old anchor stays with A, a different passphrase and device key open only B',async()=>{
  const disk=storage(), root='old',p=profiles(root,disk)
  const make=async pass=>seal([],await derive(pass))
  const existing=JSON.stringify({mode:'drive',anchor:'first',blob:await make('fiction-A')})
  disk.setItem(root,existing)
  assert.equal(p.previous(),root)
  assert.equal(p.choose(a,[{id:'first'}]),root)
  const other=p.choose(b,[])
  assert.notEqual(other,root)
  disk.setItem(other,JSON.stringify({anchor:'second',account:b,blob:await make('fiction-B')}))
  p.remember(other)
  assert.equal(p.previous(),other)
  assert.equal(p.choose(b,[{id:'second'}]),other)
  assert.equal(disk.getItem(root),existing)
  await assert.rejects(unseal(JSON.parse(existing).blob,'fiction-B'))
  assert.deepEqual((await unseal(JSON.parse(disk.getItem(other)).blob,'fiction-B')).events,[])
  assert.throws(()=>p.choose(b,[]),/missing/)
  assert.equal(p.choose(a,[{id:'first'}]),root)
})
test('an unlinked local journal cannot be silently claimed by another Google account',()=>{
  const disk=storage(),p=profiles('local',disk)
  disk.setItem('local',JSON.stringify({mode:'local',blob:'unsynced'}))
  assert.notEqual(p.choose(a,[]),'local')
  assert.notEqual(p.choose(a,[]),p.choose(b,[]))
  assert.equal(p.previous(),'local')
})
test('trusted refresh keeps an encrypted tab grant scoped to one account and never extends it',async()=>{
  const disk=storage(),key=await derive('fictional')
  const grant={token:'fake-token',until:Date.now()+60000}
  await keepGrant(disk,a,key,grant)
  assert(!disk.getItem(a+':grant').includes(grant.token))
  assert.deepEqual(await takeGrant(disk,a,key),grant)
  disk.setItem(b+':grant',disk.getItem(a+':grant'))
  assert.equal(await takeGrant(disk,b,key),undefined)
  const cloud=drive()
  cloud.resume(await takeGrant(disk,a,key))
  assert.deepEqual(cloud.grant(),grant)
  cloud.resume({...grant,until:Date.now()-100})
  assert(!cloud.available())
  await keepGrant(disk,a,key,null)
  assert.equal(disk.getItem(a+':grant'),null)
})
test('Drive account lookup uses the existing grant, stable identity and scoped journal queries',async()=>{
  let email='a@example.invalid'
  const cloud=drive(async(url,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer synthetic')
    assert(!opts.method)
    if(url.includes('/about?'))return Response.json({user:{permissionId:'1',emailAddress:email}})
    const params=new URL(url).searchParams
    if(params.get('spaces')==='drive'){
      assert.match(params.get('q'),/appProperties has/)
      return Response.json({files:[]})
    }
    assert.equal(params.get('spaces'),'appDataFolder')
    if(params.get('q').includes('links'))return Response.json({files:[]})
    return Response.json({files:[{id:'anchor'}]})
  })
  cloud.authorize('synthetic',3600)
  const first=await cloud.account()
  email='renamed@example.invalid'
  assert.equal((await cloud.account()).id,first.id)
  assert.equal(first.count,1)
  assert.match(first.id,/^[a-f0-9]{64}$/)
})

test('first setup excludes saved journals even when a different Drive account was selected',()=>{
  const disk=storage(),p=profiles('browser',disk)
  assert.equal(p.hasSaved(),false)
  disk.setItem('browser:account:'+a,'saved')
  assert.equal(p.previous(),'browser')
  assert.equal(p.hasSaved(),true)
  disk.removeItem('browser:account:'+a)
  disk.setItem('browser','saved')
  assert.equal(p.hasSaved(),true)
  assert.equal(profiles('browser',{get length(){throw Error('blocked')}}).hasSaved(),true)
})
