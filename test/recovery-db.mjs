import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'

export function recoveryDB(){
  const db=new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../functions/password-recovery.sql',import.meta.url),'utf8'))
  let fail=false
  return {
    interrupt(){fail=true},
    rows(){return db.prepare('SELECT * FROM password_recovery').all()},
    prepare(sql){
      const stmt=db.prepare(sql)
      let values=[]
      return {bind(...v){values=v;return this},first(){
        if(fail&&/^UPDATE |^INSERT /.test(sql)){fail=false;throw Error('Synthetic database failure')}
        return stmt.get(...values)
      },run(){return {meta:stmt.run(...values)}}}
    },
    batch(statements){
      db.exec('BEGIN')
      try{
        const changes=statements.map((s,i)=>{
          if(fail&&i===1){fail=false;throw Error('Synthetic interrupted transaction')}
          return s.run()
        })
        db.exec('COMMIT')
        return changes
      }catch(error){db.exec('ROLLBACK');throw error}
    }
  }
}
