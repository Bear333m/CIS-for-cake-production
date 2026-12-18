import test from 'node:test';
import assert from 'node:assert/strict';
import {requirements,schedule} from '../server/domain.js';

test('Количество материалов учитывает повторяющиеся вложенные полуфабрикаты',()=>{
 const products=new Map([
  [1,{materials:[{material_id:7,quantity:1}],components:[{component_id:2,quantity:3}]}],
  [2,{materials:[{material_id:7,quantity:2},{material_id:8,quantity:.5}],components:[{component_id:3,quantity:2}]}],
  [3,{materials:[{material_id:8,quantity:.25}],components:[]}]
 ]);
 assert.deepEqual(requirements(products,1),[{id:7,required:7},{id:8,required:3}]);
});
test('График из задания: два миксера, одна печь, 90 минут до пропитки и 810 всего',()=>{
 const op=(name,minutes,equipment_type_id=null)=>({name,minutes,equipment_type_id});
 const products=new Map([
  [1,{name:'Готовое изделие',components:[{component_id:2,quantity:1}],operations:[op('Пропитка',720)]}],
  [2,{name:'Монтаж',components:[{component_id:3,quantity:1},{component_id:4,quantity:1},{component_id:5,quantity:1}],operations:[op('Монтаж',30)]}],
  [3,{name:'Коржи',components:[],operations:[op('Взбивание',20,1),op('Выпекание',40,2)]}],
  [4,{name:'Основной крем',components:[],operations:[op('Взбивание',30,1)]}],
  [5,{name:'Крем для украшения',components:[],operations:[op('Взбивание',20,1)]}]
 ]);
 const result=schedule(products,1,[{id:1,type_id:1,marking:'Миксер 1'},{id:2,type_id:1,marking:'Миксер 2'},{id:3,type_id:2,marking:'Печь'}]);
 assert.equal(result.minutes,810);
 assert.equal(result.rows.find(r=>r.name==='Пропитка').start,90);
 for(const a of result.rows)for(const b of result.rows)if(a.id!==b.id&&a.equipment_id&&a.equipment_id===b.equipment_id)assert.ok(a.end<=b.start||b.end<=a.start,'Оборудование не может выполнять две операции одновременно');
});
test('Одинаковые полуфабрикаты умножают количество операций, дефицит оборудования блокирует расчёт',()=>{
 const products=new Map([[1,{name:'Изделие',components:[{component_id:2,quantity:3}],operations:[{name:'Сборка',minutes:5,equipment_type_id:null}]}],[2,{name:'Часть',components:[],operations:[{name:'Обработка',minutes:10,equipment_type_id:1}]}]]);
 assert.equal(schedule(products,1,[{id:1,type_id:1,marking:'Станция'}]).minutes,35);
 assert.throws(()=>schedule(products,1,[]),/Нет исправного оборудования/);
});

test('Диаграмма показывает полуфабрикат один раз при любом количестве',()=>{
 const products=new Map([[1,{name:'Торт',components:[{component_id:2,quantity:3}],operations:[{name:'Сборка',minutes:5,equipment_type_id:null}]}],[2,{name:'Корж',components:[],operations:[{name:'Выпечка',minutes:10,equipment_type_id:1}]}]]),equipment=[{id:1,type_id:1,marking:'Печь'}];
 const full=schedule(products,1,equipment),diagram=schedule(products,1,equipment,{ignoreQuantities:true});assert.equal(full.minutes,35);assert.equal(diagram.minutes,15);assert.equal(diagram.rows.filter(row=>row.name==='Выпечка').length,1);assert.equal(diagram.rows.length,2);
});
test('Общий вложенный полуфабрикат не дублируется, зависимости сохраняются',()=>{
 const product=(name,components,minutes)=>({name,materials:[],components,operations:[{name:'Изготовить '+name,minutes,equipment_type_id:null}]});
 const products=new Map([[1,product('торт',[{component_id:2,quantity:3},{component_id:3,quantity:2}],5)],[2,product('начинку',[{component_id:4,quantity:2}],4)],[3,product('украшение',[{component_id:4,quantity:5}],6)],[4,product('крем',[],10)]]);
 const result=schedule(products,1,[],{ignoreQuantities:true});assert.equal(result.rows.length,4);assert.equal(result.rows.filter(row=>row.product==='крем').length,1);
 const cream=result.rows.find(row=>row.product==='крем'),filling=result.rows.find(row=>row.product==='начинку'),decoration=result.rows.find(row=>row.product==='украшение'),cake=result.rows.find(row=>row.product==='торт');assert.ok(filling.start>=cream.end);assert.ok(decoration.start>=cream.end);assert.ok(cake.start>=Math.max(filling.end,decoration.end));assert.equal(result.minutes,21);
});

test('Малые количества после перехода г→кг не округляются до нуля',()=>{
 const products=new Map([[1,{materials:[{material_id:7,quantity:0.0000001}],components:[]}]]);assert.deepEqual(requirements(products,1),[{id:7,required:0.0000001}]);
});
