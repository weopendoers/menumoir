import {execFileSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
import {compare} from './privacy-diff.mjs'

const bootstrap='d6028a42f160691e45996e902b5d662dd297054b'
const path='src/release-notes.json'
const ensure=(ok,message)=>{if(!ok)throw Error(message)}
const positive=value=>Number.isSafeInteger(value)&&value>0

// Read the named blob directly. A missing path is distinct from a corrupt or inaccessible object.
function readNotes(tree){
  const git=(...args)=>execFileSync('git',['--no-replace-objects',...args],{
    maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']
  })
  const entry=git('ls-tree','-z',tree,'--',path).toString()
  if(!entry)return undefined
  const blob=/^100(?:644|755) blob ([a-f0-9]{40})\t/.exec(entry)
  ensure(blob,'Expected a regular JSON file at '+path)
  const bytes=git('cat-file','blob',blob[1])
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
  catch{throw Error('Invalid UTF-8 JSON at '+path)}
}

// CI runs this checker from the trusted base in isolation. Never import the
// candidate's UI helper. Compare numeric components, so 1.10 follows 1.9.
function nextDisplayVersion(item,previous){
  const label=item.displayVersion
  const parts=typeof label==='string'?label.split('.').map(Number):[]
  ensure(parts.length>=1&&parts.length<=3&&parts.every(n=>Number.isSafeInteger(n)&&n>=0)&&
    parts[0]>0&&parts.at(-1)>0&&parts.join('.')===label,
    'Release '+item.version+' needs a compact displayVersion string such as 1.0.1, 1.1 or 2')
  const [major,minor=0,patch=0]=parts
  const current=[major,minor,patch]
  const index=current.findIndex((n,i)=>n!==previous[i])
  ensure(index!==-1&&current[index]>previous[index],'Each displayVersion must increase')
  return current
}

function validate(notes){
  ensure(positive(notes?.compatibility),'Expected a positive integer compatibility number')
  ensure(Array.isArray(notes.history)&&notes.history.length>=1&&notes.history.length<=256,
    'Expected 1 to 256 release notes')
  let last=0,display=[1,0,0]
  for(const item of notes.history){
    ensure(positive(item?.version)&&item.version>last,'Release versions must be strictly increasing positive integers')
    if(item.version>10)display=nextDisplayVersion(item,display)
    else ensure(!Object.hasOwn(item,'displayVersion'),'Do not relabel historical notes in the manifest')
    for(const key of ['title','changes','privacy','cost']){
      const text=item[key]
      ensure(typeof text==='string'&&text.trim()&&text.length<=1000,
        'Release '+item.version+' needs nonblank '+key+' text of at most 1000 characters')
    }
    last=item.version
  }
}

export function checkHistory(base,previous,next){
  ensure(next!==undefined,'Append release notes in '+path)
  validate(next)
  if(previous===undefined){
    ensure(base===bootstrap,'Cannot initialize release notes from this base')
    return
  }
  validate(previous)
  ensure(next.compatibility>=previous.compatibility,'Compatibility cannot decrease')
  ensure(isDeepStrictEqual(next.history.slice(0,previous.history.length),previous.history),
    'Preserve all existing release notes in order')
  ensure(next.history.length>previous.history.length,'Append a new release note for covered changes')
}

export function needsRelease(base,staged=false){
  const {target,evidence}=compare(base,staged)
  if(!evidence.changes.length)return false
  checkHistory(base,readNotes(base),readNotes(target))
  return true
}

if(import.meta.main){
  try{
    const [base,mode,...extra]=process.argv.slice(2)
    ensure((mode===undefined||mode==='--staged')&&!extra.length,
      'Usage: node scripts/check-release-notes.mjs BASE_SHA [--staged]')
    // Only this fixed boolean output goes to GITHUB_OUTPUT.
    console.log('publish='+needsRelease(base,mode==='--staged'))
  }catch(error){
    console.error(error.cmd?'Cannot read the base or candidate Git objects. Check history and staging.':error.message)
    process.exitCode=1
  }
}
