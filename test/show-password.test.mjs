import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {showPasswords} from '../src/show-password.mjs'

test('Password fields can be shown, and hide again on submit, close and leaving the page',()=>{
  const heard={},input={id:'password',type:'password',before(box){this.box=box}}
  const document={hidden:false,
    querySelectorAll:selector=>{assert.match(selector,/current-password.*new-password.*restorePass/);return [input]},
    querySelector:()=>({textContent:'Password'}),
    createElement:()=>({append(...children){this.children=children},setAttribute(key,value){this[key]=value}}),
    addEventListener:(name,run)=>{heard[name]=run}}
  showPasswords(document)
  const button=input.box.children[1]
  assert.equal(input.box.children[0],input)
  assert(button.type==='button'&&button.textContent==='Show'&&button['aria-label']==='Show Password'&&input.type==='password')
  for(const event of ['submit','close','visibilitychange']){
    button.onclick()
    assert(input.type==='text'&&button.textContent==='Hide'&&button['aria-label']==='Hide Password')
    document.hidden=event==='visibilitychange'
    heard[event]()
    assert(input.type==='password'&&button.textContent==='Show',event)
  }
  button.onclick()
  button.onclick()
  assert.equal(input.type,'password')
})

test('every Password field gets the control, while API keys and recovery answers stay hidden',()=>{
  const fields=[...bundle('')['index.html'].matchAll(/<input[^>]*type="password"[^>]*>/g)].map(([tag])=>tag)
  const shown=fields.filter(tag=>/autocomplete="(current|new)-password"/.test(tag)||/id="(restorePass|recoveryBackupPass)"/.test(tag))
  assert.deepEqual(fields.filter(tag=>!shown.includes(tag)).map(tag=>tag.match(/id="(\w+)"/)[1]).sort(),['apiKey','recoveryAnswer'])
})
