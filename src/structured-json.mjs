import {nutrients} from './web/nutrients.mjs'

function invalid(ambiguous=false){
  // Native syntax errors can quote private content from the reply.
  throw Object.assign(Error('Invalid structured reply.'),{ambiguous})
}
function decode(text){
  try{return JSON.parse(text)}catch{invalid()}
}

// JSON.parse silently keeps the last occurrence. Inspect names in each object
// first, skipping entire string values so quoted braces cannot change scope.
function checkNames(source){
  const stack=[]
  for(const match of source.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g)){
    const [token,quoted,colon]=match
    if(token==='{')stack.push(new Set())
    else if(token==='}'){
      stack.pop()
      if(!stack.length&&match.index!==source.length-1)invalid(true)
    }else if(colon){
      const names=stack.at(-1),key=decode(quoted)
      if(!names||names.has(key))invalid(true)
      names.add(key)
    }
  }
}

function prose(value){
  return !value||value.length<=200&&!/^(?:null|true|false)$/i.test(value)&&
    /^[\p{L}\p{M}\s.,!?;:'’。！？，：、-]+$/u.test(value)&&/\p{L}/u.test(value)
}
export function parseStructured(text){
  if(typeof text!=='string')invalid()
  const start=text.indexOf('{'),end=text.lastIndexOf('}')
  if(start<0||end<=start)invalid()
  let before=text.slice(0,start).trim(),after=text.slice(end+1).trim()
  if(/```(?:json)?$/i.test(before)&&after.startsWith('```')){
    before=before.replace(/```(?:json)?$/i,'').trim()
    after=after.slice(3).trim()
  }
  if(!prose(before)||!prose(after))invalid(true)
  const source=text.slice(start,end+1)
  checkNames(source)
  const out=decode(source)
  const {amounts}=out
  if(amounts&&typeof amounts==='object'&&!Array.isArray(amounts)){
    for(const [key,value] of Object.entries(amounts)){
      if(Object.hasOwn(nutrients,key)&&typeof value==='string'&&/^(?:0|[1-9]\d{0,7})(?:\.\d{1,6})?$/.test(value)&&Number(value)<=10000000)
        amounts[key]=Number(value)
    }
  }
  return out
}
