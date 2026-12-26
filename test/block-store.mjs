// The block operations of src/local-journal.mjs over a Map.
export function blockStore(){
  const blocks=new Map(),salt=value=>JSON.parse(value).salt
  return {blocks,
    read:async ids=>ids.map(id=>blocks.get(id)),
    write:async rows=>rows.forEach(([id,value])=>blocks.set(id,value)),
    remove:async ids=>ids.forEach(id=>blocks.delete(id)),
    matching:async wanted=>[...blocks].filter(([,value])=>salt(value)===wanted),
    removeMatching:async salts=>{for(const [id,value] of [...blocks])if(salts.includes(salt(value)))blocks.delete(id)}}
}
