import test from 'node:test'
import assert from 'node:assert/strict'
import {Server} from 'node:http'
import {bundle} from '../build.mjs'

test('offline server binds to loopback, disables sign-in and QA and serves unchanged local bytes under a second policy',async t=>{
  // Exercise the real request handler without a network listener.
  let handle
  t.mock.method(Server.prototype,'listen',function(port,host){
    assert.equal(port,47932)
    assert.equal(host,'127.0.0.1')
    handle=this.listeners('request')[0]
    return this
  })
  const {env,argv}=process
  try{
    process.argv=[...argv,'--offline']
    process.env={MENUMOIR_QA:'1',GOOGLE_CLIENT_ID:'ignored-in-offline-mode'}
    await import('../server.mjs')
    const request=(url,method='GET',host='127.0.0.1:47932')=>{
      const response={
        setHeader(name,value){this[name]=value},
        writeHead(status){this.status=status;return this},
        end(data){this.body=data}
      }
      handle({url,method,headers:{host}},response)
      return response
    }
    const site=bundle('')
    for(const [url,name] of [['/','index.html'],['/vip/','vip/index.html'],['/sw.js','sw.js'],['/client.mjs?asset=test','client.mjs']]){
      const result=request(url)
      assert.equal(result.status,200)
      assert.match(result['Content-Security-Policy'],/connect-src 'self';/)
      assert.equal(result.body,site[name])
    }
    for(const url of ['/qa/','/sandbox/','/scripts/read-backup.mjs','/journal.enc','/oauth/session'])assert.equal(request(url).status,404)
    assert.equal(request('/','POST').status,405)
    assert.equal(request('/','GET','example.org').status,403)
  }finally{process.env=env;process.argv=argv}
})
