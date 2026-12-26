import test from 'node:test'
import assert from 'node:assert/strict'
import {fields,readAmount,readTargetInput,targetInputError} from '../src/web/ui.mjs'
import {targetReview} from '../src/web/target-review.mjs'
import {nutrients} from '../src/web/nutrients.mjs'

const input=(key,value)=>({name:'n.'+key,value})
const dashes=['-','‐','‑','‒','–','—','―','−','~','～',' to ']

test('amounts are read exactly or refused, never reinterpreted',()=>{
  for(const [text,value] of [['',null],['  ',null],['0',0],['12',12],[' 2.5 ',2.5],['.5',.5],['5.',5],['1e-7',1e-7],
    ['2,5',2.5],['0,125',.125],['1234,5',1234.5]])assert.equal(readAmount(text),value,text)
  for(const text of ['1,800','1,234,567','-5','+5','5g','five','1.2.3','5 10','1e999',...dashes.map(d=>'5'+d+'10')])
    assert.equal(readAmount(text),undefined,text)
})

test('every dash makes a range, and a limit explains that it takes one amount',()=>{
  for(const dash of dashes){
    assert.deepEqual(readTargetInput(input('solubleFiber','5'+dash+'10')),[5,10],dash)
    assert.deepEqual(readTargetInput(input('fiber','5'+dash+'10')),[5,10],dash)
    for(const key of ['sodium','cholesterol','transFat']){
      const limit=input(key,'1500'+dash+'2000')
      assert.equal(readTargetInput(limit),undefined,key+dash)
      assert.match(targetInputError(limit),/has only an upper end\. Enter that amount, such as 2000\.$/)
    }
  }
  assert.equal(readTargetInput(input('solubleFiber','5')),undefined)
  for(const value of ['10-5','0-5','5-5','5-','-5','5-10-15'])for(const key of ['solubleFiber','fiber'])
    assert.equal(readTargetInput(input(key,value)),undefined,key+value)
  assert.match(targetInputError(input('fiber','10-5')),/lower amount first/)
  assert.match(targetInputError(input('fiber','five')),/one amount above 0.*or a range such as 90–120\.$/)
  assert.equal(readTargetInput(input('fiber','0')),undefined)
  assert.equal(readTargetInput(input('transFat','0')),0)
  assert.equal(readTargetInput(input('fiber','')),null)
  for(const [key,value] of [['kcal','1,800'],['kcal','1,234,567'],['fiber','1,000-2,000'],['solubleFiber','1,000–2,000']])
    assert.match(targetInputError(input(key,value)),/^Leave out the comma, such as/,value)
  assert.match(targetInputError(input('solubleFiber','1,000–2,000')),/1000–2000/)
  for(const value of ['1,800g',',','five'])assert.match(targetInputError(input('kcal',value)),/^Enter one amount/,value)
})

test('no nutrient field uses a browser number input, which would drop dashes',()=>{
  const targets=Object.entries(nutrients).map(([key,n])=>({key,value:n.kind==='range'?[5,10]:1,reason:''}))
  for(const html of [fields({}),fields({},true),targetReview(targets,{})]){
    assert.equal(html.match(/name="n\./g).length,Object.keys(nutrients).length)
    assert.doesNotMatch(html,/type="number"/)
  }
})
