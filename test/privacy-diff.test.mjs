import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const script=fileURLToPath(new URL('../scripts/privacy-diff.mjs',import.meta.url))

test('the review tracks the exact base, staged and committed trees, including deletions',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'privacy-review-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const options={cwd,encoding:'utf8',env:{PATH:process.env.PATH,HOME:cwd,TMPDIR:cwd,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}}
  const git=(...args)=>execFileSync('git',args,options).trim()
  const put=(path,data)=>{
    mkdirSync(dirname(join(cwd,path)),{recursive:true})
    writeFileSync(join(cwd,path),data)
    git('add',path)
  }
  const run=(...args)=>spawnSync(process.execPath,[script,...args],options)
  git('init','-q','-b','main')
  git('config','user.name','Example')
  git('config','user.email','test@example.invalid')
  put('src/old.js','fetch("https://hidden:hidden@old.example.invalid/hidden?query=hidden")')
  put('src/other.mjs','const iterations=2000')
  git('commit','-qm','base')
  const base=git('rev-parse','HEAD')
  const staged=(command='check')=>run(command,base,'--staged')
  put('docs/readme.md','Only docs')
  put('test/example.mjs','Only tests')
  assert.equal(staged().status,0)
  for(const invalid of ['HEAD','0'.repeat(40),'f'.repeat(40),'--help']){
    assert.notEqual(run('check',invalid).status,0)
  }
  git('rm','-q','src/old.js')
  put('src/other.mjs','const iterations=9000')
  put('src/chat-context.mjs','return {newField: text}')
  put('src/feature.js','fetch("https://new.example.invalid/hidden")\nlocalStorage.setItem("scope", "drive.file")\nconst budgetEnabled=true')
  put('package-lock.json','{}')
  put('assets/file.bin',Buffer.from([0,1,2]))
  assert.match(staged().stderr,/Missing or stale/)
  const draft=staged('draft')
  assert.equal(draft.status,0,draft.stderr)
  assert.doesNotMatch(draft.stdout,/hidden|newField/)
  const review=JSON.parse(draft.stdout)
  const changed=Object.fromEntries(review.evidence.changes.map(item=>[item.path,item]))
  assert.equal(changed['src/old.js'].change,'removed')
  assert.deepEqual(changed['src/old.js'].oldHosts,['old.example.invalid'])
  assert.deepEqual(changed['src/feature.js'].newHosts,['new.example.invalid'])
  assert.ok(changed['src/chat-context.mjs'].categories.includes('aiPromptsAndFields'))
  assert.deepEqual(Object.keys(review.disclosure),['aiPromptsAndFields','costs','defaults','dependencies',
    'encryption','network','other','permissions','storage'])
  const save=()=>put('docs/privacy-review.json',JSON.stringify(review))
  save()
  assert.match(staged().stderr,/actual impact/)
  for(const key of Object.keys(review.disclosure))review.disclosure[key]='Fictional assessment of the changed behavior for '+key
  review.disclosure.permissions='TODO: explain the change to the Drive scopes.'
  save()
  assert.match(staged().stderr,/permissions/)
  review.disclosure.permissions='The synthetic feature adds a fictional Drive permission.'
  save()
  assert.equal(staged().status,0)
  git('commit','-qm','review')
  assert.equal(run('check',base).status,0)
  const later=git('rev-parse','HEAD')
  put('docs/privacy-review.json','{}')
  assert.match(run('check',later,'--staged').stderr,/existing disclosure/)
  save()
  put('src/feature.js','const budgetEnabled=false')
  assert.match(staged().stderr,/Missing or stale/)
  assert.match(run('check',later,'--staged').stderr,/Missing or stale/)
  git('commit','-qm','stale')
  assert.match(run('check',base).stderr,/Missing or stale/)
})

test('PR and push checks gate deployment, with signing isolated after success',()=>{
  const workflow=readFileSync(new URL('../.github/workflows/verify.yml',import.meta.url),'utf8')
  const [checks,release]=workflow.split('\n  deploy:\n')
  const [deploy,attest]=release.split('\n  attest:\n')
  assert.match(checks,/fetch-depth: 0/)
  assert.match(checks,/github.event.pull_request.base.sha \|\| github.event.before/)
  assert.match(checks,/git show "\$BASE:scripts\/privacy-diff.mjs"/)
  assert.match(checks,/check "\$BASE"/)
  assert.doesNotMatch(checks+deploy,/id-token: write|attestations: write/)
  for(const job of [checks,deploy])assert.match(job,/verify-static\.mjs .*--source-sha "\$GITHUB_SHA"/)
  assert.match(deploy,/needs: verify/)
  assert.match(deploy,/environment: production/)
  assert.match(deploy,/verify-static\.mjs --package[\s\S]*sha256sum[\s\S]*release\.mjs/)
  for(const job of [deploy,attest]){
    assert.match(job,/github.event_name == 'push' && github.ref == 'refs\/heads\/main' && github.repository == 'weopendoers\/menumoir'/)
  }
  assert.match(attest,/needs: deploy/)
  assert.match(attest,/id-token: write\s+attestations: write/)
  assert.match(attest,/actions\/attest-build-provenance@[a-f0-9]{40}/)
  assert.match(attest,/subject-name: checksums\.txt\s+subject-digest: \${{ needs.deploy.outputs.manifest }}/)
  assert.doesNotMatch(attest,/checkout|secrets\.|contents: write|environment: production/)
})
