import assert from 'node:assert/strict'
import test from 'node:test'
import {bundle,sourceLinks} from '../build.mjs'

test('only an exact Git revision can point to current source in the fixed public repository',()=>{
  const sha='1234abcd'.repeat(5)
  const html=sourceLinks(sha)
  assert(html.includes('href="https://github.com/weopendoers/menumoir/tree/'+sha+'"'))
  assert(html.includes('Current source · '+sha.slice(0,8)))
  for(const value of ['main','1234abcd',sha+'?campaign=x',sha+'/"',null,undefined,[sha]]){
    const links=sourceLinks(value)
    assert.match(links,/Current source unavailable/)
    assert.equal(links.match(/href=/g).length,1)
  }
})

test('both entry pages and the script-free notice carry the exact release source or an honest fallback',()=>{
  for(const customize of [undefined,()=>{}]){
    const site=bundle('',customize),{commit}=JSON.parse(site['release.txt'])
    if(customize)assert.equal(commit,null)
    const links=sourceLinks(commit)
    assert.equal(links.match(/rel="noopener noreferrer" referrerpolicy="no-referrer"/g).length,commit?2:1)
    assert(links.includes('href="https://github.com/weopendoers/menumoir/tree/main"'))
    for(const route of ['index.html','vip/index.html','privacy.html']){
      const html=site[route]
      assert.doesNotMatch(html,/<!--CURRENT_SOURCE-->/)
      if(route==='privacy.html'){
        assert(html.includes(links))
        assert.match(html,/commits\/main\/docs\/privacy-review\.json/)
        assert.match(html,/release signature/)
      }else{
        for(const id of ['welcome','privacyPanel','installContent']){
          const close=id==='installContent'?'</dialog>':id==='privacyPanel'?'\n    </section>':'</section>'
          const section=html.split('id="'+id+'"')[1].split(close)[0]
          assert(section.includes(links),route+' '+id)
        }
      }
    }
  }
})
