// Isolated, synthetic browser rehearsal. No Drive, API credentials or real requests.
import {createServer} from 'node:http'
import {extname} from 'node:path'
import {bundle} from '../build.mjs'
import {derive,seal,change} from '../src/core.mjs'
import {today,zone} from '../src/web/ui.mjs'
const host='127.0.0.1',port=Number(process.env.PORT||47966)
const origin='http://'+host+':'+port
const keys=await derive('Fictional chat')
const journal=await seal([
  change([],crypto.randomUUID(),{name:'Test oats',notes:'Breakfast',source:'manual',zone:zone(),local:today()+'T08:00',amounts:{kcal:185,protein:6}}),
  change([],'00000000-0000-4000-8000-000000000001',{type:'setting',kind:'goal',data:'Try more vegetables'}),
  change([],'00000000-0000-4000-8000-000000000002',{type:'setting',kind:'goals',data:{protein:80}})],keys)
const files=bundle('',output=>{
  output['index.html']=output['index.html'].replace(/connect-src [^;]+;/,"connect-src 'self';")
  output['api.mjs']=output['api.mjs'].replace('https://api.openai.com/v1/responses',origin+'/mock')
  output['app.mjs']=output['app.mjs'].replace('const accounts=profiles',`
    if(!localStorage.getItem(root))localStorage.setItem(root,JSON.stringify({mode:'local',blob:${JSON.stringify(journal)},writer:crypto.randomUUID()}))
    const accounts=profiles`).replace('const synced=new Set()', "ai.configure('sk-'+'q'.repeat(28));const synced=new Set()")
})
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.txt':'text/plain'}
export async function preview(req,res){
  if(req.headers.host!==host+':'+port)return res.writeHead(403).end()
  if(req.url==='/phone')return res.writeHead(200,{'Content-Type':'text/html'}).end(
    '<iframe title="Phone preview" width="360" height="700" src="/vip/#chat"></iframe>')
  const path=req.url==='/'?'index.html':req.url==='/vip/'?'vip/index.html':req.url.slice(1).split('?')[0]
  if(Object.hasOwn(files,path)&&types[extname(path)])
    return res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-cache'}).end(files[path])
  if(path==='mock'&&req.method==='POST'){
    let data=''
    for await(const chunk of req)data+=chunk
    const {input,stream}=JSON.parse(data)
    if(!stream)return res.writeHead(400).end()
    const content=input.at(-1).content,text=content[0].text
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
    const event=data=>res.write('data: '+JSON.stringify(data)+'\n\n')
    const rich=[
      '## Breakfast comparison\n\n**Oats', ' with yogurt** add *more protein*.\n',
      '1. Start with oats.\n   - Add berries.\n2. Compare the labels.\n\n',
      '| Meal | Energy | Protein | Fiber | Calcium | Sodium |\n',
      '| --- | ---: | ---: | ---: | ---: | ---: |\n',
      '| Oats | 185 kcal | 6 g | 4 g | 30 mg | 2 mg |\n',
      '| Oats + yogurt | 290 kcal | **16 g** | 4 g | 200 mg | 60 mg |\n\n',
      '> 仅为示例，实际数值请参考包装。\n\n---\n\n',
      '```json\n{"meal":"Oats",', '"protein":6}\n```\n\n',
      '[Example](https://example.org/) · [Blocked](javascript:alert(1)) · <img src=x onerror=alert(1)>'
    ]
    if(text.endsWith('interrupt')){
      event({type:'response.output_text.delta',delta:'**Partial**\n\n~~~json\n{"meal":'})
      return res.end()
    }
    const chunks=text.endsWith('format')?rich:text.endsWith('json')?['{"meal":"燕麦","id":9007199254740993}']:
      text.endsWith('wide')?['https://example.org/'+'a'.repeat(100)+'\n\n```text\n'+'0123456789'.repeat(20)+'\n```']:
      ['Simulated reply. ',(input.length-1)/2+' prior turns. ',content.length-1+' photos. ',
      text.includes('Test oats')?'Oats shared. ':'No oats. ',text.includes('Try more vegetables')?'Goal shared. ':'No goal. ',
      text.includes('dailyTargets')?'Targets shared.':'No targets.']
    for(const delta of chunks){
      if(res.destroyed)return
      event({type:'response.output_text.delta',delta})
      await new Promise(resolve=>setTimeout(resolve,text.includes('slow')?2500:100))
    }
    event({type:'response.completed'})
    return res.end()
  }
  res.writeHead(404).end()
}
if(import.meta.main)createServer(preview).listen(port,host,()=>console.log('Fictional chat preview at '+origin))
