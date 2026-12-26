// Journals for test/local-first-preview.mjs that need a second device or a
// newer version. Each has the copy in this browser and the copy in Drive.
import {change} from '../src/core.mjs'
import {idOf} from '../src/journal.mjs'

const hour=3600000
const edit=(events,id,value,ago)=>({...change(events,id,value),edited:new Date(Date.now()-ago*hour).toISOString()})
const setting=(kind,data)=>({type:'setting',kind,data})

export function situations(base,zone){
  const {id,value}=base
  const saved=events=>[base,...events]
  const estimate={...value,source:'photo'}
  const goals=edit([],idOf('goals'),setting('goals',{kcal:2000,protein:60,fiber:28}),48)
  const plan=(time,periods)=>setting('schedule',{autoAI:false,time,zone,periods})
  const schedule=edit([],idOf('schedule'),plan('08:00',['daily','weekly']),48)
  return {
    meal:{
      label:'Same meal edited on two devices',
      photo:id,
      local:saved([edit([base],id,{...estimate,name:'Fixture oats with berries',amounts:{kcal:240,protein:7,fiber:6}},2)]),
      drive:saved([edit([base],id,{...estimate,name:'Fixture oats, half eaten',amounts:{kcal:95,protein:3}},1)])
    },
    settings:{
      label:'Daily targets and schedule edited on two devices',
      local:saved([goals,schedule,
        edit([goals],goals.id,setting('goals',{kcal:1800,protein:75,fiber:28}),2),
        edit([schedule],schedule.id,plan('07:00',['daily','weekly']),2)]),
      drive:saved([goals,schedule,
        edit([goals],goals.id,setting('goals',{kcal:2200,protein:60,fiber:35}),1),
        edit([schedule],schedule.id,plan('21:30',['weekly','monthly']),1)])
    },
    newer:(events=>({
      label:'Journal last saved by a newer version',
      local:events,drive:events
    }))(saved([{rev:crypto.randomUUID(),id:crypto.randomUUID(),parents:[],
      edited:new Date(Date.now()-hour).toISOString(),value:{type:'water',version:2,milliliters:250}}]))
  }
}
