import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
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

test('Yummary disclosures cover daily targets and Drive reservations for both request modes',()=>{
  const site=bundle('')
  const overview=readFileSync(new URL('../docs/product-overview.md',import.meta.url),'utf8')
  for(const [name,text] of Object.entries({
    notice:site['privacy.html'],overview,main:site['index.html'],vip:site['vip/index.html']
  })){
    assert.match(text,/manual and automatic Yummary reports[^.]*AI provider[^.]*goal, daily targets and [^.]*nutrient statistics/i,name)
    assert.match(text,/Drive journals[^.]*hashed period identifier to Menumoir[^.]*manual and automatic AI requests for Yummary/i,name)
    assert.match(text,/account and period hash and [^.]*time/i,name)
    assert.match(text,/existing reservation blocks [^.]*automatic request/i,name)
    assert.match(text,/manual retry[^.]*five minutes/i,name)
  }
  assert.match(site['privacy.html'],/reservation contains no journal text, report or API key/i)
})
