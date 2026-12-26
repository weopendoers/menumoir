import {usableSetting} from '../journal-settings.mjs'
import {joinTargets} from '../target-ranges.mjs'
import {featureNames,modelLabel} from './ai-features.mjs'
import {editTime,versionConflict} from './meal-conflict.mjs'
import {nutrients} from './nutrients.mjs'

const title=text=>text[0].toUpperCase()+text.slice(1)
const text=value=>value.trim()||'Empty'
const quantity=value=>value.toLocaleString('en-US',{maximumFractionDigits:6})
function target(key,value){
  const {unit,kind,limit}=nutrients[key]
  if(Array.isArray(value))return value.map(quantity).join('–')+' '+unit
  return (limit?'Limit ':kind==='minimize'?'Aim near ':'')+quantity(value)+' '+unit
}
const kinds={
  goals:{title:'Daily targets conflict',missing:'No target',
    note:'Choose one version to keep. Until then, the food label references apply. Targets saved only in the other version are dropped.',
    fields:data=>Object.keys(nutrients).filter(key=>data[key]!=null).map(key=>[nutrients[key].name,target(key,data[key])])},
  goal:{title:'Goal conflict',note:'Choose one version to keep. Your goal stays blank until you choose.',
    fields:data=>[['Goal',text(data)]]},
  // Automatic AI can cost money, so the card always says if it is on.
  schedule:{title:'Yummary schedule conflict',always:['Automatic AI'],
    note:'Choose one version to keep. Automatic AI summaries wait until you choose.',
    fields:data=>[['Automatic AI',data.autoAI||data.selectiveAI?'On':'Off'],['Start time',data.time],['Time zone',data.zone],
      ['Summaries',data.periods?.map(title).join(', ')],['Model',data.model&&modelLabel({effort:'medium',...data})]]},
  photo:{title:'AI settings conflict',note:'Choose one version to keep. AI features wait until you choose.',
    fields:data=>[['Default model',modelLabel({effort:'medium',...data})],
      ...Object.entries(data.features||{}).map(([key,choice])=>[(Object.hasOwn(featureNames,key)?featureNames[key]:key)+' model',modelLabel(choice)]),
      ['Meal guidance',data.guidanceMode&&title(String(data.guidanceMode))]],missing:'Default'},
  draft:{title:'Text draft conflict',note:'Choose one draft to keep. The other draft is dropped.',
    fields:({text:body,time})=>[['Draft',text(body)],
      ['Meal time',typeof time==='object'?[time.local.replace('T',' '),time.zone].join(' · '):time]]},
  report:{title:'Yummary conflict',note:'Choose one version to keep. This Yummary stays hidden until you choose.',
    fields:data=>[['Period',data.kind&&title(data.kind)+' · '+[...new Set([data.from,data.to])].join(' – ')],
      ['Created',editTime(data.generatedAt)],['Source',data.analysis?'AI':'Local'],['Summary',data.analysis?.overview]]}
}

export function settingConflict(list,ranges=new Map(),savedHere){
  const {title:heading,note,missing='Not set',always,fields}=kinds[list.find(({value})=>value).value.kind]
  const versions=list.map(({value,rev})=>value&&new Map(usableSetting(value)?
    fields(value.kind==='goals'?joinTargets(value.data,ranges.get(rev)):value.data).filter(([,shown])=>shown):[['Contents','This version of Menumoir can’t read these details.']]))
  // Only Yummary conflicts can appear more than once.
  const period=versions.find(Boolean).get('Period')
  return versionConflict(list,versions,{title:heading,note,savedHere,always,about:heading.replace(' conflict','')+(period?', '+period:''),same:'The details shown here match.',missing:()=>missing})
}
