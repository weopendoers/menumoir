import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {bundle} from '../build.mjs'

// Other tests read parts of app.mjs as text, so they pass when the whole file cannot load.
test('every published module parses',()=>{
  const files=bundle(''),modules=Object.entries(files).filter(([name])=>name.endsWith('.mjs'))
  assert(modules.some(([name])=>name==='app.mjs'))
  const check=`const {SourceTextModule}=require('node:vm');let input='';process.stdin.on('data',part=>input+=part).on('end',()=>{
    for(const [name,code] of JSON.parse(input))try{new SourceTextModule(code)}catch(error){console.log(name+': '+error.message)}})`
  const {stdout,status,stderr}=spawnSync(process.execPath,['--experimental-vm-modules','--no-warnings','-e',check],
    {input:JSON.stringify(modules.map(([name,code])=>[name,String(code)])),encoding:'utf8',maxBuffer:1e8})
  assert.equal(status,0,stderr)
  assert.equal(stdout,'')
})
