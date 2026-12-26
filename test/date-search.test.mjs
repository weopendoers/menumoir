import test from 'node:test'
import assert from 'node:assert/strict'
import {dateSearch} from '../src/date-search.mjs'
import {searchMeals} from '../src/meal-search.mjs'

const days=['2025-12-23','2026-01-02','2026-02-01','2026-03-04','2026-04-03','2026-05-04','2026-12-22','2026-12-23']
const found=(q,locale='en-US')=>{
  const match=dateSearch(q,locale)
  return match&&days.filter(match)
}

test('common forms find the same day, with or without a year',()=>{
  for(const q of ['Dec 23','December 23','dec. 23rd','23 Dec','23 December','12/23','23rd of december','12月23日'])
    assert.deepEqual(found(q),['2025-12-23','2026-12-23'],q)
  for(const q of ['December 23, 2026','23 Dec 2026','12/23/2026','12/23/26','2026/12/23','2026年12月23日'])
    assert.deepEqual(found(q),['2026-12-23'],q)
  assert.deepEqual(found('December 2026'),['2026-12-22','2026-12-23'])
  assert.deepEqual(found('Sept 4'),[])
})

test('ambiguous numbers follow the visitor and never match both readings',()=>{
  assert.deepEqual(found('3/4','en-US'),['2026-03-04'])
  assert.deepEqual(found('3/4','en-GB'),['2026-04-03'])
  assert.deepEqual(found('1/2','en-US'),['2026-01-02'])
  assert.deepEqual(found('1/2','fr-FR'),['2026-02-01'])
  assert.deepEqual(found('23/12','en-US'),['2025-12-23','2026-12-23'])
  assert.deepEqual(found('12/23','en-GB'),['2025-12-23','2026-12-23'])
  assert.deepEqual(found('4.3.','de-DE'),['2026-03-04'])
  assert.equal(found('4.3','en-US'),null)
})

test('month names in the visitor’s language work beside English',()=>{
  assert.deepEqual(found('23 décembre','fr-FR'),['2025-12-23','2026-12-23'])
  assert.deepEqual(found('23 de diciembre de 2026','es-ES'),['2026-12-23'])
  assert.deepEqual(found('23 декабря','ru-RU'),['2025-12-23','2026-12-23'])
  assert.deepEqual(found('Dec 23','ja-JP'),['2025-12-23','2026-12-23'])
})

test('food, impossible dates and short words are not dates',()=>{
  for(const q of ['oats','may','mar','2 eggs','Feb 30','13/32','23','2026','1/2 cup','june plum 3','ma 4','Dec 23 24','7up'])
    assert.equal(found(q),null,q)
  assert(dateSearch('Feb 29','en-US')('2024-02-29'))
  assert.equal(dateSearch('Feb 29 2026','en-US'),null)
})

test('Food log search returns whole days and still searches meal text',()=>{
  const entry=(id,day,name,notes='')=>({id,local:day+'T12:00:00',zone:'UTC',name,notes,nutrients:{}})
  const entries=[entry('a','2026-12-23','Soup'),entry('b','2026-12-23','Toast'),entry('c','2026-12-22','Oats','Dec 23 leftovers')]
  const ids=q=>searchMeals(entries,new URLSearchParams({q})).entries.map(e=>e.id)
  assert.deepEqual(ids('December 23'),['a','b'])
  assert.deepEqual(ids('dec 23'),['a','b','c'])
  assert.deepEqual(ids('2026-12-23'),['a','b'])
  assert.deepEqual(ids('soup'),['a'])
  assert.deepEqual(ids('leftovers oats'),['c'])
  assert.deepEqual(ids('toast december 23'),['b'])
  assert.deepEqual(ids('December 24'),[])
})
