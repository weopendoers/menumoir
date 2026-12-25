import {folderLink} from './drive-folder.mjs'

const folderType='application/vnd.google-apps.folder'
const hiddenRoles=new Set(['journal','credentials','access','reference'])
const visibleTypes={journal:'application/json',chat:'application/json',backup:'application/json',
  guide:'text/plain',root:folderType,backups:folderType}
const namespace=/^Menumoir PWA(?: g[1-9]\d*)? v1\.enc$/
const hiddenName=/^Menumoir PWA(?: g[1-9]\d*)? (?:v1\.enc(?: links)?|keys v1\.enc|access v1\.json)$/
const oldRecovery=/^Menumoir recovery v1 [A-Za-z0-9_-]{22}==$/

function classify(file,hidden){
  const {menumoir,role}=file.appProperties||{}
  const tagged=namespace.test(menumoir)
  const hiddenLegacyName=hidden&&(hiddenName.test(file.name)||oldRecovery.test(file.name))
  if(!tagged&&!hiddenLegacyName)return undefined
  if(!folderLink(file.id))throw Error('Drive returned an invalid Menumoir file ID. Retry deletion.')
  if(!hidden&&file.mimeType===folderType&&(role==='root'||role==='backups'))return 'folder'
  if(file.mimeType===folderType||file.ownedByMe===false)return 'blocked'
  if(hidden){
    const knownType=file.mimeType==='application/json'||file.mimeType==='application/octet-stream'
    return knownType&&(!tagged||hiddenRoles.has(role))?'file':'blocked'
  }
  return file.ownedByMe===true&&Object.hasOwn(visibleTypes,role)&&file.mimeType===visibleTypes[role]?'file':'blocked'
}

async function inventory(query){
  // Unfiltered Drive lists include items in Trash. Private app data is a separate space.
  // The Drive scope can also reveal unrelated items that were opened with the app.
  const [visible,hidden]=await Promise.all([query('drive'),query('appDataFolder')])
  const items=new Map(),folders=new Set()
  for(const [rows,privateSpace] of [[visible,false],[hidden,true]]){
    for(const file of rows){
      const kind=classify(file,privateSpace)
      if(kind==='folder')folders.add(file.id)
      else if(kind)items.set(file.id,kind)
    }
  }
  // Only authorized children are visible. Drive deletes folder descendants recursively.
  // Keep the folders even if this account's scoped listing shows no children.
  const foldersWithContents=new Set(visible.filter(file=>!folders.has(file.id))
    .flatMap(file=>(file.parents||[]).filter(id=>folders.has(id))))
  return {items,folders,foldersWithContents}
}

export async function eraseDrive({query,remove,exists,verifyAccount,check}){
  await verifyAccount()
  const before=await inventory(query)
  const deleted=new Set(),unconfirmed=new Set()
  for(const [id,kind] of before.items){
    if(kind!=='file')continue
    check()
    try{
      if(await remove(id))deleted.add(id)
      else if(await exists(id))unconfirmed.add(id)
    }catch{
      check()
      unconfirmed.add(id)
    }
  }
  const after=await inventory(query)
  // A 404 also means the bearer cannot see an item. Require a complete fresh
  // inventory and the same verified account before accepting an absent file.
  await verifyAccount()
  const remaining=new Set([...after.items.keys(),...unconfirmed])
  const blocked=[...after.items.values()].filter(kind=>kind==='blocked').length
  return {complete:remaining.size===0,deleted:[...deleted].filter(id=>!remaining.has(id)).length,
    remaining:remaining.size,unconfirmed:unconfirmed.size,blocked,retainedFolders:after.folders.size,
    retainedFoldersWithContents:after.foldersWithContents.size}
}
