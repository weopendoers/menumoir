// The first ten published notes are immutable. Their integers still order
// updates and identify a reload target, even on clients with older code.
export function displayVersion({version,displayVersion}){
  if(version<10)return '0.'+version
  if(version===10)return '1'
  // Older workers accept manifests without a public version. Never present
  // their internal sequence as the product version.
  if(typeof displayVersion!=='string')return 'unavailable'
  const parts=displayVersion.split('.')
  return parts.length<=3&&parts[0]!=='0'&&parts.at(-1)!=='0'&&
    parts.every(n=>/^(0|[1-9]\d*)$/.test(n)&&Number.isSafeInteger(Number(n)))?displayVersion:'unavailable'
}

export const appVersion=app=>displayVersion(app.history.at(-1))
