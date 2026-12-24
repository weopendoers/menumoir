import {limits} from './web/photo-limits.mjs'
import {photoJpeg} from './web/meal-estimate.mjs'

export const dataURL=blob=>new Promise((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(reader.result)
  reader.onerror=()=>reject(Error('Cannot read photo.'))
  reader.readAsDataURL(blob)
})

// Temporary turns never enter IndexedDB or the replicated conversation.
export function chatPhotos(cache,resize=photoJpeg){
  const memory=new Map()
  async function save(owner,id,files,temporary){
    const thumbs=[]
    for(const file of files)thumbs.push(await resize(file,160))
    if(!temporary)return cache.put('chat',owner,id,files,thumbs)
    memory.set(id,{files,thumbs,size:[...files,...thumbs].reduce((n,f)=>n+f.size,0)})
    let total=0
    for(const [key,item] of [...memory].reverse()){
      if((total+=item.size)>limits.chat.bytes)memory.delete(key)
    }
  }
  async function read(owner,id,temporary,preview=false){
    if(temporary)return memory.get(id)?.[preview?'thumbs':'files']||[]
    return cache.get('chat',owner,id,preview).catch(()=>[])
  }
  return {save,read,reset:()=>memory.clear(),has:id=>memory.has(id)}
}
