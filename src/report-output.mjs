import {validCards} from './food-cards.mjs'

// Aggregate food mentions and timestamps cannot identify meal types.
// Apply this to older briefs too so unsupported claims do not propagate.
export const withoutMealType=text=>!/\b(?:snack(?:s|ed|ing)?|breakfasts?|brunch(?:es)?|lunch(?:es)?|dinners?|suppers?|desserts?)\b/i.test(text)
const line=value=>typeof value==='string'&&value.trim().length>0&&value.length<=600
const list=(value,max)=>Array.isArray(value)&&value.length<=max&&value.every(line)
const clean=items=>items.filter(withoutMealType).map(text=>text.trim())
const fields=['highlights','concerns','patterns','actions']

export function compact(analysis){
  // Rebuild a malformed brief as a unit from the accepted report text.
  const brief=fields.every(k=>list(analysis.brief?.[k],2))?analysis.brief:{
    highlights:[analysis.overview],concerns:analysis.riskAnalysis||[],
    patterns:analysis.patterns||[],actions:analysis.nextSteps||[]}
  return Object.fromEntries(fields.map(k=>[k,clean(brief[k]).slice(0,2).map(v=>v.slice(0,180))]))
}

const sentences=text=>Intl.Segmenter?
  Array.from(new Intl.Segmenter('en',{granularity:'sentence'}).segment(text),s=>s.segment.trim()):
  text.trim().split(/(?<=[.!?])\s+(?=[A-Z])/)

// Keep the provider's two fields separate for managed clients. The journal
// checks references and comparisons against the requested period locally.
export function readReport(result){
  if(!line(result?.overview)||!list(result.patterns,3)||!list(result.nextSteps,2)||
    !list(result.riskAnalysis,2)||!result.riskAnalysis.length)throw Error('Invalid AI summary.')
  // Older managed providers return both sentences in a single field.
  const [overview,second]=sentences(result.overview)
  const riskAction=result.riskAction===undefined?second:line(result.riskAction)&&sentences(result.riskAction)[0]
  const riskAnalysis=clean(result.riskAnalysis)
  if(!overview||!riskAction||!withoutMealType(overview)||!withoutMealType(riskAction)||!riskAnalysis.length)
    throw Error('Invalid AI summary. A grounded risk assessment and action are required.')
  const core={overview,riskAction,riskAnalysis,patterns:clean(result.patterns),nextSteps:clean(result.nextSteps)}
  return {...core,brief:compact({...core,brief:result.brief}),changes:list(result.changes,2)?clean(result.changes):[],
    ...(line(result.foodProfile)&&withoutMealType(result.foodProfile)?{foodProfile:result.foodProfile.trim()}:{}),
    ...(validCards(result.foodCards)?{foodCards:result.foodCards}:{})}
}
