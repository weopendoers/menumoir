import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {bundle} from '../build.mjs'

test('the public privacy notice works before unlock, offline and without running scripts',()=>{
  const site=bundle('')
  const notice=site['privacy.html']
  assert.doesNotMatch(notice,/<(script|iframe|form)\b/i)
  for(const route of ['index.html','vip/index.html'])assert.match(site[route],/href="\.\/privacy\.html"/)
  assert.match(site['sw.js'],/privacy\.html/)
  const topics=[...notice.matchAll(/href="#([^"]+)"/g)].map(([,id])=>id)
  for(const id of ['verify','exit','ai','vip','data-flow'])assert.ok(topics.includes(id))
  for(const id of topics)assert.equal(notice.split('id="'+id+'"').length,2)
  const paths=[...notice.matchAll(/href="https:\/\/github.com\/weopendoers\/menumoir\/(?:tree|blob|commits)\/main\/([^"]+)"/g)]
  assert.ok(paths.length>=5)
  for(const [,path] of paths)assert.ok(existsSync(new URL('../'+path,import.meta.url)),path)
})
