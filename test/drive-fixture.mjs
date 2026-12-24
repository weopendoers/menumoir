// Simulate only the list and create operations used by the synthetic journal.
export function listing(files,url){
  const filter=url.searchParams.get('q'),space=url.searchParams.get('spaces')
  if(!filter?.includes('trashed = false'))throw Error('Missing trash filter')
  return [...files.values()].filter(f=>{
    const hidden=f.parents?.[0]==='appDataFolder'
    if(f.trashed||hidden!==(space==='appDataFolder'))return false
    if(filter.includes("key='role' and value='journal'")&&f.appProperties?.role!=='journal')return false
    return hidden?filter.includes("name = '"+f.name+"'"):filter.includes("value='"+f.appProperties?.menumoir+"'")
  }).map(({contents,...meta})=>meta)
}
export function insert(files,body,multipart){
  const parts=body.split('\r\n')
  const meta=JSON.parse(multipart?parts[3]:body)
  const contents=multipart?parts.slice(7,-2).join('\r\n'):''
  const id=crypto.randomUUID()
  files.set(id,{id,version:'1',ownedByMe:true,shared:false,...meta,contents})
  return {id}
}
