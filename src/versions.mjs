// The first ten published notes are immutable. Their integers still order
// updates and identify a reload target, even on clients with older code.
export function displayVersion({version,displayVersion}){
  if(version<10)return '0.'+version
  if(version===10)return '1'
  // Older workers accept manifests without a public version. Never present
  // their internal sequence as the product version.
  if(typeof displayVersion!=='string')return 'unavailable'
  const parts=displayVersion.split('.')
  if(parts.length>3||parts[0]==='0'||parts.at(-1)==='0'||
    !parts.every(n=>/^(0|[1-9]\d*)$/.test(n)&&Number.isSafeInteger(Number(n))))return 'unavailable'
  // Manifests stay compact, so older clients can read them. From version 2 the
  // app shows all three numbers, such as 2.0.0.
  return Number(parts[0])<2?displayVersion:[...parts,'0','0'].slice(0,3).join('.')
}

export const appVersion=app=>displayVersion(app.history.at(-1))
