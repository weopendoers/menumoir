import assert from 'node:assert/strict'
import test from 'node:test'
import {change,derive,seal} from '../src/core.mjs'
import {drive} from '../src/drive.mjs'
import {driveNames} from '../src/drive-folder.mjs'
import {insert,listing} from './drive-fixture.mjs'

const folderType='application/vnd.google-apps.folder'
const check=()=>{}
const pass='Synthetic account example'
const keys=await derive(pass)
const names=driveNames(0)
const visible=(id,role,fields={})=>({id,name:id,mimeType:'application/json',ownedByMe:true,shared:false,
  appProperties:{menumoir:names.namespace,role},...fields})
const hidden=(id,name,fields={})=>({id,name,mimeType:'application/json',parents:['appDataFolder'],...fields})
const folder=(id,role,parent)=>visible(id,role,{mimeType:folderType,parents:[parent]})

function mock(rows=[]){
  const files=new Map(rows.map(file=>[file.id,file]))
  const deletes=[],metadataReads=[],mediaReads=[],listPages=[]
  const control={owner:'synthetic-owner',listPage:null,deleteItem:null,about:null,unlisted:new Set()}
  const request=async(url,options)=>{
    const u=new URL(url),id=u.pathname.split('/').at(-1),bearer=options.headers.Authorization
    assert.equal(u.origin,'https://www.googleapis.com')
    assert.equal(options.cache,'no-store')
    assert.equal(options.credentials,'omit')
    assert.match(bearer,/^Bearer test/)
    if(id==='about')return Response.json({user:{permissionId:control.about?.()??control.owner}})
    if(options.method==='DELETE'){
      assert.notEqual(id,'files')
      assert.notEqual(id,'trash')
      deletes.push(id)
      const status=control.deleteItem?.(id)??204
      if(status===204)files.delete(id)
      return new Response(null,{status})
    }
    if(options.method==='POST'){
      const result=insert(files,options.body,u.searchParams.has('uploadType'))
      files.get(result.id).mimeType??='application/octet-stream'
      return Response.json(result)
    }
    if(u.searchParams.has('alt')){
      mediaReads.push(id)
      const file=files.get(id)
      return file?new Response(file.contents,{headers:{etag:'1'}}):new Response(null,{status:404})
    }
    if(id!=='files'){
      metadataReads.push(id)
      return files.has(id)?Response.json({id}):new Response(null,{status:404})
    }
    if(u.searchParams.has('q'))return Response.json({files:listing(files,u)})
    const space=u.searchParams.get('spaces'),token=u.searchParams.get('pageToken')
    const list=[...files.values()].filter(f=>!control.unlisted.has(f.id)&&
      (f.parents?.[0]==='appDataFolder')===(space==='appDataFolder'))
    const start=Number(token),pageSize=2,next=start+pageSize
    listPages.push({space,token})
    return Response.json(control.listPage?.(space,token)??{
      files:list.slice(start,next).map(({contents,...file})=>file),...(next<list.length&&{nextPageToken:String(next)})
    })
  }
  const client=(generation=0)=>{
    const cloud=drive(request)
    cloud.authorize('test',3600,undefined,generation)
    return cloud
  }
  return {control,files,client,deletes,metadataReads,mediaReads,listPages,request}
}

test('deletion verifies identity outside sync inventory and deletes only recognized app files from every generation',async()=>{
  const gen=driveNames(3)
  const m=mock([
    folder('root-1','root','root'),folder('root-2','root','root'),folder('bin','backups','root-1'),
    visible('journal','journal',{parents:['somewhere-else']}),
    visible('journal-tail','journal',{name:'Journal-writer-changes.enc',trashed:true}),
    visible('chat','chat',{parents:['root-2'],trashed:true}),
    visible('backup','backup',{parents:['bin']}),
    visible('readme','guide',{mimeType:'text/plain',parents:['root-1']}),
    visible('stale-backup','backup',{appProperties:{menumoir:gen.namespace,role:'backup'},trashed:true}),
    hidden('old-snapshot-1',names.namespace),hidden('old-snapshot-2',names.namespace),
    hidden('credentials',names.keys),hidden('access',names.access),
    hidden('legacy-recovery','Menumoir recovery v1 AAAAAAAAAAAAAAAAAAAAAA=='),
    hidden('stale-anchor',names.reference,{mimeType:'application/octet-stream',appProperties:{journal:'missing'}}),
    hidden('renamed-reference','Moved app data',{appProperties:{menumoir:gen.namespace,role:'reference'}}),
    hidden('stale-credentials',gen.keys),hidden('stale-access',gen.access),
    {id:'user-copy',name:'Journal.enc',mimeType:'application/json',parents:['bin'],ownedByMe:true},
    {id:'user-folder',name:'Menumoir',mimeType:folderType,parents:['root-2'],ownedByMe:true},
    {id:'unlisted-user-copy',name:'README.txt',mimeType:'text/plain',parents:['root-1'],ownedByMe:true},
    {id:'unrelated-trash',name:'Menumoir PWA v1.enc',mimeType:'application/json',trashed:true},
    hidden('unrelated-hidden','Unrelated private data')
  ])
  m.control.unlisted.add('unlisted-user-copy')
  const cloud=m.client()
  await assert.rejects(cloud.account(),/Multiple Menumoir folders/)
  const {id:account,label}=await cloud.identity()
  assert.equal(label,'Account '+account.slice(0,6))
  const result=await cloud.erase({account,check})
  assert.deepEqual(result,{complete:true,deleted:15,remaining:0,unconfirmed:0,blocked:0,retainedFolders:3,retainedFoldersWithContents:2})
  assert.deepEqual([...m.files.keys()],
    ['root-1','root-2','bin','user-copy','user-folder','unlisted-user-copy','unrelated-trash','unrelated-hidden'])
  assert.ok(m.listPages.some(page=>page.space==='appDataFolder'&&page.token==='2'))
  assert.ok(m.listPages.some(page=>page.space==='drive'&&page.token==='2'))
  assert.deepEqual(m.mediaReads,[])
})

test('incomplete and looping lists fail closed before deletes and during final verification',async()=>{
  const m=mock([visible('journal','journal'),hidden('access',names.access)])
  const cloud=m.client(),{id:account}=await cloud.identity()
  m.control.listPage=space=>space==='drive'?{files:[visible('journal','journal')],nextPageToken:'2'}:undefined
  await assert.rejects(cloud.erase({account,check}),/incomplete journal list/)
  assert.deepEqual(m.deletes,[])
  m.control.listPage=space=>m.deletes.length&&space==='appDataFolder'?{files:[],incompleteSearch:true}:undefined
  await assert.rejects(cloud.erase({account,check}),/incomplete journal list/)
  assert.deepEqual(m.deletes,['journal','access'])
  m.control.listPage=null
  assert.equal((await cloud.erase({account,check})).complete,true)
})

test('per-item errors and an unverified 404 leave deletion pending and can be retried',async()=>{
  const m=mock([visible('gone','journal'),visible('still-there','chat'),visible('temporarily-denied','backup'),
    visible('other-owner','chat',{ownedByMe:false})])
  const cloud=m.client(),{id:account}=await cloud.identity()
  m.control.deleteItem=id=>{
    if(id==='gone'){m.files.delete(id);return 404}
    return id==='still-there'?404:403
  }
  const result=await cloud.erase({account,check})
  assert.deepEqual(result,{complete:false,deleted:0,remaining:3,unconfirmed:2,blocked:1,retainedFolders:0,retainedFoldersWithContents:0})
  assert.deepEqual(m.metadataReads,['gone','still-there'])
  assert.deepEqual(m.deletes,['gone','still-there','temporarily-denied'])
  m.control.deleteItem=null
  assert.equal((await cloud.erase({account,check})).remaining,1)
  assert.equal(m.files.has('other-owner'),true)
  m.files.delete('other-owner')
  assert.equal((await cloud.erase({account,check})).complete,true)
})

test('deletion validates the expected account and retries safely after an interrupted item',async()=>{
  const m=mock([visible('journal','journal'),visible('backup','backup')])
  const cloud=m.client(),{id:account}=await cloud.identity()
  await assert.rejects(cloud.erase({account:'different',check}),/original Google account/)
  assert.deepEqual(m.deletes,[])
  const stop=()=>{if(m.deletes.length)throw Error('Interrupted')}
  await assert.rejects(cloud.erase({account,check:stop}),/Interrupted/)
  assert.deepEqual(m.deletes,['journal'])
  m.control.deleteItem=id=>{m.files.delete(id);return 404}
  let about=0
  m.control.about=()=>++about===1?'synthetic-owner':'different'
  await assert.rejects(cloud.erase({account,check}),/original Google account/)
  assert.deepEqual(m.metadataReads,['backup'])
  m.control.about=null
  assert.equal((await cloud.erase({account,check})).complete,true)
})

test('switching Drive authorization stops an in-flight erasure before the next item',async()=>{
  const m=mock([visible('journal','journal'),visible('backup','backup')])
  const cloud=m.client(),{id:account}=await cloud.identity()
  m.control.deleteItem=()=>{cloud.authorize('test-second',3600,undefined,2);return 204}
  await assert.rejects(cloud.erase({account,check}),/Connect Google Drive/)
  assert.deepEqual(m.deletes,['journal'])
  assert.equal(m.files.has('backup'),true)
  assert.equal(cloud.grant().generation,2)
})

test('a fresh generation ignores stale anchors, data, secrets and links from older clients',async()=>{
  const m=mock()
  const old=m.client(),fresh=m.client(2)
  const writer=crypto.randomUUID()
  const oldMeal=change([],crypto.randomUUID(),{name:'Old synthetic meal',local:'2026-12-19T09:15',zone:'UTC',
    amounts:{kcal:185},notes:'Old',source:'manual'})
  const previous=await old.sync({events:[oldMeal],keys,writer,check})
  await old.credentialSnapshot(keys,{provider:'openai',key:'synthetic-old-key'})
  m.files.set('hidden-older',hidden('hidden-older',names.namespace,{contents:await seal([oldMeal],keys)}))
  const {files,id:account}=await fresh.account()
  assert.deepEqual(files,[])
  m.mediaReads.length=0
  await assert.rejects(fresh.inspect(keys,previous.anchor),/does not contain the linked journal/)
  assert.deepEqual(m.mediaReads,[])
  fresh.authorize('test',3600,undefined,2)
  assert.deepEqual((await fresh.credentialSnapshot(keys)).values,{})
  const synced=await fresh.sync({events:[],keys,writer,check})
  assert.notEqual(synced.anchor,previous.anchor)
  await fresh.credentialSnapshot(keys,{provider:'openai',key:'synthetic-new-key'})
  assert.deepEqual((await old.credentialSnapshot(keys)).values,{openai:'synthetic-old-key'})
  assert.deepEqual((await fresh.credentialSnapshot(keys)).values,{openai:'synthetic-new-key'})
  assert.deepEqual((await m.client(2).inspect(pass)).events,[])
  assert.deepEqual((await old.inspect(pass)).events,[oldMeal])
  assert.equal((await fresh.erase({account,check})).complete,true)
  assert.equal((await m.client().account()).count,0)
  assert.equal((await m.client(2).account()).count,0)
})

test('remembered Drive authorization renews before access and rejects a changed generation',async()=>{
  const m=mock()
  let renewal=0
  const cloud=drive(m.request,async ticket=>{
    assert.equal(ticket,'old-ticket')
    renewal++
    return {token:'test-new-token',seconds:3600,generation:1}
  })
  cloud.resume({token:'test-old-token',until:Date.now()+600000,ticket:'old-ticket',generation:0})
  assert.equal(cloud.available(),true)
  await assert.rejects(cloud.identity(),error=>error.revoked===true)
  assert.equal(renewal,1)
  assert.equal(cloud.available(),false)
})
