import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {dataDeletionUI,deletionStatus} from '../src/data-deletion-ui.mjs'

test('both entry routes expose the two actions in Privacy & Security and a shared accessible dialog',()=>{
  const files=bundle('')
  for(const page of ['index.html','vip/index.html']){
    const markup=files[page]
    const privacy=markup.slice(markup.indexOf('id="privacyPanel"'),markup.indexOf('id="backups"'))
    assert.match(privacy,/id="deletePersonalData"[^>]*>.*Delete all personal data/)
    assert.match(privacy,/id="deleteAccount"[^>]*>.*Delete account/)
    assert.match(markup,/<dialog id="dataDeletion" aria-labelledby="deletionTitle" aria-describedby="deletionDescription">/)
    assert.match(markup,/id="deletionResume"[^>]*aria-haspopup="dialog"/)
  }
})

test('progress distinguishes local success, offline remote work and completed deletion',()=>{
  const scope={kind:'account',drive:true,vip:true}
  assert.equal(deletionStatus({scope,steps:{local:'done'}}).complete,false)
  const waiting=deletionStatus({scope,steps:{local:'done',drive:'offline',vip:'pending'}})
  assert.match(waiting.text,/Reconnect to finish/)
  assert.deepEqual(waiting.entries.map(row=>row.state),['done','offline','pending'])
  assert.equal(deletionStatus({scope,steps:{local:'done',drive:'done',vip:'failed'}}).complete,false)
  const done=deletionStatus({scope,steps:{local:'done',drive:'done',vip:'done'}})
  assert.equal(done.complete,true)
  assert.equal(deletionStatus({scope:{kind:'data'},steps:{local:'done'}}).complete,true)
})

function fixture(){
  const controls=new Map()
  const document={activeElement:null,getElementById:id=>{
    if(!controls.has(id))controls.set(id,element())
    return controls.get(id)
  },createElement:()=>element()}
  function element(){
    const listeners=new Map()
    return {
      addEventListener:(name,fn)=>listeners.set(name,fn),
      emit:name=>listeners.get(name)?.(),
      showModal(){this.open=true},
      close(){this.open=false;this.emit('close')},
      focus(){document.activeElement=this},
      append(...children){this.children=children},
      replaceChildren(...children){this.children=children}
    }
  }
  return {document,get:document.getElementById}
}

test('confirmation starts with Cancel and pending status is reachable without unlocking',async()=>{
  const {document,get}=fixture()
  const requests=[],retries=[]
  const ui=dataDeletionUI({document,onRequest:kind=>requests.push(kind),onRetry:scope=>retries.push(scope)})
  get('deletePersonalData').onclick()
  get('deleteAccount').onclick()
  assert.deepEqual(requests,['data','account'])

  const scope={kind:'data',drive:true,vip:true,online:false,label:'Fictional account'}
  const canceled=ui.confirm(scope)
  assert.equal(document.activeElement,get('deletionClose'))
  assert.match(get('deletionDescription').textContent,/account and any VIP membership stay active/)
  assert.equal(get('deletionAccountLabel').textContent,'Fictional account')
  assert.equal(get('deletionNetwork').hidden,false)
  get('dataDeletion').emit('cancel')
  get('dataDeletion').close()
  assert.equal(await canceled,false)

  const local={kind:'account',online:false}
  const confirmed=ui.confirm(local)
  assert.match(get('deletionDescription').textContent,/browser-only journal/)
  // The outline class supplies the shared corners and padding.
  assert.equal(get('deletionProceed').className,'outline danger')
  assert.equal(get('deletionNetwork').hidden,true)
  get('deletionProceed').onclick()
  assert.equal(await confirmed,true)

  ui.setPending({scope,steps:{local:'done',drive:'offline'},retry:'Reconnect and retry'})
  assert.equal(get('deletionPending').hidden,false)
  get('deletionResume').onclick()
  assert.equal(get('deletionProceed').textContent,'Reconnect and retry')
  get('deletionProceed').onclick()
  assert.deepEqual(retries,[scope])
  ui.showStatus({scope,steps:{local:'done',drive:'working'},busy:true,retry:true})
  get('deletionProceed').onclick()
  assert.deepEqual(retries,[scope])
  ui.showStatus({scope,steps:{local:'done',drive:'done',vip:'done'}})
  assert.equal(get('deletionClose').textContent,'Done')
  assert.equal(get('deletionProceed').hidden,true)
})
