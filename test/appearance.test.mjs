import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const files=['web/style','ui','chat','web/food-guide','web/yummary','web/ai-features','web/usage-panel',
  'web/nutrient-progress','web/meal-flow','web/interaction']
const read=name=>readFile(new URL(`../src/${name}`,import.meta.url),'utf8')
const css=Object.fromEntries(await Promise.all(files.map(async f=>[f,(await read(f+'.css')).replace(/\/\*[\s\S]*?\*\//g,'')])))
const roots=[...css['web/style'].matchAll(/:root\{([^}]*)\}/g)].map(m=>m[1])
const names=block=>Object.fromEntries([...block.matchAll(/--([\w-]+):((?:url\("[^"]*"\)|[^;])+)/g)].map(m=>[m[1],m[2].trim()]))
const light=names(roots[0]),dark={...light,...names(roots[1])}

const rgb=hex=>{
  const h=hex.slice(1),full=h.length<5?[...h].map(c=>c+c).join(''):h
  return [0,2,4].map(i=>parseInt(full.slice(i,i+2),16))
}
const luminance=color=>{
  const [r,g,b]=color.map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
}
const contrast=(a,b)=>{
  const [hi,lo]=[a,b].map(c=>luminance(rgb(c))).sort((x,y)=>y-x)
  return (hi+.05)/(lo+.05)
}

test('the dark theme follows the system setting on screens only',()=>{
  assert.equal(roots.length,2)
  assert.match(roots[0],/color-scheme:light/)
  assert.match(roots[1],/color-scheme:dark/)
  assert.match(css['web/style'],/@media screen and \(prefers-color-scheme:dark\)\{:root\{/)
  for(const name of Object.keys(names(roots[1])))assert(name in light,`--${name} needs a light value`)
})

test('component styles use shared colour names in both themes',()=>{
  for(const [file,text] of Object.entries(css)){
    const rules=text.replace(/:root\{[^}]*\}/g,'')
    for(const [,property,value] of rules.matchAll(/(?<=[{;]\s*)([\w-]+)\s*:([^;{}]*)/g)){
      // Shadows are near-transparent, and one mask only uses black as opacity. The plate belongs to the artwork.
      if(property==='box-shadow'){assert.doesNotMatch(value,/\bwhite\b/,`${file}: ${value}`);continue}
      if(property==='mask-image'||property==='--plate')continue
      if(value.trim()==='#176642'&&property==='--green')continue
      assert.doesNotMatch(value,/#[\da-f]{3,8}\b|(?<![\w-])(?:white|black)(?![\w-])|rgba?\(/i,`${file}: ${property}:${value}`)
    }
    for(const [,name] of text.matchAll(/var\(--(\w[\w-]*)\)/g))
      assert(name in light||text.includes(`--${name}:`)||Object.values(css).some(t=>t.includes(`--${name}:`))||
        ['row','indent','days','reveal'].includes(name),`${file}: --${name} is not defined`)
  }
})

test('text colours meet WCAG AA on every surface they use',()=>{
  const surfaces=['bg','bar','surface','sheet','drawer','wash','pale','mint']
  const pairs=[
    ...['ink','soft','green','danger'].flatMap(text=>surfaces.map(on=>[text,on])),
    ...['bg','surface','bar'].map(on=>['muted',on]),
    ...['bar','surface','sheet','drawer'].map(on=>['muted-deep',on]),
    ['caution','warn-bg'],['danger','warn-bg'],['caution','surface'],['clay','bg'],['ink','warn-bg'],
    ['low','low-tint'],['high','high-tint'],['even','even-tint'],
    ['on-fill','fill'],['on-fill','fill-hover'],['on-fill','danger-fill'],['on-fill','danger-fill-hover'],['on-bubble','bubble'],
  ]
  for(const [theme,values] of Object.entries({light,dark}))for(const [text,on] of pairs){
    const ratio=contrast(values[text],values[on])
    assert(ratio>=4.5,`${theme}: --${text} on --${on} is ${ratio.toFixed(2)}`)
  }
  for(const on of surfaces)assert(contrast(dark.focus,dark[on])>=3,`dark focus ring on --${on}`)
  for(const mark of ['metric-1','metric-2','metric-3','metric-4','column','dot','dot-deep','meter','meter-alt'])
    assert(contrast(dark[mark],dark.surface)>=3,`dark --${mark} on a card`)
})

test('the browser bar matches the page background in both themes',async()=>{
  const page=await read('index.html')
  for(const [scheme,values] of Object.entries({light,dark}))
    assert(page.includes(`<meta name="theme-color" content="${values.bg}" media="(prefers-color-scheme: ${scheme})">`),scheme)
})

test('charts and progress bars take their colours from the theme',async()=>{
  assert.doesNotMatch(await read('web/overview.mjs'),/#[\da-f]{6}/i)
})

test('dark mode shows the approved artwork on a light plate',async()=>{
  const plate=css['web/style'].match(/--plate:(#[\da-f]+)/)[1]
  const icons=await readFile(new URL('../assets/icons.svg',import.meta.url),'utf8')
  for(const color of ['#176642','#172721']){
    assert(icons.includes(color))
    assert(contrast(color,plate)>=4.5)
  }
})
