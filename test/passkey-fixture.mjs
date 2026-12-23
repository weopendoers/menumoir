// Each simulated device provides a distinct credential and PRF result.
export function authenticator(seed=1){
  const rawId=new Uint8Array(24).fill(seed).buffer
  const calls=[]
  return {
    calls,
    async create({publicKey}){
      calls.push(publicKey)
      return {rawId,getClientExtensionResults:()=>({prf:{enabled:true}})}
    },
    async get({publicKey}){
      calls.push(publicKey)
      const data=new Uint8Array(37)
      data[32]=5
      const first=new Uint8Array(32).fill(seed).buffer
      return {rawId,response:{authenticatorData:data.buffer},getClientExtensionResults:()=>({prf:{results:{first}}})}
    }
  }
}
