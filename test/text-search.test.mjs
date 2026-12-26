import test from 'node:test'
import assert from 'node:assert/strict'
import {textSearch} from '../src/text-search.mjs'

const options={locale:'en-US',now:'2026-12-24'}
const has=(query,text,stamp='2026-12-23T18:45',changes)=>textSearch(query,{...options,...changes})(text,stamp)

test('every word must appear, in any order',()=>{
  for(const q of ['tofu rice','rice tofu','  TOFU,  bowl ','tof','"rice bowl"','rice & tofu'])assert(has(q,'Rice bowl with tofu'),q)
  assert(!has('tofu beans','Rice bowl with tofu'))
  assert(has('protein today','How much protein have I had today?','2026-01-02'))
  assert(has('豆腐 米饭','米饭和豆腐'))
  assert.equal(textSearch('  '),null)
  assert(!has('&','Rice'))
  assert(has('&','Rice & tofu'))
})

test('a date can stand anywhere in the search and is checked with the other words',()=>{
  for(const q of ['tofu december 23','dec 23 tofu','tofu 12/23','rice Dec 23, 2026 tofu','2026-12-23 tofu','tofu on dec 23','tofu yesterday','Yesterday'])
    assert(has(q,'Rice bowl with tofu'),q)
  for(const q of ['tofu december 22','soup december 23','tofu today','tofu dec 23 2025'])assert(!has(q,'Rice bowl with tofu'),q)
  assert(has('soup today','Soup','2026-12-24'))
  assert(has('dec 23','Leftovers from Dec 23','2026-12-20'))
  assert(has('hier','Soupe',undefined,{locale:'fr-FR'}))
  assert(has('昨天','汤',undefined,{locale:'zh-CN'}))
})

test('numbers match whole numbers, and parts of a date or time still work',()=>{
  assert(has('2 eggs','2 eggs'))
  assert(!has('2 eggs','12 eggs'))
  assert(!has('23 eggs','Eggs'))
  assert(has('150','Rice 150g'))
  for(const q of ['2026','2026-12','18:45','soup 18:45'])assert(has(q,'Soup'),q)
  assert(!has('2025','Soup'))
})

test('a weekday finds its days, alone or with food and a date',()=>{
  const days=(q,locale='en-US')=>{
    const match=textSearch(q,{locale,now:'2026-12-25'})
    return ['2026-12-22T08:00','2026-12-23T18:45','2026-12-24T12:00'].filter(stamp=>match('Rice bowl with tofu',stamp)).map(stamp=>stamp.slice(8,10))
  }
  for(const q of ['Wednesday','Wed','weds','on Wednesdays','tofu wed','Wed, Dec 23','2026-12-23 Wed'])assert.deepEqual(days(q),['23'],q)
  for(const q of ['Tuesday','Tue','tues'])assert.deepEqual(days(q),['22'],q)
  assert.deepEqual(days('Thurs'),['24'])
  assert.deepEqual(days('mercredi','fr-FR'),['23'])
  assert.deepEqual(days('星期三','zh-CN'),['23'])
  for(const [q,locale] of [['soup wed'],['tuesday dec 23'],['水','ja-JP'],['mi','de-DE'],['sun']])assert.deepEqual(days(q,locale),[],q)
  assert(textSearch('sunday roast',{locale:'en-US'})('Sunday roast','2026-12-23T18:45'))
  assert.equal(textSearch('wed',{locale:'en-US'})('Oats',''),false)
})
