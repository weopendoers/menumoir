import test from 'node:test'
import assert from 'node:assert/strict'
import {dataRoutes,cacheLocation,chatLocation,autoApproved,autoDisclosure} from '../src/privacy-summary.mjs'
import {browserOnly} from '../src/chat-history.mjs'
import {bundle} from '../build.mjs'

const providers={openai:{ready:true,key:true,synced:true},gemini:{ready:true,key:true}}
const base={drive:true,synced:true,primary:'openai',chat:'gemini',background:true,providers,
  schedule:{provider:'openai',autoAI:true,dailyFoods:true,foodProfile:true,weeklyFoods:true}}
const describe=(options={})=>Object.fromEntries(dataRoutes({...base,...options}))

test('the panel distinguishes personal, VIP, chat overrides, scheduled and disabled routes',()=>{
  const direct=describe()
  assert.equal(direct.Estimates,'Direct to OpenAI')
  assert.equal(direct.Chat,'Direct to Google Gemini')
  assert.equal(describe({targets:'gemini'})['Target suggestions'],'Direct to Google Gemini')
  assert.match(direct['AI usage'],/temporary chat usage/)
  assert.doesNotMatch(direct['Shared with AI'],/VIP/)
  assert.match(direct['API keys'],/OpenAI · encrypted copy in Drive\nGemini · this tab only/)
  assert.match(direct['OpenAI background processing'],/^On/)
  assert.match(direct['Response repair'],/^Local only/)
  assert.match(describe({repair:true})['Response repair'],/Local \+ AI.*same provider.*including any photos/)
  assert.equal(describe({manual:true,repair:true})['Response repair'],undefined)
  assert.match(describe({background:false})['OpenAI background processing'],/^Off/)
  const vip=describe({providers:{...providers,openai:{ready:true,vip:true}}})
  assert.equal(vip.Estimates,'OpenDoers → OpenAI (VIP)')
  assert.equal(vip['Auto Yummary'],vip.Estimates)
  assert.equal(vip.Chat,direct.Chat)
  assert.match(vip['Shared with AI'],/OpenDoers also processes VIP/)
  assert.equal(vip['OpenAI background processing'],undefined)
  assert.equal(describe({manual:true})['AI requests'],'Off · Manual only')
  assert.equal(describe({providers:{openai:{},gemini:{}}})['AI requests'],'No AI connected')
  assert.equal(describe({chat:''}).Chat,'Not connected')
  assert.equal(describe({schedule:{autoAI:false}})['Auto Yummary'],'Off')
  assert.match(describe({schedule:{autoAI:true}})['Auto Yummary'],/Ask/)
  assert.match(describe({schedule:{autoAI:true,dailyFoods:true}})['Auto Yummary'],/Ask/)
  assert.match(describe({synced:false}).Journal,/pending/)
  assert.equal(describe({drive:false})['Drive services'],undefined)
})

test('automatic AI approval requires explicit weekly sharing alongside earlier consent',()=>{
  assert.equal(autoApproved(base.schedule),true)
  for(const flag of ['dailyFoods','foodProfile','weeklyFoods']){
    for(const value of [undefined,false,'true']){
      const schedule={...base.schedule,[flag]:value}
      assert.equal(autoApproved(schedule),false)
      assert.match(describe({schedule})['Auto Yummary'],/Ask/)
    }
  }
  assert.equal(autoApproved({...base.schedule,autoAI:false}),false)
  assert.match(autoDisclosure,/Weekly reports.*meal names.*one request/)
  assert.match(autoDisclosure,/API credits or VIP quota/)
  assert.match(autoDisclosure,/response repair.*up to two extra paid requests/)
  assert.match(describe()['Shared with AI'],/weekly AI summaries include meal names/)
})

test('privacy summaries expose settings only, including legacy browser-only and unavailable storage',()=>{
  const marker='private-test-data'
  const old={limit:5,chats:[{title:marker}]}
  assert.equal(browserOnly(old),true)
  assert.equal(browserOnly({...old,deviceOnly:false}),false)
  assert.equal(browserOnly({limit:5,chats:[]}),false)
  assert.doesNotMatch(chatLocation({local:browserOnly(old),...old},true),/Drive|private-test-data/)
  assert.match(chatLocation({local:false,limit:'all'},true),/Drive/)
  assert.match(chatLocation({limit:0},true),/off/)
  assert.match(chatLocation(null,true),/Could not check/)
  assert.match(cacheLocation(null),/Could not check/)
  assert.match(cacheLocation({meal:false,chat:false}),/off/)
  assert.match(cacheLocation({meal:true,chat:false}),/24 hours.*Chat off/)
  assert.match(cacheLocation({meal:false,chat:true}),/Meals off.*30 days/)
  const rows=describe({email:marker,providers:{...providers,openai:{ready:true,key:marker}},schedule:{goal:marker}})
  assert.ok(!JSON.stringify(rows).includes(marker))
})

test('both app routes keep privacy controls offline and restrict network access',()=>{
  const files=bundle()
  for(const name of ['index.html','vip/index.html']){
    assert.match(files[name],/Where your data goes/)
    assert.match(files[name],/aria-describedby="autoSummary autoDisclosure"/)
    assert.match(files[name],/id="autoDisclosure"/)
    assert.match(files[name],/connect-src 'self' https:\/\/www.googleapis.com https:\/\/api.openai.com https:\/\/generativelanguage.googleapis.com;/)
  }
  for(const name of ['ai-privacy.mjs','privacy-summary.mjs','privacy-controls.mjs','privacy-activity.mjs']){
    assert.ok(files['sw.js'].includes(name))
    assert.doesNotMatch(files[name],/\b(fetch|sendBeacon|XMLHttpRequest|WebSocket)\b/)
  }
})

test('privacy center distinguishes last verified recovery, device access and effective Drive routes',()=>{
  assert.match(describe()['Password recovery'],/Unknown/)
  assert.match(describe({recovery:true})['Password recovery'],/^On at last check/)
  assert.match(describe({recovery:false})['Password recovery'],/^Off at last check/)
  assert.match(describe({drive:false,recovery:true})['Password recovery'],/encrypted journal/)
  assert.match(describe({trusted:true})['Device access'],/Trusted/)
  assert.match(describe({trusted:true,protectedKey:true})['Device access'],/Device Unlock/)
  assert.match(describe({drive:false,linked:true})['Drive services'],/journal sync off/)
  assert.match(describe({linked:true,renewal:true})['Drive services'],/keeps an encrypted connection until you log out/)
  assert.match(describe({linked:false,synced:false}).Journal,/reconnect/)
  assert.match(describe({state:'offline',synced:false}).Journal,/offline/)
  assert.equal(describe()['Manual Yummary'],'Direct to OpenAI')
  assert.doesNotMatch(chatLocation({limit:'secret'},true),/secret/)
})

test('API key status lists active and saved copies separately',()=>{
  const rows=describe({providers:{
    openai:{ready:true,key:true,device:true,synced:true,source:'device'},
    gemini:{ready:false,device:true,devicePaused:true}
  }})
  assert.equal(rows['API keys'],[
    'OpenAI · using encrypted key in this browser',
    'OpenAI · encrypted copy in Drive',
    'Gemini · encrypted key in this browser, paused'
  ].join('\n'))
})
