import {HttpError} from './domain.js';
export const skuPrefix=kind=>kind==='ingredient'?'ИНГ-':'УКР-';
export async function nextMaterialSku(c,kind){
 const taken=new Set((await c.query('SELECT sku FROM materials')).rows.map(row=>row.sku));
 for(let number=1;number<=999;number++){const sku=skuPrefix(kind)+String(number).padStart(3,'0');if(!taken.has(sku))return sku;}
 throw new HttpError(409,'Свободные трёхзначные номера этой категории закончились.');
}
