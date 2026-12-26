import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {checkHistory} from '../scripts/check-release-notes.mjs'
import {displayVersion} from '../src/versions.mjs'
import notes from '../src/release-notes.json' with {type:'json'}

const bootstrap='d6028a42f160691e45996e902b5d662dd297054b'
const note=version=>({version,title:'Example',changes:'Updated offline files.',privacy:'No new recipients.',cost:'No new charges.'})
const previous={compatibility:2,history:[note(1),note(3)]}
const next={compatibility:2,history:[...previous.history,note(4)]}
const workflow=readFileSync(new URL('../.github/workflows/verify.yml',import.meta.url),'utf8')
const checker=fileURLToPath(new URL('../scripts/check-release-notes.mjs',import.meta.url))
const path='src/release-notes.json'

test('only the bootstrap commit permits initialization, and previous entries are immutable',()=>{
  checkHistory(bootstrap,undefined,previous)
  assert.throws(()=>checkHistory('a'.repeat(40),undefined,previous),/initialize/)
  assert.throws(()=>checkHistory(bootstrap,null,previous),/compatibility/)
  assert.throws(()=>checkHistory(bootstrap,previous,undefined),/Append/)
  assert.throws(()=>checkHistory(bootstrap,previous,previous),/Append/)
  assert.throws(()=>checkHistory(bootstrap,previous,{...next,compatibility:1}),/decrease/)
  for(const history of [[note(1),note(4)],[{...note(1),privacy:'Rewritten'},note(3),note(4)]]){
    assert.throws(()=>checkHistory(bootstrap,previous,{...next,history}),/Preserve/)
  }
  checkHistory(bootstrap,previous,next)
  checkHistory(bootstrap,previous,{...next,compatibility:3,history:[...next.history,note(9)]})
})

test('the published history maps the original ten releases without rewriting them',()=>{
  checkHistory(bootstrap,undefined,notes)
  assert.deepEqual(notes.history.slice(0,10).map(displayVersion),
    ['0.1','0.2','0.3','0.4','0.5','0.6','0.7','0.8','0.9','1'])
  for(const item of notes.history.slice(10)){
    const full=item.displayVersion.split('.').concat('0','0').slice(0,3).join('.')
    assert.equal(displayVersion(item),parseInt(item.displayVersion)<2?item.displayVersion:full)
  }
})

test('new notes need compact, strictly increasing public versions independent of the sequence',()=>{
  const base={compatibility:1,history:[note(9),note(10)]}
  const candidate=(...labels)=>({...base,history:[...base.history,
    ...labels.map((displayVersion,i)=>({...note(i+11),displayVersion}))]})
  const labels=['1.0.1','1.0.9','1.0.10','1.1','1.9','1.10','1.10.1','2','2.0.1','10']
  const valid=candidate(...labels)
  checkHistory(bootstrap,base,valid)
  // From version 2 the app shows all three numbers.
  assert.deepEqual(valid.history.slice(2).map(displayVersion),[...labels.slice(0,7),'2.0.0','2.0.1','10.0.0'])
  for(const value of [undefined,null,1.1,{},['1.1'],'','v2',' 2','2.0','1.1.0','1.01','1.0.01',
    '01.1','1.2.3.4','1.1-beta','1.2+3','1..2','1.-1','1.9007199254740992','0.9']){
    const invalid=candidate(value)
    assert.throws(()=>checkHistory(bootstrap,base,invalid),/displayVersion/)
    assert.equal(displayVersion(invalid.history.at(-1)),'unavailable')
  }
  for(const labels of [['1'],['1.1','1.1'],['1.10','1.9'],['2','1.99.99'],['1.1.10','1.1.9']])
    assert.throws(()=>checkHistory(bootstrap,base,candidate(...labels)),/increase/)
  assert.throws(()=>checkHistory(bootstrap,candidate('1.1'),candidate('1.2','2')),/Preserve/)
})

test('rejects invalid release fields, history lengths, version order and compatibility',()=>{
  const check=history=>checkHistory(bootstrap,undefined,{compatibility:1,history})
  const full=Array.from({length:256},(_,i)=>i<10?note(i+1):{...note(i+1),displayVersion:'1.'+(i-9)})
  check(full)
  for(const invalid of [undefined,null,{},[],[...full,note(257)]])assert.throws(()=>check(invalid),/256/)
  for(const value of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,'2',null,false]){
    assert.throws(()=>checkHistory(bootstrap,undefined,{...next,compatibility:value}),/compatibility/)
    assert.throws(()=>check([note(value)]),/increasing/)
  }
  for(const invalid of [[null],[note(2),note(2)],[note(3),note(2)]])assert.throws(()=>check(invalid),/increasing/)
  for(const key of ['title','changes','privacy','cost']){
    check([{...note(1),[key]:'x'.repeat(1000)}])
    for(const value of [undefined,null,123,'','  \t\n','x'.repeat(1001)]){
      assert.throws(()=>check([{...note(1),[key]:value}]),new RegExp(key))
    }
  }
})

test('the CI commands use base checkers, skip docs and tests, and require an appended Git blob',t=>{
  const root=mkdtempSync(join(tmpdir(),'release-notes-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const cwd=join(root,'repo')
  mkdirSync(cwd)
  const env={PATH:process.env.PATH,HOME:root,TMPDIR:root,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}
  const options={cwd,env,encoding:'utf8'}
  const git=(...args)=>execFileSync('git',args,options).trim()
  const put=(file,content)=>{
    mkdirSync(dirname(join(cwd,file)),{recursive:true})
    writeFileSync(join(cwd,file),content)
    git('add',file)
  }
  const commit=()=>{
    git('commit','-qm','synthetic')
    return git('rev-parse','HEAD')
  }
  git('init','-q','-b','main')
  git('config','user.name','Example')
  git('config','user.email','test@example.invalid')
  for(const file of ['scripts/privacy-diff.mjs','scripts/check-release-notes.mjs']){
    put(file,readFileSync(new URL('../'+file,import.meta.url)))
  }
  put('src/release-notes.mjs','throw Error("Never import notes")')
  const missing=commit()
  put(path,JSON.stringify(previous))
  const base=commit()
  const run=(sha,...args)=>spawnSync(process.execPath,[checker,sha,...args],options)
  assert.match(run(missing).stderr,/initialize/)
  const commands=workflow.split('id: disclosures')[1].split('run: |')[1].split('\n      - ')[0]
  const output=join(root,'output')
  const ci=()=>{
    writeFileSync(output,'')
    const result=spawnSync('bash',['-ec',commands],{...options,env:{...env,BASE:base,
      GITHUB_SHA:git('rev-parse','HEAD'),GITHUB_OUTPUT:output,RUNNER_TEMP:root}})
    assert.equal(result.status,0,result.stderr)
    return readFileSync(output,'utf8')
  }
  assert.match(workflow,/publish: \${{ steps\.disclosures\.outputs\.publish }}/)
  assert.match(workflow,/needs: verify[\s\S]*?if: needs\.verify\.outputs\.publish == 'true' && github\.event_name == 'push'/)
  assert.match(workflow,/needs: deploy[\s\S]*?needs\.deploy\.result == 'success'/)
  put('docs/info.md','Docs only')
  put('test/other.mjs','Fictional test')
  commit()
  assert.equal(ci(),'publish=false\n')
  put('scripts/check-release-notes.mjs','throw Error("Never run candidate checker")')
  put('scripts/privacy-diff.mjs','throw Error("Never run candidate checker")')
  put('src/app.mjs','export const updated=true')
  assert.match(run(base,'--staged').stderr,/Append/)
  put(path,'throw Error("Do not execute or print")')
  const invalid=run(base,'--staged')
  assert.match(invalid.stderr,/Invalid UTF-8 JSON/)
  assert.doesNotMatch(invalid.stderr,/Do not execute/)
  git('rm','-q','-f',path)
  assert.match(run(base,'--staged').stderr,/Append/)
  symlinkSync('release-notes.mjs',join(cwd,path))
  git('add',path)
  assert.match(run(base,'--staged').stderr,/regular JSON/)
  git('rm','-q','-f',path)
  put(path,JSON.stringify(next))
  const draft=JSON.parse(execFileSync(process.execPath,[join(dirname(checker),'privacy-diff.mjs'),'draft',base,'--staged'],options))
  for(const key in draft.disclosure)draft.disclosure[key]='Fictional release assessment for '+key
  put('docs/privacy-review.json',JSON.stringify(draft))
  assert.equal(run(base,'--staged').stdout,'publish=true\n')
  commit()
  writeFileSync(join(cwd,path),'invalid unstaged text')
  assert.equal(ci(),'publish=true\n')
})
