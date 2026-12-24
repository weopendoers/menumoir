const MAX_BYTES=16384
const MAX_PER_MINUTE=30
const categories=new Set(['bug','suggestion','other'])
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const emailPattern=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i

const reply=(status,body,headers={})=>Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers
}})
const unavailable=()=>reply(503,{error:'Feedback is temporarily unavailable.'})
const received=()=>reply(201,{received:true})

async function readBody(body){
  if(!body)return null
  const reader=body.getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let bytes=0,text=''
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)return JSON.parse(text+decoder.decode())
      bytes+=value.byteLength
      if(bytes>MAX_BYTES)return null
      text+=decoder.decode(value,{stream:true})
    }
  }catch{
    return null
  }finally{
    void reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}

async function submit(request,db){
  if(request.method!=='POST')return reply(405,{error:'Method not allowed.'},{Allow:'POST'})
  const url=new URL(request.url)
  if(request.headers.get('Origin')!==url.origin)return reply(403,{error:'Origin not allowed.'})
  if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')
    return reply(415,{error:'Expected JSON.'})
  if(!db)return unavailable()
  if(Number(request.headers.get('Content-Length'))>MAX_BYTES)return reply(413,{error:'Message too large.'})

  const input=await readBody(request.body)
  if(!input||typeof input!=='object'||Array.isArray(input)||
     Object.keys(input).some(key=>!['id','category','message','email','build'].includes(key)))
    return reply(400,{error:'Invalid feedback.'})
  const {id,category,build}=input
  const message=typeof input.message==='string'?input.message.trim():''
  const email=typeof input.email==='string'?input.email.trim():input.email
  if(typeof id!=='string'||!uuid.test(id)||!categories.has(category)||
     !message||message.length>2000||message.includes('\0')||
     (email!==undefined&&(typeof email!=='string'||email.length>254||email&&!emailPattern.test(email)))||
     typeof build!=='string'||!/^[0-9a-f]{20}$/.test(build))
    return reply(400,{error:'Invalid feedback.'})

  const now=Date.now()
  // The insert and the shared submission limit use one database statement.
  const inserted=await db.prepare(`
    INSERT INTO feedback (id, category, message, email, build, submitted_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6
    WHERE (SELECT count(*) FROM feedback WHERE submitted_at > ?7) < ?8
    ON CONFLICT(id) DO NOTHING
    RETURNING id
  `).bind(id,category,message,email||null,build,now,now-60000,MAX_PER_MINUTE).first()
  if(inserted)return received()

  // A retry after a lost response acknowledges the original write.
  const existing=await db.prepare(`
    SELECT (category = ?2 AND message = ?3 AND email IS ?4 AND build = ?5) AS matches
    FROM feedback WHERE id = ?1
  `).bind(id,category,message,email||null,build).first()
  if(existing)return existing.matches?received():reply(409,{error:'Submission already used.'})
  return reply(429,{error:'Too many submissions. Try again shortly.'},{'Retry-After':'60'})
}

export const onRequest=({request,env})=>submit(request,env.FEEDBACK_DB).catch(unavailable)
