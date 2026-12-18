import {DatabaseSync} from 'node:sqlite';
import {mediaFilePath} from '../server/media-store.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pool,databasePath} from '../server/db.js';
const target=path.resolve(process.argv[2]||path.join('backups','cake_factory-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite'));
try{
 if(target===databasePath)throw new Error('Резервная копия должна иметь другой путь.');
 if(await fs.stat(target).catch(()=>null))throw new Error('Файл назначения уже существует. Выберите новое имя.');
 await fs.mkdir(path.dirname(target),{recursive:true});
 await pool.query('VACUUM INTO $1',[target]);
 const snapshot=new DatabaseSync(target,{readOnly:true});
 try{
  if(snapshot.prepare('PRAGMA table_info(media)').all().some(column=>column.name==='path')){
   const directory=target+'.files';
   for(const row of snapshot.prepare('SELECT DISTINCT path FROM media').all()){
    const source=mediaFilePath(row.path),destination=path.join(directory,...row.path.split('/'));
    await fs.mkdir(path.dirname(destination),{recursive:true});await fs.copyFile(source,destination);
   }
   console.log('Файлы изображений: '+directory);
  }
 }finally{snapshot.close();}
 console.log('Резервная копия SQLite: '+target);
}finally{await pool.end();}
