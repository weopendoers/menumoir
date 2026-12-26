// Private app properties identify journals. The publisher folder can belong
// to a different app's Drive grant, so it cannot require a Menumoir marker.
const folderType='application/vnd.google-apps.folder'
const guide=`Menumoir • Your encrypted food journal

Journal.enc and other Journal-*.enc files hold encrypted journal history
and recent changes. Menumoir merges them on sync. Leave all of them in
this private folder. Do not share this folder or edit the files.

Chats.enc and Chats-*.enc hold encrypted conversations across devices.
They are separate from journal backups. Under Backups & export, use Export
encrypted chats for an offline copy or Import chats to review a merge.
Use Chat history to delete chats. Deletions carry over on import.

Backups holds dated snapshots created on migration, on request and before
a transfer. Each backup uses the Password or older recovery key in effect when saved.
To restore, download an .enc file. Open Settings > Backups & export > Import
in Menumoir and enter that Password or recovery key. Review the merge before saving.
For a fresh start, import into a new browser-only journal. To combine
device snapshots, import each file. Keep a separate offline backup.

Files contain AES-256-GCM encrypted JSON, including revision history.
For readable copies use Export JSON or Export CSV in Menumoir.
API keys and recovery settings are kept separately from this folder.
`
export function folderLink(id){
  return typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id)?'https://drive.google.com/drive/folders/'+id:''
}

export function driveNames(generation){
  const prefix=generation?'Menumoir PWA g'+generation:'Menumoir PWA'
  const namespace=prefix+' v1.enc'
  return {namespace,reference:namespace+' links',keys:prefix+' keys v1.enc',access:prefix+' access v1.json'}
}

// `dead` holds file IDs Google no longer has. The person agreed to replace them.
export function visibleDrive({namespace,reference=namespace+' links',query,create,move,update,remove,absent,selectParent,upload,readText,dead=new Set()}){
  // Keep the parent outside each journal generation and its deletion inventory.
  const journalFilter="appProperties has { key='menumoir' and value='"+namespace+"' }"
  const parentFilter="name = 'OpenDoers' and mimeType = '"+folderType+"'"
  const privateFolder=f=>f.mimeType===folderType&&folderLink(f.id)&&f.ownedByMe===true&&f.shared===false
  const candidate=f=>f.name==='OpenDoers'&&f.appProperties?.menumoir!==namespace
  const container=f=>candidate(f)&&privateFolder(f)&&!f.appProperties?.menumoir&&f.id!=='root'&&
    Array.isArray(f.parents)&&f.parents.length===1&&folderLink(f.parents[0])&&f.parents[0]!==f.id
  const changed=()=>Error('Drive setup changed. Check your OpenDoers folder in My Drive and try again.')
  // Another device moved first. A later try starts from a fresh look.
  const race=()=>Object.assign(changed(),{retryable:true})
  const ambiguous=()=>Error('Multiple OpenDoers folders found in My Drive. Check for duplicates before syncing.')
  const unsafe=()=>Error('Sync paused. Keep the OpenDoers folder private and owned by you.')
  function requireParent(state){
    if(state.root?.appProperties?.publisher&&!state.parent)
      throw Error('Restore access to the original OpenDoers folder in My Drive and choose Sync now.')
  }
  const props=role=>({menumoir:namespace,role})
  const metadata=(name,role,parent,mimeType)=>({name,parents:[parent],mimeType,appProperties:props(role)})
  const trashed="("+journalFilter+" or ("+parentFilter+")) and trashed = true"
  // Name what the person has to look for. Google marks only the item that was
  // moved to Trash as explicitly trashed, not what was inside it.
  async function missing({root,linked,journals=[]}){
    let text='A linked Drive file is missing or moved. Check Trash in Google Drive.',found={}
    try{
      const items=await query('drive',trashed,'id,name,mimeType,explicitlyTrashed,parents,appProperties')
      const moved=items.filter(f=>f.explicitlyTrashed!==false)
      const roles=role=>moved.filter(f=>f.appProperties?.menumoir===namespace&&f.appProperties.role===role)
      const inside=items.find(f=>f.appProperties?.menumoir===namespace&&f.appProperties.role==='root')
      const parents=moved.filter(f=>candidate(f)&&!root&&f.id===inside?.parents?.[0])
      const folders=root?[]:roles('root'),files=roles('journal').filter(f=>linked.has(f.id))
      const mine=folders.filter(f=>items.some(file=>linked.has(file.id)&&file.parents?.[0]===f.id))
      const [what,list]=parents.length?['OpenDoers folder',parents]:folders.length?['Menumoir folder',mine.length?mine:folders]:
        files.length?['Menumoir journal file',files]:[]
      if(what){
        text='The '+what+' is in Trash in Google Drive.'
        found={trash:{what,ids:list.map(f=>f.id)}}
      }else{
        text='A Menumoir folder or file is missing or moved in Google Drive. It is not in Trash.'
        // Only files that Google itself reports as not found may be replaced.
        const ids=[...linked].filter(id=>!journals.some(f=>f.id===id))
        if(ids.length&&(await Promise.all(ids.map(absent))).every(Boolean)){
          const all=!journals.length
          text=all?'The Menumoir copy in Google Drive is gone. It is not in Trash.':
            'Some Menumoir files in Google Drive are gone. They are not in Trash.'
          found={gone:{all,ids}}
        }
      }
    }catch(error){if(error.retryable)throw error}
    return Object.assign(Error(text),{missing:true,...found})
  }
  async function scan(){
    const [items,links]=await Promise.all([
      query('drive',"("+journalFilter+" or ("+parentFilter+" and 'root' in parents)) and trashed = false"),
      query('appDataFolder',"trashed = false and name = '"+reference+"'")
    ])
    const parents=items.filter(candidate)
    const byRole=role=>items.filter(f=>f.appProperties?.menumoir===namespace&&f.appProperties.role===role)
    const roots=byRole('root'),journals=byRole('journal'),bins=byRole('backups'),notes=byRole('guide')
    if(roots.length>1||bins.length>1)throw Error('Multiple Menumoir folders found. Sync paused to protect your journal.')
    const root=roots[0],bin=bins[0]
    const linked=new Set(links.map(f=>f.appProperties?.journal).filter(id=>!dead.has(id)))
    for(const f of [...roots,...journals,...bins,...notes]){
      if(!folderLink(f.id)||f.ownedByMe!==true||f.shared!==false)
        throw Error('Sync paused. Keep the Menumoir folder and its files private and owned by you.')
      if(f!==root&&(!root||f.parents?.[0]!==root.id))throw await missing({root,linked,journals})
    }
    if(roots.concat(bins).some(f=>f.mimeType!==folderType)||journals.some(f=>f.mimeType!=='application/json'))throw await missing({root,linked,journals})
    for(const id of linked)if(!journals.some(f=>f.id===id))throw await missing({root,linked,journals})
    const parent=parents.find(f=>f.id===root?.parents?.[0])
    if(parent&&!container(parent))throw unsafe()
    const pinned=root?.appProperties.publisher
    if(pinned&&(parents.length>1||parent&&parent.id!==pinned))throw changed()
    return {parents,parent,root,bin,journals,chats:byRole('chat'),linked,links,notes,hasGuide:notes.length>0}
  }
  // Folder authorization can take minutes. Resume only if every destination
  // and source of the pending write still matches the authenticated snapshot.
  function revision({root,bin,journals,chats,links,notes}){
    return JSON.stringify([root,bin,...journals,...chats,...links,...notes].filter(Boolean)
      .map(file=>[file.id,file.version,file.appProperties?.role,file.appProperties?.journal])
      .sort(([a],[b])=>a<b?-1:a>b?1:0))
  }
  async function initialize(state,check){
    async function makeFolders(){
      const before=await scan()
      if(before.parents.length>1)throw ambiguous()
      if(before.parents.length&&!container(before.parents[0]))throw unsafe()
      if(revision(state)!==revision(before))throw race()
      let id=before.parents[0]?.id
      if(!id){
        check()
        id=await create({name:'OpenDoers',parents:['root'],mimeType:folderType})
        await yieldTo(id,candidate)
      }
      check()
      const fields=metadata('Menumoir','root',id,folderType)
      fields.appProperties.publisher=id
      const created=await create(fields)
      await yieldTo(created,f=>f.appProperties?.menumoir===namespace&&f.appProperties.role==='root')
      const saved=await scan()
      if(saved.root?.id!==created||saved.parent?.id!==id||saved.root.appProperties.publisher!==id)throw race()
      state.root=saved.root
      state.parent=saved.parent
    }
    await locked(makeFolders)
  }
  // Google can stop showing Menumoir the folder around an existing journal.
  // Only the person can give that access back.
  async function restoreAccess(state,check,interactive){
    const {parents,root}=state
    if(parents.length>1)throw ambiguous()
    if(parents.length&&!container(parents[0]))throw unsafe()
    if(!parents.length&&!interactive)throw Error('Choose Sync now to select your OpenDoers folder in My Drive.')
    check()
    let id=parents[0]?.id??await selectParent()
    check()
    const wrong=message=>Object.assign(Error(message),{pickAgain:!parents.length})
    // Choosing a folder grants access but does not prove ownership or location.
    // Check the active grant again after the selection.
    async function bind(){
      if(!folderLink(id)||root.appProperties.publisher!==id)
        throw wrong('Choose the original OpenDoers folder directly in My Drive.')
      const fresh=await scan()
      if(fresh.parents.length>1)throw ambiguous()
      const parent=fresh.parents[0]
      if(!parent||id!==parent.id||!container(parent))
        throw wrong('That was not the right folder. Choose a private folder named OpenDoers directly in My Drive on this Google account.')
      if(revision(state)!==revision(fresh))throw changed()
      requireParent(fresh)
      state.parent=fresh.parent
    }
    // Stay in the folder step until the right folder is chosen or canceled.
    while(true)try{return await locked(bind)}
    catch(error){
      if(!error.pickAgain)throw error
      id=await selectParent(error.message)
      check()
    }
  }
  const locked=work=>{
    const locks=globalThis.navigator?.locks
    return locks?locks.request('menumoir-drive-folder',work):work()
  }
  // Two devices can make a folder at the same moment, and Drive has no lock.
  // Whoever sees a second one takes back its own empty folder and tries later.
  async function yieldTo(created,same){
    const items=await query('drive',"("+journalFilter+" or ("+parentFilter+" and 'root' in parents)) and trashed = false")
    if(!items.some(f=>f.id!==created&&same(f)))return
    if(items.some(f=>f.parents?.[0]===created))throw race()
    await update(created,{trashed:true,appProperties:{menumoir:null,role:null,publisher:null}})
    await new Promise(resolve=>setTimeout(resolve,Math.random()*3000))
    throw Object.assign(Error('Another device is setting up the Menumoir folder.'),{retryable:true})
  }
  // Only relocate the original default folder. A manually organized journal
  // may have a parent outside drive.file access. Keep using its existing ID.
  async function organize(state,check){
    const {root}=state
    if(state.parent||state.parents.length!==1||root.name!=='Menumoir'||root.parents?.length!==1)return
    const original=root.parents[0]
    const topLevel=()=>query('drive',"("+journalFilter+" or ("+parentFilter+")) and 'root' in parents and trashed = false")
    const unchanged=f=>f.id===root.id&&f.name===root.name&&f.parents?.[0]===original&&
      f.appProperties?.role==='root'&&privateFolder(f)
    const current=await topLevel(),parents=current.filter(candidate)
    const parent=parents[0]
    if(!current.some(unchanged)||parents.length!==1||parent.id!==state.parents[0].id||!container(parent))return
    check()
    try{await move(root.id,original,parent.id)}catch{
      // Drive may have accepted the move even when the response was lost.
      check()
    }
    const fresh=await scan()
    if(fresh.root?.id!==root.id||state.journals.some(file=>!fresh.journals.some(f=>f.id===file.id)))throw await missing({...fresh,linked:new Set(state.journals.map(f=>f.id))})
    state.parent=fresh.parent
  }
  async function reconnect(state,check,interactive=true){
    if(state.root?.appProperties.publisher&&!state.parent)await restoreAccess(state,check,interactive)
    requireParent(state)
  }
  async function prepare(state,check,interactive=true){
    const folder=async(name,role,parent)=>{
      check()
      const id=await create(metadata(name,role,parent,folderType))
      return {id,name}
    }
    if(!state.root)await initialize(state,check)
    else await reconnect(state,check,interactive)
    state.bin??=await folder('Backups','backups',state.root.id)
    if(!state.hasGuide){
      check()
      const id=await upload(metadata('README.txt','guide',state.root.id,'text/plain'),guide)
      if(await readText(id)!==guide)throw Error('Could not verify the Drive instructions. Try Sync now.')
      state.hasGuide=true
    }
  }
  // Keep only opaque IDs in hidden metadata. A lost visible file must never
  // silently turn an existing journal into a new or incomplete journal.
  async function remember(state,id,check){
    if(state.linked.has(id))return
    check()
    await create({name:reference,parents:['appDataFolder'],appProperties:{...props('reference'),journal:id}})
    state.linked.add(id)
  }
  // The new copy is complete and linked. Stop looking for the files it replaced.
  async function forget(state,check){
    for(const link of state.links){
      if(!dead.has(link.appProperties?.journal)||!await absent(link.appProperties.journal))continue
      check()
      await remove(link.id)
    }
    dead.clear()
  }
  function snapshot(state,writer){
    const filename=state.journals.length?'Journal-'+writer+'.enc':'Journal.enc'
    const file=metadata(filename,'journal',state.root.id,'application/json')
    file.appProperties.writer=writer
    return file
  }
  function changes(state,writer){
    const file=metadata('Journal-'+writer+'-changes.enc','journal',state.root.id,'application/json')
    // Reserve the original writer ID for the checkpoint old clients update.
    Object.assign(file.appProperties,{writer:writer+'-tail',changes:'1'})
    return file
  }
  function chatSnapshot(state,writer){
    const file=metadata(state.chats.length?'Chats-'+writer+'.enc':'Chats.enc','chat',state.root.id,'application/json')
    file.appProperties.writer=writer
    return file
  }
  const backup=(state,name)=>metadata(name,'backup',state.bin.id,'application/json')
  return {scan,missing,forget,prepare,reconnect,requireParent,organize,remember,snapshot,changes,chatSnapshot,backup}
}
