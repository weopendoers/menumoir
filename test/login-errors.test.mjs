import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {readRecords} from '../src/core.mjs'
import {sameJournal} from '../src/local-journal.mjs'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const app=read('app.mjs'),section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end))

function login(){
  const steps=[],parts={login:{querySelector:()=>out},loginUpdate:{hidden:true},welcome:{hidden:false},journal:{hidden:true},password:{value:''}}
  let shown=''
  const out={get textContent(){return shown},set textContent(text){shown=text;steps.push(text)},scrollIntoView:options=>steps.push(options.block)}
  const ctx={busy:false,syncRequested:false,slot:'fixture',document:{querySelectorAll:()=>[],body:{setAttribute(){},removeAttribute(){}}},
    store:{serial:run=>run()},background:{running:()=>false},loginChanges:{settled(){}},$:id=>parts[id],sameJournal,
    snapshot:'',localStorage:{getItem:()=>ctx.saved},startScreen(){ctx.snapshot=ctx.saved;ctx.restarted=true}}
  runInNewContext(section('async function task(','// Changing the key, storage mode')+section('function journalChanged(','const loginChanges=')+
    ';Object.assign(this,{task,journalChanged,checkTab})',Object.assign(ctx,{deletionApplies:()=>false,pendingRemoval(){},retired:()=>false,account:'',keys:null,invalidated:false,lost:'',aiPrivacy:null}))
  return {ctx,parts,out,steps,unlock:run=>ctx.task(parts.login,run)}
}

test('an unlock error sits above the Password field and is brought into view',async()=>{
  const form=read('index.html').match(/<form class="panel" id="login">[^]*?<\/form>/)[0]
  assert(form.indexOf('class="error"')<form.indexOf('id="password"'))
  assert.equal(form.match(/class="error"/g).length,1)
  const f=login()
  await f.unlock(()=>{throw Error('That Password is not correct.')})
  assert.deepEqual(f.steps,['','That Password is not correct.','nearest'])
  assert.equal(f.ctx.busy,false)
  assert.equal(f.parts.loginUpdate.hidden,true)
})

test('a journal from a newer version offers the update until the next attempt',async()=>{
  const f=login()
  await f.unlock(()=>readRecords(()=>{throw Error('Unknown record')}))
  // That window names the step this browser offers. It can lack a check button.
  assert.match(f.out.textContent,/open Install & updates.*next step/)
  assert.doesNotMatch(f.out.textContent,/Check for updates/)
  assert.equal(f.parts.loginUpdate.hidden,false)
  await f.unlock(()=>{throw Error('That Password is not correct.')})
  assert.equal(f.parts.loginUpdate.hidden,true)
})

test('an ordinary save elsewhere leaves a locked tab alone, while a different journal still warns',async()=>{
  const saved=(salt,data,mode='local')=>JSON.stringify({mode,blob:JSON.stringify({salt,data})})
  const f=login(),{ctx,parts,out}=f
  ctx.snapshot=saved('a','one')
  ctx.saved=saved('a','two')
  parts.password.value='Half typed'
  ctx.journalChanged()
  assert.deepEqual([out.textContent,parts.password.value,ctx.snapshot,ctx.restarted],['','Half typed',ctx.saved,undefined])

  // The save landed while this tab was unlocking.
  ctx.saved=saved('a','three')
  await f.unlock(()=>ctx.checkTab())
  ctx.journalChanged()
  assert.match(out.textContent,/just saved in another tab\. Unlock again/)
  await f.unlock(()=>ctx.checkTab())
  assert.equal(out.textContent,'')

  for(const other of [saved('b','one'),saved('a','one','drive'),'']){
    ctx.snapshot=saved('a','three')
    ctx.saved=other
    parts.password.value='Half typed'
    ctx.journalChanged()
    assert.match(out.textContent,/Another tab changed the journal/)
    assert.equal(parts.password.value,'')
  }
})
