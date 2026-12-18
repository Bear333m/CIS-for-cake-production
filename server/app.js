import {nextMaterialSku,skuPrefix} from './material-sku.js';
import {mediaFilePath} from './media-store.js';
import express from 'express';
import session from 'express-session';
import { SQLiteSessionStore } from './session-store.js';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { pool, transaction, persistImage } from './db.js';
import { HttpError, fail, ROLES, publicUser, graph, requirements, estimate, assertProductEditable, accessibleOrder, orderProduct, snapshotProduct } from './domain.js';
import {normalizeSizes} from '../public/cake-dimensions.js';
z.config(z.locales.ru());

const root=path.resolve(import.meta.dirname,'..');
const text=z.string().trim().min(1,'Заполните обязательные поля.').max(250);
const description=z.string().trim().max(10000).default('');
const id=z.coerce.number().int().positive();
const positive=z.coerce.number().finite().positive().max(100000000);
const nonnegative=z.coerce.number().finite().min(0).max(100000000);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,'Укажите дату.').refine(v=>!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Некорректная дата.');
const nullableId=id.nullable().default(null);
const nullableDate=date.nullable().default(null);
const image=z.object({name:text,data:z.string().max(8*1024*1024)});
const sizes=z.array(z.object({name:text,unit:text,value:positive})).max(1000).default([]).transform((rows,ctx)=>{try{return normalizeSizes(rows);}catch(error){ctx.addIssue({code:'custom',message:error.message});return z.NEVER;}});
const productSchema=z.object({name:text,kind:z.enum(['finished','semifinished']).optional(),description,instructions:z.string().trim().max(50000).optional(),version:id.optional()});
const compositionFields={materials:z.array(z.object({material_id:id,quantity:positive})).max(1000),components:z.array(z.object({component_id:id,quantity:z.coerce.number().int().positive().max(1000)})).max(1000),operations:z.array(z.object({name:text,equipment_type_id:nullableId,minutes:positive,description})).max(1000)};
const initialCompositionFields={materials:compositionFields.materials.default([]),components:compositionFields.components.default([]),operations:compositionFields.operations.default([])};
async function saveComposition(c,productId,values){
 for(const table of ['product_materials','product_components','operations'])await c.query(`DELETE FROM ${table} WHERE product_id=$1`,[productId]);
 for(const material of values.materials)await insert(c,'product_materials',{product_id:productId,...material});
 for(const child of values.components){fail(!(await c.query("SELECT 1 FROM products WHERE id=$1 AND kind='semifinished'",[child.component_id])).rowCount,'В состав можно включить только полуфабрикат.');await insert(c,'product_components',{product_id:productId,...child});}
 for(const [index,operation] of values.operations.entries())await insert(c,'operations',{product_id:productId,position:index+1,...operation});
 const products=await graph(c,productId);requirements(products,productId);
}
const credentials=z.object({login:text,password:z.string().min(1).max(200)});
const userFields={login:text,full_name:z.string().trim().max(250).default(''),email:z.union([z.string().email(),z.literal('')]).default('')};
function checkPassword(login,password) {
 fail(typeof password!=='string'||password.length<5||password.length>20||!/[A-ZА-ЯЁ]/u.test(password)||!/[a-zа-яё]/u.test(password)||password.toLowerCase().includes(login.toLowerCase()),'Пароль: 5–20 символов, заглавная и строчная буквы; пароль не должен содержать логин.');
}
const parse=(schema,value)=>schema.parse(value);
const allow=(...roles)=>(req,res,next)=>{ if(!req.user) return next(new HttpError(401,'Войдите в систему.')); if(!roles.includes(req.user.role)) return next(new HttpError(403,'Недостаточно прав.')); next(); };
const staff=allow(...ROLES.filter(x=>x!=='customer'));
async function insert(c,table,values) {
 const keys=Object.keys(values); return (await c.query(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')}) RETURNING *`,Object.values(values))).rows[0];
}
async function update(c,table,recordId,values) {
 const keys=Object.keys(values); const row=(await c.query(`UPDATE ${table} SET ${keys.map((k,i)=>`${k}=$${i+1}`).join(',')} WHERE id=$${keys.length+1} RETURNING *`,[...Object.values(values),recordId])).rows[0];
 fail(!row,'Запись не найдена.',404); return row;
}
async function saveImage(c,input) {
 const {name,data}=parse(image,input); let mime;
 fail(!/^[A-Za-z0-9+/]*={0,2}$/.test(data),'Некорректный файл изображения.');
 const buffer=Buffer.from(data,'base64');
 if(buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) mime='image/png';
 if(buffer[0]===255&&buffer[1]===216&&buffer[2]===255) mime='image/jpeg';
 if(['GIF87a','GIF89a'].includes(buffer.subarray(0,6).toString())) mime='image/gif';
 if(buffer.subarray(0,4).toString()==='RIFF'&&buffer.subarray(8,12).toString()==='WEBP') mime='image/webp';
 fail(!mime||buffer.length>5*1024*1024,'Допустимы PNG, JPEG, GIF, WebP размером до 5 МБ.');
 return persistImage(c,name,mime,buffer);
}
async function history(c,o,status,user,comment='') {
 await insert(c,'order_history',{order_id:o.id,old_status:o.status||null,new_status:status,user_id:user.id,comment});
}
function checkVersion(row,version) { fail(row.version!==version,'Запись уже изменена другим пользователем. Обновите страницу и повторите действие.',409); }
async function productPermission(c,user,productId) {
 if(['director','master'].includes(user.role)) return;
 const o=(await c.query('SELECT * FROM orders WHERE product_id=$1',[productId])).rows[0];
 fail(!o||!((user.role==='customer'&&o.customer_id===user.id&&o.status==='new')||(user.role==='client-manager'&&o.manager_id===user.id&&['new','specification'].includes(o.status))),'Изменение изображений этого изделия недоступно.',403);
}

export function createApp() {
 const app=express();
 app.disable('x-powered-by');
 app.use(helmet({contentSecurityPolicy:{directives:{'img-src':["'self'","data:"],'script-src':["'self'"],'style-src':["'self'","'unsafe-inline'"]}}}));
 app.use(express.json({limit:'12mb'}));

 fail(!process.env.SESSION_SECRET||process.env.SESSION_SECRET.length<32,'Настройте SESSION_SECRET.');
 const sessionStore=new SQLiteSessionStore();
 app.locals.sessionStore=sessionStore;
 app.use(session({name:'cake.sid',store:sessionStore,secret:process.env.SESSION_SECRET,resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'strict',secure:process.env.COOKIE_SECURE==='true',maxAge:8*60*60*1000}}));
 app.use('/api',async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  req.session.csrf ||= crypto.randomBytes(24).toString('hex');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)) {
   const token=req.get('X-CSRF-Token');
   if(token!==req.session.csrf) return next(new HttpError(403,'Сессия устарела. Обновите страницу.'));
   const origin=req.get('origin');
   if(origin&&origin!==`${req.protocol}://${req.get('host')}`) return next(new HttpError(403,'Недопустимый источник запроса.'));
  }
  if(req.session.userId) {
   const u=(await pool.query('SELECT * FROM users WHERE id=$1 AND active',[req.session.userId])).rows[0];
   if(u) req.user=publicUser(u); else delete req.session.userId;
  }
  next();
 });
 app.get('/api/session',async(req,res)=>res.json({user:req.user||null,csrf:req.session.csrf,setup:!(await pool.query('SELECT 1 FROM users LIMIT 1')).rowCount}));
 const createAccount=async(c,body,role)=>{
  const v=parse(z.object({...userFields,password:z.string()}),body); checkPassword(v.login,v.password);
  const {password,...rest}=v;
  return insert(c,'users',{...rest,role,password_hash:await bcrypt.hash(password,12)});
 };
 app.post('/api/setup',async(req,res)=>{
  const user=await transaction(async c=>{
   
   fail((await c.query('SELECT 1 FROM users LIMIT 1')).rowCount,'Первоначальная настройка уже выполнена.',409);
   return createAccount(c,req.body,'director');
  }); res.status(201).json(publicUser(user));
 });
 app.post('/api/register',async(req,res)=>{
  fail(!(await pool.query('SELECT 1 FROM users LIMIT 1')).rowCount,'Сначала создайте аккаунт директора.',409);
  res.status(201).json(publicUser(await transaction(c=>createAccount(c,req.body,'customer'))));
 });
 app.post('/api/login',async(req,res)=>{
  const v=parse(credentials,req.body); const key=crypto.createHash('sha256').update(req.ip).digest('hex');
  const result=await transaction(async c=>{
   await c.query('INSERT INTO login_attempts(key) VALUES($1) ON CONFLICT DO NOTHING',[key]);
   const attempt=(await c.query('SELECT * FROM login_attempts WHERE key=$1',[key])).rows[0];
   if(attempt.blocked_until&&new Date(attempt.blocked_until)>new Date()) return {blocked:Math.ceil((new Date(attempt.blocked_until)-Date.now())/1000)};
   const u=(await c.query('SELECT * FROM users WHERE lower(login)=lower($1) AND active',[v.login])).rows[0];
   const valid=await bcrypt.compare(v.password,u?.password_hash||'$2b$12$4O4ZSvZE5h7NlqY6.yQzTe8fcE7FTax3wM9nH4ROc.x5uzbfYZ3du');
   if(u&&valid) { await c.query('DELETE FROM login_attempts WHERE key=$1',[key]); return {user:u}; }
   const attempts=attempt.attempts+1;
   await c.query("UPDATE login_attempts SET attempts=$2,blocked_until=CASE WHEN $3 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now','+5 seconds') ELSE NULL END,updated_at=utc_now() WHERE key=$1",[key,attempts>=3?0:attempts,attempts>=3]);
   return {blocked:attempts>=3?5:0};
  });
  if(!result.user) throw new HttpError(result.blocked?429:401,result.blocked?'Три неверные попытки. Вход заблокирован на 5 секунд.':'Неверный логин или пароль.',{retryAfter:result.blocked});
  await new Promise((resolve,reject)=>req.session.regenerate(e=>e?reject(e):resolve()));
  req.session.userId=result.user.id; req.session.csrf=crypto.randomBytes(24).toString('hex');
  res.json({user:publicUser(result.user),csrf:req.session.csrf});
 });
 app.post('/api/logout',allow(...ROLES),async(req,res)=>{
  await new Promise((resolve,reject)=>req.session.destroy(e=>e?reject(e):resolve())); res.clearCookie('cake.sid'); res.json({ok:true});
 });
 app.get('/api/lookups',staff,async(req,res)=>{
  const tables=['roles','statuses','suppliers','material_types','tool_types','equipment_types','equipment','failure_reasons'];
  const result={}; for(const table of tables) result[table]=(await pool.query(`SELECT * FROM ${table} ORDER BY ${table==='roles'?'name':table==='statuses'?'position':'id'}`)).rows;
  result.customers=['director','client-manager'].includes(req.user.role)?(await pool.query("SELECT id,login,full_name,email FROM users WHERE role='customer' AND active ORDER BY full_name,login")).rows:[];
  result.managers=req.user.role==='director'?(await pool.query("SELECT id,coalesce(nullif(full_name,''),login) name FROM users WHERE role IN('director','client-manager') AND active ORDER BY name")).rows:[];
  res.json(result);
 });
 app.get('/api/users',allow('director','client-manager'),async(req,res)=>{
  const r=await pool.query(`SELECT id,login,full_name,email,role,active,photo_id FROM users ${req.user.role==='client-manager'?"WHERE role='customer'":''} ORDER BY id`); res.json(r.rows);
 });
 app.post('/api/users',allow('director','client-manager'),async(req,res)=>{
  const role=req.user.role==='client-manager'?'customer':parse(z.enum(ROLES),req.body.role);
  res.status(201).json(publicUser(await transaction(c=>createAccount(c,req.body,role))));
 });
 app.put('/api/users/:id',allow('director'),async(req,res)=>{
  const recordId=parse(id,req.params.id);
  const v=parse(z.object({...userFields,role:z.enum(ROLES),active:z.boolean(),password:z.string().optional(),photo:image.optional()}),req.body);
  res.json(await transaction(async c=>{
   
   fail(recordId===req.user.id&&(!v.active||v.role!=='director'),'Нельзя отключить свой аккаунт директора или изменить его роль.');
   const {password,photo,...values}=v;
   if(password) {checkPassword(v.login,password); values.password_hash=await bcrypt.hash(password,12);}
   if(photo) values.photo_id=await saveImage(c,photo);
   return publicUser(await update(c,'users',recordId,values));
  }));
 });
 app.put('/api/profile',allow(...ROLES),async(req,res)=>{
  const v=parse(z.object({full_name:z.string().trim().max(250),email:z.union([z.string().email(),z.literal('')]),old_password:z.string().optional(),password:z.string().optional(),photo:image.optional()}),req.body);
  res.json(await transaction(async c=>{
   const {old_password,password,photo,...values}=v;
   if(password) {
    const u=(await c.query('SELECT * FROM users WHERE id=$1',[req.user.id])).rows[0];
    fail(!old_password||!await bcrypt.compare(old_password,u.password_hash),'Текущий пароль неверен.');
    checkPassword(u.login,password); values.password_hash=await bcrypt.hash(password,12);
   }
   if(photo) values.photo_id=await saveImage(c,photo);
   return publicUser(await update(c,'users',req.user.id,values));
  }));
 });

 const dictionaries={
  suppliers:{schema:z.object({name:text,address:description,delivery_days:nonnegative}),write:['director','purchase-manager']},
  material_types:{schema:z.object({name:text,kind:z.enum(['ingredient','decoration'])}),write:['director','purchase-manager']},
  tool_types:{schema:z.object({name:text}),write:['director']},
  equipment_types:{schema:z.object({name:text}),write:['director']},
  equipment:{schema:z.object({name:text,type_id:id,description,wear:z.enum(['Новый','Небольшой','Средний','Сильный','Требует замены']),supplier_id:nullableId,purchased_on:date,quantity:z.coerce.number().int().min(0).max(10000000)}),write:['director']},
  failure_reasons:{schema:z.object({name:text}),write:['director','master']}
 };
 for(const [table,config] of Object.entries(dictionaries)) {
  app.get(`/api/catalog/${table}`,staff,async(req,res)=>res.json((await pool.query(table==='equipment'?'SELECT e.*,s.name supplier_name,age_months(e.purchased_on) age_months FROM equipment e LEFT JOIN suppliers s ON s.id=e.supplier_id ORDER BY e.id':`SELECT * FROM ${table} ORDER BY id`)).rows));
  app.post(`/api/catalog/${table}`,allow(...config.write),async(req,res)=>{const values=parse(config.schema,req.body);if(table==='equipment')fail(values.purchased_on>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}),'Дата приобретения не может быть в будущем.');res.status(201).json(await transaction(c=>insert(c,table,values)));});
  app.put(`/api/catalog/${table}/:id`,allow(...config.write),async(req,res)=>res.json(await transaction(async c=>{
   const recordId=parse(id,req.params.id),values=parse(config.schema,req.body);if(table==='equipment')fail(values.purchased_on>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}),'Дата приобретения не может быть в будущем.');
   if(table==='material_types') {
    
    fail((await c.query('SELECT 1 FROM materials WHERE type_id=$1 AND kind<>$2 LIMIT 1',[recordId,values.kind])).rowCount,'Нельзя изменить вид типа, используемого в материалах.');
   }
   return update(c,table,recordId,values);
  })));
  app.delete(`/api/catalog/${table}/:id`,allow(...config.write),async(req,res)=>{const r=await pool.query(`DELETE FROM ${table} WHERE id=$1 RETURNING id`,[parse(id,req.params.id)]); fail(!r.rowCount,'Запись не найдена.',404); res.json({ok:true});});
 }
 const materialSchema=z.object({kind:z.enum(['ingredient','decoration']),sku:text,name:text,type_id:id,unit:text,quantity:nonnegative,price:nonnegative,price_quantity:positive.default(1),manufactured_on:nullableDate,supplier_id:nullableId,expires_on:nullableDate,weight:nonnegative.nullable().optional(),gost:z.string().max(250).optional(),packing:z.string().max(250).optional(),description,photo:image.optional(),version:id.optional()});
 app.get('/api/materials',staff,async(req,res)=>{
  const clauses=[],params=[];
  const add=(sql,v)=>{params.push(v);clauses.push(sql.replace('?',`$${params.length}`));};
  if(req.query.kind) add('m.kind=?',parse(z.enum(['ingredient','decoration']),req.query.kind));
  if(req.query.type_id) add('m.type_id=?',parse(id,req.query.type_id));
  if(req.query.from) add('m.expires_on>=?',parse(date,req.query.from));
  if(req.query.to) add('m.expires_on<=?',parse(date,req.query.to));
  if(req.query.search) add("(lower(m.name) LIKE lower(?) OR lower(m.sku) LIKE lower($"+(params.length+1)+'))','%'+String(req.query.search).slice(0,250)+'%');
  const rows=(await pool.query(`SELECT m.*,s.name supplier_name,s.delivery_days,t.name type_name FROM materials m JOIN material_types t ON t.id=m.type_id LEFT JOIN suppliers s ON s.id=m.supplier_id ${clauses.length?'WHERE '+clauses.join(' AND '):''} ORDER BY m.name,m.id`,params)).rows;
  const quantities={}; for(const r of rows) quantities[r.unit]=(quantities[r.unit]||0)+r.quantity;
  res.json({rows,count:rows.length,quantities,cost:Math.round(rows.reduce((n,r)=>n+r.quantity*r.price/r.price_quantity,0)*100)/100});
 });
 const saveMaterial=async(req,res)=>{
  const {photo,version,...v}=parse(materialSchema,req.body);
  fail(v.manufactured_on&&v.expires_on&&v.expires_on<v.manufactured_on,'Дата срока годности не может быть раньше даты изготовления.');
  const result=await transaction(async c=>{
   
   const type=(await c.query('SELECT * FROM material_types WHERE id=$1',[v.type_id])).rows[0];
   fail(!type||type.kind!==v.kind,'Тип материала не соответствует справочнику.');
   let old=null;
   if(req.params.id) {
    old=(await c.query('SELECT * FROM materials WHERE id=$1',[parse(id,req.params.id)])).rows[0]; fail(!old,'Материал не найден.',404);
    checkVersion(old,version);v.version=old.version+1;if(req.catalogOnly)v.quantity=old.quantity;
    fail(old.kind!==v.kind,'Нельзя изменить вид материала.');
    fail(old.unit!==v.unit&&((await c.query('SELECT 1 FROM product_materials WHERE material_id=$1',[old.id])).rowCount||(await c.query('SELECT 1 FROM material_batches WHERE material_id=$1 AND quantity>0',[old.id])).rowCount),'Единица измерения используется в спецификации.');
   }
   if(req.catalogOnly){
    if(v.sku==='__AUTO__')v.sku=await nextMaterialSku(c,v.kind);
    fail((!old||v.sku!==old.sku)&&!(new RegExp('^'+skuPrefix(v.kind)+'[0-9]{3}$')).test(v.sku),'Артикул должен иметь формат '+skuPrefix(v.kind)+'ххх, где ххх — три цифры.');
    fail((await c.query('SELECT 1 FROM materials WHERE sku=$1 AND id<>$2',[v.sku,old?.id||0])).rowCount,'Этот артикул уже занят. Выберите другой номер.',409);
   }
   if(photo) v.photo_id=await saveImage(c,photo);
   const r=old?await update(c,'materials',old.id,v):await insert(c,'materials',v);
   if(!req.catalogOnly){
    const batches=(await c.query('SELECT * FROM material_batches WHERE material_id=$1',[r.id])).rows;
    fail(batches.length>1&&(v.quantity!==old.quantity||v.manufactured_on!==old.manufactured_on||v.expires_on!==old.expires_on),'Изменяйте остатки и даты в карточке конкретной партии.');
    if(batches.length<=1){const data={material_id:r.id,quantity:v.quantity,manufactured_on:v.manufactured_on,expires_on:v.expires_on};if(batches.length)await update(c,'material_batches',batches[0].id,{...data,version:batches[0].version+1});else await insert(c,'material_batches',data);}
   }
   if(!req.catalogOnly&&v.quantity!==(old?.quantity||0)) await insert(c,'stock_movements',{material_id:r.id,material_name:r.name,material_sku:r.sku,delta:v.quantity-(old?.quantity||0),user_id:req.user.id});
   return r;
  }); res.status(req.params.id?200:201).json(result);
 };
 app.post('/api/materials',allow('director','purchase-manager'),saveMaterial);
 app.put('/api/materials/:id',allow('director','purchase-manager'),saveMaterial);
 app.delete('/api/materials/:id',allow('director','purchase-manager'),async(req,res)=>{
  await transaction(async c=>{
   const materialId=parse(id,req.params.id); const m=(await c.query('SELECT * FROM materials WHERE id=$1',[materialId])).rows[0];
   fail(!m,'Материал не найден.',404); fail(m.quantity!==0,'Удалять можно только позиции с нулевым остатком.');
   await c.query('DELETE FROM materials WHERE id=$1',[materialId]);
  }); res.json({ok:true});
 });
 const catalogSchema=materialSchema.omit({quantity:true,manufactured_on:true,expires_on:true}).extend({sku:z.string().trim().optional(),unit:z.enum(['шт','кг','л'])});
 app.get('/api/material-catalog/next-sku',allow('director','purchase-manager'),async(req,res)=>{const kind=parse(z.enum(['ingredient','decoration']),req.query.kind);res.json({sku:await nextMaterialSku(pool,kind)});});
 app.get('/api/material-catalog',staff,async(req,res)=>res.json((await pool.query('SELECT m.id,m.kind,m.sku,m.name,m.type_id,m.unit,m.price,m.price_quantity,m.supplier_id,m.description,m.photo_id,m.version,t.name type_name,s.name supplier_name,s.delivery_days FROM materials m JOIN material_types t ON t.id=m.type_id LEFT JOIN suppliers s ON s.id=m.supplier_id ORDER BY m.name,m.id')).rows));
 for(const method of ['post','put'])app[method]('/api/material-catalog'+(method==='put'?'/:id':''),allow('director','purchase-manager'),async(req,res)=>{
  const values=parse(catalogSchema,req.body);req.catalogOnly=true;
  const old=req.params.id?(await pool.query('SELECT * FROM materials WHERE id=$1',[parse(id,req.params.id)])).rows[0]:null;
  fail(req.params.id&&!old,'Продукт не найден.',404);
  req.body={...values,sku:values.sku||'__AUTO__',quantity:old?.quantity||0,manufactured_on:old?.manufactured_on||null,expires_on:old?.expires_on||null};return saveMaterial(req,res);
 });
 const batchSchema=z.object({material_id:id,quantity:nonnegative,manufactured_on:nullableDate,expires_on:nullableDate,version:id.optional()});
 app.get('/api/material-batches',staff,async(req,res)=>{
  const rows=(await pool.query('SELECT m.*,b.id,b.material_id,b.quantity,b.manufactured_on,b.expires_on,b.version,t.name type_name,s.name supplier_name,s.delivery_days FROM material_batches b JOIN materials m ON m.id=b.material_id JOIN material_types t ON t.id=m.type_id LEFT JOIN suppliers s ON s.id=m.supplier_id ORDER BY m.name,b.expires_on NULLS LAST,b.id')).rows;
  const filtered=rows.filter(row=>(!req.query.kind||row.kind===req.query.kind)&&(!req.query.type_id||row.type_id===Number(req.query.type_id))&&(!req.query.from||row.expires_on&&row.expires_on>=req.query.from)&&(!req.query.to||row.expires_on&&row.expires_on<=req.query.to)&&(!req.query.search||(row.name+' '+row.sku).toLowerCase().includes(String(req.query.search).toLowerCase())));
  res.json({rows:filtered,count:filtered.length,cost:Math.round(filtered.reduce((sum,row)=>sum+row.quantity*row.price/row.price_quantity,0)*100)/100});
 });
 for(const method of ['post','put'])app[method]('/api/material-batches'+(method==='put'?'/:id':''),allow('director','purchase-manager'),async(req,res)=>{
  const {version,...v}=parse(batchSchema,req.body);fail(v.manufactured_on&&v.expires_on&&v.expires_on<v.manufactured_on,'Срок годности не может предшествовать дате изготовления.');
  res.status(method==='post'?201:200).json(await transaction(async c=>{
   const material=(await c.query('SELECT * FROM materials WHERE id=$1',[v.material_id])).rows[0];fail(!material,'Выберите продукт из каталога.');
   const old=req.params.id?(await c.query('SELECT * FROM material_batches WHERE id=$1',[parse(id,req.params.id)])).rows[0]:null;
   if(req.params.id){fail(!old,'Партия не найдена.',404);checkVersion(old,version);fail(old.material_id!==v.material_id,'Для существующей партии нельзя заменить продукт.');}
   const result=old?await update(c,'material_batches',old.id,{...v,version:old.version+1}):await insert(c,'material_batches',v);
   const delta=v.quantity-(old?.quantity||0);if(delta)await insert(c,'stock_movements',{material_id:v.material_id,material_name:material.name,material_sku:material.sku,delta,user_id:req.user.id});return result;
  }));
 });
 app.delete('/api/material-batches/:id',allow('director','purchase-manager'),async(req,res)=>{await transaction(async c=>{const batch=(await c.query('SELECT * FROM material_batches WHERE id=$1',[parse(id,req.params.id)])).rows[0];fail(!batch,'Партия не найдена.',404);fail(batch.quantity!==0,'Удалять можно только партии с нулевым остатком.');await c.query('DELETE FROM material_batches WHERE id=$1',[batch.id]);});res.json({ok:true});});
 const toolSchema=z.object({name:text,description,type_id:id,wear:z.enum(['Новый','Небольшой','Средний','Сильный','Требует замены']),supplier_id:nullableId,purchased_on:date,quantity:z.coerce.number().int().min(0).max(10000000)});
 app.get('/api/tools',allow('director','master'),async(req,res)=>res.json((await pool.query('SELECT t.*,tt.name type_name,s.name supplier_name,age_months(t.purchased_on) age_months FROM tools t JOIN tool_types tt ON tt.id=t.type_id LEFT JOIN suppliers s ON s.id=t.supplier_id ORDER BY t.id')).rows));
 for(const method of ['post','put']) app[method]('/api/tools'+(method==='put'?'/:id':''),allow('director'),async(req,res)=>{
  const v=parse(toolSchema,req.body); fail(v.purchased_on>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}),'Дата приобретения не может быть в будущем.');
  res.status(method==='post'?201:200).json(await transaction(c=>method==='post'?insert(c,'tools',v):update(c,'tools',parse(id,req.params.id),v)));
 });
 app.delete('/api/tools/:id',allow('director'),async(req,res)=>{const r=await pool.query('DELETE FROM tools WHERE id=$1 RETURNING id',[parse(id,req.params.id)]);fail(!r.rowCount,'Инструмент не найден.',404);res.json({ok:true});});

 app.get('/api/products',allow(...ROLES),async(req,res)=>res.json((await pool.query(req.user.role==='customer'?'SELECT id,name,description,kind FROM products WHERE is_catalog=1 ORDER BY id':'SELECT p.* FROM products p WHERE is_catalog=1 ORDER BY p.id')).rows));
 app.post('/api/products',allow('director','master'),async(req,res)=>{
  const {images,materials,components,operations,...v}=parse(productSchema.extend({...initialCompositionFields,images:z.array(image).max(10).default([])}),req.body); delete v.version;
  res.status(201).json(await transaction(async c=>{ const p=await insert(c,'products',v);await saveComposition(c,p.id,{materials,components,operations});for(const input of images){const mediaId=await saveImage(c,input);await insert(c,'product_media',{product_id:p.id,media_id:mediaId});}return p; }));
 });
 app.delete('/api/products/:id',allow('master'),async(req,res)=>{
  await transaction(async c=>{const productId=parse(id,req.params.id);await assertProductEditable(c,productId);const r=await c.query('DELETE FROM products WHERE id=$1 RETURNING id',[productId]);fail(!r.rowCount,'Изделие не найдено.',404);});res.json({ok:true});
 });
 app.get('/api/products/:id',allow(...ROLES),async(req,res)=>{
  const productId=parse(id,req.params.id);
  if(req.user.role==='customer') fail(!(await pool.query('SELECT 1 FROM orders WHERE product_id=$1 AND customer_id=$2',[productId,req.user.id])).rowCount,'Нет доступа к изделию.',403);
  const p=(await pool.query('SELECT * FROM products WHERE id=$1',[productId])).rows[0];fail(!p,'Изделие не найдено.',404);
  p.images=(await pool.query('SELECT m.id,m.name FROM media m JOIN product_media pm ON pm.media_id=m.id WHERE pm.product_id=$1 ORDER BY m.id',[productId])).rows;
  p.materials=(await pool.query('SELECT pm.*,m.name,m.unit,m.kind FROM product_materials pm JOIN materials m ON m.id=pm.material_id WHERE pm.product_id=$1',[productId])).rows;
  p.components=(await pool.query('SELECT pc.*,p.name FROM product_components pc JOIN products p ON p.id=pc.component_id WHERE pc.product_id=$1',[productId])).rows;
  p.operations=(await pool.query('SELECT * FROM operations WHERE product_id=$1 ORDER BY position',[productId])).rows;
  res.json(p);
 });
 app.put('/api/products/:id',allow('director','master'),async(req,res)=>{
  const productId=parse(id,req.params.id);
  const v=parse(productSchema.extend({version:id,images:z.array(image).max(10).default([]),deleted_image_ids:z.array(id).max(30).default([]),...compositionFields}),req.body);
  res.json(await transaction(async c=>{
   if(req.user.role!=='director')await assertProductEditable(c,productId);
   const old=(await c.query('SELECT * FROM products WHERE id=$1',[productId])).rows[0];fail(!old,'Изделие не найдено.',404);checkVersion(old,v.version);
   if(v.kind==='finished')fail((await c.query('SELECT 1 FROM product_components WHERE component_id=$1 LIMIT 1',[productId])).rowCount,'Этот полуфабрикат используется в составе изделия.');
   if(v.kind==='semifinished')fail((await c.query('SELECT 1 FROM orders WHERE specification_id=$1 OR product_id=$1 LIMIT 1',[productId])).rowCount,'Спецификация готового изделия используется в заказе.');
   const p=await update(c,'products',productId,{name:v.name,description:v.description,...(v.kind?{kind:v.kind}:{}),...(v.instructions!==undefined?{instructions:v.instructions}:{}),version:old.version+1});
   await saveComposition(c,p.id,v);
   for(const mediaId of new Set(v.deleted_image_ids)){const removed=await c.query('DELETE FROM product_media WHERE product_id=$1 AND media_id=$2 RETURNING media_id',[p.id,mediaId]);fail(!removed.rowCount,'Изображение не найдено в этой спецификации.');}
   fail((await c.query('SELECT 1 FROM product_media WHERE product_id=$1',[p.id])).rowCount+v.images.length>30,'Не более 30 изображений на изделие.');for(const input of v.images){const mediaId=await saveImage(c,input);await insert(c,'product_media',{product_id:p.id,media_id:mediaId});}
   return p;
  }));
 });
 app.post('/api/products/:id/images',allow('director','master'),async(req,res)=>res.status(201).json(await transaction(async c=>{
  const productId=parse(id,req.params.id); await productPermission(c,req.user,productId);if(req.user.role!=='director')await assertProductEditable(c,productId);
  fail((await c.query('SELECT 1 FROM product_media WHERE product_id=$1',[productId])).rowCount>=30,'Не более 30 изображений на изделие.');
  const mediaId=await saveImage(c,req.body);await insert(c,'product_media',{product_id:productId,media_id:mediaId});return {id:mediaId};
 })));
 app.delete('/api/products/:id/images/:mediaId',allow('director','master'),async(req,res)=>{
  await transaction(async c=>{const productId=parse(id,req.params.id);await productPermission(c,req.user,productId);if(req.user.role!=='director')await assertProductEditable(c,productId);await c.query('DELETE FROM product_media WHERE product_id=$1 AND media_id=$2',[productId,parse(id,req.params.mediaId)]);});res.json({ok:true});
 });
 app.get('/api/media/:id',allow(...ROLES),async(req,res)=>{
  const mediaId=parse(id,req.params.id);
  if(req.user.role==='customer') {
   const access=await pool.query('SELECT 1 FROM product_media pm JOIN orders o ON o.product_id=pm.product_id WHERE pm.media_id=$1 AND o.customer_id=$2 UNION SELECT 1 FROM order_media om JOIN orders o ON o.id=om.order_id WHERE om.media_id=$1 AND o.customer_id=$2 UNION SELECT 1 FROM users WHERE id=$2 AND photo_id=$1',[mediaId,req.user.id]);
   fail(!access.rowCount,'Нет доступа к изображению.',403);
  }
  const m=(await pool.query('SELECT * FROM media WHERE id=$1',[mediaId])).rows[0]; fail(!m,'Изображение не найдено.',404);res.type(m.mime).sendFile(mediaFilePath(m.path),{dotfiles:'deny'},error=>{if(error&&!res.headersSent)res.status(error.status===404?404:500).json({error:'Файл изображения недоступен.'});});
 });

 app.get('/api/orders',allow(...ROLES),async(req,res)=>{
  const params=[],where=[];
  if(req.user.role==='customer') {params.push(req.user.id);where.push('o.customer_id=$1');}
  if(req.user.role==='client-manager') {params.push(req.user.id);where.push("(o.status='new' OR o.manager_id=$1)");}
  if(req.user.role==='purchase-manager') where.push("o.status='procurement'");
  if(req.user.role==='master') where.push("o.status IN('production','quality')");
  const groups={new:['new','specification','confirmation'],current:['procurement','production','quality'],completed:['ready','completed'],cancelled:['cancelled']};
  if(req.query.group) {fail(!groups[req.query.group],'Неверный фильтр.');params.push(groups[req.query.group]);where.push(`o.status IN (SELECT value FROM json_each($${params.length}))`);}
  const rows=(await pool.query(`SELECT o.*,u.full_name customer_name,u.login customer_login,m.full_name manager_name,m.login manager_login,s.name status_name FROM orders o JOIN users u ON u.id=o.customer_id LEFT JOIN users m ON m.id=o.manager_id JOIN statuses s ON s.code=o.status ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY o.id DESC`,params)).rows;
  res.json(rows);
 });
 const orderSchema=z.object({name:text,description,sizes,cost:positive.optional(),planned_on:nullableDate.optional(),paid:nonnegative.optional(),manager_id:nullableId.optional(),specification_id:nullableId,customer_id:id.optional(),images:z.array(image).max(10).default([])});
 async function validSpecification(c,specId){if(specId)fail(!(await c.query("SELECT 1 FROM products WHERE id=$1 AND is_catalog=1 AND kind='finished'",[specId])).rowCount,'Выберите спецификацию готового изделия из каталога.');}
 async function replaceOrderSizes(c,orderId,rows){await c.query('DELETE FROM order_sizes WHERE order_id=$1',[orderId]);for(const item of rows)await insert(c,'order_sizes',{order_id:orderId,...item});}
 app.get('/api/orders/:id',allow(...ROLES),async(req,res)=>{
  const o=await accessibleOrder(pool,req.user,parse(id,req.params.id));
  o.images=(await pool.query('SELECT m.id,m.name FROM order_media om JOIN media m ON m.id=om.media_id WHERE om.order_id=$1 ORDER BY m.id',[o.id])).rows;
  o.sizes=(await pool.query('SELECT name,unit,value FROM order_sizes WHERE order_id=$1 ORDER BY id',[o.id])).rows;
  o.specification_name=orderProduct(o)?(await pool.query('SELECT name FROM products WHERE id=$1',[orderProduct(o)])).rows[0]?.name:null;
  res.json(o);
 });
 app.post('/api/orders',allow('director','customer','client-manager'),async(req,res)=>{
  const v=parse(orderSchema,req.body);
  res.status(201).json(await transaction(async c=>{
   const customerId=req.user.role==='customer'?req.user.id:v.customer_id;
   const customer=(await c.query("SELECT * FROM users WHERE id=$1 AND role='customer' AND active",[customerId])).rows[0];fail(!customer,'Выберите существующего заказчика.');
   await validSpecification(c,v.specification_id);
   const counter=(await c.query("INSERT INTO daily_counters(day,value) VALUES(moscow_today(),1) ON CONFLICT(day) DO UPDATE SET value=daily_counters.value+1 RETURNING value,strftime('%d%m%Y',day) AS date_code")).rows[0];
   const words=customer.full_name.trim().split(/\s+/);const initials=(words[0]?.[0]||'_')+(words[1]?.[0]||'_');
   const status=req.user.role==='customer'?'new':'specification';
   const o=await insert(c,'orders',{number:counter.date_code+initials.toUpperCase()+String((counter.value-1)%99+1).padStart(2,'0'),name:v.name,description:v.description,customer_id:customerId,manager_id:['director','client-manager'].includes(req.user.role)?req.user.id:null,specification_id:v.specification_id,status});
   await replaceOrderSizes(c,o.id,v.sizes);
   for(const input of v.images){const mediaId=await saveImage(c,input);await insert(c,'order_media',{order_id:o.id,media_id:mediaId});}
   await history(c,{id:o.id},status,req.user,'Заказ создан.');return o;
  }));
 });
 app.put('/api/orders/:id',allow('director','customer','client-manager'),async(req,res)=>{
  const v=parse(orderSchema.extend({version:id}),req.body);
  res.json(await transaction(async c=>{
   const o=await accessibleOrder(c,req.user,parse(id,req.params.id),true);checkVersion(o,v.version);
   fail(req.user.role!=='director'&&o.status!=='new','Редактировать заявку можно только в статусе «Новый».');await validSpecification(c,v.specification_id);
   if(req.user.role==='director'&&!['new','specification'].includes(o.status))fail(v.specification_id!==o.specification_id,'После подтверждения нельзя заменить спецификацию заказа.');
   if(req.user.role==='director'&&v.manager_id)fail(!(await c.query("SELECT 1 FROM users WHERE id=$1 AND role IN('director','client-manager') AND active",[v.manager_id])).rowCount,'Выберите действующего менеджера.');
   if(req.user.role==='director'){const cost=v.cost??o.cost,paid=v.paid??o.paid;fail(cost!==null&&paid>cost,'Оплата не может превышать стоимость.');fail(['procurement','production','quality','ready','completed'].includes(o.status)&&paid<cost*0.5,'Необходима предоплата от 50%.');fail(o.status==='completed'&&paid!==cost,'Выполненный заказ должен быть полностью оплачен.');}
   if(req.user.role==='director'&&v.customer_id)fail(!(await c.query("SELECT 1 FROM users WHERE id=$1 AND role='customer' AND active",[v.customer_id])).rowCount,'Выберите существующего заказчика.');
   await replaceOrderSizes(c,o.id,v.sizes);
   return update(c,'orders',o.id,{name:v.name,description:v.description,specification_id:v.specification_id,product_id:v.specification_id===o.specification_id?o.product_id:null,...(req.user.role==='director'?{...(v.customer_id?{customer_id:v.customer_id}:{}),...(v.cost!==undefined?{cost:v.cost}:{}),...(v.planned_on!==undefined?{planned_on:v.planned_on}:{}),...(v.paid!==undefined?{paid:v.paid}:{}),...(v.manager_id!==undefined?{manager_id:v.manager_id}:{})}:{}),version:o.version+1});
  }));
 });
 app.put('/api/orders/:id/specification',allow('director','client-manager'),async(req,res)=>{
  const v=parse(z.object({specification_id:id,version:id}),req.body);
  res.json(await transaction(async c=>{const o=await accessibleOrder(c,req.user,parse(id,req.params.id),true);checkVersion(o,v.version);fail((req.user.role!=='director'&&o.manager_id!==req.user.id)||o.status!=='specification','Спецификацию можно выбрать у своего заказа на этапе составления спецификации.',403);await validSpecification(c,v.specification_id);return update(c,'orders',o.id,{specification_id:v.specification_id,product_id:null,version:o.version+1});}));
 });
 app.delete('/api/orders/:id',allow('customer'),async(req,res)=>{
  await transaction(async c=>{const o=await accessibleOrder(c,req.user,parse(id,req.params.id),true);fail(o.status!=='new','Удалить можно только новый заказ.');await c.query('DELETE FROM orders WHERE id=$1',[o.id]);});res.json({ok:true});
 });
 async function editableOrderImages(c,user,orderId){const o=await accessibleOrder(c,user,orderId,true);fail(!(user.role==='director'||user.role==='customer'&&o.status==='new'||user.role==='client-manager'&&o.manager_id===user.id&&['new','specification'].includes(o.status)),'Изменение изображений этого заказа недоступно.',403);return o;}
 app.post('/api/orders/:id/images',allow('director','customer','client-manager'),async(req,res)=>res.status(201).json(await transaction(async c=>{
  const o=await editableOrderImages(c,req.user,parse(id,req.params.id));fail((await c.query('SELECT 1 FROM order_media WHERE order_id=$1',[o.id])).rowCount>=30,'Не более 30 изображений на заказ.');const mediaId=await saveImage(c,req.body);await insert(c,'order_media',{order_id:o.id,media_id:mediaId});return {id:mediaId};
 })));
 app.delete('/api/orders/:id/images/:mediaId',allow('director','customer','client-manager'),async(req,res)=>{
  await transaction(async c=>{const o=await editableOrderImages(c,req.user,parse(id,req.params.id));await c.query('DELETE FROM order_media WHERE order_id=$1 AND media_id=$2',[o.id,parse(id,req.params.mediaId)]);});res.json({ok:true});
 });
 app.post('/api/orders/:id/status',allow('director','customer','client-manager','purchase-manager','master'),async(req,res)=>{
  const v=parse(z.object({status:z.enum(['specification','confirmation','procurement','production','quality','ready','completed','cancelled']),version:id,comment:description,cost:positive.optional(),planned_on:date.optional(),paid:nonnegative.optional()}),req.body);
  res.json(await transaction(async c=>{
   const o=await accessibleOrder(c,req.user,parse(id,req.params.id),true);checkVersion(o,v.version);
   const values={status:v.status,version:o.version+1};let allowed=false;
   if(v.status==='cancelled') {
    allowed=req.user.role==='customer'&&['new','specification','confirmation'].includes(o.status)||['director','client-manager'].includes(req.user.role)&&['new','specification','confirmation'].includes(o.status);
    if(['director','client-manager'].includes(req.user.role)) fail(!v.comment,'Укажите причину отклонения заказа.');
   }
   if(['director','client-manager'].includes(req.user.role)) {
    if(o.status==='new'&&v.status==='specification') {allowed=true;values.manager_id=req.user.id;}
    if(o.status==='specification'&&v.status==='confirmation') {
     allowed=true;fail(!v.cost||!v.planned_on,'Укажите стоимость и плановую дату.');
     fail(v.planned_on<new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}),'Плановая дата уже прошла.');
     const snapshot=await snapshotProduct(c,orderProduct(o));const e=await estimate(c,snapshot);fail(e.warnings.length,e.warnings.join(' '));values.product_id=snapshot;
     values.cost=v.cost; values.planned_on=v.planned_on;
    }
    if(o.status==='confirmation'&&v.status==='procurement') {allowed=true;fail(v.paid===undefined||v.paid<o.cost*0.5||v.paid>o.cost,'Зафиксируйте предоплату от 50% до полной стоимости.');values.paid=v.paid;}
    if(o.status==='ready'&&v.status==='completed') {allowed=true;fail(v.paid!==o.cost,'Для завершения необходима полная оплата.');values.paid=v.paid;}
   }
   if(['director','purchase-manager'].includes(req.user.role)&&o.status==='procurement'&&v.status==='production') {
    allowed=true;const e=await estimate(c,o.product_id);fail(e.warnings.length,e.warnings.join(' '));fail(!e.rows.length,'Спецификация не содержит материалов.');
    for(const n of e.rows){
     let remaining=n.required;const batches=(await c.query('SELECT * FROM material_batches WHERE material_id=$1 AND quantity>0 AND (expires_on IS NULL OR expires_on>=moscow_today()) ORDER BY expires_on NULLS LAST,id',[n.id])).rows;
     fail(batches.reduce((sum,b)=>sum+b.quantity,0)+0.00000001<remaining,`Недостаточно пригодного материала «${n.name}».`);
     for(const batch of batches){if(remaining<=0)break;const used=Math.min(remaining,batch.quantity);await c.query('UPDATE material_batches SET quantity=round(quantity-$1,7),version=version+1 WHERE id=$2',[used,batch.id]);await insert(c,'stock_batch_usage',{order_id:o.id,batch_id:batch.id,quantity:used});remaining=Math.round((remaining-used)*10000000)/10000000;}
     await c.query('UPDATE materials SET version=version+1 WHERE id=$1',[n.id]);await insert(c,'stock_movements',{material_id:n.id,material_name:n.name,material_sku:n.sku,order_id:o.id,delta:-n.required,user_id:req.user.id});
    }
   }
   if(['director','master'].includes(req.user.role)&&o.status==='production'&&v.status==='quality') allowed=true;
   if(['director','master'].includes(req.user.role)&&o.status==='quality'&&v.status==='ready') {
    allowed=true;const q=(await c.query('SELECT * FROM quality_checks WHERE order_id=$1',[o.id])).rows;
    fail(!q.length||q.some(x=>!x.passed),'Для готовности все параметры качества должны иметь положительную оценку.');
   }
   fail(!allowed,'Этот переход статуса недоступен вашей роли.',403);
   await history(c,o,v.status,req.user,v.comment);return update(c,'orders',o.id,values);
  }));
 });
 app.get('/api/orders/:id/history',allow('director','client-manager'),async(req,res)=>{
  const orderId=parse(id,req.params.id);await accessibleOrder(pool,req.user,orderId);
  res.json((await pool.query('SELECT h.*,u.full_name,u.login,s.name status_name,os.name old_status_name FROM order_history h JOIN users u ON u.id=h.user_id JOIN statuses s ON s.code=h.new_status LEFT JOIN statuses os ON os.code=h.old_status WHERE h.order_id=$1 ORDER BY h.id',[orderId])).rows);
 });
 app.get('/api/orders/:id/estimate',allow('director','client-manager'),async(req,res)=>{
  const o=await accessibleOrder(pool,req.user,parse(id,req.params.id));fail(o.status==='new','Сначала примите заказ и составьте спецификацию.');
  res.json(await transaction(c=>estimate(c,orderProduct(o))));
 });
 app.get('/api/orders/:id/quality',allow('director','master'),async(req,res)=>{
  const o=await accessibleOrder(pool,req.user,parse(id,req.params.id));res.json((await pool.query('SELECT * FROM quality_checks WHERE order_id=$1 ORDER BY id',[o.id])).rows);
 });
 app.post('/api/orders/:id/quality',allow('director','master'),async(req,res)=>{
  const v=parse(z.object({id:id.optional(),name:text,passed:z.boolean(),comment:description}),req.body);
  res.json(await transaction(async c=>{
   const o=await accessibleOrder(c,req.user,parse(id,req.params.id),true);fail(req.user.role!=='director'&&o.status!=='quality','Контроль качества доступен в статусе «Контроль».');
   const {id:checkId,...values}=v;values.user_id=req.user.id;values.checked_at=new Date();
   if(checkId) {fail(!(await c.query('SELECT 1 FROM quality_checks WHERE id=$1 AND order_id=$2',[checkId,o.id])).rowCount,'Параметр не найден.',404);return update(c,'quality_checks',checkId,values);}
   return insert(c,'quality_checks',{...values,order_id:o.id});
  }));
 });
 app.get('/api/failures',allow('master','director'),async(req,res)=>res.json((await pool.query('SELECT f.*,e.name marking,r.name reason_name,round((julianday(coalesce(f.ended_at,utc_now()))-julianday(f.started_at))*1440,2) downtime_minutes FROM equipment_failures f JOIN equipment e ON e.id=f.equipment_id JOIN failure_reasons r ON r.id=f.reason_id ORDER BY f.started_at DESC')).rows));
 const timestamp=z.string().datetime({offset:true});
 const failureSchema=z.object({equipment_id:id,reason_id:id,started_at:timestamp,ended_at:timestamp.nullable().default(null),comment:description});
 for(const method of ['post','put']) app[method]('/api/failures'+(method==='put'?'/:id':''),allow('director','master'),async(req,res)=>{
  const v=parse(failureSchema,req.body);v.started_at=new Date(v.started_at).toISOString();if(v.ended_at)v.ended_at=new Date(v.ended_at).toISOString();fail(Date.parse(v.started_at)>Date.now()+60000,'Начало сбоя не может быть в будущем.');fail(v.ended_at&&(Date.parse(v.ended_at)<Date.parse(v.started_at)||Date.parse(v.ended_at)>Date.now()+60000),'Некорректное время возобновления работы.');
  res.json(await transaction(async c=>{
   
   fail((await c.query('SELECT 1 FROM equipment_failures WHERE equipment_id=$1 AND id<>$2 AND started_at<coalesce($3,\'9999-12-31T23:59:59.999Z\') AND coalesce(ended_at,\'9999-12-31T23:59:59.999Z\')>$4',[v.equipment_id,req.params.id?parse(id,req.params.id):0,v.ended_at,v.started_at])).rowCount,'Интервал пересекается с другим сбоем этого оборудования.');
   return method==='post'?insert(c,'equipment_failures',{...v,user_id:req.user.id}):update(c,'equipment_failures',parse(id,req.params.id),v);
  }));
 });

 app.get('/api/workshops',allow('director'),async(req,res)=>{
  const rows=(await pool.query('SELECT * FROM workshops ORDER BY id')).rows;
  for(const w of rows) w.markers=(await pool.query('SELECT kind,x,y,label FROM workshop_markers WHERE workshop_id=$1 ORDER BY id',[w.id])).rows;
  res.json(rows);
 });
 app.post('/api/workshops',allow('director'),async(req,res)=>{
  const v=parse(z.object({name:text,photo:image.optional()}),req.body);
  res.status(201).json(await transaction(async c=>insert(c,'workshops',{name:v.name,...(v.photo?{photo_id:await saveImage(c,v.photo)}:{})})));
 });
 app.put('/api/workshops/:id',allow('director'),async(req,res)=>{
  const v=parse(z.object({name:text,version:id,rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]),photo:image.optional(),markers:z.array(z.object({kind:z.enum(['equipment','fire','aid','exit']),x:z.number().min(0).max(100),y:z.number().min(0).max(100),label:z.string().max(100)})).max(500)}),req.body);
  res.json(await transaction(async c=>{
   const workshopId=parse(id,req.params.id),w=(await c.query('SELECT * FROM workshops WHERE id=$1',[workshopId])).rows[0];fail(!w,'Цех не найден.',404);checkVersion(w,v.version);
   const values={name:v.name,rotation:v.rotation,version:w.version+1}; if(v.photo) values.photo_id=await saveImage(c,v.photo);
   const updated=await update(c,'workshops',w.id,values);await c.query('DELETE FROM workshop_markers WHERE workshop_id=$1',[w.id]);
   for(const m of v.markers) await insert(c,'workshop_markers',{workshop_id:w.id,...m});return updated;
  }));
 });
 app.delete('/api/workshops/:id',allow('director'),async(req,res)=>{const r=await pool.query('DELETE FROM workshops WHERE id=$1 RETURNING id',[parse(id,req.params.id)]);fail(!r.rowCount,'Цех не найден.',404);res.json({ok:true});});
 app.get('/api/reports/stock',allow('director','purchase-manager'),async(req,res)=>{
  const kind=parse(z.enum(['ingredient','decoration']),req.query.kind||'ingredient');
  const values=[kind];let extra='';if(req.query.type_id){values.push(parse(id,req.query.type_id));extra=' AND m.type_id=$2';}
  const rows=(await pool.query(`SELECT m.*,b.id,b.material_id,b.quantity,b.manufactured_on,b.expires_on,b.version,t.name type_name,CASE WHEN b.expires_on IS NULL THEN NULL WHEN b.expires_on<moscow_today() THEN -1 ELSE floor((julianday(b.expires_on)-julianday(moscow_today()))/3.0) END expiry_group FROM material_batches b JOIN materials m ON m.id=b.material_id JOIN material_types t ON t.id=m.type_id WHERE m.kind=$1${extra} ORDER BY expiry_group NULLS LAST,b.expires_on,m.name`,values)).rows;
  const groups=[];
  for(const r of rows) {
   let g=groups.find(g=>g.group===r.expiry_group);
   if(!g) {g={group:r.expiry_group,label:r.expiry_group===null?'Без срока годности':r.expiry_group===-1?'Срок годности истёк':`Истекает через ${r.expiry_group*3}–${r.expiry_group*3+2} дн.`,rows:[],quantities:{},cost:0};groups.push(g);}
   g.rows.push(r);g.quantities[r.unit]=(g.quantities[r.unit]||0)+r.quantity;g.cost+=r.price*r.quantity/r.price_quantity;
  }
  res.json(groups);
 });
 app.use('/api',(_req,_res,next)=>next(new HttpError(404,'API не найден.')));
 app.get('/',(_req,res)=>res.sendFile(path.join(root,'index.html')));
 app.get('/styles.css',(_req,res)=>res.sendFile(path.join(root,'styles.css')));
 app.use('/public',express.static(path.join(root,'public')));
 app.use('/img',express.static(path.join(root,'img')));
 app.use((_req,res)=>res.status(404).send('Страница не найдена.'));
 app.use((err,req,res,_next)=>{
  if(err instanceof z.ZodError) return res.status(400).json({error:err.issues.map(x=>`${x.path.join('.')}: ${x.message}`).join('\n')});
  if(err.code==='23505') return res.status(409).json({error:'Запись с таким уникальным значением уже существует.'});
  if(err.code==='23503') return res.status(409).json({error:'Запись связана с другими данными. Удалите связи или выберите существующую запись.'});
  if(['23514','22007','22008','22003'].includes(err.code)) return res.status(400).json({error:'Проверьте значения чисел, дат и обязательных полей.'});
  if(err.type==='entity.too.large') return res.status(413).json({error:'Слишком большой объём данных. Максимальный размер изображения — 5 МБ.'});
  if(err instanceof SyntaxError&&err.status===400) return res.status(400).json({error:'Некорректный JSON.'});
  if(!err.status) console.error(err);
  res.status(err.status||500).json({error:err.status?err.message:'Ошибка сервера. Подробности в журнале сервера.',...(err.extra||{})});
 });
 return app;
}
