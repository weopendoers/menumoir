import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {scheduleFields} from '../src/web/ai-features.mjs'
import {mount} from '../src/web/app.mjs'

test('both Yummary schedule editors keep the native start time separate from the field frame',()=>{
  const schedule={model:'example',effort:'low',time:'23:59',zone:'UTC'}
  for(const scope of ['feature','schedule']){
    const html=scheduleFields(schedule,{models:['example'],efforts:['low']},scope)
    assert.match(html,/<label>Start time<span class="native-field"><input data-time type="time" value="23:59"><\/span><\/label>/)
    assert.match(html,new RegExp('data-zone list="'+scope+'-zones"'))
  }
})

test('the bundled date controls leave padding and borders off native picker inputs',()=>{
  const files=bundle(''),css=files['style.css']
  const input=css.match(/\.native-field input\{([^}]+)\}/)[1]
  for(const declaration of ['appearance:none','min-width:0','padding:0','border:0','margin:0']){
    assert.ok(input.includes(declaration),declaration)
  }
  assert.match(css,/\.native-field:focus-within\{outline:3px solid/)
  assert.match(css,/\.log-filters\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
  assert.match(css,/\.log-filters input:not\(:focus\)\+span:not\(\[hidden\]\)\{[^}]*pointer-events:none/)
  assert.match(files['web/app.mjs'],/class="native-field"><input type="datetime-local"/)
  assert.equal(files['chat-dialogs.mjs'].match(/class="native-field"><input type="date"/g).length,2)
})

test('Food log hints follow each selected or cleared date without changing the local filter values',async t=>{
  const from={value:'',nextElementSibling:{}},to={value:'',nextElementSibling:{}},main={}
  const elements={main,header:{},dialog:new EventTarget(),'#archiveWarning':{},'#log-from':from,'#log-to':to,
    '#results':{isConnected:true,setAttribute(){},removeAttribute(){}}}
  globalThis.window={}
  globalThis.location={hash:'#log',pathname:'/'}
  globalThis.document={querySelector:s=>elements[s],addEventListener(){}}
  t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.location})
  t.mock.method(globalThis,'setInterval',()=>{})
  let filters
  const resume=mount({api:async path=>{
    if(path.startsWith('state?'))return {sync:{state:'local'}}
    filters=new URLSearchParams(path.split('?')[1])
    return {entries:[]}
  }})
  await resume()
  assert.equal(main.innerHTML.match(/aria-hidden="true">Any date/g).length,2)
  for(const [field,value] of [[from,'2026-02-28'],[to,'2026-03-01'],[from,''],[to,'']]){
    field.value=value
    field.onchange({target:field})
    assert.equal(field.nextElementSibling.hidden,!!value)
    assert.equal(filters.get('from'),from.value)
    assert.equal(filters.get('to'),to.value)
  }
})
