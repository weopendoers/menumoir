import test from 'node:test'
import assert from 'node:assert/strict'
import {zoneId,zoneInput,zoneLabel} from '../src/web/zone-field.mjs'
import {clock} from '../src/web/time.mjs'

const offset=(id,day)=>clock(id,new Date(day)).offset
// Older engines list former IANA names, so compare the clocks as well as the text.
const same=(a,b)=>['2026-01-15T12:00Z','2026-07-15T12:00Z'].every(day=>offset(a,day)===offset(b,day))

test('cities, common names and abbreviations find an IANA zone',()=>{
  for(const [text,id] of [
    ['Los Angeles','America/Los_Angeles'],['Pacific time','America/Los_Angeles'],['pacific','America/Los_Angeles'],
    ['California','America/Los_Angeles'],['PST','America/Los_Angeles'],['PT','America/Los_Angeles'],['Pacific Daylight Time','America/Los_Angeles'],
    ['Eastern Time','America/New_York'],['Central Time','America/Chicago'],['London','Europe/London'],['UK','UK'],
    ['São Paulo','America/Sao_Paulo'],['Tokyo','Asia/Tokyo'],['Beijing','Asia/Shanghai'],['los ang','America/Los_Angeles'],
    ['utc','UTC'],['America/Los_Angeles','America/Los_Angeles'],['US/Pacific','US/Pacific']
  ])assert.equal(zoneId(text),id,text)
  for(const [text,id] of [['Kolkata','Asia/Kolkata'],['India','Asia/Kolkata'],['Japan','Asia/Tokyo'],['Mumbai','Asia/Kolkata']])
    assert(same(zoneId(text),id),text)
})

test('unclear text stays unchanged and is refused with an example',()=>{
  for(const text of ['','Atlantis','san','GMT+25'])assert.equal(zoneId(text),text)
  assert.throws(()=>clock(zoneId('Atlantis')),/such as Los Angeles or Pacific Time/)
})

test('every listed label returns its zone, and an unchanged field keeps its stored name',()=>{
  const labels=new Set()
  for(const id of ['UTC',...Intl.supportedValuesOf('timeZone')]){
    const label=zoneLabel(id)
    assert(!labels.has(label),label)
    labels.add(label)
    assert.equal(zoneId(label),id)
  }
  assert.equal(zoneLabel('America/Los_Angeles'),'Los Angeles · Pacific Time')
  assert.equal(zoneLabel('America/Indiana/Knox'),'Knox, Indiana · Central Time')
  for(const id of ['Asia/Kolkata','Asia/Calcutta','US/Pacific','Etc/GMT+8'])assert.equal(zoneId(zoneLabel(id),id),id)
  assert.match(zoneInput('America/New_York','name="zone"','zones'),/value="New York · Eastern Time"/)
})
