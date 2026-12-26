import test from 'node:test'
import assert from 'node:assert/strict'
import {afterTap} from '../src/web/ui.mjs'

test('an error waits for the tap that left the field, and never gets lost',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const form=new EventTarget(),shown=[],settled=afterTap(form)
  settled(()=>shown.push('typed'))
  assert.deepEqual(shown,['typed'],'Tab and Return show it at once')
  form.dispatchEvent(new Event('pointerdown'))
  settled(()=>shown.push('tapped'))
  assert.equal(shown.length,1)
  form.dispatchEvent(new Event('click'))
  assert.equal(shown.length,1,'The button is still where it was')
  t.mock.timers.tick(1)
  assert.deepEqual(shown,['typed','tapped'])
  // A swipe has no click.
  form.dispatchEvent(new Event('pointerdown'))
  settled(()=>shown.push('swiped'))
  t.mock.timers.tick(600)
  assert.deepEqual(shown,['typed','tapped','swiped'])
})
