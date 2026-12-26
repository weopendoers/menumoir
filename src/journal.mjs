import {overviewState,overviewChanges,trendState,trendChanges} from './overview.mjs'
import {validGuidanceMode} from './meal-guidance.mjs'
import {favoriteMeals,starMeal,unstarMeals} from './meal-favorites.mjs'
import {frequentMeals,mealKey,newestMealFirst,reusePage,searchMeals} from './meal-search.mjs'
import {mealReferences,maxReferences} from './meal-references.mjs'
import {usableSetting} from './journal-settings.mjs'
import {joinTargets,targetChanges,targetRanges} from './target-ranges.mjs'
import {removalIndex,reportEvents,sourceIndex} from './report-archive.mjs'
import {foodIndex,guideData,foodRevision,validWeek} from './food-cards.mjs'
import {autoApproved} from './privacy-summary.mjs'
import {foodProfile} from './web/food-profile.mjs'
import {childSummaries} from './web/report-context.mjs'
import {initialStart,candidates,periodId} from './automatic.mjs'
import {isStale,targetPairs} from './yummary-transfer.mjs'
import {defaultModel,defaultEffort,modelNames,geminiNames,providerFor,efforts} from './api.mjs'
import {choices,change,heads} from './core.mjs'
import {trendRange} from './web/trend-window.mjs'
import {charts,periodDetail} from './web/charts.mjs'
import {addDays,today,zone} from './web/ui.mjs'
import {clock,resolveTime} from './web/time.mjs'
import {buildHealthReports,analyzeHealthReport,reportKinds,reportPeriod,reportCanRefresh} from './web/reports.mjs'

const date=e=>e.local.slice(0,10)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
// Reports once kept averages at two decimals. A finer trace amount is not a change.
const coarse=value=>JSON.parse(JSON.stringify(value),(key,v)=>typeof v==='number'?Number(v.toFixed(2)):v)
const unique=list=>[...new Set(list)]
const settings=['goal','goals','schedule','photo','draft']
export const idOf=key=>'00000000-0000-4000-8000-'+String(settings.indexOf(key)+1).padStart(12,'0')
function check(valid){
  if(!valid)throw Object.assign(Error('Journal changed. Check the latest version before saving.'),{status:409})
}
const jpeg=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(reader.result)
  reader.onerror=()=>reject(Error('Unable to read the photo.'))
  reader.readAsDataURL(file)
})
export function view(events){
  const current=new Map(),conflicts=new Set()
  for(const item of choices(events)){
    if(current.has(item.id))conflicts.add(item.id)
    current.set(item.id,item)
  }
  const entries=[],reports=[],values={},unusable=new Set()
  const ranges=targetRanges(events)
  const goalHistory=new Map(events.filter(e=>e.value?.kind==='goal'&&usableSetting(e.value)).map(e=>[e.rev,e.value.data]))
  for(const {id,rev,value} of current.values()){
    if(!value||conflicts.has(id))continue
    if(value.type==='setting'){
      if(!usableSetting(value)){unusable.add(value.kind);continue}
      if(value.kind==='report'){
        const {goalRevision,targetRanges:saved,...report}=value.data
        if(saved)report.targetSnapshot=joinTargets(report.targetSnapshot,saved)
        if(goalRevision)report.goal=goalHistory.get(goalRevision)??''
        reports.push(report)
      }
      else values[value.kind]=value.kind==='goals'?joinTargets(value.data,ranges.get(rev)):value.data
    }else{
      const {amounts,...meal}=value
      if(!meal.offset){
        try{meal.offset=resolveTime(meal).offset}catch{meal.offset=' unknown'}
      }
      entries.push({...meal,id,version:rev,local:meal.local.length===16?meal.local+':00':meal.local,nutrients:amounts})
    }
  }
  // Catch-up summaries can be newer than the source analysis. Keep those
  // versions accessible without hiding the original AI report for that day.
  reports.sort((a,b)=>Number(!!b.analysis)-Number(!!a.analysis)||b.generatedAt.localeCompare(a.generatedAt))
  return {entries:entries.sort(newestMealFirst),reports,values,current,conflicts,unusable}
}
// Includes meals waiting for a conflict choice, even if one version deletes them.
export const savedMeals=events=>new Set(choices(events).filter(e=>e.value?.amounts).map(e=>e.id))
// The days of each meal that has several versions and no choice yet.
function waitingMeals(events,conflicts){
  const days=new Map()
  if(conflicts.size)for(const {id,value} of choices(events))
    if(conflicts.has(id)&&value?.amounts)days.set(id,[...days.get(id)||[],value.local.slice(0,10)])
  return [...days.values()]
}
export function journal({history,save,adopt,sync,status,analyze,model,scheduleRoutes,scheduleSaved,record,connectedModels=()=>({...modelNames,...geminiNames}),reserve=async()=>true,checkBudget=()=>{},deferReports=()=>false}){
  let previous,cache,index,removals,checked,archiveWarning=''
  let pickerFavorites,pickerFrequent,frequentEnd
  let profileCache
  function read(){
    const events=history()
    if(events!==previous){
      pickerFavorites=pickerFrequent=null
      profileCache=null;cache=view(events);previous=events;index=sourceIndex(cache.entries);removals=removalIndex(events)
      checked=null;archiveWarning=''
    }
    return cache
  }
  const defaults={model:model()||defaultModel,effort:defaultEffort}
  const models=()=>Object.keys(connectedModels())
  // v1 readers still see the shared default. A missing feature follows it.
  function modelSettings(){
    const {model,effort=defaultEffort}=read().values.photo||defaults
    return {model,effort}
  }
  const features=['food','chat','targets']
  function override(key){
    const saved=read().values.photo?.features?.[key]
    return saved?{model:saved.model,effort:saved.effort}:null
  }
  function featureModel(feature){
    if(read().unusable.has('photo')||read().conflicts.has(idOf('photo')))return {model:'',effort:defaultEffort}
    return override(feature)||modelSettings()
  }
  function featureConfig(){
    const overrides=Object.fromEntries(features.map(key=>[key,override(key)]))
    return {defaults:modelSettings(),overrides,models:models(),efforts,schedule:scheduleNow(),routes:scheduleRoutes?.()}
  }
  async function setFeatures({previous,overrides}){
    const current=featureConfig()
    check(same(previous.defaults,current.defaults)&&same(previous.overrides,current.overrides))
    const photo={...(read().values.photo||defaults)}
    const next={...photo.features}
    for(const [key,value] of Object.entries(overrides)){
      if(!features.includes(key))throw Error('Unknown AI feature.')
      if(same(current.overrides[key],value))continue
      if(value===null)delete next[key]
      else{
        const {model,effort}=value
        validateModel(model,effort)
        next[key]={model,effort}
      }
    }
    if(same(next,photo.features||{}))return
    if(Object.keys(next).length)photo.features=next
    else delete photo.features
    await setting('photo',photo)
  }
  function mealMode(){
    const mode=read().values.photo?.guidanceMode
    return validGuidanceMode(mode)?mode:'balanced'
  }
  async function setMealMode({mode,previous}){
    check(mealMode()===previous)
    if(!validGuidanceMode(mode))throw Error('Choose a meal guidance mode.')
    if(mode!==previous)await setting('photo',{...(read().values.photo||defaults),guidanceMode:mode})
  }
  function scheduleNow(){
    const {selectiveAI,...saved}=read().values.schedule||{}
    return {time:'06:00',zone:zone(),...modelSettings(),...saved,...(selectiveAI?{autoAI:true}:{})}
  }
  const scheduleRevision=()=>read().current.get(idOf('schedule'))?.rev
  async function saveSchedule({time,zone,model,effort,previous,route,periods=previous.periods??reportKinds,autoAI,remember=false}){
    check(same(previous,scheduleNow()))
    if(autoAI===true&&scheduleRoutes)check(route&&same(route,scheduleRoutes()[model]))
    if(model!==previous.model||effort!==previous.effort)validateModel(model,effort)
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Enter a valid start time.')
    clock(zone)
    if(!Array.isArray(periods)||!periods.every(kind=>reportKinds.includes(kind))||new Set(periods).size!==periods.length)
      throw Error('Choose valid Yummary periods.')
    const enabled=autoAI??previous.autoAI
    if(enabled&&!periods.length)throw Error('Select at least one period or turn off automatic AI.')
    const approved=autoAI===true||enabled===true&&autoApproved(previous)
    // A browser-only consent change must not invalidate other devices.
    if(autoAI===true&&autoApproved(previous)&&scheduleSaved&&time===previous.time&&zone===previous.zone&&
        model===previous.model&&effort===previous.effort&&same(periods,previous.periods??reportKinds)){
      scheduleSaved(scheduleRevision(),route,remember)
      return
    }
    const start=initialStart({zone})
    const periodStarts={}
    if(previous.autoAI&&enabled)for(const kind of periods){
      const from=previous.periods&&!previous.periods.includes(kind)?start:previous.periodStarts?.[kind]
      if(from)periodStarts[kind]=from
    }
    // Older clients cannot honor selective consent. They must see automatic
    // reports as off, including during catch-up when a period is re-enabled.
    const selective=enabled&&(periods.length!==reportKinds.length||Object.keys(periodStarts).length>0)
    await setting('schedule',{time,zone,model,effort,periods,
      ...(selective?{autoAI:false,selectiveAI:true}:{autoAI:enabled}),
      autoFrom:previous.autoAI&&previous.autoFrom||start,quarterlyFrom:previous.autoAI&&previous.quarterlyFrom||start,
      ...(Object.keys(periodStarts).length?{periodStarts}:{}),
      dailyFoods:approved,foodProfile:approved,weeklyFoods:approved})
    scheduleSaved?.(scheduleRevision(),autoAI===true?route:null,remember)
  }
  async function autoChoice(enabled,previous,route,remember=false){
    await saveSchedule({...previous,previous,autoAI:enabled,route,remember})
  }
  function validateModel(model,effort){
    if(!models().includes(model)||!efforts.includes(effort))throw Error('Choose a connected model and thinking level.')
  }
  async function setModel({model,effort,previous}){
    check(same(modelSettings(),previous))
    if(!(Object.hasOwn(modelNames,model)||Object.hasOwn(geminiNames,model))||!efforts.includes(effort))throw Error('Choose a supported model and thinking level.')
    const {photo,schedule}=read().values
    const updates=[change(history(),idOf('photo'),{type:'setting',kind:'photo',data:{...photo,model,effort}})]
    check(!read().conflicts.has(idOf('photo')))
    // Pin a previously approved legacy schedule before changing its inherited provider.
    if(schedule?.autoAI&&(!schedule.model||!schedule.effort))updates.push(
      change(history(),idOf('schedule'),{type:'setting',kind:'schedule',data:scheduleNow()}))
    await save(updates)
  }
  function checkChosen(id){
    if(read().conflicts.has(id))
      throw Object.assign(Error('Two versions are waiting at the top of your journal. Choose which one to keep, then save again.'),{status:409})
  }
  const setting=async(kind,data)=>{
    const id=idOf(kind)
    checkChosen(id)
    await save([change(history(),id,data==null?null:{type:'setting',kind,data})])
  }
  const draftKey=idOf('draft')
  function readDraft(){
    const draft=read().values.draft
    if(!draft)return
    // Older clients stored the full pending entry as the draft's time.
    const entry=draft.entry||(draft.time?.version?{id:draft.time.id,version:draft.time.version}:undefined)
    return {...draft,entry,revision:read().current.get(draftKey)?.rev}
  }
  function checkDraft(expected){
    const current=readDraft()
    check(!read().conflicts.has(draftKey)&&current?.revision===expected?.revision&&current?.id===expected?.id)
    if(expected)check(current&&expected.revision)
  }
  function draftEntry(draft){
    checkDraft(draft)
    if(!draft.entry)return null
    const entry=read().entries.find(e=>e.id===draft.entry.id)
    check(entry&&entry.version===draft.entry.version)
    return entry
  }
  async function writeDraft(text,time,previous,entry){
    checkDraft(previous)
    const when=typeof time==='string'?time:{local:time.local,zone:time.zone,...(time.offset?{offset:time.offset}:{})}
    const draft={text,time:when,id:previous?.id||crypto.randomUUID()}
    if(entry)draft.entry={id:entry.id,version:entry.version}
    await setting('draft',draft)
    return readDraft()
  }
  async function clearDraft(draft){
    checkDraft(draft)
    if(draft)await setting('draft',null)
  }
  const revision=()=>history().length
  const stamp=(_,r)=>index(r)
  function foods(){
    const snapshot=read(),stampAtRead=index
    return snapshot.foods??=foodIndex(snapshot.entries,snapshot.reports,
      report=>{
        // Comparison edits invalidate the narrative but only edits within this
        // week invalidate its name references.
        const week=report.analysis.foodStamp?{...report,previous:undefined,stamp:report.analysis.foodStamp}:report
        return isStale(snapshot.entries,week,(_,r)=>stampAtRead(r))
      })
  }
  const currentLocal=r=>!r.analysis&&!r.importedMeals&&r.stamp===index(r)&&(r.removedStamp??'')===removals(r)
  function localReports(entries,goals,goalNote,schedule,{healthReports,refreshPeriods,replace}={}){
    const now=new Date()
    const local=clock(schedule.zone,now).local
    return Object.values(buildHealthReports({entries,goals,goalNote,healthReports,refreshPeriods,revision:revision()},
      now,local,schedule.time,replace)).map(r=>({...r,stamp:index(r)}))
  }
  function archive(entries,reports,goals,goalNote,schedule){
    const local=clock(schedule.zone).local
    const window=local.slice(0,10)+(local.slice(11,16)<schedule.time?'before':'after')
    if(checked===window)return []
    const healthReports=Object.fromEntries(reports.map(r=>[periodId(r),r]))
    const current=new Set(reports.filter(currentLocal).map(periodId))
    const refreshPeriods=new Map()
    for(const [id,report] of Object.entries(healthReports)){
      if(current.has(id)||!reportKinds.includes(report.kind))continue
      const period=reportPeriod(report)
      if(period)refreshPeriods.set(id,period)
    }
    const result=localReports(entries,goals,goalNote,schedule,{healthReports,refreshPeriods}).map(report=>{
      const removedStamp=removals(report)
      return removedStamp?{...report,removedStamp}:report
    })
    if(!result.length)checked=window
    return result
  }
  async function saveReports(reports){
    const token=session,events=history()
    const changes=await reportEvents(events,reports)
    check(token===session&&events===history())
    await save(changes)
  }
  function automatic(){
    const schedule=scheduleNow()
    return {schedule,reports:read().unusable.size?[]:candidates(read(),schedule),conflicts:read().conflicts.size}
  }
  const inFlight=new Set()
  let session=0
  async function prepare(report,automaticRun){
    const id=periodId(report),schedule=scheduleNow()
    if(report.kind==='weekly'&&!validWeek(report))throw Error('Check the weekly report dates before generating Yummary.')
    if(inFlight.has(id))throw Error('This report is already in progress.')
    const {entries,reports,values,conflicts}=read()
    if(read().unusable.size)throw Error('Review incompatible records before generating Yummary.')
    if(conflicts.size)throw Error('Resolve journal conflicts before generating Yummary.')
    if(automaticRun&&(!autoApproved(schedule)||!automatic().reports.some(r=>periodId(r)===id)))return
    const [updated]=localReports(entries,values.goals||{},values.goal||'',schedule,{replace:report})
    if(!updated.meals)throw Error('No meals remain in this period.')
    const {model,effort}=schedule
    validateModel(model,effort)
    const token=session
    const before=history()
    const context={}
    const foodStamp=updated.kind==='weekly'?stamp(entries,{from:updated.from,to:updated.to}):undefined
    if(!['daily','weekly'].includes(updated.kind)){
      const cards=await foods()
      context.profile=foodProfile(entries,updated,cards)
      context.foodRevision=foodRevision(cards,updated)
    }
    const children=await childSummaries(updated,entries,reports,child=>isStale(entries,child,stamp))
    check(token===session&&before===history()&&!inFlight.has(id))
    inFlight.add(id)
    // A canceled manual review must not consume the five-minute claim.
    async function claim(){
      check(token===session&&before===history())
      const granted=await reserve(report,schedule,!automaticRun)
      check(token===session&&before===history())
      if(!granted){
        if(automaticRun)return false
        throw Error('A request was already started. Sync first. If it failed, check usage and retry after five minutes.')
      }
      return true
    }
    try{
      checkBudget({model,automatic:!!automaticRun})
      if(automaticRun&&!await claim()){
        inFlight.delete(id)
        return
      }
    }catch(error){
      if(token===session)inFlight.delete(id)
      throw error
    }
    return async()=>{
      try{
        check(token===session&&before===history())
        const output=await analyzeHealthReport(updated,{entries,children,...context,settings:{model,effort},
          run:({prompt,includeProfile,weeklyFoods})=>analyze({summary:true,prompt,includeProfile,weeklyFoods,model,effort},{feature:report.kind,automatic:!!automaticRun},automaticRun?undefined:claim)})
        if(output.analysis.foodCards)output.analysis.foodStamp=foodStamp
        const commit=async()=>{
          check(token===session)
          const current=read()
          if(automaticRun&&current.reports.some(r=>periodId(r)===id&&r.analysis))return
          await saveReports([{...updated,...output,provider:providerFor(model)==='gemini'?'Gemini':'OpenAI'}])
        }
        await serial(commit)
      }finally{if(token===session)inFlight.delete(id)}
    }
  }
  function selectedReferences(data){
    if(!data.has('references'))return {}
    let selection
    try{selection=JSON.parse(data.get('references'))}
    catch{throw Error('Check the selected reference meals.')}
    if(!Array.isArray(selection)||selection.length>maxReferences)throw Error('Check the selected reference meals.')
    if(!selection.length)return {}
    const exclude=data.get('exclude')
    function resolve(){
      const {entries}=read()
      return selection.map(item=>{
        const entry=entries.find(meal=>meal.id===item?.id)
        if(!entry||entry.id===exclude||entry.needsEstimate||entry.version!==item.version)
          throw Error('A reference meal changed or is unavailable. Remove it and choose again.')
        return entry
      })
    }
    const meals=resolve()
    if(new Set(meals.map(mealKey)).size!==meals.length)throw Error('Choose different reference meals.')
    // A sync may edit or delete a meal while the request preview is open.
    return {references:mealReferences(meals),beforeSend:()=>{resolve()}}
  }
  async function api(path,data){
    const [name,query]=path.split('?')
    const p=new URLSearchParams(query)
    const from=p.get('from'),to=p.get('to'),metric=p.get('metric')||'kcal',day=p.get('day')||today()
    const {entries,reports,values,current,conflicts,unusable}=read()
    const {goals={},goal:goalNote=''}=values
    const photo=modelSettings()
    const schedule=scheduleNow()
    const warning=unusable.size?
      'Some saved items cannot be used ('+[...unusable].join(', ')+'). They remain in your journal. New summaries paused. Export an encrypted backup before reviewing these items.':''
    const stale=r=>isStale(entries,r,stamp)
    const versionsOf=kind=>reports.filter(r=>r.kind===kind).sort((a,b)=>b.from.localeCompare(a.from))
    function periodVersions(list,from){
      const versions=list.filter(r=>r.from===from)
      const current=versions.find(currentLocal)
      if(!current)return versions
      // Clock skew or a deletion can leave an older input with a later date.
      const analyses=versions.filter(r=>r.analysis)
      return [...analyses,current,...versions.filter(r=>!r.analysis&&r!==current)]
    }
    const otherTargets=r=>!!r.targetSnapshot&&!same(targetPairs(r.targetSnapshot),targetPairs(goals))
    // Shown but never saved. Without a time it stays equal between refreshes.
    const liveReport=report=>({...localReports(entries,goals,goalNote,schedule,{replace:report})[0],generatedAt:undefined})
    async function reportStatus(report,versions){
      if(!report)return {stale:false}
      const removed=report.localRules&&!report.importedMeals&&(report.removedStamp??'')!==removals(report)
      const changed=removed||await stale(report)
      if(!reportKinds.includes(report.kind))return {stale:changed}
      // Legacy transfers fingerprint this period only. Their stored baseline
      // can still show whether the comparison changed after generation.
      const checkComparison=report.importedMeals&&report.previous
      const retargeted=otherTargets(report)
      if(!changed&&!checkComparison&&!retargeted)return {stale:false}
      const saved=versions.find(r=>currentLocal(r)&&!otherTargets(r))
      const localReport=saved??liveReport(report)
      if(changed||checkComparison&&!same(coarse(report.previous),coarse(localReport.previous)))
        return {stale:true,retargeted,localReport,liveLocal:!saved,reportConflicts:!!conflicts.size}
      if(!retargeted)return {stale:false}
      // An AI report keeps its own targets. Only its reader may ask for a new one.
      return report.analysis?{stale:false,retargeted}:{stale:false,retargeted,localReport,liveLocal:!saved}
    }
    const mayArchive=!warning&&!archiveWarning&&!deferReports()&&!conflicts.size
    if(mayArchive&&(name==='state'||name==='health-reports'&&!data)){
      const pending=archive(entries,reports,goals,goalNote,schedule)
      if(pending.length){
        try{await saveReports(pending)}
        catch(error){
          archiveWarning='Local summaries could not be archived. '+error.message+' Reopen to retry.'
        }
        if(!archiveWarning)return api(path)
      }
    }
    switch(name){
      case 'status':{
        const due=mayArchive&&archive(entries,reports,goals,goalNote,schedule).length
        return {revision:due?-1:revision(),sync:status(),reportModels:models()}
      }
      case 'state':{
        const result={archiveWarning:archiveWarning||warning,revision:revision(),sync:status(),goals,goalNote,
          reportSchedule:schedule,reportRoutes:scheduleRoutes?.(),reportDefaults:photo,reportModels:models(),reportEfforts:efforts,
          hasSummaryArchive:reports.length>0,undecided:settings.filter(kind=>conflicts.has(idOf(kind))),
          waiting:waitingMeals(history(),conflicts)}
        switch(p.get('view')){
          case 'daily':
            result.entries=entries.filter(e=>date(e)===day)
            result.hasMeals=entries.length>0
            result.overview=overviewState(history())
            break
          case 'trends':
            result.trends=trendState(history())
            result.chart=charts(entries,day,trendRange(p.get('range')||'7'),p.get('metric'),goals,result.trends)
            break
          case 'summaries':{
            const requested=p.get('kind')
            const kind=reportKinds.includes(requested)?requested:'daily'
            const list=versionsOf(kind)
            const dates=unique(list.map(r=>r.from))
            // Without a chosen date, skip periods whose meals were all deleted or moved.
            const filled=dates.findIndex(start=>{
              const {to}=list.find(r=>r.from===start)
              return entries.some(e=>date(e)>=start&&date(e)<=to)
            })
            const i=dates.includes(from)?dates.indexOf(from):Math.max(filled,0)
            const versions=periodVersions(list,dates[i])
            const report=versions[0]
            const selected={kind,report,older:dates[i+1],newer:dates[i-1],...await reportStatus(report,versions)}
            if(report&&kind!=='daily'){
              const cards=await foods()
              if(profileCache?.report!==report)profileCache={report,profile:foodProfile(entries,report,cards)}
              selected.profile=profileCache.profile
              selected.outdatedFoods=report.analysis?.foodRevision!==undefined&&
                report.analysis.foodRevision!==foodRevision(cards,report)
            }
            result.selected=selected
            break
          }
          case null:result.entries=entries
        }
        return structuredClone(result)
      }
      case 'guide-entries':return {...guideData(entries,await foods()),revision:revision()}
      case 'log':return searchMeals(entries,p)
      case 'meal-search':{
        const mode=p.get('mode')
        if(!mode)return structuredClone(searchMeals(entries,p,true))
        if(!['recent','favorites','frequent'].includes(mode))throw Error('Choose a meal list.')
        pickerFavorites??=favoriteMeals(history(),entries)
        if(mode==='frequent'){
          const end=today()
          if(!pickerFrequent||frequentEnd!==end){
            pickerFrequent=frequentMeals(entries,addDays(end,-29),end)
            frequentEnd=end
          }
        }
        return structuredClone(reusePage(entries,p,mode,pickerFavorites,pickerFrequent))
      }
      case 'meal-repeat':
      case 'meal-favorite':{
        const meal=entries.find(entry=>entry.id===data.id)
        check(meal&&!meal.needsEstimate&&meal.version===data.version)
        if(name==='meal-repeat')return structuredClone(meal)
        if(typeof data.favorite!=='boolean')throw Error('Choose a favorite state.')
        pickerFavorites??=favoriteMeals(history(),entries)
        const stars=pickerFavorites.byVariant.get(mealKey(meal))
        if(data.favorite&&!stars){
          await save(starMeal(meal.id))
          record?.('feature_used')
        }
        if(!data.favorite&&stars)await save(unstarMeals(stars))
        return
      }
      case 'period':return {detail:periodDetail(entries,from,to,metric)}
      case 'draft-entry':return draftEntry(data)
      // A deleted meal has a version but no contents.
      case 'latest-meal':{
        const {id}=data
        if(conflicts.has(id))return {}
        return structuredClone({version:current.get(id)?.rev,meal:entries.find(entry=>entry.id===id)})
      }
      case 'entry':
      case 'remove':{
        const {id,version}=data
        check(!conflicts.has(id)&&(current.get(id)?.rev||0)===version)
        if(name==='remove'){
          const removal=change(history(),id,null)
          await save([removal])
          return {ok:true,deleted:removal.rev}
        }
        const entry=change(history(),id,{...data,...resolveTime(data),amounts:data.nutrients})
        const changes=[entry]
        if(data.draft){
          const original=draftEntry(data.draft)
          if(original)check(original.id===id&&original.version===version)
          changes.push(change(history(),draftKey,null))
        }
        try{await save(changes)}
        catch(error){
          record?.('workflow_failed')
          throw error
        }
        record?.('workflow_complete')
        return entry.value
      }
      case 'restore':{
        // A new revision after the deletion brings the same meal back on every device.
        const {id,version,deleted}=data
        const removal=heads(history()).find(e=>e.rev===deleted)
        check(!conflicts.has(id)&&current.get(id)?.value===null&&removal?.parents.includes(version))
        await save([change(history(),id,history().find(e=>e.rev===version).value)])
        return {ok:true}
      }
      case 'overview':
      case 'trends':{
        const [readLayout,changes]=name==='overview'?[overviewState,overviewChanges]:[trendState,trendChanges]
        const current=readLayout(history())
        check(same(current.revisions,data.previous))
        if(current.incompatible)throw Error('Update Menumoir to edit this layout.')
        if(!current.conflicts.length&&same(current.layout,data.layout))return
        await save(changes(history(),data.layout))
        return
      }
      case 'goal':
        check(goalNote===data.previous)
        await setting('goal',data.note)
        return {note:data.note}
      case 'goals':{
        for(const [k,v] of Object.entries(data.expected))check(same(goals[k]??null,v))
        const next=Object.fromEntries(Object.entries({...goals,...data.changes}).filter(([,v])=>v!=null))
        checkChosen(idOf('goals'))
        await save(targetChanges(history(),idOf('goals'),next))
        return {goals:next}
      }
      case 'report-schedule':
        await saveSchedule(data)
        return {reportSchedule:scheduleNow()}
      case 'ai-features':
        if(data)await setFeatures(data)
        return featureConfig()
      case 'meal-mode':
        if(data)await setMealMode(data)
        return {mode:mealMode()}
      case 'suggest-targets':{
        const settings=featureModel('targets')
        check(same(settings,data.settings))
        validateModel(settings.model,settings.effort)
        return analyze({targets:true,targetRanges:true,goal:data.goal,...settings})
      }
      case 'photo':{
        const token=session,guidanceMode=mealMode(),photo=featureModel('food')
        if(data.has('settings'))check(same(photo,JSON.parse(data.get('settings'))))
        const afterPhotos=Number(data.get('afterPhotos')??0)
        const images=await Promise.all(data.getAll('photos').map(jpeg))
        check(token===session&&same(photo,featureModel('food')))
        validateModel(photo.model,photo.effort)
        const meal=data.has('meal')?JSON.parse(data.get('meal')):undefined
        const {references,beforeSend}=selectedReferences(data)
        const input={description:data.get('description')||'',images,meal,guidanceMode,afterPhotos,...photo}
        if(references)input.references=references
        const result=await analyze(input,undefined,beforeSend)
        check(token===session)
        const {mode,change,assumptions,questions,referenceUse,name,notes,amounts,usage}=result
        return {mode,change,assumptions,questions,referenceUse,name,notes,nutrients:amounts,provider:providerFor(photo.model)==='gemini'?'Gemini':'OpenAI',usage}
      }
      case 'health-reports':{
        const list=versionsOf(data?.kind||p.get('kind')||'daily')
        const months=unique(list.map(r=>r.from.slice(0,7)))
        const selected=data?.from||from
        const month=selected?.slice(0,7)||p.get('month')||months[0]
        const dates=unique(list.filter(r=>r.from.startsWith(month)).map(r=>r.from))
        const versions=periodVersions(list,selected||dates[0])
        const report=versions[Number(p.get('version'))]||versions[0]
        if(data&&report){
          const run=await prepare(report,false)
          await run()
          return {ok:true}
        }
        const reportState=await reportStatus(report,versions)
        const outdatedFoods=report?.analysis?.foodRevision!==undefined&&
          report.analysis.foodRevision!==foodRevision(await foods(),report)
        return {dates,months,month,report,from:report?.from,versions:versions.map(r=>r.generatedAt),...reportState,
          outdatedFoods,versionKinds:versions.map(r=>r.analysis?'AI':'Local'),
          hasAI:versions.some(r=>r.analysis),canRefresh:!conflicts.size&&!unusable.size&&
            Boolean((reportState.localReport??report)?.meals)&&reportCanRefresh(report,reportState.stale||reportState.retargeted||outdatedFoods)}
      }
      default:throw Error('Unknown journal action.')
    }
  }
  let queue=Promise.resolve(),pending=0
  function serial(action){
    pending++
    const next=queue.then(adopt?async()=>{await adopt();return action()}:action).finally(()=>pending--)
    queue=next.catch(()=>{})
    return next
  }
  function request(path,data){
    if(path==='sync')return sync()
    // A slow estimate or report must not delay local saves either. Only the
    // final report commit writes history, through the same queue as edits.
    const name=path.split('?')[0]
    if(['photo','suggest-targets'].includes(name)||name==='health-reports'&&data)return api(path,data)
    return serial(()=>api(path,data))
  }
  function resolveConflict(list,item){
    return serial(async()=>{
      const current=choices(history()).filter(e=>e.id===item.id)
      check(current.length>1&&current.length===list.length&&current.every(e=>list.some(old=>old.rev===e.rev)))
      const selected=current.find(e=>e.rev===item.rev)
      check(selected)
      const {value,rev}=selected
      await save(value?.kind==='goals'?targetChanges(history(),item.id,joinTargets(value.data,targetRanges(history()).get(rev))):
        [change(history(),item.id,value)])
    })
  }
  return {modelSettings,featureModel,featureConfig,setModel,mealMode,setMealMode,scheduleNow,scheduleRevision,automatic,autoChoice,prepareAuto:report=>prepare(report,true),
    release:()=>{session++;inFlight.clear();pickerFrequent=pickerFavorites=null;profileCache=previous=cache=index=checked=null;archiveWarning=''},api:request,resolveConflict,readDraft,writeDraft:(...args)=>serial(()=>writeDraft(...args)),
    clearDraft:draft=>serial(()=>clearDraft(draft)),serial,working:()=>pending>0}
}
