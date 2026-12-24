// Compare immutable Git objects. Never evaluate candidate code or print source lines.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'

const reviewPath='docs/privacy-review.json'
const rules={
  network:/https?:|wss?:|fetch\b|XMLHttpRequest|WebSocket|sendBeacon|EventSource|connect-src|postMessage|\.origin\b|redirect/i,
  permissions:/permissions?|scope|drive\.(?:file|appdata)|getUserMedia|credentials|passkey|oauth|authoriz|notification|clipboard|geolocation|capture/i,
  encryption:/crypt|subtle|deriveKey|keyMaterial|passphrase|recovery|PBKDF|AES-|HMAC|SHA-?\d|iterations|salt|extractable|wrappedKey/i,
  storage:/storage|indexedDB|setItem|removeItem|cache|backup|journal|localOnly|retention|persist|sync\b|drive|database|tombstone|objectStore/i,
  aiPromptsAndFields:/prompt|instructions?|systemInstruction|input_text|input_image|messages|role:|contents:|JSON\.stringify|payload|context|generat(?:eContent|eReport)|openai|gemini/i,
  defaults:/default|opt.?in|consent|checked|selected|enabled|automatic|background|\b(?:true|false)\b|\?\?/i,
  dependencies:/\buses:|\b(?:npm|npx|pnpm|yarn|wrangler)\b|import\(|require\(|<script|integrity=/i,
  costs:/cost|price|rateLimit|budget|paid|bill|quota|tokens?|model|retry|retries|schedule|reasoning|usage/i
}
const byPath={
  permissions:/oauth|authorize|accounts|passkey|manifest\.webmanifest|^\.github\/workflows/,
  encryption:/protection|passkey|device|crypto|encrypt/,
  storage:/journal|drive|backup|transfer|history|photo-cache|exports|\.sql$|\/sw\.js$/,
  aiPromptsAndFields:/^src\/(?:web\/)?(?:ai-|api\.|openai|gemini|chat|report|meal-|daily-targets|health-summaries|structured|response-repair|food-cards|app\.)|^vip\/(?:chat|worker)/,
  defaults:/settings|ai-privacy|automatic|privacy-controls|index\.html|\.webmanifest$/,
  dependencies:/lock\b|package\.json|^\.github\/workflows|\/marked\.mjs$/,
  costs:/^vip\/|usage|automatic|response-repair|ai-features|api\.mjs$/,
  release:/^(\.github\/|scripts\/|build\.mjs|server\.mjs)|\/(?:sw\.js|update[.-]|release-)/
}
const git=(...args)=>execFileSync('git',['--no-replace-objects',...args],{
  encoding:'utf8',maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']
})
const requireCheck=(ok,message)=>{if(!ok)throw Error(message)}
function tree(rev){
  const entries=new Map()
  for(const row of git('ls-tree','-rz','--full-tree',rev).split('\0').filter(Boolean)){
    const [metadata,path]=row.split('\t')
    requireCheck(row===metadata+'\t'+path&&!/[\u0000-\u001f\ufffd]/.test(path),'Unsupported Git path')
    entries.set(path,metadata)
  }
  return entries
}
function hosts(lines){
  const names=new Set()
  for(const match of lines.matchAll(/(?:https?|wss?):\/\/[^\s/"'`?#<>]+/gi)){
    try{
      const url=new URL(match[0])
      if(/^[a-z0-9.-]+$/i.test(url.hostname))names.add(url.host)
    }catch{}
  }
  return [...names].sort()
}
function inspect(base,target,path,before,after){
  const patch=git('diff','--no-color','--no-ext-diff','--no-textconv','--no-renames','-U0',
    '--no-indent-heuristic','--diff-algorithm=myers',base,target,'--',':(literal)'+path)
  const lines=patch.split('\n').filter(line=>/^[+-]/.test(line)).slice(2)
  const changed=lines.join('\n')
  const categories=Object.keys({...rules,...byPath}).filter(key=>
    byPath[key]?.test(path)||rules[key]?.test(changed))
  // Even opaque assets and edits outside known patterns need an explicit assessment.
  if(!categories.length)categories.push('other')
  const result={path,change:!before?'added':!after?'removed':'modified',categories}
  for(const [prefix,field] of [['-','oldHosts'],['+','newHosts']]){
    const names=hosts(lines.filter(line=>line.startsWith(prefix)).join('\n'))
    if(names.length)result[field]=names
  }
  return result
}

export function compare(base,staged=false){
  requireCheck(/^[a-f0-9]{40}$/.test(base)&&!/^0+$/.test(base),'Provide the full nonzero base commit SHA')
  requireCheck(git('rev-parse','--verify',base+'^{commit}').trim()===base,'Invalid base commit')
  requireCheck(!git('rev-parse','--show-prefix').trim(),'Run from the repository root')
  const target=git(...(staged?['write-tree']:['rev-parse','HEAD'])).trim()
  git('merge-base','--is-ancestor',base,'HEAD')
  const old=tree(base),next=tree(target)
  const changes=[],hash=createHash('sha256')
  for(const path of [...new Set([...old.keys(),...next.keys()])].sort()){
    if(old.get(path)===next.get(path)||/^(?:test\/|docs\/|[^/]+\.md$|LICENSE$)/.test(path))continue
    hash.update(JSON.stringify([path,old.get(path),next.get(path)]))
    changes.push(inspect(base,target,path,old.get(path),next.get(path)))
  }
  requireCheck(changes.length||old.get(reviewPath)===next.get(reviewPath),
    'Keep the existing disclosure for documentation or test-only changes')
  const categories=[...new Set(changes.flatMap(change=>change.categories))].sort()
  const evidence={base,digest:hash.digest('hex'),changes}
  return {target,evidence,disclosure:Object.fromEntries(categories.map(key=>[key,'']))}
}

export function check({target,evidence,disclosure}){
  if(!evidence.changes.length)return
  let review
  try{review=JSON.parse(git('show',target+':'+reviewPath))}catch{}
  requireCheck(review&&isDeepStrictEqual(review.evidence,evidence),
    'Missing or stale '+reviewPath+'. Regenerate the draft and review the full diff.')
  const notes=review.disclosure
  requireCheck(notes&&isDeepStrictEqual(Object.keys(notes).sort(),Object.keys(disclosure)),
    'Disclosure categories differ from the detected changes')
  const seen=new Set()
  for(const [category,note] of Object.entries(notes)){
    requireCheck(typeof note==='string'&&note.trim().length>=30&&!/\b(?:TODO|TBD|FIXME|placeholder)\b/i.test(note)
      &&!seen.has(note.trim()),'Explain the actual impact and safeguards for '+category)
    seen.add(note.trim())
  }
}

if(import.meta.main){
  try{
    const [command,base,mode,...extra]=process.argv.slice(2)
    requireCheck(['draft','check'].includes(command)&&(!mode||mode==='--staged')&&!extra.length,
      'Usage: node scripts/privacy-diff.mjs draft|check BASE_SHA [--staged]')
    const result=compare(base,mode==='--staged')
    const {evidence,disclosure}=result
    if(command==='draft')console.log(JSON.stringify({evidence,disclosure},null,2))
    else{
      console.log(JSON.stringify(evidence,null,2))
      check(result)
      console.log('Privacy review passed for '+evidence.changes.length+' changed files.')
    }
  }catch(error){
    console.error(error.cmd?'Check Git history, base ancestry and staged files. Fetch full history.':error.message)
    process.exitCode=1
  }
}
