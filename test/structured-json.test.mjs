import test from 'node:test'
import assert from 'node:assert/strict'
import {parseStructured} from '../src/structured-json.mjs'

test('unwraps one JSON object while preserving nested objects and quoted punctuation',()=>{
  const reply={name:'Test oats',notes:'"kcal": 123 { ] } \\ "name"',questions:[{question:'A'},{question:'B'}]}
  const json=JSON.stringify(reply)
  for(const text of [json,'\uFEFF \t'+json+'\n','```JSON\r\n'+json+'\r\n```',
    'Here is the estimate:\n```\n'+json+'\n```\nPlease review.', '估算结果：'+json+'请核对。'])
    assert.deepEqual(parseStructured(text),reply)
})

test('only simple decimal strings in recognized meal amounts become numbers',()=>{
  const reply={amounts:{kcal:'120',fat:'0',fiber:'0.010000',protein:null,carbs:21,other:'40'},note:'20',
    targets:{fat:'2'},nested:{amounts:{kcal:'3'}}}
  assert.deepEqual(parseStructured(JSON.stringify(reply)),{
    ...reply,amounts:{...reply.amounts,kcal:120,fat:0,fiber:0.01}})
  for(const kcal of ['',' ',' 1','01','1.','1.1234567','0.0000001','1e3','+1','-1','120 kcal','1,000','10000001','0xFF','３']){
    const out=parseStructured(JSON.stringify({amounts:{kcal}}))
    assert.deepEqual(out.amounts,{kcal})
  }
})

test('ambiguous objects and repeated keys cannot silently select one value',()=>{
  for(const text of ['{} {}','{} or {"b":2}','{"name":"A","name":"B"}',
    '{"amounts":{"kcal":0,"k\\u0063al":50}}','{"rows":[{"a":1,"a":1}]}',
    '{"__proto__":null,"__proto__":1}','{"":1,"":2}','[{"a":2}]','{"kcal":2} Correction: 200'])
    assert.throws(()=>parseStructured(text),{ambiguous:true})
})

test('rejects broken, truncated and non-object replies without exposing their contents',()=>{
  for(const text of [null,{},1,'','private detail','null','[]','{"private detail":{"b":1}',
    '{"private detail":}','{"private detail":1,}','```json\n{}','{}\n```','null {}','"{}"',
    'a'.repeat(201)+'{}','{"private detail": "bad\\q"}'])
    assert.throws(()=>parseStructured(text),{message:'Invalid structured reply.'})
})
