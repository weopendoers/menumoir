import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {change,derive,openJournalFile,seal} from '../src/core.mjs'
import {generateRecoveryKey,loginSecret,loginUpdates,recoverySetup} from '../src/recovery-key.mjs'
import {exportBackup,planRestore} from '../src/journal-backup.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {view} from '../src/journal.mjs'

function form(save){
  const fields=new Map()
  const $=id=>{
    if(!fields.has(id))fields.set(id,{focus(){},value:'',textContent:''})
    return fields.get(id)
  }
  const dialog=$('protect')
  dialog.showModal=()=>{dialog.open=true}
  dialog.close=()=>{dialog.open=false;dialog.onclose()}
  $('protection').querySelector=()=>$('error')
  $('protection').reset=()=>{
    for(const item of fields.values()){item.value='';item.checked=false}
  }
  const setup=recoverySetup($,save)
  return {$,setup,submit:()=>$('protection').onsubmit({preventDefault(){}})}
}

test('both routes hide the old passphrase field for setup without blocking submission',()=>{
  const site=bundle('')
  for(const file of ['index.html','vip/index.html']){
    const login=site[file].match(/<form [^>]*id="login"[^]*?<\/form>/)[0]
    assert.doesNotMatch(login,/required|confirmPass|id="trust"/)
    assert.match(login,/id="createHint"/)
    assert.match(site[file],/id="repeatPass" autocomplete="off"[^>]*aria-describedby="groupHint groupCount"/)
    assert.match(site[file],/id="groupCount" role="status"/)
    assert.match(site[file],/id="recheckKey"[^>]*>Show key again/)
    assert.match(site[file],/id="skipAI">Continue without AI/)
    assert.match(site[file],/id="finishAISetup" hidden>Back to journal/)
    const reviews=site[file].match(/<section id="reviewSettings"[^]*?<\/section>/)[0]
    assert.match(reviews,/Chat sends directly by default/)
    assert.match(reviews,/Automatic Yummary uses a separate approval/)
    assert.doesNotMatch(site[file],/enableRecovery/)
  }
  const {$}=form()
  $('password').value='x'
  loginSecret($,true)
  assert($('secretFields').hidden&&!$('password').required&&!$('password').value)
  loginSecret($,false)
  assert(!$('secretFields').hidden&&$('password').required)
})

test('a concurrent creation cannot replace the snapshot under an in-flight key setup',async()=>{
  const slot='fixture'
  let saved='',snapshot='',refreshes=0
  const storage={getItem:()=>saved,setItem:(_,v)=>{saved=v}}
  const updates=loginUpdates(()=>{snapshot=saved;refreshes++})
  const winner=await derive(generateRecoveryKey())
  const pending=derive(generateRecoveryKey())
  saved=JSON.stringify({mode:'local',blob:await seal([],winner)})
  const before=saved
  updates.changed(slot,true)
  updates.changed(slot,true)
  const keys=await pending
  assert.equal(snapshot,'')
  await assert.rejects(saveLocal({slot,storage,snapshot,keys,events:[]}),/changed in another tab/)
  assert(saved===before)
  updates.settled(slot)
  assert(snapshot===before&&refreshes===1)
  assert.deepEqual((await openLocal(snapshot,winner)).events,[])
  updates.changed(slot,true)
  updates.settled('other account')
  updates.settled(slot)
  assert.equal(refreshes,1)
  updates.changed(slot,false)
  assert.equal(refreshes,2)
})

test('leaving the page clears both the displayed key and partially entered credentials',async()=>{
  const {$,setup,submit}=form(()=>assert.fail('unexpected save'))
  setup.start({create:true})
  setup.leave()
  assert(!$('protect').open&&!$('generatedKey').textContent)
  setup.start({legacy:true})
  $('offlineCopy').checked=true
  await submit()
  for(const id of ['password','currentPass','repeatPass'])$(id).value='Fictional partial entry'
  setup.leave()
  for(const id of ['password','currentPass','repeatPass'])assert(!$(id).value)
  assert(!$('protect').open&&!$('offlineCopy').checked)
})

test('only a full copy after hiding the 256-bit key can commit once, with no automatic clipboard or logging',async()=>{
  let writes=0,match=false
  const {$,setup,submit}=form(async({newPass,create})=>{writes++;match=create&&newPass===copy;setup.cancel()})
  setup.start({create:true})
  let copy
  $('generatedKey').ownerDocument={
    createRange:()=>({selectNodeContents(node){this.text=node.textContent}}),
    getSelection:()=>({removeAllRanges(){copy=''},addRange(range){copy=range.text}})
  }
  $('selectKey').onclick()
  assert(copy===$('generatedKey').textContent)
  assert(/^[0-9a-f]{8}(-[0-9a-f]{8}){7}$/.test(copy))
  assert(copy!==generateRecoveryKey())
  await submit()
  assert(!$('saveCopy').hidden&&$('checkCopy').hidden)
  $('offlineCopy').checked=true
  $('repeatPass').value=copy
  await submit()
  assert(!$('generatedKey').textContent&&!$('repeatPass').value&&!$('currentPass').required)
  for(const wrong of ['',copy.slice(0,-1),copy.replaceAll('-',''),copy+' ']){
    $('repeatPass').value=wrong
    await submit()
    assert.match($('error').textContent,/does not match/)
    assert($('repeatPass').value===wrong)
  }
  assert.equal(writes,0)
  $('repeatPass').value=copy
  await Promise.all([submit(),submit()])
  assert(match&&writes===1)
  assert(!$('protect').open&&!$('repeatPass').value)
  assert.doesNotMatch(bundle('')['recovery-key.mjs'],/console\.|clipboard\.|localStorage|sessionStorage|fetch\(/)
})

test('typing groups, correcting a mismatch and showing the key again require fresh full verification',async()=>{
  let committed=false
  const {$,setup,submit}=form(({create,restore,newPass})=>{
    assert(create&&restore&&newPass===copy)
    committed=true
  })
  setup.start({create:true,restore:true})
  const copy=$('generatedKey').textContent,entry=$('repeatPass')
  $('offlineCopy').checked=true
  await submit()
  assert.equal($('groupCount').textContent,'0 of 8 groups entered')
  for(const char of copy.replaceAll('-','')){
    entry.value+=char
    entry.selectionStart=entry.value.length
    entry.oninput({inputType:'insertText'})
  }
  assert(entry.value===copy)
  assert.equal($('groupCount').textContent,'8 of 8 groups entered')
  entry.value=copy.replace(/.$/,copy.endsWith('0')?'1':'0')
  entry.oninput({inputType:'insertFromPaste'})
  assert.equal($('groupCount').textContent,'8 of 8 groups entered')
  await submit()
  assert(!committed&&entry.value.length===copy.length&&!$('generatedKey').textContent)
  $('recheckKey').onclick()
  assert($('generatedKey').textContent===copy&&!entry.value&&!$('offlineCopy').checked)
  await submit()
  assert(!committed&&$('checkCopy').hidden)
  $('offlineCopy').checked=true
  await submit()
  assert(!$('generatedKey').textContent&&!$('checkCopy').hidden)
  entry.value=copy.slice(0,8)+copy[9]
  entry.selectionStart=entry.value.length
  entry.oninput({inputType:'insertFromPaste'})
  assert.equal(entry.value.length,9)
  assert.match($('groupCount').textContent,/separated by hyphens/)
  entry.value=copy.slice(1,8)+copy.slice(8)
  entry.oninput({inputType:'insertFromPaste'})
  assert.match($('groupCount').textContent,/separated by hyphens/)
  entry.value=copy
  entry.oninput({inputType:'insertFromPaste'})
  assert.equal($('groupCount').textContent,'8 of 8 groups entered')
  await submit()
  assert(committed&&!entry.value)
})

test('cancel leaves the existing journal and legacy opt-in untouched and clears the pending secret',async()=>{
  const {$,setup,submit}=form(()=>assert.fail('unexpected rotation'))
  setup.start({legacy:true})
  assert(!$('legacyNote').hidden)
  $('offlineCopy').checked=true
  await submit()
  assert($('currentPass').required)
  $('currentPass').value='Fictional current'
  $('protect').close()
  assert(!$('generatedKey').textContent&&!$('currentPass').value)
  setup.start({legacy:true,recovered:true,requireCurrent:false})
  $('offlineCopy').checked=true
  await submit()
  assert(!$('currentPass').required)
  setup.cancel()
})

test('v1 rotation preserves old backup access, handles local commit failure and restores twice in isolation',async()=>{
  const pass='Legacy test only',next=generateRecoveryKey(),keys=await derive(pass),rotated=await derive(next)
  const meal={name:'Test oats',source:'manual',notes:'',local:'2026-01-13T23:59',zone:'America/Los_Angeles',offset:'-08:00',amounts:{fiber:0}}
  const events=[]
  const add=(id,value)=>events.push(change(events,id,value))
  const kept=crypto.randomUUID(),gone=crypto.randomUUID()
  add(kept,meal)
  add(kept,{...meal,amounts:{fiber:0,kcal:200}})
  add(crypto.randomUUID(),{...meal,amounts:{}})
  add(gone,meal)
  add(gone,null)
  const blob=await seal(events,keys),snapshot=JSON.stringify({mode:'local',blob})
  let saved=snapshot
  const storage={getItem:()=>saved,setItem:(_,v)=>{saved=v}}
  const original=await openLocal(saved,pass)
  assert.deepEqual(original.events,events)
  const oldFile=await exportBackup(saved,events,keys)
  const rotate={slot:'fixture',storage,snapshot,events,keys:rotated,prior:keys}
  await assert.rejects(saveLocal({...rotate,storage:{...storage,setItem(){throw Error('staged write failed')}}}),/failed/)
  assert(saved===snapshot)
  assert.deepEqual((await openLocal(saved,pass)).events,events)
  await saveLocal(rotate)
  await assert.rejects(openLocal(saved,pass))
  assert.deepEqual((await openLocal(saved,next)).events,events)
  const file=await exportBackup(saved,events,rotated)
  assert(!file.includes(next)&&!file.includes(pass)&&!file.includes('recovery'))
  assert.equal(JSON.parse(file).v,1)
  assert.deepEqual((await openJournalFile(oldFile,pass)).events,events)
  await assert.rejects(planRestore([],oldFile,next))
  await assert.rejects(planRestore([],file,pass))
  const restore=await planRestore([],file,next)
  const destination=generateRecoveryKey()
  let target=''
  await saveLocal({slot:'empty',snapshot:'',events:restore.next,keys:await derive(destination),
    storage:{getItem:()=>target,setItem:(_,v)=>{target=v}}})
  const reopened=await openLocal(target,destination)
  assert.deepEqual(reopened.events,events)
  assert.equal(view(reopened.events).entries.length,2)
  assert.equal((await planRestore(reopened.events,file,next)).added,0)
  assert.deepEqual((await openLocal(saved,next)).events,events)
})
