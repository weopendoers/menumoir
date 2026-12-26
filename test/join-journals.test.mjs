import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {driveKeeps,driveLoss,lossText} from '../src/drive-lost.mjs'
import {joinQuestion} from '../src/accounts.mjs'
import {change,wrongPassword} from '../src/core.mjs'
import {savedMeals} from '../src/journal.mjs'

const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8')
const part=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to,app.indexOf(from)))
const code=part('async function prepareDriveMerge(','\n}\n')+'\n}\n'+part('function switchInfo(){',"$('target').onchange=switchInfo")+
  part("$('applyStorage').onclick=","$('options').onclose=")
const label='second-person@example.org'
const meals=names=>names.reduce((events,name)=>[...events,change(events,crypto.randomUUID(),
  {name,notes:'',local:'2026-02-03T12:00',zone:'UTC',source:'manual',amounts:{protein:10}})],[])
const locked=()=>Object.assign(Error('Cannot unlock this journal. Its data may be damaged'),{locked:true})

function sheet({there=['Rice','Soup'],pass='',accept=false,anchor='',protection,inspect}={}){
  const nodes={},questions=[],joined=[],used=[],files=there?[{id:'theirs'}]:[]
  const $=id=>nodes[id]??={value:'',hidden:false,checked:false,textContent:''}
  $('target').value='drive'
  $('drivePass').value=pass
  const context={$,mode:'local',anchor,account:'',keys:{salt:'mine'},events:meals(['Toast']),savedMeals,joinQuestion,driveKeeps,driveLoss,lossText,currentProof:()=>null,
    metadata:{id:'other',label,count:files.length,protection},
    cloud:{available:()=>true,inspect:async secret=>{used.push(secret);return inspect?inspect():{events:meals(there||[]),files}}},
    protectedHere:()=>false,maximumNotice:'',maximum:()=>({paused:true}),driveControls(){},task:(_,run)=>run(),
    confirm(text){questions.push(text);return accept},forgetDrive(){context.disconnected=true},
    chat:{migrateToDrive:(_,merge)=>merge()},async synchronize(pass,{expected}){joined.push({pass,meals:expected.length});context.mode='drive'},
    loadStorage(){},showPhotoSettings(){},refresh:{sync(){}},status(){}}
  runInNewContext('let storageChatCheck=0,storageChatCount=0\n'+code+'\nswitchInfo()',context)
  const apply=()=>nodes.applyStorage.onclick().then(()=>null,error=>error.message)
  return {$,context,questions,joined,used,apply}
}

test('two journals are joined only after both are counted and confirmed',async()=>{
  const no=sheet({pass:'Their fictional words'})
  assert.match(no.$('switchHint').textContent,/second-person@example\.org already has a journal\. Enter its Password/)
  assert.match(await no.apply(),/Nothing was joined.*To use another account, connect Google Drive again/)
  assert.match(no.questions[0],/second-person@example\.org already has a journal with 2 meals\.\n\nJoin it with the 1 meal here\?.*Password you just entered will open it.*cannot separate/)
  assert.deepEqual(no.joined,[])
  // Another account can be chosen at once.
  assert.equal(no.context.metadata,null)
  assert.equal(no.context.disconnected,true)
  assert.equal(no.context.account,'')
  const yes=sheet({pass:'Their fictional words',accept:true})
  assert.equal(await yes.apply(),null)
  assert.deepEqual(yes.joined,[{pass:'Their fictional words',meals:2}])
})

test('joining a lost Drive copy asks before anything is replaced',async()=>{
  for(const accept of [false,true])for(const anchor of ['','old']){
    let looks=0
    const page=sheet({anchor,accept,there:[],inspect(){
      if(!looks++)throw Object.assign(Error('Synthetic'),{missing:true,gone:{all:true,ids:['old']}})
      return {events:[],files:[],anchor:''}
    }})
    const accepted=[]
    page.context.cloud.acceptGone=(ids,options)=>accepted.push([...ids,options.newJournal])
    const message=await page.apply()
    assert.deepEqual(page.questions,['Your Drive copy is gone. Your 1 meal is safe in this browser. Make a new copy in Google Drive?'])
    if(!accept)assert.match(message,/Nothing was joined/)
    assert.deepEqual(accepted,accept?[['old',!anchor]]:[])
    assert.equal(page.joined.length,accept?1:0)
  }
})

test('a linked journal meets another one only with its Password and a yes',async()=>{
  const other=()=>{throw Object.assign(Error('Synthetic'),{other:true})}
  assert.match(await sheet({anchor:'old',inspect:other}).apply(),/its own Password\. Enter that Password/)
  const page=sheet({anchor:'old',pass:'Their fictional words',accept:true,inspect:()=>({events:meals(['Rice']),files:[{id:'theirs'}],anchor:'theirs'})})
  assert.equal(await page.apply(),null)
  assert.match(page.questions[0],/1 meal\.\n\nJoin it/)
})

test('a missing Password is asked for, never reported as damage',async()=>{
  for(const given of [{inspect(){throw locked()}},{protection:{salt:'theirs'}}]){
    const page=sheet(given)
    const message=await page.apply()
    assert.match(message,/second-person@example\.org already has a journal with its own Password\. Enter that Password/)
    assert.doesNotMatch(message,/damaged/)
    assert.deepEqual([page.questions,page.joined],[[],[]])
    // The connection stays, so the Password can be entered right away.
    assert.equal(page.context.metadata.label,label)
  }
  assert.match(await sheet({pass:'Wrong words',inspect(){throw wrongPassword()}}).apply(),/not correct/)
})

test('an empty account and a journal that syncs again need no question',async()=>{
  const empty=sheet({there:null})
  assert.match(empty.$('switchHint').textContent,/has no Menumoir journal yet/)
  assert.equal(empty.$('drivePassBox').hidden,true)
  assert.equal(await empty.apply(),null)
  const again=sheet({anchor:'theirs'})
  assert.equal(await again.apply(),null)
  assert.deepEqual([empty.questions,again.questions],[[],[]])
  assert.equal(empty.joined.length+again.joined.length,2)
})
