import {storeMediaFile,mediaFilePath} from '../server/media-store.js';
// One-time import of the private, typed PostgreSQL export made before migration.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {pool,migrate,transaction} from '../server/db.js';
const source=process.argv[2];
if(!source)throw new Error('Укажите путь к data.json, экспортированному из PostgreSQL.');
try{
 const snapshot=JSON.parse(await fs.readFile(source,'utf8'));await migrate();
 await transaction(async c=>{
  for(const name of Object.keys(snapshot)){
   if(!/^[a-z_]+$/.test(name))throw new Error('Недопустимое имя таблицы.');
   if(!['roles','statuses'].includes(name))assert.equal((await c.query(`SELECT count(*) n FROM "${name}"`)).rows[0].n,0,'Целевая база должна быть пустой.');
  }
  await c.query('PRAGMA defer_foreign_keys=ON');
  await c.query('DELETE FROM roles');await c.query('DELETE FROM statuses');
  for(const [name,rows] of Object.entries(snapshot))for(let row of rows){
   if(name==='media'&&row.data){const raw=row.data.base64!==undefined?Buffer.from(row.data.base64,'base64'):Buffer.from(row.data);row={...row,path:storeMediaFile(raw,row.mime).path};delete row.data;}
   const keys=Object.keys(row);assert.ok(keys.every(k=>/^[a-z_]+$/.test(k)));
   const values=Object.values(row).map(v=>v?.base64!==undefined?Buffer.from(v.base64,'base64'):v&&typeof v==='object'?JSON.stringify(v):v);
   await c.query(`INSERT INTO "${name}" (${keys.map(k=>`"${k}"`).join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')})`,values);
  }
 });
 const report={};
 for(const [name,rows] of Object.entries(snapshot)){
  let saved=(await pool.query(`SELECT * FROM "${name}"`)).rows;
  if(name==='media'&&rows.some(row=>'data' in row))saved=await Promise.all(saved.map(async({path:relative,...row})=>({...row,data:await fs.readFile(mediaFilePath(relative))})));
  assert.equal(saved.length,rows.length,name+': количество записей');
  const canonical=row=>JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,v?.base64!==undefined?v.base64:Buffer.isBuffer(v)?v.toString('base64'):typeof v==='boolean'?Number(v):v&&typeof v==='object'?JSON.stringify(v):v===null?null:String(v)])));
  // Compare all fields, including hashes, binary images and foreign keys.
  assert.deepEqual(saved.map(canonical).sort(),rows.map(canonical).sort(),name+': значения полей');
  report[name]=saved.length;
 }
 assert.deepEqual((await pool.query('PRAGMA foreign_key_check')).rows,[]);
 assert.equal((await pool.query('PRAGMA integrity_check')).rows[0].integrity_check,'ok');
 await fs.writeFile('work/sqlite-migration-report.json',JSON.stringify(report,null,2));
 console.log('Данные перенесены и сверены по всем полям. Пользователей:',report.users);
}finally{await pool.end();}
