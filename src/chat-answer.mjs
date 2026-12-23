import {Lexer} from './marked.mjs'
import {esc} from './web/ui.mjs'

// Keep the model's number literals, key order and duplicate keys intact.
function prettyJSON(text){
  if(!/^\s*[[{]/.test(text))return
  try{JSON.parse(text)}catch{return}
  let depth=0
  const line=()=>'\n'+'  '.repeat(depth)
  return text.replace(/"(?:\\.|[^"\\])*"|\s+|\{\s*\}|\[\s*\]|[{}[\],:]/g,part=>{
    if(part==='{'||part==='['){
      if(++depth>32)throw Error('Deep JSON')
      return part+line()
    }
    if(part==='}'||part===']'){depth--;return line()+part}
    if(part===',')return ','+line()
    if(part===':')return ': '
    return part.startsWith('"')?part:part.trim()
  })
}

function codeBlock(text,lang='',json){
  const label=lang.split(/\s+/)[0].slice(0,32)
  return '<div class="chat-code" dir="ltr"><div><span>'+esc(json?'JSON':label||'Code')+
    '</span><button class="chat-copy" type="button" aria-live="polite">Copy</button></div>'+
    '<pre tabindex="0"><code>'+esc(json??text)+'</code></pre></div>'
}

function link(token){
  const label=tokens(token.tokens)
  const href=token.href
  if(!/^https?:\/\//i.test(href)||/[\s\\\u0000-\u001f]/.test(href)||!URL.canParse(href))return label
  const url=new URL(href)
  if(url.username||url.password)return label
  return '<a target="_blank" rel="noopener noreferrer" href="'+esc(url.href)+'">'+(label||esc(url.hostname))+'</a>'
}

function table(token){
  // GFM silently truncates surplus cells. Keep the source visible instead.
  for(const line of token.raw.trim().split('\n').slice(2)){
    const cells=line.trim().replace(/^\|/,'').replace(/\\\|/g,'').replace(/\|$/,'').split('|')
    if(cells.length>token.header.length)return plain(token.raw)
  }
  const row=(cells,tag)=>'<tr>'+cells.map(cell=>{
    const align=['right','center','left'].includes(cell.align)?' class="align-'+cell.align+'"':''
    return '<'+tag+align+'>'+tokens(cell.tokens)+'</'+tag+'>'
  }).join('')+'</tr>'
  return '<div class="chat-table" tabindex="0" role="region" aria-label="Reply table"><table><thead>'+
    row(token.header,'th')+'</thead><tbody>'+token.rows.map(c=>row(c,'td')).join('')+'</tbody></table></div>'
}

// Use the lexer only. Every tag and attribute is chosen here, never by the model.
const tokens=list=>list.map(format).join('')
const plain=text=>'<div class="chat-plain">'+esc(text)+'</div>'
function format(t){
  switch(t.type){
    case 'space':case 'def':return ''
    case 'text':return t.tokens?tokens(t.tokens):esc(t.text)
    case 'escape':return esc(t.text)
    case 'br':return '<br>'
    case 'hr':return '<hr>'
    case 'paragraph':return '<p>'+tokens(t.tokens)+'</p>'
    case 'heading':{
      const level=Math.min(6,t.depth+1)
      return '<h'+level+'>'+tokens(t.tokens)+'</h'+level+'>'
    }
    case 'blockquote':return '<blockquote>'+tokens(t.tokens)+'</blockquote>'
    case 'list':{
      const content=t.items.map(item=>'<li>'+tokens(item.tokens)+'</li>').join('')
      return t.ordered?'<ol start="'+Number(t.start)+'">'+content+'</ol>':'<ul>'+content+'</ul>'
    }
    case 'checkbox':return t.checked?'☑ ':'☐ '
    case 'strong':case 'em':case 'del':return '<'+t.type+'>'+tokens(t.tokens)+'</'+t.type+'>'
    case 'codespan':return '<code>'+esc(t.text)+'</code>'
    case 'code':return codeBlock(t.text,t.lang,!t.lang||/^json\b/i.test(t.lang)?prettyJSON(t.text):null)
    case 'table':return table(t)
    case 'link':return link(t)
    case 'image':return esc(t.text||t.raw)
    default:return t.block?plain(t.raw):esc(t.raw)
  }
}

export function answerHTML(text){
  // Bound work for outsized history entries and very dense tables.
  if(text.length>48000)return plain(text)
  if(text.includes('|')){
    // A short row is padded to the header width by the lexer.
    const lines=text.split('\n')
    if(lines.some(line=>(line.split('|').length-1)*lines.length>16000))return plain(text)
  }
  try{
    // A standalone JSON object can arrive in chunks that are not yet valid.
    const json=prettyJSON(text)
    if(json||/^\s*\{\s*"/.test(text))return codeBlock(text,'JSON',json)
    return tokens(Lexer.lex(text,{gfm:true,breaks:true}))||plain(text)
  }catch{return plain(text)}
}

export function renderAnswer(body,text){
  const template=document.createElement('template')
  template.innerHTML=answerHTML(text)
  // Keep completed blocks mounted while the rest of the answer streams.
  const next=template.content
  let index=0
  while(body.childNodes[index]?.isEqualNode(next.firstChild)){
    next.firstChild.remove()
    index++
  }
  const previous=body.childNodes[index]
  const scroll=previous?.querySelector?.('pre')?.scrollLeft||previous?.scrollLeft
  while(body.childNodes[index])body.lastChild.remove()
  body.append(next)
  const changed=body.childNodes[index]
  if(scroll&&changed)(changed.querySelector?.('pre')||changed).scrollLeft=scroll
}

export async function copyCode(button){
  const code=button.closest('.chat-code').querySelector('code')
  try{
    await navigator.clipboard.writeText(code.textContent)
    button.textContent='Copied'
  }catch{
    if(!button.isConnected)return
    window.getSelection()?.selectAllChildren(code)
    button.textContent='Copy manually'
  }
  setTimeout(()=>{button.textContent='Copy'},2000)
}
