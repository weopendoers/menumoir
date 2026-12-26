import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {keptAddress} from '../src/accounts.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const web=readFileSync(new URL('../src/web/app.mjs',import.meta.url),'utf8')
const part=(text,from)=>{const start=text.indexOf(from);return text.slice(start,text.indexOf('\n}\n',start)+3)}
const label='second-person@example.org'
const name=context=>runInNewContext(part(app,'function openJournalName(')+'openJournalName()',{
  keys:{},mode:'drive',slot:'here',account:'one',metadata:{id:'one',label},accounts:{back:()=>'other'},
  keptAddress,localStorage:{getItem:()=>null},...context})

test('the open journal is named only after unlocking and only beside another one',()=>{
  assert.equal(name(),'Journal of '+label)
  assert.equal(name({keys:null}),'')
  assert.equal(name({accounts:{back:()=>undefined}}),'')
  assert.equal(name({mode:'local'}),'Journal only in this browser')
  // An address must belong to this journal.
  for(const metadata of [null,{id:'two',label}])
    assert.equal(name({metadata}),'Google Drive journal, account not connected')
  assert.equal(name({metadata:null,localStorage:{getItem:key=>key==='here:address'?'se…@example.org':null}}),'Journal of se…@example.org, not connected')
})

test('every page header shows the name and clears it again',()=>{
  const nodes={'#sync':{setAttribute(){}},'#journalName':{}}
  const context={$:id=>nodes[id],icon:()=>'',state:{sync:{state:'synced',message:'',owner:'Journal of '+label}}}
  runInNewContext(part(web,'function syncLabel(')+'syncLabel()',context)
  assert.equal(nodes['#journalName'].textContent,'Journal of '+label)
  runInNewContext(part(web,'function syncLabel(')+"syncLabel({state:'local',message:''})",context)
  assert.equal(nodes['#journalName'].textContent,'')
  assert.match(web,/header\.innerHTML=.*[^`]*<p id="journalName"><\/p>`\n  syncLabel\(\)/)
})

test('only the address of the journal on screen is kept, and Log out says that it stays',()=>{
  const calls=[],run=metadata=>runInNewContext(part(app,'function nameJournals(')+'nameJournals()',
    {accounts:{keepAddress:(...args)=>calls.push(args)},slot:'here',account:'one',metadata})
  run({id:'one',label});run({id:'two',label});run(null)
  assert.deepEqual(calls,[['here',label],['here',''],['here','']])
  assert.match(app,/' The shortened address '\+keptAddress\(localStorage,slot\)\+' stays too, because the journal stays\.'/)
})
