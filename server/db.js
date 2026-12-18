import {convertedUnit,normalizeMaterialUnits} from './material-units.js';
import {storeMediaFile,removeMediaFile} from './media-store.js';
import {DatabaseSync} from 'node:sqlite';
import {AsyncLocalStorage} from 'node:async_hooks';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
dotenv.config({path:new URL('../.env',import.meta.url),quiet:true});
const root=path.resolve(import.meta.dirname,'..');
export const databasePath=path.resolve(root,process.env.SQLITE_PATH||'data/cake_factory.sqlite');
fs.mkdirSync(path.dirname(databasePath),{recursive:true});
const db=new DatabaseSync(databasePath);
// DELETE journal leaves one persistent database file after each committed transaction.
db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=10000;');
db.function('utc_now',()=>new Date().toISOString());
db.function('moscow_today',()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}));
db.function('lower',{deterministic:true},v=>v===null?null:String(v).toLowerCase());
db.function('age_months',value=>{if(!value)return null;const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}).split('-').map(Number);const d=value.split('-').map(Number);return (today[0]-d[0])*12+today[1]-d[1]-(today[2]<d[2]?1:0);});
const context=new AsyncLocalStorage();let tail=Promise.resolve();let closed=false;
async function exclusive(fn){const previous=tail;let unlock;tail=new Promise(resolve=>unlock=resolve);await previous;try{return await fn();}finally{unlock();}}
function bind(v){if(v===undefined||v===null)return null;if(typeof v==='boolean')return Number(v);if(v instanceof Date)return v.toISOString();if(Array.isArray(v))return JSON.stringify(v);return v;}
function query(sql,params=[]){
 try{
  const args=[];const text=sql.replace(/\$(\d+)/g,(_,n)=>{args.push(bind(params[Number(n)-1]));return '?';});
  const statement=db.prepare(text);
  const rows=statement.columns().length?statement.all(...args).map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array?Buffer.from(v):['active','passed','expired'].includes(k)?Boolean(v):v]))):null;
  if(rows)return {rows,rowCount:rows.length};
  const result=statement.run(...args);return {rows:[],rowCount:Number(result.changes)};
 }catch(error){
  if(error.message.includes('UNIQUE constraint'))error.code='23505';
  else if(error.message.includes('FOREIGN KEY constraint'))error.code='23503';
  else if(/CHECK constraint|NOT NULL constraint/.test(error.message))error.code='23514';
  throw error;
 }
}
const client={query:async(sql,params)=>query(sql,params),exec:sql=>db.exec(sql)};
export const pool={
 query(sql,params){return context.getStore()?client.query(sql,params):exclusive(()=>client.query(sql,params));},
 async end(){await exclusive(()=>{if(!closed){db.close();closed=true;}});}
};
export async function persistImage(c,name,mime,buffer){
 const file=storeMediaFile(buffer,mime);if(file.created)context.getStore()?.files.add(file.path);
 return (await c.query('INSERT INTO media(name,mime,path) VALUES($1,$2,$3) RETURNING id',[name,mime,file.path])).rows[0].id;
}
export async function transaction(fn){
 if(context.getStore())throw new Error('Вложенные транзакции запрещены.');
 return exclusive(()=>context.run({files:new Set()},async()=>{
  db.exec('BEGIN IMMEDIATE');
  try{const result=await fn(client);db.exec('COMMIT');return result;}
  catch(error){db.exec('ROLLBACK');for(const file of context.getStore().files){if(!query('SELECT 1 FROM media WHERE path=$1 LIMIT 1',[file]).rowCount)removeMediaFile(file);}throw error;}
 }));
}
export async function migrate(){await exclusive(async()=>{
 const binaryMedia=query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='media'").rowCount&&query('PRAGMA table_info(media)').rows.some(c=>c.name==='data');
 if(binaryMedia){const directory=path.join(path.dirname(databasePath),'backups');fs.mkdirSync(directory,{recursive:true});db.prepare('VACUUM INTO ?').run(path.join(directory,'media-before-files-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite'));}

 // Keep a full archive before removing legacy dimensions from recipes.
 if(query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_sizes'").rowCount&&query('SELECT 1 FROM product_sizes LIMIT 1').rowCount){
  const backupDirectory=path.join(path.dirname(databasePath),'backups');fs.mkdirSync(backupDirectory,{recursive:true});
  const backupPath=path.join(backupDirectory,'dimensions-before-orders-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite');
  db.prepare('VACUUM INTO ?').run(backupPath);
 }
 if(query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='materials'").rowCount&&query('SELECT unit FROM materials').rows.some(row=>convertedUnit(row.unit))){const directory=path.join(path.dirname(databasePath),'backups');fs.mkdirSync(directory,{recursive:true});db.prepare('VACUUM INTO ?').run(path.join(directory,'units-before-conversion-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite'));}
 db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;');
 try{
  db.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  if(binaryMedia){
   db.exec('CREATE TABLE media_files(id INTEGER PRIMARY KEY AUTOINCREMENT,mime TEXT NOT NULL,path TEXT NOT NULL,name TEXT NOT NULL)');
   for(const row of query('SELECT * FROM media ORDER BY id').rows){const file=storeMediaFile(row.data,row.mime);query('INSERT INTO media_files(id,mime,path,name) VALUES($1,$2,$3,$4)',[row.id,row.mime,file.path,row.name]);}
   db.exec('DROP TABLE media; ALTER TABLE media_files RENAME TO media');
  }
  const columns=query('PRAGMA table_info(equipment)').rows.map(x=>x.name);
  for(const [name,type] of Object.entries({name:"TEXT NOT NULL DEFAULT ''",wear:'TEXT',supplier_id:'INTEGER REFERENCES suppliers(id)',purchased_on:'TEXT',quantity:'INTEGER CHECK(quantity>=0)'})){
   if(!columns.includes(name))db.exec(`ALTER TABLE equipment ADD COLUMN ${name} ${type}`);
  }
  if(columns.includes('marking')){
   db.exec(`CREATE TABLE equipment_updated(id INTEGER PRIMARY KEY AUTOINCREMENT,type_id INTEGER NOT NULL REFERENCES equipment_types(id),description TEXT NOT NULL DEFAULT '',name TEXT NOT NULL DEFAULT '',wear TEXT,supplier_id INTEGER REFERENCES suppliers(id),purchased_on TEXT,quantity INTEGER CHECK(quantity>=0));
   INSERT INTO equipment_updated(id,type_id,description,name,wear,supplier_id,purchased_on,quantity)
   SELECT id,type_id,description,CASE WHEN trim(name)='' THEN marking WHEN name=marking OR trim(marking)='' THEN name ELSE name || ' (' || marking || ')' END,wear,supplier_id,purchased_on,quantity FROM equipment;
   DROP TABLE equipment; ALTER TABLE equipment_updated RENAME TO equipment;`);
  }
  const materialColumns=query('PRAGMA table_info(materials)').rows.map(x=>x.name);
  if(!materialColumns.includes('price_quantity'))db.exec('ALTER TABLE materials ADD COLUMN price_quantity NUMERIC NOT NULL DEFAULT 1 CHECK(price_quantity>0)');
  if(!materialColumns.includes('manufactured_on'))db.exec('ALTER TABLE materials ADD COLUMN manufactured_on TEXT');
  if(!query('PRAGMA table_info(products)').rows.some(c=>c.name==='instructions'))db.exec("ALTER TABLE products ADD COLUMN instructions TEXT NOT NULL DEFAULT ''");
  const productColumns=query('PRAGMA table_info(products)').rows.map(c=>c.name);
  if(!productColumns.includes('kind')){
   db.exec("ALTER TABLE products ADD COLUMN kind TEXT NOT NULL DEFAULT 'finished' CHECK(kind IN('finished','semifinished'))");
   db.exec("UPDATE products SET kind='semifinished' WHERE id IN(SELECT component_id FROM product_components)");
  }
  if(!productColumns.includes('is_catalog'))db.exec('ALTER TABLE products ADD COLUMN is_catalog INTEGER NOT NULL DEFAULT 1 CHECK(is_catalog IN(0,1))');
  if(!query('PRAGMA table_info(orders)').rows.some(c=>c.name==='specification_id')){
   db.exec('CREATE TABLE IF NOT EXISTS product_sizes(id INTEGER PRIMARY KEY AUTOINCREMENT,product_id INTEGER NOT NULL REFERENCES products(id),name TEXT NOT NULL,unit TEXT NOT NULL,value NUMERIC NOT NULL)');
   db.exec(`UPDATE products SET is_catalog=0 WHERE id IN(SELECT product_id FROM orders);
   CREATE TABLE orders_updated(id INTEGER PRIMARY KEY AUTOINCREMENT,number varchar(12) NOT NULL,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),name TEXT NOT NULL,product_id INTEGER REFERENCES products(id),specification_id INTEGER REFERENCES products(id),description TEXT NOT NULL DEFAULT '',customer_id INTEGER NOT NULL REFERENCES users(id),manager_id INTEGER REFERENCES users(id),status TEXT NOT NULL REFERENCES statuses(code),cost NUMERIC CHECK(cost>0),planned_on TEXT,paid NUMERIC NOT NULL DEFAULT 0 CHECK(paid>=0),version INTEGER NOT NULL DEFAULT 1);
   INSERT INTO orders_updated(id,number,created_at,name,product_id,description,customer_id,manager_id,status,cost,planned_on,paid,version)
   SELECT o.id,o.number,o.created_at,o.name,o.product_id,coalesce(p.description,''),o.customer_id,o.manager_id,o.status,o.cost,o.planned_on,o.paid,o.version FROM orders o LEFT JOIN products p ON p.id=o.product_id;
   INSERT OR IGNORE INTO order_media(order_id,media_id) SELECT o.id,pm.media_id FROM orders o JOIN product_media pm ON pm.product_id=o.product_id;
   INSERT INTO order_sizes(order_id,name,unit,value) SELECT o.id,s.name,s.unit,s.value FROM orders o JOIN product_sizes s ON s.product_id=o.product_id;
   DROP TABLE orders; ALTER TABLE orders_updated RENAME TO orders;
   CREATE INDEX orders_customer ON orders(customer_id);CREATE INDEX orders_manager ON orders(manager_id,status);`);
  }
  if(query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_sizes'").rowCount){
   // Preserve the order's own measurements; prefer its frozen recipe over the catalog.
   for(const source of ['product_id','specification_id'])db.exec(`INSERT INTO order_sizes(order_id,name,unit,value)
    SELECT o.id,s.name,s.unit,s.value FROM orders o JOIN product_sizes s ON s.product_id=o.${source}
    WHERE o.id IN(SELECT id FROM orders WHERE id NOT IN(SELECT order_id FROM order_sizes))`);
   db.exec('DROP TABLE product_sizes');
  }
  if(query('PRAGMA table_info(products)').rows.some(c=>c.name==='is_cake'))db.exec('ALTER TABLE products DROP COLUMN is_cake');
  if(!query("SELECT 1 FROM app_migrations WHERE name='material-batches'").rowCount){
   db.exec("INSERT INTO material_batches(material_id,quantity,manufactured_on,expires_on) SELECT id,quantity,manufactured_on,expires_on FROM materials; INSERT INTO app_migrations VALUES('material-batches');");
  }
  await normalizeMaterialUnits(client);
  if(query('PRAGMA foreign_key_check').rows.length)throw new Error('Нарушены связи базы данных. Миграция отменена.');
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}finally{db.exec('PRAGMA foreign_keys=ON');}
 if(binaryMedia)db.exec('VACUUM');
});}
