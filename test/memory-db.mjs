import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
export function fixtureDB(){
  const db=new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../vip/schema.sql',import.meta.url),'utf8'))
  db.exec(readFileSync(new URL('../vip/yummary.sql',import.meta.url),'utf8'))
  db.exec(readFileSync(new URL('../vip/deletion.sql',import.meta.url),'utf8'))
  return {prepare(sql){
    const stmt=db.prepare(sql)
    let values=[]
    return {bind(...v){values=v;return this},first(){return stmt.get(...values)},run(){return {meta:stmt.run(...values)}}}
  },batch(list){
    db.exec('BEGIN')
    try{
      const results=list.map(s=>s.run())
      db.exec('COMMIT')
      return results
    }catch(error){db.exec('ROLLBACK');throw error}
  }}
}
