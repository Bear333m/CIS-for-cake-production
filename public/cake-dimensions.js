export const tierCountName='Количество ярусов';
export const totalHeightName='Суммарная высота';
export const isCakeSize=name=>name===tierCountName||name===totalHeightName||/^(Высота|Диаметр) яруса \d+$/.test(name);
export function normalizeSizes(rows){
 const hasTiers=rows.some(row=>row.name===tierCountName);
 const result=rows.filter(row=>!hasTiers||row.name!==totalHeightName).map(row=>({...row}));
 const known=result.filter(row=>isCakeSize(row.name));
 if(new Set(known.map(row=>row.name)).size!==known.length)throw new Error('Размеры ярусов не должны повторяться.');
 const count=known.find(row=>row.name===tierCountName)?.value||0;
 if(count&&(!Number.isInteger(count)||count>50))throw new Error('Количество ярусов должно быть целым числом от 1 до 50.');
 for(const row of known){
  if(row.unit!==(row.name===tierCountName?'шт':'см'))throw new Error('Высота и диаметр указываются в сантиметрах, количество ярусов — в штуках.');
  const match=row.name.match(/ яруса (\d+)$/);
  if(match&&(!count||Number(match[1])<1||Number(match[1])>count))throw new Error('Размеры не соответствуют количеству ярусов.');
 }
 const heights=Array.from({length:count},(_,i)=>known.find(row=>row.name===`Высота яруса ${i+1}`)?.value);
 if(count&&heights.some(value=>Number.isFinite(value)&&value>0)){
  const value=Math.round(heights.reduce((sum,h)=>sum+(Number.isFinite(h)&&h>0?h:0),0)*10000)/10000;
  if(value>100000000)throw new Error('Суммарная высота слишком велика.');
  const total=result.find(row=>row.name===totalHeightName);
  if(total)total.value=value;else result.push({name:totalHeightName,unit:'см',value});
 }
 return result;
}
