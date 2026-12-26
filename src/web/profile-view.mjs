import {amount,esc,icon,num} from './ui.mjs'
import {nutrients} from './nutrients.mjs'

const count=(n,unit)=>num(n)+' '+(n===1?unit:unit==='entry'?'entries':unit+'s')
function bar(label,ratio,value,id){
  const tag=id?'button':'div'
  return `<${tag} class="food-bar"${id?' type="button" data-food="'+esc(id)+'"':''}>
    <span>${esc(label)}</span><i aria-hidden="true"><i style="width:${Math.min(100,ratio*100)}%"></i></i>
    <strong>${esc(value)}</strong>${id?icon('ChevronRight',15):''}</${tag}>`
}
function ranked(rows){
  return rows.slice(0,5).join('')+(rows.length>5?`<details><summary>View ${rows.length-5} more</summary>${rows.slice(5).join('')}</details>`:'')
}
export function sourcesView({sources,meals},key){
  const {known,attributed,items,total}=sources[key]
  const nutrient=nutrients[key]
  return `<section class="card food-sources">
    <h2>Where your nutrients come from</h2>
    <div class="seg" role="group" aria-label="Nutrient source">${Object.keys(sources).map(k=>
      `<button type="button" data-source-key="${k}" aria-pressed="${key===k}" class="${key===k?'active':''}">${nutrients[k].name}</button>`).join('')}</div>
    ${items.length?ranked(items.map(f=>bar(f.name,f.percent/100,amount(f.percent)+'%',f.id))):
      '<p>No recorded amounts to attribute to an individual food.</p>'}
    <p class="foot">${known?'Share of '+amount(total)+' '+nutrient.unit+' recorded. ':''}Values available for ${known} of ${count(meals,'entry')}. Matched to one food in ${count(attributed,'entry')}. Mixed dishes are never split between ingredients.</p>
  </section>`
}
export function profileView(profile,analysis,sourceKey='protein'){
  const {foods,groups,combinations,changes,newFoods,loggedDays,previousLoggedDays,meals,recognizedMeals}=profile
  const names=new Map([...foods,...changes].map(f=>[f.id,f.name]))
  const link=id=>`<button type="button" class="link" data-food="${esc(id)}">${esc(names.get(id))}</button>`
  const frequent=foods[0]
  const pairs=combinations.filter(c=>c.records>=2)
  const intro=frequent&&loggedDays===1?'Only one day was logged. More days are needed to identify a pattern.':frequent?`${frequent.name} appeared on ${frequent.days} of ${count(loggedDays,'logged day')}. ${count(foods.length,'food')} matched across ${count(groups.length,'group')}.`:
    'No current AI food cards for this period. Generate or update a completed week with AI to add them.'
  return `<section class="card profile-intro">
      <h2>${icon('Salad')}Your eating habits</h2>
      <p>${esc(frequent&&analysis?.foodProfile||intro)}</p>
      ${frequent?'':'<button type="button" class="outline" data-do="weekly-archive" aria-haspopup="dialog">Open weekly reports</button>'}
      <p class="foot">${frequent&&analysis?.foodProfile?'AI summary · ':''}Weekly AI cards cover ${recognizedMeals} of ${count(meals,'entry')}. Counts use linked entries and can be incomplete. Pending, missing and outdated weeks do not add foods.</p>
    </section>
    ${frequent?`<div class="profile-grid">
      <section class="card"><h2>Most eaten foods</h2>
        ${ranked(foods.map(f=>bar(f.name,f.days/loggedDays,count(f.days,'day'),f.id)))}
      </section>
      <section class="card food-groups"><h2>Food variety</h2>
        ${ranked(groups.map(g=>bar(g.name,g.days/loggedDays,count(g.days,'day'))))}
        <p class="foot">Days with each group. A day can include multiple groups.</p>
      </section>
    </div>
    ${pairs.length?`<section class="card"><h2>Common combinations</h2>
      ${ranked(pairs.map(c=>`<div class="food-line"><div>${c.ids.map(link).join(' + ')}</div><strong>${count(c.records,'time')}</strong></div>`))}
    </section>`:''}
    ${sourcesView(profile,sourceKey)}
    ${changes.length?`<section class="card"><h2>What’s changed</h2>
      <p>Days in available weekly AI cards, previous period → this period. Coverage went from ${count(previousLoggedDays,'logged day')} to ${loggedDays}.</p>
      ${ranked(changes.map(c=>`<div class="food-line">${link(c.id)}<strong>${c.previousDays} → ${c.days}</strong></div>`))}
    </section>`:''}
    ${newFoods.length?`<section class="card"><h2>New foods</h2><p>First seen in the available weekly AI cards.</p>
      <div class="food-links">${newFoods.map(f=>link(f.id)).join('')}</div></section>`:''}`:''}
    <button type="button" class="outline" data-do="food-guide">${icon('Apple')}Explore your food guide ${icon('ChevronRight',16)}</button>`
}
