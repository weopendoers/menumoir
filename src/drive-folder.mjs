// Visible Drive files are identified by private app properties. A user-created
// folder with the same name or an imported backup is never a sync target.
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

export function visibleDrive({namespace,reference=namespace+' links',query,create,move,upload,readText}){
  // Keep the parent outside each journal generation and its deletion inventory.
  const journalFilter="appProperties has { key='menumoir' and value='"+namespace+"' }"
  const parentFilter="appProperties has { key='opendoers' and value='container' }"
  const privateFolder=f=>f.mimeType===folderType&&folderLink(f.id)&&f.ownedByMe===true&&f.shared===false
  const container=f=>f.appProperties?.opendoers==='container'&&f.name==='OpenDoers'&&privateFolder(f)
  const props=role=>({menumoir:namespace,role})
  const metadata=(name,role,parent,mimeType)=>({name,parents:[parent],mimeType,appProperties:props(role)})
  const missing=()=>Error('A linked Drive file is missing or moved. Restore the original Menumoir folder and files from Trash before syncing. Your local copy is unchanged.')
  async function scan(){
    const [items,links]=await Promise.all([
      query('drive',"("+journalFilter+" or ("+parentFilter+" and 'root' in parents)) and trashed = false"),
      query('appDataFolder',"trashed = false and name = '"+reference+"'")
    ])
    // Simultaneous first syncs can leave two empty containers. Pick the
    // same private one on every device, without deleting either folder.
    const parents=items.filter(container).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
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
    if(items.some(f=>f.appProperties?.opendoers==='container'&&f.id===root?.parents?.[0]&&!privateFolder(f)))
      throw Error('Sync paused. Keep the OpenDoers folder private and owned by you.')
    const parent=parents.find(f=>f.id===root?.parents?.[0])
    return {parents,parent,root,bin,journals,chats:byRole('chat'),linked,hasGuide:notes.length>0}
  }
  async function destination(state,check){
    if(state.parents.length)return state.parents[0]
    check()
    let id
    try{
      id=await create({name:'OpenDoers',parents:['root'],mimeType:folderType,appProperties:{opendoers:'container'}})
    }catch(error){
      if(!state.root)throw error
      check()
      return
    }
    const fresh=await scan()
    if(fresh.root?.id===state.root?.id&&fresh.parents[0]?.id===id)return fresh.parents[0]
    if(!state.root)throw Error('Could not verify one private OpenDoers folder. Check Google Drive and try Sync now.')
  }
  // Only relocate the original default folder. A manually organized journal
  // may have a parent outside drive.file access. Keep using its existing ID.
  async function organize(state,check){
    const {root}=state
    if(state.parent||root.name!=='Menumoir'||root.parents?.length!==1)return
    const original=root.parents[0]
    const topLevel=()=>query('drive',"("+journalFilter+" or "+parentFilter+") and 'root' in parents and trashed = false")
    const unchanged=f=>f.id===root.id&&f.name===root.name&&f.parents?.[0]===original&&
      f.appProperties?.role==='root'&&privateFolder(f)
    if(!(await topLevel()).some(unchanged))return
    const parent=await destination(state,check)
    if(!parent)return
    const current=await topLevel()
    if(!current.some(unchanged)||!current.some(f=>f.id===parent.id&&container(f)))return
    check()
    try{await move(root.id,original,parent.id)}catch{
      // Drive may have accepted the move even when the response was lost.
      check()
    }
    const fresh=await scan()
    if(fresh.root?.id!==root.id||state.journals.some(file=>!fresh.journals.some(f=>f.id===file.id)))throw missing()
    state.parent=fresh.parent
  }
  async function prepare(state,check){
    const folder=async(name,role,parent)=>{
      check()
      const id=await create(metadata(name,role,parent,folderType))
      return {id,name}
    }
    if(!state.root){
      state.parent=await destination(state,check)
      state.root=await folder('Menumoir','root',state.parent.id)
    }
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
  return {scan,prepare,organize,remember,snapshot,changes,chatSnapshot,backup}
}
