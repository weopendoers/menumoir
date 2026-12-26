// Simulate a private, already authorized publisher folder, including grants
// where a different app created it and its private properties are invisible.
export function publisher(id='publisher'){
  return {id,name:'OpenDoers',mimeType:'application/vnd.google-apps.folder',parents:['root'],
    ownedByMe:true,shared:false,appProperties:{},contents:''}
}
export const authorizedDrive=()=>new Map([['publisher',publisher()]])

// Drive returns a real parent ID even when the list query uses the root alias.
export function listing(files,url){
  const filter=url.searchParams.get('q'),space=url.searchParams.get('spaces')
  const trash=!!filter?.includes('trashed = true')
  if(!trash&&!filter?.includes('trashed = false'))throw Error('Missing trash filter')
  return [...files.values()].filter(f=>{
    const hidden=f.parents?.[0]==='appDataFolder'
    if(!!f.trashed!==trash||hidden!==(space==='appDataFolder'))return false
    const top=['root','opaque-root'].includes(f.parents?.[0])
    if(top&&f.name==='OpenDoers'&&filter.includes("name = 'OpenDoers'")&&
      filter.includes("mimeType = '"+f.mimeType+"'")&&(trash||filter.includes("'root' in parents")))return true
    if(filter.includes("and 'root' in parents and trashed")&&!top)return false
    if(filter.includes("key='role' and value='journal'")&&f.appProperties?.role!=='journal')return false
    return hidden?filter.includes("name = '"+f.name+"'"):filter.includes("value='"+f.appProperties?.menumoir+"'")
  }).map(({contents,...meta})=>meta)
}
// Drive clears a private property that is updated to null.
export function describeFile(file,fields){
  const {appProperties,...rest}=fields
  Object.assign(file,rest)
  if('trashed' in rest)file.explicitlyTrashed=rest.trashed
  if(appProperties)file.appProperties=Object.fromEntries(Object.entries({...file.appProperties,...appProperties}).filter(([,value])=>value!==null))
  file.version=String(Number(file.version)+1)
}
export function insert(files,body,multipart){
  const parts=body.split('\r\n')
  const meta=JSON.parse(multipart?parts[3]:body)
  if(meta.name==='OpenDoers')throw Error('Apps must never create a duplicate publisher folder')
  const contents=multipart?parts.slice(7,-2).join('\r\n'):''
  const id=crypto.randomUUID()
  files.set(id,{id,version:'1',ownedByMe:true,shared:false,...meta,contents})
  return {id}
}
