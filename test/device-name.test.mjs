import test from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {deviceCheck,nameDevice} from '../src/device-name.mjs'

test('the unlock check carries the name used on each device',()=>{
  const mac='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
  for(const [userAgent,maxTouchPoints,name] of [['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)',5,'Face ID'],
    ['Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)',5,'Face ID or Touch ID'],[mac,5,'Face ID or Touch ID'],[mac,0,'Touch ID'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)',10,'Windows Hello'],['Mozilla/5.0 (Linux; Android 16)',5,'Device Unlock'],['Mozilla/5.0 (X11; Linux x86_64)',0,'Device Unlock']])
    assert.equal(deviceCheck({userAgent,maxTouchPoints}),name)
  assert.equal(deviceCheck(undefined),'Device Unlock')
})

test('fixed page text is renamed and every other string goes through the device name',()=>{
  const nodes=[{data:'Unlock with Face ID'},{data:'Password'},{data:'Verify Face ID. Face ID can reset it.'}]
  let at=-1
  const root={ownerDocument:{createTreeWalker:()=>({nextNode:()=>++at<nodes.length,get currentNode(){return nodes[at]}})}}
  nameDevice(root,'Touch ID')
  assert.deepEqual(nodes.map(node=>node.data),['Unlock with Touch ID','Password','Verify Touch ID. Touch ID can reset it.'])

  const source=new URL('../src/',import.meta.url)
  for(const file of readdirSync(source,{recursive:true}).filter(name=>name.endsWith('.mjs')&&name!=='device-name.mjs'))
    for(const line of readFileSync(new URL(file,source),'utf8').split('\n'))
      if(!line.trim().startsWith('//'))assert.doesNotMatch(line,/Face ID/,file)
  assert.match(readFileSync(new URL('app.mjs',source),'utf8'),/^nameDevice\(document\.body\)$/m)
})

test('the privacy page describes the check in neutral words for every device',()=>{
  const page=readFileSync(new URL('../src/privacy.html',import.meta.url),'utf8')
  assert.match(page,/<strong>Device unlock<\/strong> is optional\. The app names the check for your device, such as Face ID, Touch ID or Windows Hello\./)
  assert.equal(page.match(/Face ID/g).length,1,'Only the list of examples names one system')
})
