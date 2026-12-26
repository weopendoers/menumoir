import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const from=app.indexOf('function retryDeletion(')
const code=app.slice(from,app.indexOf('\n}\n',from)+3)

async function signIn(id,phase='server',lookup){
  const job={id:'job',slot:'journal',account:'mine',drive:true,phase,needsSignIn:true}
  const values=new Map([['pending',JSON.stringify(job)]]),shown=[],ran=[]
  const read=()=>JSON.parse(values.get('pending'))
  const context={deletionRunning:false,deletionGrant:'',deletionKey:'pending',navigator:{onLine:true},pendingRemoval:read,
    localStorage:{setItem:(key,value)=>values.set(key,value)},deletionLock:run=>run(),
    exchange:async()=>({token:'synthetic',seconds:3600,ticket:'ticket-of-'+id}),
    newDrive:()=>({authorize(){},disconnect(){},identity:lookup||(async()=>({id,label:id+'@example.org'}))}),
    showDeletion:(job,{error})=>shown.push(error),runDeletion:async job=>{ran.push(job)}}
  runInNewContext(code,context)
  await context.retryDeletion({deletionId:'job',code:'code',verifier:'verifier'})
  return {shown,ran,grant:context.deletionGrant,job:read()}
}

test('another Google account is named and never used to finish a deletion',async()=>{
  for(const phase of ['begin','server']){
    const {shown,ran,grant,job}=await signIn('theirs',phase)
    assert.match(shown[0],/You chose theirs@example\.org\..*different Google account\. Nothing of theirs@example\.org was deleted/)
    assert.deepEqual(ran,[])
    assert.equal(grant,'')
    // The next attempt must ask Google again.
    assert.equal(job.needsSignIn,true)
  }
})

test('an account that cannot be checked waits, the original one continues',async()=>{
  const unknown=await signIn('mine','server',async()=>{throw Error('Drive could not be reached.')})
  assert.deepEqual([unknown.shown,unknown.ran,unknown.job.needsSignIn],[['Drive could not be reached.'],[],true])
  const right=await signIn('mine')
  assert.deepEqual([right.shown,right.ran.length,right.grant,right.job.needsSignIn],[[],1,'ticket-of-mine',false])
})
