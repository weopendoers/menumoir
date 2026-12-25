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

export function visibleDrive({namespace,reference=namespace+' links',query,create,move,selectParent,upload,readText}){
  // Keep the parent outside each journal generation and its deletion inventory.
  const journalFilter="appProperties has { key='menumoir' and value='"+namespace+"' }"
  const parentFilter="name = 'OpenDoers' and mimeType = '"+folderType+"'"
  const privateFolder=f=>f.mimeType===folderType&&folderLink(f.id)&&f.ownedByMe===true&&f.shared===false
  const candidate=f=>f.name==='OpenDoers'&&f.appProperties?.menumoir!==namespace
  const container=f=>candidate(f)&&privateFolder(f)&&!f.appProperties?.menumoir&&f.id!=='root'&&
    Array.isArray(f.parents)&&f.parents.length===1&&folderLink(f.parents[0])&&f.parents[0]!==f.id
  const changed=()=>Error('Drive setup changed. Check your OpenDoers folder in My Drive and try again.')
  const ambiguous=()=>Error('Multiple OpenDoers folders found in My Drive. Check for duplicates before syncing.')
  const unsafe=()=>Error('Sync paused. Keep the OpenDoers folder private and owned by you.')
  function requireParent(state){
    if(state.root?.appProperties?.publisher&&!state.parent)
      throw Error('Restore access to the original OpenDoers folder in My Drive and choose Sync now.')
  }
  const props=role=>({menumoir:namespace,role})
  const metadata=(name,role,parent,mimeType)=>({name,parents:[parent],mimeType,appProperties:props(role)})
  const missing=()=>Error('A linked Drive file is missing or moved. Restore the original Menumoir folder and files from Trash before syncing. Your local copy is unchanged.')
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
    for(const f of [...roots,...journals,...bins,...notes]){
      if(!folderLink(f.id)||f.ownedByMe!==true||f.shared!==false)
        throw Error('Sync paused. Keep the Menumoir folder and its files private and owned by you.')
      if(f!==root&&(!root||f.parents?.[0]!==root.id))throw missing()
    }
    if(roots.concat(bins).some(f=>f.mimeType!==folderType)||journals.some(f=>f.mimeType!=='application/json'))throw missing()
    const linked=new Set(links.map(f=>f.appProperties?.journal))
    for(const id of linked)if(!journals.some(f=>f.id===id))throw missing()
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
  async function initialize(state,check,interactive){
    const {parents,root}=state
    if(parents.length>1)throw ambiguous()
    if(parents.length&&!container(parents[0]))throw unsafe()
    if(!parents.length&&!interactive)throw Error('Choose Sync now to select your OpenDoers folder in My Drive.')
    check()
    const id=parents[0]?.id??await selectParent()
    check()
    if(!folderLink(id)||root&&root.appProperties.publisher!==id)
      throw Error('Choose the original OpenDoers folder directly in My Drive.')
    // Choosing a folder grants access but does not prove ownership or location.
    // Check the active grant again after the selection and any competing setup.
    async function bind(){
      const fresh=await scan()
      if(fresh.parents.length>1)throw ambiguous()
      const parent=fresh.parents[0]
      if(!parent||id!==parent.id||!container(parent))
        throw Error('Choose a private folder named OpenDoers directly in My Drive on this Google account.')
      if(revision(state)!==revision(fresh))throw changed()
      if(root){
        requireParent(fresh)
        state.parent=fresh.parent
        return
      }
      check()
      const fields=metadata('Menumoir','root',id,folderType)
      fields.appProperties.publisher=id
      const created=await create(fields)
      const saved=await scan()
      if(saved.root?.id!==created||saved.parent?.id!==id||saved.root.appProperties.publisher!==id)throw changed()
      state.root=saved.root
      state.parent=saved.parent
    }
    const locks=globalThis.navigator?.locks
    return locks?locks.request('menumoir-drive-folder',bind):bind()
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
    if(fresh.root?.id!==root.id||state.journals.some(file=>!fresh.journals.some(f=>f.id===file.id)))throw missing()
    state.parent=fresh.parent
  }
  async function reconnect(state,check,interactive=true){
    if(state.root?.appProperties.publisher&&!state.parent)await initialize(state,check,interactive)
    requireParent(state)
  }
  async function prepare(state,check,interactive=true){
    const folder=async(name,role,parent)=>{
      check()
      const id=await create(metadata(name,role,parent,folderType))
      return {id,name}
    }
    if(!state.root)await initialize(state,check,interactive)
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
  return {scan,prepare,reconnect,requireParent,organize,remember,snapshot,changes,chatSnapshot,backup}
}
