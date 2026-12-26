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

test('the message lets clicks through, except on its own button',()=>{
  const css=bundle('')['style.css']
  assert.match(css,/#toast:not\(:empty\)\{[^}]*pointer-events:none/)
  assert.match(css,/#toast button\{pointer-events:auto\}/)
})

test('focused meal fields and the repeated-hour question stay clear of the button bar',()=>{
  const css=bundle('')['style.css']
  const room=Number(css.match(/dialog:has\(\.meal-editor\) \{ scroll-padding-bottom: (\d+)px/)[1])
  // Two rows of 44px buttons, their gap and the bar's own padding.
  assert.ok(room>=2*44+8+29)
  assert.match(css,/dialog:has\(\.target-feedback\)\{scroll-padding-bottom:160px\}/)
  assert.match(css,/\.offset select\{[^}]*margin-top:8px/)
})

test('Food log hints follow each selected or cleared date without changing the local filter values',async t=>{
  const from={value:'',nextElementSibling:{}},to={value:'',nextElementSibling:{}},main={}
  const elements={main,header:new EventTarget(),dialog:new EventTarget(),'#archiveWarning':{},'#log-from':from,'#log-to':to,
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

test('each section arrow follows its own section, not an open one around it',()=>{
  const css=bundle('')['style.css']
  assert.match(css,/details\[open\]>summary svg\{transform:rotate\(180deg\)\}/)
  assert.doesNotMatch(css,/details\[open\] summary svg/)
})

test('reversed Food log dates search the same days and explain the order',async t=>{
  const from={value:'',nextElementSibling:{}},to={value:'',nextElementSibling:{}}
  const results={isConnected:true,setAttribute(){},removeAttribute(){}}
  const elements={main:{},header:new EventTarget(),dialog:new EventTarget(),'#archiveWarning':{},'#log-from':from,'#log-to':to,'#results':results}
  globalThis.window={}
  globalThis.location={hash:'#log',pathname:'/'}
  globalThis.document={querySelector:s=>elements[s],addEventListener(){}}
  t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.location})
  t.mock.method(globalThis,'setInterval',()=>{})
  let filters
  await mount({api:async path=>{
    if(path.startsWith('state?'))return {sync:{state:'local'}}
    filters=new URLSearchParams(path.split('?')[1])
    return {entries:[]}
  }})()
  from.value='2026-12-25'
  to.value='2026-12-22'
  to.onchange({target:to})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual([filters.get('from'),filters.get('to')],['2026-12-22','2026-12-25'])
  assert.match(results.innerHTML,/From is after To\. Showing December 22, 2026 to December 25, 2026\./)
  from.value='2026-12-22'
  from.onchange({target:from})
  await new Promise(resolve=>setImmediate(resolve))
  assert.doesNotMatch(results.innerHTML,/From is after To/)
})

test('the search field draws one focus ring around its icon and text',()=>{
  const css=bundle('')['style.css']
  assert.match(css,/^\.search:focus-within\{outline:3px solid/m)
  assert.match(css,/^\.search input:focus\{outline:none\}/m)
})

test('short text links keep a finger-sized tap area',()=>{
  const css=bundle('')['style.css']
  const rule=css.match(/[^}]*#recoveryOffer \.link[^{]*\{([^}]*)\}/)
  assert.match(rule[1],/min-height:44px/)
  for(const link of ['.log-filters button','.chat-dialog .link'])assert(rule[0].includes(link),link)
  assert.match(css,/\.chat-sharing\{[^}]*padding:13px 0/)
  assert.match(css,/\.hero \.ref:after,\.hero \.nutrient-name:after\{content:"";position:absolute;inset:-13px 0\}/)
})

test('the Yummary notice shares the centered column of the page',()=>{
  const css=bundle('')['style.css']
  assert.match(css,/\.summaries-heading,\.summary-cards,#autoStatus,#autoOffer\{max-width:850px;margin-inline:auto\}/)
  // The visible notice is a stronger rule, so it must leave the side margins alone.
  assert.doesNotMatch(css.match(/#autoStatus:not\(\[hidden\]\)\{([^}]*)\}/)[1],/margin(-inline)?:/)
})

test('routine syncing does not use the warning colour of a problem',()=>{
  const css=bundle('')['style.css']
  assert.match(css,/#sync:not\(\.synced,\.syncing\)\{color:var\(--clay\)\}/)
})
