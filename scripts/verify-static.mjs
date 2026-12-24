// Trust the reviewed checkout for the file list. Never execute a downloaded module.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {bundle} from '../build.mjs'

const repository='weopendoers/menumoir'
const origin='https://menumoir.weopendoers.org'
const manifest='checksums.txt'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const ensure=(ok,message)=>{if(!ok)throw Error(message)}

export function publicReader(send=fetch){
  return async name=>{
    const path=name.replace(/(^|\/)index\.html$/,'$1').replace(/\.html$/,'')
    const url=new URL('/'+path,origin)
    ensure(url.origin===origin,'Unexpected origin')
    const response=await send(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)})
    ensure(response.status===200,'Unable to read '+name+' (HTTP '+response.status+')')
    const chunks=[]
    let size=0
    for await(const chunk of response.body){
      size+=chunk.length
      ensure(size<=16*1024*1024,'Oversized response for '+name)
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
}

export function localReader(directory,packaged=false){
  function files(dir){
    return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
      ensure(entry.isDirectory()||entry.isFile(),'Unexpected non-regular entry')
      if(entry.isDirectory())return files(join(dir,entry.name)).map(name=>entry.name+'/'+name)
      return entry.name
    })
  }
  const expected=Object.keys(bundle(''))
  if(packaged)expected.push('_worker.js')
  ensure(JSON.stringify(files(directory).sort())===JSON.stringify(expected.sort()),'Unexpected or missing local files')
  return name=>readFileSync(join(directory,name))
}

export async function verifyStatic(read,local=false){
  const client=await read('client.mjs')
  const id=/^export const clientId="([^"\n]*)"\n$/.exec(client.toString('utf8'))?.[1]
  ensure(id!==undefined,'Invalid client.mjs')
  const expected=bundle(id)
  const checksums=Buffer.from(expected[manifest])
  ensure(checksums.equals(await read(manifest)),'Manifest differs from the rebuilt release')
  const paths=Object.keys(expected).filter(name=>!name.startsWith('_')&&name!==manifest).sort()
  for(const required of ['sw.js','index.html','vip/index.html','privacy.html','client.mjs']){
    ensure(paths.includes(required),'Missing required file '+required)
  }
  // Check coverage independently of the build script's checksum generation.
  const computed=paths.map(name=>digest(expected[name])+'  '+name+'\n').join('')
  ensure(checksums.equals(Buffer.from(computed)),'Incomplete checksum coverage')
  const names=local?Object.keys(expected).filter(name=>name!==manifest):paths
  const queue=[...names]
  await Promise.all(Array.from({length:4},async()=>{
    while(queue.length){
      const name=queue.shift()
      const bytes=name==='client.mjs'?client:await read(name)
      ensure(Buffer.from(expected[name]).equals(bytes),'File differs from rebuilt release: '+name)
    }
  }))
  return {count:paths.length,checksums,sha256:digest(checksums),release:expected['release.txt']}
}

export function verifySource(sha,release,exec=execFileSync){
  // Bind to the builder's checkout even when invoked from another Git repository.
  const git=(...args)=>exec('git',args,{cwd:new URL('../',import.meta.url),encoding:'utf8'}).trim()
  ensure(/^[a-f0-9]{40}$/.test(sha),'Specify the reviewed full source SHA')
  ensure(!git('rev-parse','--show-prefix')&&git('rev-parse','HEAD')===sha,'Wrong checkout')
  ensure(!git('status','--porcelain','--untracked-files=all'),'Use a clean checkout')
  // Older builders predate release.txt. When present its verified bytes must name this commit.
  if(release!==undefined)ensure(JSON.parse(release).commit===sha,'Missing or wrong source SHA in release.txt')
}

export function verifyAttestation({checksums,release},sha,exec=execFileSync){
  verifySource(sha,release,exec)
  const dir=mkdtempSync(join(tmpdir(),'menumoir-attestation-'))
  try{
    const path=join(dir,manifest)
    writeFileSync(path,checksums,{flag:'wx'})
    exec('gh',['attestation','verify',path,'--repo',repository,
      '--signer-workflow',repository+'/.github/workflows/verify.yml',
      '--source-ref','refs/heads/main','--source-digest',sha,'--deny-self-hosted-runners'],
    {stdio:'inherit',timeout:60000})
  }finally{rmSync(dir,{recursive:true,force:true})}
}

if(import.meta.main){
  try{
    const args=process.argv.slice(2)
    const mode=args.shift()
    const local=mode==='--dir'||mode==='--package'
    const directory=local?args.shift():null
    ensure((local&&directory||mode==='--live')&&(!args.length||args.length===2&&['--attestation','--source-sha'].includes(args[0])),
      'Usage: node scripts/verify-static.mjs (--dir DIR | --package DIR | --live) [--source-sha SHA | --attestation SHA]')
    const read=local?localReader(directory,mode==='--package'):publicReader()
    const verified=await verifyStatic(read,local)
    const {count,sha256,release}=verified
    if(args[0]==='--source-sha')verifySource(args[1],release)
    console.log(count+' public files match the rebuild. SHA-256 of checksums.txt: '+sha256)
    if(args[0]==='--attestation')verifyAttestation(verified,args[1])
    else console.log('Signature not checked.')
  }catch(error){
    console.error(error.message)
    process.exitCode=1
  }
}
