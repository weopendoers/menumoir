import {applyUpdate} from '../meal-follow-up.mjs'
import {nutrients as N} from './nutrients.mjs'
import {amount as shown,esc,icon,readAmount} from './ui.mjs'

const macros=['protein','carbs','fat']
const amount=(key,value)=>Number.isFinite(value)?shown(value)+' '+N[key].unit:'—'
const portions=[25,50,75,150,200]
export function scalePortion(entry,percent){
  if(!portions.includes(percent))throw Error('Choose a listed portion.')
  const fixed=entry.followUp?.fixed||[]
  const nutrients={}
  let changed=false
  for(const [key,value] of Object.entries(entry.nutrients)){
    if(value==null||fixed.includes(key))continue
    const scaled=value*percent/100
    if(!Number.isFinite(scaled)||scaled>10000000)throw Error('Check the nutrient amounts before adjusting the portion.')
    nutrients[key]=Number(scaled.toPrecision(12))
    if(nutrients[key]!==value)changed=true
  }
  if(!changed)throw Error('No estimated amounts to adjust. Manual values stay unchanged.')
  const text='Whole meal adjusted to '+percent+'% of the previous estimate.'
  const change=text+(fixed.length?' Manual values kept.':'')+' No AI request.'
  const notes=[entry.notes, text].filter(Boolean).join('\n')
  const result={mode:'revise',name:entry.name,notes:notes.length<=4000?notes:entry.notes,nutrients,change}
  return applyUpdate(entry,result,text,0)
}

export function questionList(questions){
  return questions.map(({question,choices,photo},i)=>`
    <div class="meal-prompt" role="group" aria-label="${esc(question)}">
      <strong>${esc(question)}</strong>
      ${choices.length?`<div class="meal-chips">${choices.map((label,j)=>
        `<button type="button" class="outline" data-answer="${i}" data-choice="${j}">${esc(label)}</button>`).join('')}</div>`:''}
      ${photo?`<p>${esc(photo)}</p>`:''}
    </div>`).join('')
}

export function answerText(questions,button){
  const item=questions[button.dataset.answer]
  return item.question+' '+item.choices[button.dataset.choice]
}

export function guidanceView({name,nutrients,questions=[],assumptions=[]}){
  return `<section class="meal-guidance">
    <div class="meal-total"><strong>${esc(name)}</strong><b>${amount('kcal',nutrients.kcal)}</b></div>
    <dl class="meal-macros">${macros.map(key=>`<div><dt>${N[key].name}</dt><dd data-macro="${key}">${amount(key,nutrients[key])}</dd></div>`).join('')}</dl>
    <details class="meal-portion">
      <summary>Adjust whole portion ${icon('ChevronDown',16)}</summary>
      <p>Scale all estimated nutrients together on this device. Manual values stay fixed. For just one ingredient, use Follow up.</p>
      <div class="meal-chips">${portions.map(p=>`<button type="button" class="outline" data-portion="${p}">${p}%</button>`).join('')}</div>
      <p role="alert"></p>
    </details>
    ${questions.length?`<section class="meal-prompts">
      <div class="meal-total"><b>${icon('Sparkles',16)} Improve estimate</b><button class="link" type="button" id="skip-questions">Skip</button></div>
      ${questionList(questions)}
      <button class="link" type="button" id="more-evidence">Add details or photos ${icon('ChevronRight',15)}</button>
      <p>Review your answer before sending. You can also save as is.</p>
    </section>`:''}
    ${assumptions.length?`<details class="meal-assumptions">
      <summary>Assumptions &amp; uncertainty ${icon('ChevronDown',16)}</summary>
      ${assumptions.map((item,i)=>`<button type="button" data-correct="${i}">${esc(item)} ${icon('Pencil',15)}</button>`).join('')}
    </details>`:''}
  </section>`
}

export function bindGuidance(entry,analyzeMeal){
  const panel=document.querySelector('.meal-guidance')
  if(!panel)return
  const form=panel.closest('form')
  form.addEventListener('input',event=>{
    const field=event.target
    if(field.name==='name')panel.querySelector('.meal-total strong').textContent=field.value
    if(!field.name?.startsWith('n.'))return
    const key=field.name.slice(2)
    if(macros.includes(key))panel.querySelector('[data-macro="'+key+'"]').textContent=amount(key,readAmount(field.value))
    if(key==='kcal')panel.querySelector('.meal-total b').textContent=amount(key,readAmount(field.value))
  })
  panel.onclick=event=>{
    const button=event.target.closest('button')
    if(!button||button.disabled)return
    if(button.id==='skip-questions'){
      panel.querySelector('.meal-prompts').remove()
      entry.questions=[]
      panel.querySelector('summary').focus({preventScroll:true})
    }else if(button.dataset.portion){
      analyzeMeal(true,'',Number(button.dataset.portion))
    }else if(button.dataset.correct){
      analyzeMeal(true,'Correction to “'+entry.assumptions[button.dataset.correct]+'” — ')
    }else if(button.dataset.answer){
      analyzeMeal(true,answerText(entry.questions,button))
    }else if(button.id==='more-evidence')analyzeMeal(true)
  }
}
