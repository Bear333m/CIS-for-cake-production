import {convertedUnit} from '../server/material-units.js';
// Optional import of the provided files. No data is imported at application startup.
import {readSheet} from 'read-excel-file/node';
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import {pool,migrate,transaction,persistImage} from '../server/db.js';
const root=path.resolve(import.meta.dirname,'..');process.chdir(root);
const source=path.join(root,'Материалы','Ресурсы - Сессия 1','data');
const apply=process.argv.includes('--apply');
const report={mode:apply?'apply':'preview',materials:[],users:[],skipped:[],existing:[]};
const roleMap={'Заказчик':'customer','Директор':'director','Мастер':'master','Менеджер по закупкам':'purchase-manager','Менеджер по работе с клиентами':'client-manager'};
function value(v){if(v===null||v===undefined)return '';if(typeof v==='object')return value(v.result??v.text??v.richText?.map(x=>x.text).join(''));return String(v).trim();}
function numeric(v){if(typeof v==='number')return Number.isFinite(v)?v:null;const source=value(v).replace(/[\s\u00a0']/g,'');const match=source.match(/^-?\d+(?:[.,]\d+)?(?=$|руб|р|₽|\/)/i);return match?Number(match[0].replace(',','.')):null;}
async function findImage(folder,key){
 const dir=path.join(source,'Изображения',folder);const files=await fs.readdir(dir).catch(()=>[]);
 const name=files.find(f=>path.parse(f).name.toLowerCase()===key.toLowerCase())||(/^\d+$/.test(key)?files.find(f=>/^\d+$/.test(path.parse(f).name)&&Number(path.parse(f).name)===Number(key)):null);
 if(!name)return null;
 const data=await fs.readFile(path.join(dir,name));const ext=path.extname(name).toLowerCase();return {name,data,mime:{'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp'}[ext]};
}
function parseCsv(input){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<input.length;i++){
  const c=input[i];
  if(c==='"'){if(quoted&&input[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(c===','&&!quoted){row.push(cell.trim());cell='';}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&input[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell='';}
  else cell+=c;
 }
 if(quoted)throw new Error('В CSV не закрыта кавычка.');
 if(cell||row.length){row.push(cell.trim());if(row.some(Boolean))rows.push(row);}
 return rows;
}
try{
 for(const [name,kind] of [['Ингредиенты','ingredient'],['Украшения для торта','decoration']]){
  const file=path.join(source,name+'.xlsx');const rows=await readSheet(file);
  rows.forEach((row,rowIndex)=>{
   const index=rowIndex+1;
   if(index===1)return;const v=[null,...row];if(!v.some(x=>value(x)))return;
   const [sku,label,unit,type]=[value(v[1]),value(v[2]),value(v[3]),value(v[5])];
   const quantity=numeric(v[4]),price=numeric(v[6]),weight=kind==='decoration'?numeric(v[7]):null;
   const missing=[];for(const [k,val] of [['артикул',sku],['наименование',label],['единица измерения',unit],['тип',type]])if(!val)missing.push(k);
   if(quantity===null||quantity<0)missing.push('количество');if(price===null||price<0)missing.push('закупочная цена');
   if(missing.length){report.skipped.push({file:name+'.xlsx',row:index,name:label,reason:'Отсутствуют корректные поля: '+missing.join(', ')});return;}
   if(report.materials.some(m=>m.sku===sku)){report.skipped.push({file:name+'.xlsx',row:index,name:label,reason:'Повторяющийся артикул '+sku});return;}
   report.materials.push({kind,sku,name:label,unit,type,quantity,price,weight,gost:kind==='ingredient'?value(v[7]):'',packing:kind==='ingredient'?value(v[8]):'',description:kind==='ingredient'?value(v[9]):''});
  });
 }
 const userRows=parseCsv(await fs.readFile(path.join(source,'Пользователи.csv'),'utf8'));
 userRows.forEach((row,rowIndex)=>{
  const index=rowIndex+1;
  if(index===1)return;const v=[null,...row];const login=value(v[3]),password=value(v[4]),role=roleMap[value(v[5])];
  if(!login||!password||!role){report.skipped.push({file:'Пользователи.csv',row:index,reason:'Не заполнены логин, пароль или роль.'});return;}
  if(report.users.some(u=>u.login.toLowerCase()===login.toLowerCase())){report.skipped.push({file:'Пользователи.csv',row:index,reason:'Повторяющийся логин '+login});return;}
  report.users.push({login,password,role,full_name:[value(v[1]),value(v[2])].filter(Boolean).join(' ')});
 });
 if(apply){
  await migrate();
  await transaction(async c=>{
   
   const addImage=async file=>file?await persistImage(c,file.name,file.mime,file.data):null;
   for(const m of report.materials){
    if((await c.query('SELECT 1 FROM materials WHERE sku=$1',[m.sku])).rowCount){report.existing.push({kind:'material',key:m.sku});continue;}
    const typeId=(await c.query('INSERT INTO material_types(kind,name) VALUES($1,$2) ON CONFLICT(kind,name) DO UPDATE SET name=excluded.name RETURNING id',[m.kind,m.type])).rows[0].id;
    const unit=convertedUnit(m.unit),quantity=unit?m.quantity/1000:m.quantity,priceQuantity=unit?0.001:1;
    const photoId=await addImage(await findImage(m.kind==='ingredient'?'Ингредиенты':'Украшения для торта',m.sku));
    await c.query('INSERT INTO materials(kind,sku,name,type_id,unit,quantity,price,weight,gost,packing,description,photo_id,price_quantity) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[m.kind,m.sku,m.name,typeId,unit||m.unit,quantity,m.price,m.weight,m.gost,m.packing,m.description,photoId,priceQuantity]);
   }
   await c.query('INSERT INTO material_batches(material_id,quantity,manufactured_on,expires_on) SELECT id,quantity,manufactured_on,expires_on FROM materials m WHERE NOT EXISTS(SELECT 1 FROM material_batches b WHERE b.material_id=m.id)');
   for(const u of report.users){
    if((await c.query('SELECT 1 FROM users WHERE lower(login)=lower($1)',[u.login])).rowCount){report.existing.push({kind:'user',key:u.login});continue;}
    const photoId=await addImage(await findImage('Фото пользователей',u.login));
    await c.query('INSERT INTO users(login,password_hash,role,full_name,photo_id) VALUES($1,$2,$3,$4,$5)',[u.login,await bcrypt.hash(u.password,12),u.role,u.full_name,photoId]);
   }
  });
 }
 // The report intentionally never includes plaintext passwords.
 const safe={...report,users:report.users.map(({password,...u})=>u)};
 await fs.mkdir('work',{recursive:true});await fs.writeFile('work/import-report.json',JSON.stringify(safe,null,2));
 console.log(`${apply?'Импорт завершён.':'Предварительная проверка. База не изменена.'} Материалов готовы к импорту: ${report.materials.length}; пользователей: ${report.users.length}; пропущено неполных строк: ${report.skipped.length}; уже существует: ${report.existing.length}.`);
 console.log('Подробности: work/import-report.json. Для импорта: npm run import:materials -- --apply');
}finally{await pool.end();}
