import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../build.mjs'
import {settingsNavigation} from '../src/settings.mjs'

const files=bundle()
const groups={
  yourData:['target','drivePass','driveFolder'],
  privacyPanel:['dataRoutes','lockDelay','hidePreview','routeList','providerRoutes','activityPanel','activityEnabled','activityList'],
  backups:['readable','transfer','backupStatus'],
  aiSettings:['provider','useBenefit','sessionKey','deviceKey','syncKey','aiModel','aiEffort'],
  guidanceSettings:['mealMode','foodModel'],
  featureSettings:[],
  usageSettings:[],
  reviewSettings:[],
  repairSettings:['repairAI','repairScope','repairSteps','repairRetry','repairStatus'],
  processingSettings:['backgroundAI'],
  photoSettings:['mealCache','chatCache'],
  offlineSettings:[]
}
const actions={
  yourData:['linkSettings','switchAccount','repairHere','verifyDrive','applyStorage'],
  privacyPanel:['configureDevice','disableDevice','security','enrollRecovery','privacyChats','clearActivity','countsDecline','deletePersonalData','deleteBrowserCopy','deleteAccount'],
  backups:['download','import','driveBackup','downloadChats','importChats','exportJson','exportCsv','receive','receiveReports','chooseTransfer','replaceMeals'],
  aiSettings:['skipAI','connectKey','editKey','forget','forgetDeviceKey','forgetDriveKey','testKey','finishAISetup'],
  guidanceSettings:['foodChoice'],
  featureSettings:[],
  usageSettings:[],
  reviewSettings:[],
  repairSettings:[],
  processingSettings:[],
  photoSettings:['clearPhotos'],
  offlineSettings:[]
}
function panels(html){
  return [...html.matchAll(/<section id="(\w+)"[^>]*data-category="(\w+)" data-title="([^"]+)" data-symbol="(\w+)" hidden>([\s\S]*?)\n    <\/section>/g)]
}

test('both routes keep every settings control in one category and cache the navigation',()=>{
  for(const route of ['index.html','vip/index.html']){
    const html=files[route]
    const sections=panels(html)
    assert.deepEqual(sections.map(m=>m[1]),Object.keys(groups))
    for(const [,id,,,symbol,content] of sections){
      assert.ok(html.includes('<symbol id="'+symbol+'"'))
      for(const key of groups[id]){
        assert.ok(content.includes('id="'+key+'"'),key)
        assert.equal(html.split('id="'+key+'"').length,2,key)
      }
    }
    assert.doesNotMatch(html,/Storage and AI|Save settings/)
  }
  assert.ok(files['sw.js'].includes('settings.mjs'))
  assert.match(files['web/app.mjs'],/ib\('settings','Settings','Settings'\)/)
  assert.match(files['web/app.mjs'],/providers:.*preferences\('aiSettings'[,)]/)
  assert.match(files['web/target-review.mjs'],/preferences\('aiSettings'[,)]/)
})

test('privacy puts unlock and recovery first and keeps disclosures closed',()=>{
  for(const route of ['index.html','vip/index.html']){
    const panel=panels(files[route]).find(match=>match[1]==='privacyPanel')[5]
    const order=['deviceState','recoveryOptions','security','enrollRecovery','maximumPrivacy',
      'deviceOptions','privacyChats','activityPanel','usageCounts','dataRoutes','retentionCenter']
    let previous=-1
    for(const id of order){
      const index=panel.indexOf('id="'+id+'"')
      assert.ok(index>previous,id)
      previous=index
    }
    assert.doesNotMatch(panel,/<details[^>]*\sopen(?:[\s=>])/)
    assert.match(panel,/id="enrollRecovery"[^>]+aria-describedby="recoveryStatus"/)
  }
})

test('both routes explain opt-in billing and data sharing before allowing automatic response repair',()=>{
  for(const route of ['index.html','vip/index.html']){
    const panel=panels(files[route]).find(m=>m[1]==='repairSettings')[5]
    assert.match(panel,/type="checkbox" id="repairAI" aria-describedby="repairScope repairSteps repairRetry">/)
    assert.doesNotMatch(panel,/<input[^>]+checked/)
    assert.match(panel,/up to two extra AI requests per reply/)
    assert.match(panel,/VIP quota.*scheduled reports/)
    assert.match(panel,/Chat and API tests are excluded/)
    assert.match(panel,/GPT 6 Luna or Gemini 3.5 Flash-Lite/)
    assert.match(panel,/only the reply and formatting instructions/)
    assert.match(panel,/unusable.*once.*including any photos/)
  }
})

test('settings details contain only their own actions, with one lock on the index',()=>{
  for(const route of ['index.html','vip/index.html']){
    const html=files[route]
    const index=html.match(/<aside id="settingsIndex"[\s\S]*?<\/aside>/)[0]
    assert.match(index,/id="lockHere"[^>]+aria-describedby="lockNote"/)
    assert.match(index,/id="lockNote"/)
    const order=['id="appSettings"','id="lockHere"','id="logout"','id="lockNote"'].map(part=>index.indexOf(part))
    assert.deepEqual(order,[...order].sort((a,b)=>a-b),'Lock journal and Log out share the last row')
    for(const [,id,,,,content] of panels(html)){
      const buttons=[...content.matchAll(/<button\b[^>]*>/g)]
      const ids=buttons.map(([tag])=>tag.match(/id="(\w+)"/)?.[1])
      assert.deepEqual(ids,actions[id],id)
      for(const key of ids)assert.equal(html.split('id="'+key+'"').length,2,key)
    }
    assert.match(html,/id="installContent"[\s\S]*id="installStatus"[\s\S]*id="updateMode"[\s\S]*id="checkUpdate"[\s\S]*id="verifyUpdate"[\s\S]*id="installAction"/)
  }
  assert.match(files['app.mjs'],/if\(id==='offlineSettings'\)install\(\$\(id\)\)/)
  assert.match(files['install.mjs'],/container.append\(document.getElementById\('installContent'\)\)/)
  assert.match(files['web/app.mjs'],/btn\('report-schedule','Schedule'/)
  assert.match(files['web/app.mjs'],/btn\('goals','Edit daily targets'/)
})

function fixture(t,mobile){
  const nodes={},rows={},changes=[]
  const element=()=>({
    scrollTop:0,classList:{toggle(){}},children:{},
    querySelector(key){return this.children[key]??={}},
    setAttribute(key,value){this[key]=value},
    removeAttribute(key){delete this[key]},
    focus(){document.activeElement=this},
    append(row){rows[row['aria-controls']]=row},
    contains(node){return Object.values(rows).includes(node)},
    addEventListener(name,fn){this[name+'Event']=fn}
  })
  const get=id=>nodes[id]??=element()
  const phone={...element(),matches:mobile}
  const dialog=get('options'),body=get('settingsBody'),index=get('settingsIndex')
  dialog.showModal=()=>{dialog.open=true}
  dialog.close=()=>{dialog.open=false;dialog.closeEvent()}
  body.querySelectorAll=()=>panels(files['index.html']).map(([,id,category,title,symbol])=>
    Object.assign(get(id),{id,dataset:{category,title,symbol}}))
  globalThis.document={getElementById:get,createElement:element}
  globalThis.matchMedia=()=>phone
  t.after(()=>{delete globalThis.document;delete globalThis.matchMedia})
  let blocked=false
  const nav=settingsNavigation({icon:()=>'',enter:id=>changes.push('enter '+id),
    leave:id=>changes.push('leave '+id),canLeave:()=>!blocked})
  const visible=()=>Object.keys(rows).filter(id=>!get(id).hidden)
  return {get,body,index,dialog,nav,phone,rows,visible,changes,block:value=>blocked=value}
}

test('mobile Back and Escape return to the original row and scroll position, then close',t=>{
  const {nav,get,index,rows,visible,dialog,body}=fixture(t,true)
  nav.open()
  assert.deepEqual(visible(),[])
  index.scrollTop=70
  rows.privacyPanel.onclick()
  assert.deepEqual(visible(),['privacyPanel'])
  assert.equal(document.activeElement,get('privacyPanel'))
  body.scrollTop=320
  get('settingsBack').onclick()
  assert.equal(index.scrollTop,70)
  assert.equal(document.activeElement,rows.privacyPanel)
  rows.aiSettings.onclick()
  assert.equal(body.scrollTop,0)
  dialog.oncancel({preventDefault(){}})
  assert.ok(dialog.open)
  assert.deepEqual(visible(),[])
  dialog.oncancel({preventDefault(){}})
  assert.ok(!dialog.open)
  nav.open('yourData')
  assert.deepEqual(visible(),['yourData'])
})

test('desktop selection, pending edits, resize and reopening keep one pane active',t=>{
  const {nav,rows,block,body,visible,changes,phone}=fixture(t,false)
  nav.open()
  assert.deepEqual(visible(),['yourData'])
  block(true)
  rows.backups.onclick()
  assert.equal(nav.close(),false)
  assert.deepEqual(changes,['enter yourData'])
  block(false)
  rows.aiSettings.onclick()
  assert.equal(rows.aiSettings['aria-current'],'page')
  assert.deepEqual(changes,['enter yourData','leave yourData','enter aiSettings'])
  phone.matches=true
  phone.changeEvent()
  assert.deepEqual(visible(),['aiSettings'])
  nav.close()
  body.scrollTop=180
  nav.open()
  phone.matches=false
  phone.changeEvent()
  assert.equal(body.scrollTop,0)
  assert.deepEqual(visible(),['yourData'])
})

test('session is the default and device and Drive key storage require separate choices',()=>{
  for(const route of ['index.html','vip/index.html']){
    const panel=panels(files[route]).find(match=>match[1]==='aiSettings')[5]
    const choices=[...panel.matchAll(/<input type="radio" name="keyStorage"[^>]+>/g)].map(([input])=>input)
    assert.equal(choices.length,3)
    assert.match(choices[0],/id="sessionKey"[^>]+checked/)
    assert.match(choices[1],/id="deviceKey"[^>]+aria-describedby="deviceKeyHint"/)
    assert.match(choices[2],/id="syncKey"[^>]+aria-describedby="syncKeyHint"/)
    assert(choices.slice(1).every(input=>!input.includes('checked')))
  }
  assert.ok(files['sw.js'].includes('local-credentials.mjs'))
})

test('the header storage control does not show a lock',()=>{
  const label=files['web/app.mjs'].match(/function syncLabel[^]*?\n}/)[0]
  assert.doesNotMatch(label,/LockKeyhole/)
  for(const [,name] of label.matchAll(/\['(\w+)',/g))assert(files['index.html'].includes('<symbol id="'+name+'"'),name)
})
