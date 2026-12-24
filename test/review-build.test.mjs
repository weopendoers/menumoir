import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

test('independent review pins a past local commit and refuses identical builds with missing provenance',t=>{
  const root=mkdtempSync(join(tmpdir(),'menumoir-source-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const script=fileURLToPath(new URL('../scripts/review-build.sh',import.meta.url))
  const env={PATH:process.env.PATH,TMPDIR:root,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_ALLOW_PROTOCOL:'file'}
  const run=(cmd,...args)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',stdio:'pipe'}).trim()
  const git=(...args)=>run('git',...args)
  const put=(name,data)=>writeFileSync(join(root,name),data)
  git('init','-q','--template=')
  mkdirSync(join(root,'test'))
  const verify=`
    import {readFileSync} from 'node:fs'
    import {execFileSync} from 'node:child_process'
    import assert from 'node:assert/strict'
    const {commit}=JSON.parse(readFileSync('dist/release.txt','utf8'))
    assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),commit)
  `
  for(const name of ['backup-restore','chat-backup','local-recovery'])put('test/'+name+'.test.mjs',verify)
  function snapshot(binding){
    put('build.mjs',`
      import {mkdirSync,writeFileSync} from 'node:fs'
      import {execFileSync} from 'node:child_process'
      import {createHash} from 'node:crypto'
      const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
      const data=JSON.stringify({commit:${binding}})
      mkdirSync('dist')
      writeFileSync('dist/release.txt',data)
      writeFileSync('dist/checksums.txt',createHash('sha256').update(data).digest('hex')+'  release.txt\\n')
    `)
    git('add','build.mjs','test')
    git('-c','user.name=Example','-c','user.email=example@example.invalid','commit','-qm','Synthetic release')
    return git('rev-parse','HEAD')
  }
  const good=snapshot('head'),bad=snapshot('null')
  put('build.mjs','throw Error("Unexpected working copy")')
  const before=git('status','--porcelain')
  assert.match(run('sh',script,good),/Two fresh local builds match/)
  assert.throws(()=>run('sh',script,bad),/Release commit differs/)
  assert.equal(git('rev-parse','HEAD'),bad)
  assert.equal(git('status','--porcelain'),before)
})
