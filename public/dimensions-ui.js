import {$,$$,e,n,field,table} from './ui.js';
import {tierCountName,totalHeightName,isCakeSize,normalizeSizes} from './cake-dimensions.js';
export const extraSizes=rows=>(rows||[]).filter(row=>!isCakeSize(row.name));
const totalFooter=(text,output=false)=>`<tfoot><tr><td colspan="2"></td><td class="tier-total">${output?`<output data-total-height aria-live="polite">${text}</output>`:text}</td></tr></tfoot>`;
export function dimensionsForm(rows=[]){
 const count=rows.find(row=>row.name===tierCountName)?.value??'';
 return `<section class="cake-dimensions"><h3>Размеры</h3>${field('tier_count','Количество ярусов',count,{type:'number',step:1,min:1,class:'tier-count-field',hint:'От 1 до 50; поля размеров можно оставить пустыми.'})}<div class="table-scroll"><table class="data-table"><thead><tr><th>Ярус</th><th>Диаметр, см</th><th>Высота, см</th></tr></thead><tbody data-tier-rows></tbody>${totalFooter('Суммарная высота: 0 см',true)}</table></div></section>`;
}
export function bindDimensions(form,rows=[]){
 const count=$('[name=tier_count]',form),total=$('[data-total-height]',form),body=$('[data-tier-rows]',form);
 count.max='50';const drafts=new Map();
 for(let i=1;i<=50;i++)drafts.set(i,{height:rows.find(row=>row.name===`Высота яруса ${i}`)?.value??'',diameter:rows.find(row=>row.name===`Диаметр яруса ${i}`)?.value??''});
 const remember=()=>$$('[data-tier]',body).forEach(row=>drafts.set(Number(row.dataset.tier),{height:$('[data-height]',row).value,diameter:$('[data-diameter]',row).value}));
 const recalculate=()=>{
  const inputs=$$('[data-height]',body),filled=inputs.filter(input=>input.value!==''&&input.validity.valid&&Number(input.value)>0);
  const sum=Math.round(filled.reduce((value,input)=>value+Number(input.value),0)*10000)/10000;
  total.textContent=`Суммарная высота: ${n(sum)} см${filled.length<inputs.length?` (заполнено ${filled.length} из ${inputs.length})`:''}`;
 };
 const render=()=>{
  remember();const value=Number(count.value),length=Number.isInteger(value)&&value>=1&&value<=50?value:0;
  body.innerHTML=Array.from({length},(_,i)=>{const index=i+1,draft=drafts.get(index)||{};return `<tr data-tier="${index}"><td>${index}</td>${['diameter','height'].map(key=>`<td>${field(`tier_${key}_${index}`,`${key==='height'?'Высота':'Диаметр'} яруса ${index}, см`,draft[key]??'',{type:'number',min:0.0001}).replace('<input ',`<input data-${key} `)}</td>`).join('')}</tr>`;}).join('');recalculate();
 };
 count.addEventListener('input',render);body.addEventListener('input',recalculate);render();
}
export function readDimensions(form,extras=[]){
 const rows=[...extras],count=$('[name=tier_count]',form);
 if(count.value)rows.push({name:tierCountName,unit:'шт',value:Number(count.value)});
 for(const row of $$('[data-tier]',form))for(const [selector,name] of [['[data-height]','Высота'],['[data-diameter]','Диаметр']]){
  const input=$(selector,row);if(input.value)rows.push({name:`${name} яруса ${row.dataset.tier}`,unit:'см',value:Number(input.value)});
 }
 return normalizeSizes(rows);
}
export function dimensionsView(rows=[]){
 const count=rows.find(row=>row.name===tierCountName)?.value||0,total=rows.find(row=>row.name===totalHeightName)?.value;
 const heightText=`Суммарная высота: ${n(total??0)} см`;
 const tiers=count?table(['Ярус','Диаметр, см','Высота, см'],Array.from({length:count},(_,i)=>[i+1,...['Диаметр','Высота'].map(name=>n(rows.find(row=>row.name===`${name} яруса ${i+1}`)?.value))])).replace('</tbody>',`</tbody>${totalFooter(heightText)}`):'';
 return `<h3>Размеры</h3>${count?`<p>Количество ярусов: ${n(count)}</p>`:''}${tiers}${!count&&total?`<p>${heightText}</p>`:''}${extraSizes(rows).length?table(['Замер','Единица','Значение'],extraSizes(rows).map(row=>[e(row.name),e(row.unit),n(row.value)])):''}${!rows.length?'<p class="muted">Размеры не указаны</p>':''}`;
}
