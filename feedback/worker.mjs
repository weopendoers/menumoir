const labels={bug:'Problem',suggestion:'Suggestion',other:'Other'}
const RETRY_DELAY=5*60*1000
const MAX_ATTEMPTS=3
// These errors report rejection before sending. Uncertain outcomes are never retried.
const retryable=new Set(['E_EMAIL_SENDING_NOT_READY','E_RATE_LIMIT_EXCEEDED'])

export async function deliverAlerts(env,now=Date.now()){
  const {FEEDBACK_DB:db,FEEDBACK_EMAIL:email,FEEDBACK_ALERT_TO:to,FEEDBACK_DASHBOARD_URL:url}=env
  if(!db||!email||!to||
     !/^https:\/\/dash\.cloudflare\.com\/[a-f0-9]{32}\/workers\/d1\/databases\/[a-f0-9-]{36}\/console$/.test(url))
    throw Error('Feedback email is not configured.')

  await db.prepare(`
    UPDATE feedback SET alert_state = 'unconfirmed'
    WHERE alert_state = 'sending' AND alert_due_at <= ?
  `).bind(now).run()

  // Claim rows before sending so overlapping invocations never email the same report.
  const {results}=await db.prepare(`
    UPDATE feedback
    SET alert_state = 'sending', alert_attempts = alert_attempts + 1, alert_due_at = ?1
    WHERE id IN (
      SELECT id FROM feedback WHERE alert_state = 'pending' AND alert_due_at <= ?2
      ORDER BY submitted_at LIMIT 20
    )
    RETURNING id, category, alert_attempts
  `).bind(now+RETRY_DELAY,now).all()

  await Promise.all(results.map(async ({id,category,alert_attempts:attempts})=>{
    const type=labels[category]
    let state='unconfirmed'
    try{
      const result=await email.send({
        from:'feedback@weopendoers.org',to,subject:'Menumoir feedback',
        text:'Feedback type: '+type+'\n\nView feedback in Cloudflare: '+url
      })
      if(result?.messageId)state='sent'
    }catch(error){
      if(retryable.has(error?.code))state=attempts<MAX_ATTEMPTS?'pending':'failed'
    }
    await db.prepare(`
      UPDATE feedback SET alert_state = ?, alert_due_at = ?
      WHERE id = ? AND alert_state = 'sending' AND alert_attempts = ?
    `).bind(state,state==='pending'?now+RETRY_DELAY:0,id,attempts).run()
  }))
}

export default {
  scheduled(_event,env,context){
    context.waitUntil(deliverAlerts(env))
  }
}
