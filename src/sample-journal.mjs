// Invented examples for interface testing. These figures are not a food database.
import {addDays,today,zone} from './web/ui.mjs'
import {resolveTime} from './web/time.mjs'
import {starMeal} from './meal-favorites.mjs'
import {combine} from './core.mjs'
import {journal,idOf,view} from './journal.mjs'

const demoGoal='Include beans or whole grains in one example meal each day.'

const keys=['kcal','protein','carbs','fat','fiber','sodium','potassium','calcium','iron','vitaminC','sugar','magnesium']
function meal(name, notes, ...values) {
  if (keys.length !== values.length) throw Error('Incomplete example: ' + name)
  return { name, notes, amounts: Object.fromEntries(keys.map((key, i) => [key, values[i]])) }
}

const breakfasts=[
  meal('Blueberry oats', 'Rolled oats with blueberries and pumpkin seeds.', 370,15,56,12,9,95,480,230,3,9,14,115),
  meal('Eggs and toast', 'Two eggs and a slice of whole-grain toast.', 310,19,25,15,4,410,265,115,3,0,3,37),
  meal('Yogurt and pear', 'Plain yogurt with a sliced pear.', 320,18,46,8,6,140,455,280,1,6,24,48),
  meal('Avocado toast', 'Avocado and lime on sourdough toast.', 390,10,46,19,10,520,720,85,2,14,4,74),
  meal('Banana smoothie', 'A banana blended with milk and almond butter.', 380,16,53,13,5,165,830,310,1,10,28,98),
]
const lunches=[
  meal('Chickpea grain bowl', 'Chickpeas, cooked farro, cucumber, and lemon dressing.', 530,22,77,15,15,490,790,125,5,17,8,115),
  meal('Lentil soup', 'Lentils, carrots, tomatoes, and a bread roll.', 420,20,65,9,12,680,705,95,6,21,9,81),
  meal('Bean and rice burrito', 'Black beans, brown rice, and salsa in a tortilla.', 510,21,76,14,13,765,750,160,4,18,5,106),
  meal('Chicken sandwich', 'Chicken, lettuce, and tomato on whole wheat bread.', 480,35,50,16,6,690,570,140,3,15,7,66),
  meal('Tuna salad', 'Tuna with greens, olives, and roasted potatoes.', 460,30,44,18,7,650,885,115,3,38,6,89),
]
const dinners=[
  meal('Tofu and vegetables', 'Tofu, broccoli, and brown rice.', 570,29,72,19,10,625,910,310,5,65,7,122),
  meal('Salmon and rice', 'Baked salmon with rice and green beans.', 620,40,65,22,6,470,930,76,3,18,4,108),
  meal('Tomato pasta', 'Penne with tomato sauce and parmesan.', 545,21,84,14,7,760,675,195,4,24,11,89),
  meal('Vegetable curry', 'Coconut curry with squash, peas, and rice.', 605,16,90,20,11,710,820,124,4,32,10,96),
  meal('Beef noodles', 'Stir-fried beef with noodles and peppers.', 660,37,83,20,6,895,720,90,5,57,8,82),
]
const snacks=[
  meal('Apple and peanut butter', 'A medium apple and a tablespoon of peanut butter.', 190,4,28,8,5,75,295,19,1,8,20,35),
  meal('Hummus and carrots', 'Carrot sticks with hummus.', 165,6,19,8,6,285,395,54,2,7,7,42),
  meal('Orange and almonds', 'An orange and a handful of almonds.', 225,7,23,14,7,5,460,125,1,68,14,87),
]

// Use the visitor's own clock, so sample meals look like meals logged here. A
// local time that a clock change skipped or repeated falls back to UTC.
function sampleTime(local,place){
  try{return resolveTime({local,zone:place})}
  catch{return resolveTime({local,zone:'UTC'})}
}

// A repeatable menu relative to the visitor's local day. Use the journal's
// revision format so edits, deletion and local reports follow the usual path.
export function sampleJournal(day=today(),place=zone()){
  const rows=[]
  let seed=917
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32)
  for(let age=89;age>=0;age--){
    const date=addDays(day,-age)
    for(const [group,hour] of [[breakfasts,8],[lunches,12],[snacks,15],[dinners,18]]){
      if(group===snacks&&(!age||random()<0.3))continue
      const item=group[age<3?age:Math.floor(random()*group.length)]
      const minute=age?Math.floor(random()*60):{8:0,12:25,18:45}[hour]
      const time=[hour,minute].map(n=>String(n).padStart(2,'0')).join(':')
      const local=date+'T'+time+':00',{at,...when}=sampleTime(local,place)
      const suffix=date.replaceAll('-','')+time.replace(':','')
      rows.push({id:'10000000-0000-4000-8000-'+suffix,rev:'20000000-0000-4000-8000-'+suffix,
        parents:[],edited:at,value:{...item,...when,source:'manual'}})
    }
  }
  rows.push({id:idOf('goal'),rev:'30000000-0000-4000-8000-000000000001',
    parents:[],edited:rows[0].edited,value:{type:'setting',kind:'goal',data:demoGoal}})
  rows.push(...starMeal(rows.findLast(row=>row.value.name==='Blueberry oats').id))
  let events=combine([],rows)
  const store=journal({
    history:()=>events,
    save:changes=>{events=events.concat(changes)},
    status:()=>({state:'local',sample:true,message:'Sample only. Reload to reset your changes.'}),
    model:()=>null,connectedModels:()=>({})
  })
  // Keep local reports, drafts and edits available without scheduling or
  // submitting requests. Archive reads share the route used for generation.
  async function api(path,data){
    const [action]=path.split('?')
    if(action==='photo'||action==='suggest-targets'||(action==='health-reports'&&data)||
      (action==='report-schedule'&&data?.autoAI)){
      throw Error('AI is off in the sample. Nothing was sent.')
    }
    return store.api(path,data)
  }
  return {...store,api,read:()=>view(events)}
}
