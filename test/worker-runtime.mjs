import {handle} from '../vip/worker.mjs'
export default {
  async test(){
    const origin='https://vip.example.org'
    const env={MEMBERSHIP_SECRET:'a'.repeat(64),DB:{prepare:()=>({bind:()=>({first:()=>true})})},OPENAI_API_KEY:'sk-'+'q'.repeat(30)}
    const post=(path,input,cookie='')=>{
      const body=JSON.stringify(input)
      return new Request(origin+'/api/'+path,{method:'POST',headers:{origin,'X-Member':'c'.repeat(64),Authorization:'Bearer '+cookie,'content-type':'application/json','content-length':String(body.length)},body})
    }
    const cookie=env.MEMBERSHIP_SECRET
    const result=await handle(post('estimate',{description:'Fictional banana'},cookie),env,async(url,options)=>{
      let request
      try{request=new Request(url,options)}catch(error){console.log(error.message);throw error}
      if(request.redirect!=='manual')throw Error('Worker must reject redirects')
      const text=JSON.stringify({food:true,name:'Fictional',notes:'',amounts:{kcal:105}})
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]})
    })
    const output=await result.json()
    if(output.amounts?.kcal!==105)throw Error(output.error||'Invalid result')
  }
}
