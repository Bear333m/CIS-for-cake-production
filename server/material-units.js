export function convertedUnit(unit){
 const value=String(unit).toLowerCase().replace(/[\s.]/g,'');
 if(['г','гр','грамм','граммы','грамма','граммов','g'].includes(value))return 'кг';
 if(['мл','миллилитр','миллилитры','миллилитра','миллилитров','ml'].includes(value))return 'л';
 return null;
}
export async function normalizeMaterialUnits(c){
 if((await c.query("SELECT 1 FROM app_migrations WHERE name='canonical-material-units'")).rowCount)return 0;
 let count=0;
 for(const row of (await c.query('SELECT id,unit,quantity,price_quantity FROM materials')).rows){
  const unit=convertedUnit(row.unit);if(!unit)continue;
  await c.query('UPDATE products SET version=version+1 WHERE id IN(SELECT product_id FROM product_materials WHERE material_id=$1)',[row.id]);
  await c.query('UPDATE product_materials SET quantity=quantity/1000.0 WHERE material_id=$1',[row.id]);
  await c.query('UPDATE stock_batch_usage SET quantity=quantity/1000.0 WHERE batch_id IN(SELECT id FROM material_batches WHERE material_id=$1)',[row.id]);
  await c.query('UPDATE stock_movements SET delta=delta/1000.0 WHERE material_id=$1',[row.id]);
  await c.query('UPDATE material_batches SET quantity=quantity/1000.0,version=version+1 WHERE material_id=$1',[row.id]);
  await c.query('UPDATE materials SET unit=$1,quantity=$2,price_quantity=$3,version=version+1 WHERE id=$4',[unit,row.quantity/1000,row.price_quantity/1000,row.id]);count++;
 }
 await c.query("INSERT INTO app_migrations(name) VALUES('canonical-material-units')");return count;
}
