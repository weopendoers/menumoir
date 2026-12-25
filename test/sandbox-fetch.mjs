// Loaded only by the local /sandbox/ app. Never fall back to a network transport.
globalThis.fetch=async (url,options)=>{
  if(url!=='https://api.openai.com/v1/responses'||options?.method!=='POST'||
      options.headers?.Authorization!=='Bearer sk-'+'x'.repeat(32))
    throw Error('This preview accepts only the placeholder OpenAI key for daily targets.')
  const body=JSON.parse(options.body)
  if(body.stream||body.text?.format?.name!=='daily_targets')throw Error('This preview only simulates daily targets.')
  const {references}=JSON.parse(body.input)
  const targets=Object.fromEntries(references.map(({key,reference})=>[key,reference]))
  const result={note:'Synthetic review only.',targets,reasons:[
    {key:'fiber',reason:'Test fiber.'},{key:'protein',reason:'Test protein.'}
  ]}
  return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]})
}
