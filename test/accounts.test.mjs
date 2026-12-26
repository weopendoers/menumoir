import test from 'node:test'
import assert from 'node:assert/strict'
import {profiles,keepGrant,takeGrant,journalName,shortAddress} from '../src/accounts.mjs'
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
  // The account is verified, so its copy opens even when Drive lost the file.
  assert.equal(p.choose(b,[]),other)
  const saved=disk.getItem(other)
  disk.setItem(other,JSON.stringify({...JSON.parse(saved),account:undefined}))
  assert.throws(()=>p.choose(b,[]),/missing/)
  disk.setItem(other,JSON.stringify({...JSON.parse(saved),account:a}))
  assert.throws(()=>p.choose(b,[{id:'second'}]),/missing/)
  disk.setItem(other,saved)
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
test('locked journals are told apart without an account address',()=>{
  const disk=storage()
  disk.setItem('here',JSON.stringify({mode:'local'}))
  disk.setItem('drive',JSON.stringify({mode:'drive',anchor:'one',account:a}))
  assert.equal(journalName(disk,'here'),'journal kept only in this browser')
  assert.equal(journalName(disk,'drive'),'Google Drive journal')
  disk.setItem('drive:verification',JSON.stringify({anchor:'one',at:'2026-02-03T10:00:00.000Z'}))
  assert.match(journalName(disk,'drive'),/^Google Drive journal, last synced here .*2026/)
  // Another file's sync time must not describe this journal.
  disk.setItem('drive:verification',JSON.stringify({anchor:'two',at:'2026-02-03T10:00:00.000Z'}))
  assert.equal(journalName(disk,'drive'),'Google Drive journal')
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

test('an address is shortened to two characters at most and never kept whole',()=>{
  for(const [label,short] of [['second-person@example.org','se…@example.org'],['ab@example.org','a…@example.org'],['a@example.org','…@example.org'],
    ['😀😀😀@example.org','😀😀…@example.org'],['Account abc123',''],['',''],[undefined,'']])assert.equal(shortAddress(label),short)
})

test('shortened addresses exist only beside another journal and only for Drive journals',()=>{
  const disk=storage(),p=profiles('old',disk),other='old:account:'+b,kept=()=>[disk.getItem('old:address'),disk.getItem(other+':address')]
  disk.setItem('old',JSON.stringify({mode:'drive',account:a,anchor:'one'}))
  p.keepAddress('old','first-person@example.org')
  assert.deepEqual(kept(),[null,null])
  disk.setItem(other,JSON.stringify({mode:'drive',account:b,anchor:'two'}))
  p.keepAddress('old','first-person@example.org')
  p.keepAddress(other,'second-person@example.org')
  assert.deepEqual(kept(),['fi…@example.org','se…@example.org'])
  for(let i=0;i<disk.length;i++)assert.doesNotMatch(disk.getItem(disk.key(i)),/first-person|second-person/)
  // Unknown for now, for example while locked: keep what is there.
  p.keepAddress(other,'')
  assert.deepEqual(kept(),['fi…@example.org','se…@example.org'])
  assert.equal(journalName(disk,'old'),'Google Drive journal of fi…@example.org')
  // Two that look the same also need the last sync.
  disk.setItem('old:verification',JSON.stringify({anchor:'one',at:'2026-02-03T10:00:00.000Z'}))
  p.keepAddress(other,'fine@example.org')
  assert.match(journalName(disk,'old'),/^Google Drive journal of fi…@example\.org, last synced here .*2026/)
  // A journal that left Drive, then a browser with one journal.
  disk.setItem('old',JSON.stringify({mode:'local'}))
  p.keepAddress('old','first-person@example.org')
  assert.deepEqual(kept(),[null,'fi…@example.org'])
  disk.removeItem('old')
  p.pruneAddresses()
  assert.deepEqual(kept(),[null,null])
})
