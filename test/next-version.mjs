import {displayVersion} from '../src/versions.mjs'

// Keep rehearsals one patch ahead of whichever release the checkout contains.
export function nextVersion(last){
  const [major,minor=0,patch=0]=displayVersion(last).split('.').map(Number)
  return {version:last.version+1,displayVersion:[major,minor,patch+1].join('.')}
}
