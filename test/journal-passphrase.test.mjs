import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {change,derive,openJournalFile,seal} from '../src/core.mjs'
import {loginSecret,loginUpdates,passphraseSetup} from '../src/journal-passphrase.mjs'
import {recoveryPanel} from '../src/password-recovery.mjs'
import {exportBackup,planRestore} from '../src/journal-backup.mjs'
import {openLocal,saveLocal} from '../src/local-journal.mjs'
import {view} from '../src/journal.mjs'

function form(save){
  const fields=new Map()
  let focused
  const $=id=>{
    if(!fields.has(id))fields.set(id,{focus(){focused=id},select(){},value:'',textContent:'',classList:{toggle(){}}})
    return fields.get(id)
  }
  const dialog=$('protect')
  dialog.showModal=()=>{dialog.open=true}
  dialog.close=()=>{dialog.open=false;dialog.onclose()}
  $('protection').querySelector=()=>$('error')
  $('protection').reset=()=>{
    for(const item of fields.values())item.value=''
  }
  const setup=passphraseSetup($,save)
  return {$,setup,focused:()=>focused,submit:()=>$('protection').onsubmit({preventDefault(){}})}
}

test('both entry routes offer passphrase creation and password-manager autofill',()=>{
  const site=bundle('')
  for(const file of ['index.html','vip/index.html']){
    const login=site[file].match(/<form [^>]*id="login"[^]*?<\/form>/)[0]
    assert.doesNotMatch(login,/required|confirmPass|id="trust"/)
    assert.match(login,/id="createHint"/)
    assert.match(login,/id="password"[^>]*autocomplete="current-password"/)
    for(const id of ['newPass','repeatPass']){
      const field=site[file].match(new RegExp('<input id="'+id+'"[^>]*>'))?.[0]
      assert.match(field,/autocomplete="new-password"/)
      assert.match(field,/required/)
    }
    assert.doesNotMatch(site[file],/id="generatedKey"|id="offlineCopy"/)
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

test('a concurrent creation cannot replace the snapshot under an in-flight passphrase setup',async()=>{
  const slot='fixture'
  let saved='',snapshot='',refreshes=0
  const storage={getItem:()=>saved,setItem:(_,v)=>{saved=v}}
  const updates=loginUpdates(()=>{snapshot=saved;refreshes++})
  const winner=await derive('Fixture winner lemon grove')
  const pending=derive('Fixture pending maple hill')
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

test('creating a journal checks length and exact confirmation before saving once',async()=>{
  let writes=0
  const exact='  A雨cde5  '
  const {$,setup,focused,submit}=form(async values=>{
    writes++
    assert.deepEqual(values,{create:true,restore:false,recovered:false,currentPass:'',newPass:exact})
    await Promise.resolve()
    setup.cancel()
  })
  setup.start({create:true})
  assert.equal(focused(),'newPass')
  assert($('currentBox').hidden&&!$('currentPass').required)
  $('newPass').value='  short  '
  await submit()
  assert.match($('error').textContent,/6 characters/)
  assert.equal(focused(),'newPass')
  $('newPass').value=exact
  $('repeatPass').value=exact.trim()
  await submit()
  assert.match($('error').textContent,/don’t match/)
  assert.equal(focused(),'repeatPass')
  assert($('newPass').value===exact&&writes===0)
  $('repeatPass').value=exact
  $('repeatPass').oninput()
  assert(!$('error').textContent)
  await Promise.all([submit(),submit()])
  assert.equal(writes,1)
  assert(!$('protect').open&&!$('newPass').value&&!$('repeatPass').value)
  assert.doesNotMatch(bundle('')['journal-passphrase.mjs'],/console\.|clipboard\.|localStorage|sessionStorage|fetch\(/)
})

test('restore creates a local destination with its own passphrase',async()=>{
  const passphrase='Fictional garden pebble cloud'
  const {$,setup,submit}=form(values=>{
    assert.deepEqual(values,{create:true,restore:true,recovered:false,currentPass:'',newPass:passphrase})
    setup.cancel()
  })
  setup.start({create:true,restore:true})
  $('newPass').value=$('repeatPass').value=passphrase
  await submit()
  assert(!$('protect').open)
})

test('cancel and page exit clear partially entered credentials without saving',()=>{
  const {$,setup,focused}=form(()=>assert.fail('unexpected rotation'))
  setup.start({})
  assert($('currentPass').required)
  assert.equal(focused(),'currentPass')
  for(const id of ['currentPass','newPass','repeatPass'])$(id).value='Fictional partial entry'
  $('protect').close()
  for(const id of ['currentPass','newPass','repeatPass'])assert(!$(id).value)
  setup.start({recovered:true,requireCurrent:false})
  assert(!$('currentPass').required)
  assert.equal(focused(),'newPass')
  for(const id of ['password','newPass','repeatPass'])$(id).value='Fictional partial entry'
  setup.leave()
  for(const id of ['password','newPass','repeatPass'])assert(!$(id).value)
  assert(!$('protect').open)
})

test('rotation retries with the current key and the confirmed passphrase',async()=>{
  const current='00000000-11111111-22222222-33333333-44444444-55555555-66666666-77777777'
  const next='Bamboo'
  let writes=0
  const {$,setup,submit}=form(async values=>{
    assert.deepEqual(values,{create:false,restore:false,recovered:false,currentPass:current,newPass:next})
    if(++writes===1)$('error').textContent='Temporary write failure'
    else setup.cancel()
  })
  setup.start({})
  $('currentPass').value=current
  $('newPass').value=$('repeatPass').value=next
  await submit()
  assert($('protect').open&&$('error').textContent)
  await submit()
  assert.equal(writes,2)
  assert(!$('protect').open&&!$('currentPass').value&&!$('newPass').value)
})

test('a wrong current Password is reported at its own field and nothing typed is lost',async()=>{
  const message='That Password is not correct. Try again.'
  const {$,setup,focused,submit}=form(async()=>({wrongCurrent:message}))
  setup.start({})
  $('currentPass').value='Fictional mistyped entry'
  $('newPass').value=$('repeatPass').value='Fictional new entry'
  await submit()
  assert.equal($('currentError').textContent,message)
  assert.equal($('error').textContent,'')
  assert.equal(focused(),'currentPass')
  assert($('protect').open&&$('currentPass').value&&$('newPass').value&&$('repeatPass').value)
  $('currentPass').oninput()
  assert.equal($('currentError').textContent,'')
  for(const page of ['index.html','vip/index.html'])
    assert.match(bundle('')[page],/id="currentPass"[^>]*aria-describedby="currentError">\s*<p id="currentError"[^>]*role="alert">/)
})

test('recovery settings verify the current credential separately from password changes',()=>{
  const {$,focused}=form(()=>assert.fail('unexpected password change'))
  const dialog=$('passwordRecovery'),submitted=[]
  dialog.showModal=()=>{dialog.open=true}
  dialog.close=()=>{dialog.open=false;dialog.onclose()}
  $('recoveryForm').reset=()=>{$('recoveryPassword').value=''}
  $('recoveryFields').replaceChildren=()=>{}
  const panel=recoveryPanel($,{verify:value=>submitted.push(value),cancel(){}})
  panel.verify(false)
  assert.equal(focused(),'recoveryPassword')
  assert($('recoveryPassword').required&&$('recoveryFaceVerify').hidden)
  assert(!$('protect').open)
  $('recoveryPassword').value='fictional previously saved passphrase'
  $('recoveryForm').onsubmit({preventDefault(){}})
  assert.deepEqual(submitted,['fictional previously saved passphrase'])
  panel.close()
  assert.equal($('recoveryPassword').value,'')
  panel.verify(true)
  assert(!$('recoveryFaceVerify').hidden)
  $('recoveryFaceVerify').onclick()
  assert.deepEqual(submitted,['fictional previously saved passphrase',undefined])
  panel.close()
})

test('v1 rotation preserves old backup access, handles local commit failure and restores twice in isolation',async()=>{
  const pass='00000000-11111111-22222222-33333333-44444444-55555555-66666666-77777777'
  const next='Plum72',keys=await derive(pass),rotated=await derive(next)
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
  const destination='Fictional restore valley grove'
  let target=''
  await saveLocal({slot:'empty',snapshot:'',events:restore.next,keys:await derive(destination),
    storage:{getItem:()=>target,setItem:(_,v)=>{target=v}}})
  const reopened=await openLocal(target,destination)
  assert.deepEqual(reopened.events,events)
  assert.equal(view(reopened.events).entries.length,2)
  assert.equal((await planRestore(reopened.events,file,next)).added,0)
  assert.deepEqual((await openLocal(saved,next)).events,events)
})

test('only first setup offers skipping counts and it submits the choice before opening',async()=>{
  const choices=[]
  const {$,setup,submit}=form(input=>choices.push(input.skipCounts))
  for(const options of [{},{create:true,restore:true},{create:true,replace:true}]){
    setup.start({...options,offerCounts:true})
    assert($('countsSetup').hidden)
    setup.cancel()
  }
  for(const skip of [true,false]){
    setup.start({create:true,offerCounts:true})
    assert(!$('countsSetup').hidden)
    $('newPass').value=$('repeatPass').value='Fictional setup password'
    $('skipCounts').checked=skip
    await submit()
    setup.cancel()
  }
  assert.deepEqual(choices,[true,false])
})
