export class HttpError extends Error { constructor(status,message,extra={}) { super(message); this.status=status; this.extra=extra; } }
export const fail = (condition,message,status=400) => { if(condition) throw new HttpError(status,message); };
export const ROLES = ['director','client-manager','purchase-manager','master','customer'];
export const publicUser = u => ({id:u.id,login:u.login,role:u.role,full_name:u.full_name,email:u.email,photo_id:u.photo_id,active:u.active});
export async function graph(c,rootId) {
 const products=new Map();
 async function visit(id,ancestors=[]) {
  fail(ancestors.includes(id),'Спецификация содержит цикл.');
  fail(ancestors.length>40,'Слишком большая глубина спецификации.');
  if(products.has(id)) return products.get(id);
  const p=(await c.query('SELECT * FROM products WHERE id=$1',[id])).rows[0];
  fail(!p,'Изделие не найдено.',404);
  p.materials=(await c.query('SELECT * FROM product_materials WHERE product_id=$1',[id])).rows;
  p.components=(await c.query('SELECT * FROM product_components WHERE product_id=$1',[id])).rows;
  p.operations=(await c.query('SELECT * FROM operations WHERE product_id=$1 ORDER BY position',[id])).rows;
  // Insert after children so a back edge cannot be mistaken for an already visited node.
  for(const child of p.components) await visit(child.component_id,[...ancestors,id]);
  products.set(id,p); return p;
 }
 await visit(rootId); return products;
}
export function requirements(products,rootId) {
 const result=new Map(); let visits=0;
 function walk(id,multiplier) {
  fail(++visits>10000,'Спецификация слишком велика для расчёта.');
  fail(multiplier>1000000,'Слишком большое количество полуфабрикатов.');
  const p=products.get(id);
  for(const m of p.materials) result.set(m.material_id,(result.get(m.material_id)||0)+m.quantity*multiplier);
  for(const child of p.components) walk(child.component_id,multiplier*child.quantity);
 }
 walk(rootId,1);
 return [...result].map(([id,quantity])=>({id,required:Math.round(quantity*10000000)/10000000}));
}
export function schedule(products,rootId,equipment,{ignoreQuantities=false}={}) {
 const nodes=[],built=new Map(); let instances=0;
 function build(id) {
  if(ignoreQuantities&&built.has(id))return built.get(id);
  fail(++instances>3000,'Слишком много полуфабрикатов для диаграммы.');
  const p=products.get(id); let deps=[];
  for(const child of p.components) for(let n=0;n<(ignoreQuantities?1:child.quantity);n++) deps.push(...build(child.component_id));
  fail(!p.operations.length,`Добавьте операции в спецификацию «${p.name}».`);
  for(const op of p.operations) {
   fail(nodes.length>=5000,'Спецификация содержит слишком много операций для расчёта.');
   const node={id:nodes.length,product:p.name,name:op.name,type_id:op.equipment_type_id,minutes:op.minutes,deps:[...deps],instance:instances};
   nodes.push(node); deps=[node.id];
  }
  if(ignoreQuantities)built.set(id,deps);
  return deps;
 }
 const final=build(rootId);
 const resources=equipment.map(e=>({...e,intervals:[]}));
 const done=new Map(); const pending=new Set(nodes.map(n=>n.id));
 // Node IDs follow topological order; calculate priorities backwards without deep recursion.
 const successors=nodes.map(()=>[]);
 for(const node of nodes)for(const dep of node.deps)successors[dep].push(node.id);
 for(let i=nodes.length-1;i>=0;i--)nodes[i].priority=nodes[i].minutes+Math.max(0,...successors[i].map(id=>nodes[id].priority));
 const slot=(r,start,duration)=>{
  for(const i of r.intervals) {
   if(start+duration<=i.start) break;
   if(start<i.end) start=i.end;
  }
  return start;
 };
 while(pending.size) {
  const candidates=[];
  for(const id of pending) {
   const n=nodes[id]; if(!n.deps.every(d=>done.has(d))) continue;
   const earliest=Math.max(0,...n.deps.map(d=>done.get(d).end));
   let resource=null,start=earliest;
   if(n.type_id) {
    const choices=resources.filter(e=>e.type_id===n.type_id).map(r=>({r,start:slot(r,earliest,n.minutes)})).sort((a,b)=>a.start-b.start||a.r.id-b.r.id);
    fail(!choices.length,`Нет исправного оборудования для операции «${n.name}» (${n.product}).`);
    resource=choices[0].r; start=choices[0].start;
   }
   candidates.push({n,resource,start});
  }
  fail(!candidates.length,'Невозможно построить график.');
  candidates.sort((a,b)=>a.start-b.start||b.n.priority-a.n.priority||a.n.id-b.n.id);
  const {n,resource,start}=candidates[0];
  const row={...n,start,end:start+n.minutes,equipment:resource?.marking||'Без оборудования',equipment_id:resource?.id||null};
  delete row.priority; delete row.deps;
  if(resource) { resource.intervals.push({start,end:row.end}); resource.intervals.sort((a,b)=>a.start-b.start); }
  done.set(n.id,row); pending.delete(n.id);
 }
 return {minutes:Math.max(...final.map(id=>done.get(id).end)),rows:[...done.values()].sort((a,b)=>a.start-b.start||a.id-b.id)};
}
export async function estimate(c,productId) {
 fail(!productId,'Выберите спецификацию для заказа.');
 const products=await graph(c,productId), needed=requirements(products,productId);
 const ids=needed.map(x=>x.id);
 const available=(await c.query(`SELECT m.*,(SELECT coalesce(sum(b.quantity),0) FROM material_batches b WHERE b.material_id=m.id AND (b.expires_on IS NULL OR b.expires_on>=moscow_today())) usable_quantity,s.delivery_days,s.name supplier_name, (m.expires_on IS NOT NULL AND m.expires_on<moscow_today()) expired FROM materials m LEFT JOIN suppliers s ON s.id=m.supplier_id WHERE m.id IN (SELECT value FROM json_each($1))`,[ids])).rows;
 const rows=needed.map(n=>{
  const m=available.find(x=>x.id===n.id); const usable=m.usable_quantity;
  const shortage=Math.max(0,Math.round((n.required-usable)*10000000)/10000000);
  return {...m,required:n.required,available:usable,shortage,subtotal:Math.round(n.required*m.price/m.price_quantity*100)/100,delivery_days:shortage ? m.delivery_days : 0};
 });
 const warnings=[];
 if(!rows.length) warnings.push('В спецификации отсутствуют материалы.');
 if(rows.some(x=>x.shortage>0&&x.delivery_days===null)) warnings.push('Для недостающих материалов не указан поставщик.');
 let production=null;
 const equipment=(await c.query('SELECT e.*,e.name marking FROM equipment e WHERE NOT EXISTS(SELECT 1 FROM equipment_failures f WHERE f.equipment_id=e.id AND f.ended_at IS NULL)')).rows;
 const calculate=ignoreQuantities=>{try{return schedule(products,productId,equipment,{ignoreQuantities});}catch(e){if(e.status){if(!warnings.includes(e.message))warnings.push(e.message);return null;}throw e;}};
 production=calculate(false);const gantt=calculate(true);
 const delivery_days=rows.some(x=>x.shortage>0&&x.delivery_days===null)?null:Math.max(0,...rows.map(x=>x.delivery_days||0));
 return {rows,cost:Math.round(rows.reduce((a,b)=>a+b.subtotal,0)*100)/100,delivery_days,production,gantt,total_minutes:production&&delivery_days!==null?production.minutes+delivery_days*1440:null,warnings};
}
export const orderProduct=o=>['new','specification'].includes(o.status)?o.specification_id||o.product_id:o.product_id||o.specification_id;
export async function snapshotProduct(c,rootId){
 fail(!rootId,'Выберите спецификацию для заказа.');
 const products=await graph(c,rootId),copies=new Map();
 for(const p of products.values()){
  const copy=(await c.query('INSERT INTO products(name,description,instructions,is_catalog,kind) VALUES($1,$2,$3,0,$4) RETURNING id',[p.name,p.description,p.instructions,p.kind])).rows[0];copies.set(p.id,copy.id);
  for(const [table,fields] of [['product_media','media_id'],['product_materials','material_id,quantity'],['operations','position,name,equipment_type_id,minutes,description']]){
   await c.query(`INSERT INTO ${table}(product_id,${fields}) SELECT $1,${fields} FROM ${table} WHERE product_id=$2`,[copy.id,p.id]);
  }
 }
 for(const p of products.values())for(const child of p.components)await c.query('INSERT INTO product_components(product_id,component_id,quantity) VALUES($1,$2,$3)',[copies.get(p.id),copies.get(child.component_id),child.quantity]);
 return copies.get(rootId);
}
export async function assertProductEditable(c,id) {
 const locked=await c.query(`WITH RECURSIVE parents(id) AS (SELECT $1 UNION SELECT pc.product_id FROM product_components pc JOIN parents p ON pc.component_id=p.id) SELECT 1 FROM orders o JOIN parents p ON o.product_id=p.id WHERE o.status IN('confirmation','procurement','production','quality','ready','completed') LIMIT 1`,[id]);
 fail(locked.rowCount,'Спецификация используется подтверждённым заказом и закрыта для изменения.',409);
}
export async function accessibleOrder(c,user,id,lock=false) {
 const o=(await c.query(`SELECT * FROM orders WHERE id=$1`,[id])).rows[0];
 fail(!o,'Заказ не найден.',404);
 const allowed=user.role==='director'||(user.role==='customer'&&o.customer_id===user.id)||(user.role==='client-manager'&&(o.manager_id===user.id||o.status==='new'))||(user.role==='purchase-manager'&&o.status==='procurement')||(user.role==='master'&&['production','quality'].includes(o.status));
 fail(!allowed,'Нет доступа к заказу.',403); return o;
}
