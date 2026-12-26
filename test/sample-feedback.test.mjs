import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {sampleSettings} from '../src/sample-settings.mjs'
import {sampleJournal} from '../src/sample-journal.mjs'

const html=bundle('')['demo.html']

for(const mobile of [true,false])test('sample feedback stays in the settings index on '+(mobile?'phones':'desktop'),t=>{
  const index=html.match(/<aside id="settingsIndex"[\s\S]*?<\/aside>/)[0]
  assert.match(index,/id="appSettings"[^>]*>\s*<button type="button" data-open-feedback aria-haspopup="dialog"/)
  assert.doesNotMatch(html,/id="feedbackForm"/)
  const nodes=new Map()
  function element(){
    return {
      classList:{toggle(){}},querySelectorAll:()=>[],querySelector:()=>({}),
      append(child){this.child=child},after(sibling){this.next=sibling},
      setAttribute(key,value){this[key]=value},removeAttribute(key){delete this[key]},
      addEventListener(){},showModal(){},focus(){document.activeElement=this},
      scrollIntoView(options){this.scrolled=options.block}
    }
  }
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,element())
    return nodes.get(id)
  }
  const feedback=element()
  feedback.setAttribute('aria-haspopup','dialog')
  get('appSettings').querySelector=selector=>{
    assert.equal(selector,'[data-open-feedback]')
    return feedback
  }
  get('mealMode').selectedOptions=[{textContent:'Balanced'}]
  get('settingsBody').querySelectorAll=selector=>selector!=='[data-category]'?[]:
    [...html.matchAll(/<section id="(\w+)"[^>]*data-category="(\w+)"/g)].map(([,id,category])=>
      Object.assign(get(id),{id,dataset:{category}}))
  globalThis.document={getElementById:get,createElement:element,querySelectorAll:()=>[],addEventListener(){}}
  globalThis.matchMedia=()=>({matches:mobile,addEventListener(){}})
  t.after(()=>{delete globalThis.document;delete globalThis.matchMedia})
  const network=t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected sample request'))
  const open=sampleSettings(sampleJournal())
  open()
  feedback.focus()
  feedback.onclick()
  const status=get('appSettings').next
  assert.equal(status.role,'status')
  assert.equal(feedback['aria-haspopup'],undefined)
  assert.equal(feedback['aria-describedby'],status.child.id)
  assert.match(status.child.textContent,/Feedback is unavailable in the sample.*welcome screen/)
  assert.equal(status.child.scrolled,'nearest')
  assert.equal(document.activeElement,feedback)
  assert.equal(network.mock.callCount(),0)
  open()
  assert.equal(status.child.textContent,'')
})
