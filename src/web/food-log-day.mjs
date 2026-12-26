import {amount,dayName,esc,icon,mealRows} from './ui.mjs'
import {recordedNutrient} from './nutrient-progress.mjs'

export function foodLogDay(date,rows,filtered){
  const {value,coverage}=recordedNutrient(rows,'kcal')
  const firstZone=rows[0]?.zone
  const sharedZone=firstZone&&rows.every(e=>e.zone===firstZone)?firstZone:''
  const count=rows.length+(filtered?' matching':'')+(rows.length===1?' meal':' meals')
  return `<section class="card history"><div class="caption food-day-heading">
    <div><button class="link" data-day="${esc(date)}">${esc(date)} ${dayName(date)} ${icon('ChevronRight',15)}</button>
      <small>${count}${sharedZone?' · '+esc(sharedZone):''}</small></div>
    <div class="food-day-total"><b>${filtered?'Matching subtotal':'Day total'} · ${amount(value)} kcal</b>
      ${coverage?'<small>'+coverage+'</small>':''}</div></div>${mealRows(rows,sharedZone)}</section>`
}
