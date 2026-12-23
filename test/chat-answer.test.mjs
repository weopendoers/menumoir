import test from 'node:test'
import assert from 'node:assert/strict'
import {answerHTML,copyCode} from '../src/chat-answer.mjs'
import {recentMessages} from '../src/chat-context.mjs'
import {chatPayload} from '../src/chat-stream.mjs'
import {defaultModel,geminiNames} from '../src/api.mjs'
import {bundle} from '../build.mjs'

test('prose keeps line breaks, nested lists, CJK punctuation and inline formatting',()=>{
  const html=answerHTML('# 燕麦\n\n**热量** 185 kcal\n  *约* 6 g\n\n3. Oats\n   - ~~Sugar~~\n   - Berries\n4. Tea\n\n> Note\n\n---')
  assert.match(html,/<h2>燕麦<\/h2><p><strong>热量<\/strong> 185 kcal<br>  <em>约<\/em> 6 g<\/p>/)
  assert.match(html,/<ol start="3"><li>Oats<ul><li><del>Sugar<\/del><\/li><li>Berries<\/li><\/ul><\/li><li>Tea/)
  assert.match(html,/<blockquote><p>Note<\/p><\/blockquote><hr>/)
  assert.equal(answerHTML('5 < 10 & 6 > 3\n早餐'),'<p>5 &#60; 10 &#38; 6 &#62; 3<br>早餐</p>')
})

test('tables scroll independently and never discard extra cells',()=>{
  const header='| Meal | Protein |\n| --- | ---: |\n'
  const html=answerHTML(header+'| Rice \\| oats | **6 g** |')
  assert.match(html,/class="chat-table" tabindex="0".*<thead>/)
  assert.match(html,/<td>Rice \| oats<\/td><td class="align-right"><strong>6 g<\/strong>/)
  const broken=header+'| Oats | 6 g | 185 kcal |'
  assert.equal(answerHTML(broken),'<div class="chat-plain">'+broken+'</div>')
})

test('only absolute web links become anchors and model markup remains inert',()=>{
  const good=answerHTML('[label](https://example.org/?a=1&b=2) http://example.net')
  assert.equal(good.match(/<a /g).length,2)
  assert.match(good,/target="_blank" rel="noopener noreferrer" href="https:\/\/example.org\/\?a=1&#38;b=2"/)
  for(const url of ['javascript:alert(1)','data:text/html,hi','file:///abc','//host','/local','https://user:pw@example.org','javascript&#58;alert(1)']){
    assert.equal(answerHTML('[blocked]('+url+')'),'<p>blocked</p>')
  }
  for(const source of ['<script>alert(1)</script>','<img src=x onerror=alert(1)>','<svg onload=alert(1)>',
    '![image](https://example.org/photo)','**<iframe src=x>**','~~~"><img\n</code><script>x</script>\n~~~']){
    assert.doesNotMatch(answerHTML(source),/<(?:script|svg|img|iframe|a)\b/i)
  }
})

test('partial Markdown, incomplete fences and very large responses stay readable',()=>{
  const reply='**Energy**\n\n~~~js\nconst x = "<b>"\n~~~'
  for(let i=1;i<=reply.length;i++){
    const html=answerHTML(reply.slice(0,i))
    assert(html.length)
    assert.doesNotMatch(html,/<b>/)
  }
  assert.match(answerHTML(reply.slice(0,-4)),/<code>const x = &#34;&#60;b&#62;&#34;<\/code>/)
  assert.match(answerHTML('**incomplete'),/\*\*incomplete/)
  assert.match(answerHTML('<unsafe>'+'a'.repeat(50000)),/^<div class="chat-plain">&#60;unsafe&#62;/)
  assert.match(answerHTML('|'.repeat(100)+'\nx'.repeat(200)),/^<div class="chat-plain">/)
  assert.match(answerHTML('['.repeat(40)+']'.repeat(40)),/^<div class="chat-plain">/)
})

test('JSON code is readable and lossless, with raw fallback for malformed JSON',()=>{
  const json='{"id":9007199254740993,"id":1.00,"note":"a, { b }","food":["茶"]}'
  for(const text of [json,'~~~json\n'+json+'\n~~~']){
    const html=answerHTML(text)
    assert.match(html,/<span>JSON<\/span>.*>Copy<\/button>/)
    assert.match(html,/<pre tabindex="0"><code>{\n  &#34;id&#34;: 9007199254740993,\n  &#34;id&#34;: 1.00,/)
    assert.match(html,/a, { b }/)
    assert.match(html,/\[\n    &#34;茶&#34;\n  \]/)
  }
  assert.match(answerHTML('{"label":"**raw**'),/<code>{&#34;label&#34;:&#34;\*\*raw\*\*<\/code>/)
  assert.match(answerHTML('~~~json\n{"x":'),/<code>{&#34;x&#34;:<\/code>/)
})

test('copy uses only the code text and selects it for manual copy on denial',async t=>{
  const code={textContent:'<food>\n  6 g'},button={isConnected:true,closest:()=>({querySelector:()=>code})}
  t.mock.timers.enable({apis:['setTimeout']})
  let copied,selected
  const oldWindow=globalThis.window
  t.after(()=>{delete navigator.clipboard;if(oldWindow)globalThis.window=oldWindow;else delete globalThis.window})
  navigator.clipboard={writeText:value=>{copied=value}}
  await copyCode(button)
  assert.equal(copied,code.textContent)
  assert.equal(button.textContent,'Copied')
  t.mock.timers.tick(2000)
  assert.equal(button.textContent,'Copy')
  navigator.clipboard.writeText=()=>{throw Error('Denied')}
  globalThis.window={getSelection:()=>({selectAllChildren:value=>{selected=value}})}
  await copyCode(button)
  assert.equal(selected,code)
  assert.equal(button.textContent,'Copy manually')
})

test('new prompts allow Markdown, prior messages stay raw and offline builds include the lexer and license',()=>{
  const answer='**Oats**\n\n~~tea~~'
  const history=recentMessages([{text:'Breakfast?',answer}],1)
  const input={text:'More?',model:defaultModel,effort:'low',context:'',images:[],history}
  const openai=chatPayload(input)
  const gemini=chatPayload({...input,model:Object.keys(geminiNames)[0]},true)
  assert.equal(openai.input[1].content,answer)
  assert.equal(gemini.contents[1].parts[0].text,answer)
  assert.match(openai.instructions,/Markdown/)
  assert.equal(openai.instructions,gemini.systemInstruction.parts[0].text)
  const files=bundle('')
  assert.match(files['sw.js'],/marked\.mjs/)
  assert.match(files['notices.txt'],/MarkedJS/)
})
