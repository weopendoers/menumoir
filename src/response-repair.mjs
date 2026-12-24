import {nutrients} from './web/nutrients.mjs'
import {parseStructured} from './structured-json.mjs'

// Only completed, nonempty model text can reach this recovery path. Keep it
// out of error serialization, journal revisions, usage records and UI messages.
const sources=new WeakMap()
export const repairSource=error=>sources.get(error)
export const unusable=()=>Error('Could not read the AI reply. No changes made. Check usage before trying again.')
export const bounded=text=>typeof text==='string'&&text.length<=48000&&!!text.trim()
export function malformed(text,error=unusable()){
  if(bounded(text))sources.set(error,text)
  return error
}

export const formatter={openai:'gpt-6-luna',gemini:'gemini-3.5-flash-lite'}

// Read evidence only, never construct a result from partial syntax. Keep
// strings intact so a label like "added fruit, sodium: 70" supplies neither
// the update mode nor a nutrient. Require the same keys, including nulls.
function verifyValues(result,source,kind){
  const field=kind==='targets'?'targets':'amounts'
  if(kind==='targets'&&Object.hasOwn(result,'amounts')||kind!=='targets'&&Object.hasOwn(result,'targets'))throw unusable()
  const tokens=source.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s{}[\]:=,"']+|\S/g)||[]
  const word=token=>token?.startsWith('"')?JSON.parse(token):token?.startsWith("'")?token.slice(1,-1):token
  const stack=[],found=new Map(),decisions=new Map()
  const separator=token=>token===':'||token==='='
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i]
    if(t==='{'||t==='['){
      stack.push(separator(tokens[i-1])?word(tokens[i-2]):'')
      continue
    }
    if(t==='}'||t===']'){stack.pop();continue}
    if(!separator(tokens[i+1]))continue
    const key=word(t),value=tokens[i+2]
    if(stack.length<=1&&['mode','food'].includes(key)){
      if(decisions.has(key))throw unusable()
      decisions.set(key,word(value))
    }
    if(stack.length!==2||stack[1]!==field)continue
    if(!Object.hasOwn(nutrients,key)||found.has(key))throw unusable()
    const end=value==='['?i+7:i+3
    if(![',','}'].includes(tokens[end]))throw unusable()
    const raw=value==='['?tokens.slice(i+2,end).join(''):word(value)
    if(value!=='null'&&!/^(?:\d+(?:\.\d+)?|\[\d+(?:\.\d+)?,\d+(?:\.\d+)?\])$/.test(raw))throw unusable()
    found.set(key,JSON.parse(raw))
  }
  for(const key of ['mode','food']){
    if(decisions.get(key)!==(Object.hasOwn(result,key)?String(result[key]):undefined))throw unusable()
  }
  const fields=result[field]??{}
  if(Object.keys(fields).length!==found.size)throw unusable()
  for(const [key,value] of found){
    if(JSON.stringify(fields[key])!==JSON.stringify(value))throw unusable()
  }
}

export function readVerdict(out,{source,kind}){
  if(Object.keys(out).length!==2)throw unusable()
  if(out.verdict==='unusable'&&out.result===null)return out
  const result=out.result
  if(out.verdict!=='formatted'||!result||typeof result!=='object'||Array.isArray(result))throw unusable()
  try{parseStructured(source)}catch(error){if(error.ambiguous)throw unusable()}
  try{
    verifyValues(result,source,kind)
    const copy=(value,depth)=>{
      if(depth>10)throw unusable()
      if(value&&typeof value==='object'){
        for(const item of Object.values(value))copy(item,depth+1)
      }else if(value!==null&&!source.includes(String(value))&&!source.includes(JSON.stringify(value)))throw unusable()
    }
    copy(result,0)
  }catch{throw unusable()}
  return out
}
