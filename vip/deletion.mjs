export const validOperation=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
export const validGeneration=n=>Number.isSafeInteger(n)&&n>=0
export const validMode=mode=>mode==='data'||mode==='account'

export const activeGeneration=`COALESCE((SELECT generation FROM account_deletions
  WHERE account_hash=? AND step='complete'),0)=?
  AND NOT EXISTS (SELECT 1 FROM account_deletions WHERE account_hash=? AND step<>'complete')`

async function current(db,id){
  const row=await db.prepare(`SELECT generation,operation_id AS operationId,mode,step
    FROM account_deletions WHERE account_hash=?`).bind(id).first()
  return row?{...row,state:row.step==='complete'?'complete':'pending'}:{generation:0,state:'active'}
}

export async function deletionControl(db,id,action,data,reply){
  if(action==='state')return reply(await current(db,id))
  const {operationId,generation,mode,lease}=data
  if(!validOperation(operationId)||!validGeneration(generation))return reply({error:'invalid_deletion'},400)

  if(action==='begin'){
    if(!validMode(mode)||!validGeneration(generation+1))return reply({error:'invalid_deletion'},400)
    await db.prepare(`INSERT INTO account_deletions(account_hash,generation,operation_id,mode,step)
      SELECT ?,?,?,?,'revoke-old' WHERE ?=0 OR EXISTS (
        SELECT 1 FROM account_deletions WHERE account_hash=? AND generation=?
      )
      ON CONFLICT(account_hash) DO UPDATE SET generation=excluded.generation,
        operation_id=excluded.operation_id,mode=excluded.mode,step='revoke-old'
      WHERE account_deletions.step='complete' AND account_deletions.generation=?
        AND account_deletions.operation_id<>excluded.operation_id`)
      .bind(id,generation+1,operationId,mode,generation,id,generation,generation).run()
    const state=await current(db,id)
    const matchesGeneration=state.generation===generation+1||state.state==='complete'&&state.generation===generation
    return state.operationId===operationId&&state.mode===mode&&matchesGeneration?
      reply(state):reply({error:'deletion_conflict'},409)
  }

  const state=await current(db,id)
  if(state.operationId!==operationId||state.generation!==generation)return reply({error:'deletion_expired'},401)
  if(action==='status'||state.step==='complete')return reply(state)
  if(!validOperation(lease))return reply({error:'invalid_deletion'},400)

  if(action==='lock'){
    const result=await db.prepare(`UPDATE account_deletions SET lease=?,lease_until=unixepoch()+180
      WHERE account_hash=? AND generation=? AND operation_id=? AND step<>'complete'
        AND (lease IS NULL OR lease_until<=unixepoch())`).bind(lease,id,generation,operationId).run()
    return reply({...await current(db,id),locked:result.meta.changes===1})
  }

  const ownsLease=`account_hash=? AND generation=? AND operation_id=? AND lease=? AND lease_until>unixepoch()`
  const args=[id,generation,operationId,lease]
  if(action==='unlock'){
    await db.prepare(`UPDATE account_deletions SET lease=NULL,lease_until=NULL WHERE ${ownsLease}`).bind(...args).run()
    return reply(await current(db,id))
  }
  if(action==='old-revoked'){
    const result=await db.prepare(`UPDATE account_deletions SET step='reauthorize' WHERE ${ownsLease} AND step='revoke-old'`).bind(...args).run()
    return result.meta.changes===1?reply(await current(db,id)):reply({error:'deletion_conflict'},409)
  }
  if(action==='drive-done'){
    const result=await db.prepare(`UPDATE account_deletions SET step='revoke' WHERE ${ownsLease} AND step='reauthorize'`).bind(...args).run()
    return result.meta.changes===1?reply(await current(db,id)):reply({error:'deletion_conflict'},409)
  }
  if(action==='complete'){
    const matching=`EXISTS (SELECT 1 FROM account_deletions WHERE ${ownsLease} AND step='revoke')`
    const work=[
      db.prepare(`DELETE FROM yummary_claims WHERE claim_hash IN
        (SELECT claim_hash FROM yummary_claim_accounts WHERE account_hash=?) AND ${matching}`).bind(id,...args)
    ]
    if(state.mode==='account')work.push(
      db.prepare(`INSERT INTO spent_invitations(code_hash) SELECT code_hash FROM invitations
        WHERE account_hash=? AND ${matching}`).bind(id,...args),
      db.prepare(`DELETE FROM invitations WHERE account_hash=? AND ${matching}`).bind(id,...args)
    )
    work.push(db.prepare(`UPDATE account_deletions SET step='complete',lease=NULL,lease_until=NULL
      WHERE ${ownsLease} AND step='revoke'`).bind(...args))
    const results=await db.batch(work)
    return results.at(-1).meta.changes===1?reply(await current(db,id)):reply({error:'deletion_conflict'},409)
  }
  return reply({error:'invalid_deletion'},400)
}
