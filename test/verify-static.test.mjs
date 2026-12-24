import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {bundle} from '../build.mjs'
import {localReader,publicReader,verifyStatic,verifyAttestation} from '../scripts/verify-static.mjs'

const files=bundle('123-synthetic.apps.googleusercontent.com')
const checksums=Buffer.from(files['checksums.txt'])
const hash=value=>createHash('sha256').update(value).digest('hex')

test('all public bytes, canonical HTML routes and the worker match a rebuild with a public ID',async()=>{
  const requested=[]
  const read=publicReader(async(url,options)=>{
    assert.equal(url.origin,'https://menumoir.weopendoers.org')
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    assert.equal(options.cache,'no-store')
    assert.equal(options.headers,undefined)
    requested.push(url.pathname)
    const path=url.pathname.slice(1)
    const name=path===''||path.endsWith('/')?path+'index.html':path.includes('.')?path:path+'.html'
    assert.ok(Object.hasOwn(files,name))
    return new Response(files[name])
  })
  const result=await verifyStatic(read)
  assert.equal(result.sha256,hash(checksums))
  assert.equal(result.count,checksums.toString().trim().split('\n').length)
  assert.equal(new Set(requested).size,result.count+1)
  for(const path of ['/','/vip/','/sw.js','/privacy','/oauth-return','/connect','/update']){
    assert.ok(requested.includes(path))
  }
  assert.ok(requested.every(path=>!path.startsWith('/_')))
})

test('missing responses, substitutions and a rewritten manifest fail closed',async()=>{
  await assert.rejects(verifyStatic(publicReader(async()=>new Response('',{status:404}))),/HTTP 404/)
  const verify=overrides=>verifyStatic(name=>Buffer.from(overrides[name]??files[name]))
  await assert.rejects(verify({'client.mjs':'throw Error()'}),/Invalid client/)
  for(const name of ['index.html','vip/index.html','sw.js','icon-512.png']){
    await assert.rejects(verify({[name]:'other'}),/File differs/)
  }
  const forged=checksums.toString().replace(hash(files['sw.js']),hash('other'))
  await assert.rejects(verify({'sw.js':'other','checksums.txt':forged}),/Manifest differs/)
  await assert.rejects(verify({'checksums.txt':'0'.repeat(64)+'  ../../outside\n'}),/Manifest differs/)
})

test('local directories require an exact inventory and check excluded host directives separately',async t=>{
  const root=mkdtempSync(join(tmpdir(),'static-site-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  for(const [name,bytes] of Object.entries(files)){
    mkdirSync(dirname(join(root,name)),{recursive:true})
    writeFileSync(join(root,name),bytes)
  }
  await verifyStatic(localReader(root),true)
  assert.throws(()=>localReader(root,true),/missing/)
  writeFileSync(join(root,'_worker.js'),'mock handler')
  assert.throws(()=>localReader(root),/Unexpected/)
  await verifyStatic(localReader(root,true),true)
  writeFileSync(join(root,'_headers'),'changed')
  await assert.rejects(verifyStatic(localReader(root,true),true),/_headers/)
  writeFileSync(join(root,'unlisted'),'extra')
  assert.throws(()=>localReader(root,true),/Unexpected/)
})

test('attestation requires the selected clean revision, upstream main workflow and hosted builder',()=>{
  const sha='f'.repeat(40)
  const verified={checksums,release:JSON.stringify({commit:sha})}
  let temp
  const exec=(cmd,args)=>{
    if(cmd==='git')return args[1]==='HEAD'?sha:''
    assert.equal(cmd,'gh')
    temp=args[2]
    assert.deepEqual(readFileSync(temp),checksums)
    assert.deepEqual(args,['attestation','verify',temp,'--repo','weopendoers/menumoir',
      '--signer-workflow','weopendoers/menumoir/.github/workflows/verify.yml',
      '--source-ref','refs/heads/main','--source-digest',sha,'--deny-self-hosted-runners'])
  }
  verifyAttestation(verified,sha,exec)
  assert.ok(temp&&!existsSync(temp))
  assert.throws(()=>verifyAttestation(verified,'e'.repeat(40),exec),/Wrong checkout/)
  assert.throws(()=>verifyAttestation(verified,sha,(_,args)=>args[1]==='--show-prefix'?'':sha),/clean checkout/)
  assert.throws(()=>verifyAttestation(verified,sha,()=>'archive/'),/Wrong checkout/)
  for(const commit of [null,undefined,'e'.repeat(40)]){
    const mismatch={checksums,release:JSON.stringify({commit})}
    assert.throws(()=>verifyAttestation(mismatch,sha,exec),/source SHA in release.txt/)
  }
  assert.throws(()=>verifyAttestation(verified,sha,(cmd,args)=>{
    exec(cmd,args)
    if(cmd==='gh')throw Error('Signature rejected')
    return args[1]==='HEAD'?sha:''
  }),/Signature rejected/)
  assert.ok(!existsSync(temp))
})
