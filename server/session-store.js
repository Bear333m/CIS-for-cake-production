import session from 'express-session';
import {pool} from './db.js';
export class SQLiteSessionStore extends session.Store {
 get(sid,callback){pool.query('SELECT sess FROM session WHERE sid=$1 AND expire>$2',[sid,new Date().toISOString()]).then(r=>callback(null,r.rows[0]?JSON.parse(r.rows[0].sess):null),callback);}
 set(sid,sess,callback=()=>{}){const expire=new Date(sess.cookie?.expires||Date.now()+28800000).toISOString();pool.query('INSERT INTO session(sid,sess,expire) VALUES($1,$2,$3) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess,expire=excluded.expire',[sid,JSON.stringify(sess),expire]).then(()=>callback(),callback);}
 destroy(sid,callback=()=>{}){pool.query('DELETE FROM session WHERE sid=$1',[sid]).then(()=>callback(),callback);}
 touch(sid,sess,callback=()=>{}){this.set(sid,sess,callback);}
 close(){}
}
