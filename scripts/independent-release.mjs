// Run only from a reviewed checkout. Treat both a supplied personal file and
// a witness as untrusted bytes. Neither can choose a revision or enable gh.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const usage='Usage: node scripts/independent-release.mjs [build FILE.mjs | witness FILE.mjs | check FILE.mjs REPORT.json] [--static DIR | --attestation DIR for witness/check only]'
const ensure=(ok,message)=>{if(!ok)throw Error(message)}
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')
const gitEnv={PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
  GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1',GIT_ALLOW_PROTOCOL:'file'}
const git=(cwd,...args)=>execFileSync('git',args,{cwd,env:gitEnv,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()

function match(path,bytes,message){
  const stat=lstatSync(path)
  ensure(stat.isFile()&&stat.size===bytes.length&&readFileSync(path).equals(bytes),message)
}

async function rebuild(commit,operation){
  const cwd=mkdtempSync(join(tmpdir(),'menumoir-fixed-'))
  try{
    git(cwd,'init','-q','--template=')
    git(cwd,'fetch','-q','--no-tags','--depth=1',root,commit)
    git(cwd,'checkout','-q','--detach',commit)
    const load=name=>import(pathToFileURL(join(cwd,'scripts',name+'.mjs')))
    const verification=await load('verify-static')
    const localGit=(program,args,options)=>execFileSync(program,args,{...options,env:gitEnv})
    verification.verifySource(commit,undefined,localGit)
    const {personalFile}=await load('pinned-build')
    const {startPinned}=await load('pinned-host')
    return await operation({verification,startPinned,...personalFile(commit)})
  }finally{rmSync(cwd,{recursive:true,force:true})}
}

export async function reviewStatic(verification,commit,directory,signed,run=execFileSync){
  const {localReader,verifyStatic,verifyAttestation,verifySource}=verification
  const result=await verifyStatic(localReader(directory),true)
  const execute=(program,args,options)=>program==='git'?run(program,args,{...options,env:gitEnv}):
    run(program,args,{...options,stdio:['ignore','ignore','inherit']})
  if(signed)verifyAttestation(result,commit,execute)
  else verifySource(commit,result.release,execute)
  return {manifestSha256:result.sha256,files:result.count,
    attestation:signed?'github-main-verify-workflow-verified':'not-checked'}
}

export async function main(args){
  const [command='start',file,...rest]=args
  const report=command==='check'?rest.shift():undefined
  const [flag,directory]=rest
  const witness=command==='witness'||command==='check'&&report
  ensure(!args.length||file?.endsWith('.mjs')&&(command==='build'&&!rest.length||
    witness&&(!rest.length||rest.length===2&&directory&&['--static','--attestation'].includes(flag))),usage)
  const commit=git(root,'rev-parse','HEAD')
  ensure(/^[a-f0-9]{40}$/.test(commit)&&!git(root,'rev-parse','--show-prefix')&&!git(root,'status','--porcelain','--untracked-files=all'),
    'Run from a clean, reviewed Git checkout.')
  return rebuild(commit,async({verification,startPinned,bytes,payload,digest})=>{
    const path=file||join(root,'build','menumoir-'+commit+'.mjs')
    if(!file)mkdirSync(join(root,'build'),{recursive:true})
    if(!witness){
      try{writeFileSync(path,bytes,{flag:'wx'})}
      catch(error){if(file||error.code!=='EEXIST')throw error}
    }
    match(path,bytes,'Personal file differs from the reviewed rebuild.')
    if(!witness){
      console.log('Personal file '+path+'\nSHA-256 '+sha256(bytes))
      if(!file)startPinned(payload,digest)
      return
    }
    const upstream=directory?await reviewStatic(verification,commit,directory,flag==='--attestation'):null
    const evidence=Buffer.from(JSON.stringify({
      schema:'menumoir-independent-v1',repository:'weopendoers/menumoir',commit,
      personal:{sha256:sha256(bytes),bytes:bytes.length,configuration:'local-only',attestation:'unsigned'},
      upstream
    },null,2)+'\n')
    if(!report)process.stdout.write(evidence)
    else{
      match(report,evidence,'Witness differs. Check the commit, files and verification options.')
      console.log('Witness matches the independent rebuild. Personal file unsigned.')
    }
  })
}

if(import.meta.main){
  try{await main(process.argv.slice(2))}
  catch(error){
    console.error(error.code==='EEXIST'?'Output already exists. Choose a new file.':
      error.code==='ENOENT'?'Missing file or tool. Check paths, Git and any requested gh installation.':
      error.status!==undefined?'Verification command failed. Check local Git objects and any requested GitHub attestation.':error.message)
    process.exitCode=1
  }
}
