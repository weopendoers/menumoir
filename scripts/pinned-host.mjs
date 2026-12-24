// Included verbatim in the personal file. No filesystem routes or upstream proxy.
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'

export const documentPolicy="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'none'; manifest-src 'self'; worker-src 'self'"
const types={html:'text/html',mjs:'text/javascript',js:'text/javascript',css:'text/css',svg:'image/svg+xml',
  webmanifest:'application/manifest+json',png:'image/png',txt:'text/plain'}

export function pinnedServer({port,files,worker}){
  const host='127.0.0.1:'+port
  return createServer(({headers,method,url},response)=>{
    const name=url==='/'?'index.html':url.slice(1)
    if(headers.host!==host||headers.origin&&headers.origin!=='http://'+host||
      !['GET','HEAD'].includes(method)||!url.startsWith('/')||!Object.hasOwn(files,name)){
      response.writeHead(404).end()
      return
    }
    response.writeHead(200,{
      'Content-Type':types[name.split('.').pop()],
      'Content-Security-Policy':(name===worker?"default-src 'none'; connect-src 'self'":documentPolicy)+"; frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer','X-DNS-Prefetch-Control':'off','Cache-Control':'no-store'
    })
    response.end(method==='HEAD'?undefined:Buffer.from(files[name],'base64'))
  })
}

export function startPinned(payload,expected){
  if(createHash('sha256').update(payload).digest('hex')!==expected)throw Error('Damaged personal copy. Rebuild from your reviewed commit.')
  const data=JSON.parse(payload)
  const server=pinnedServer(data)
  server.on('error',()=>{
    console.error('Cannot open the pinned address. Check for another local process before retrying.')
    process.exitCode=1
  })
  server.listen(data.port,'127.0.0.1',()=>{
    console.log('Personal copy of Menumoir by OpenDoers · '+data.commit+'\nhttp://127.0.0.1:'+data.port+'/open-'+data.commit+'.html · Local only · Ctrl+C to stop')
  })
}
