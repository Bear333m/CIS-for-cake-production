import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSizes} from '../public/cake-dimensions.js';
const count=value=>({name:'Количество ярусов',unit:'шт',value});
const height=(i,value)=>({name:`Высота яруса ${i}`,unit:'см',value});
const total=value=>({name:'Суммарная высота',unit:'см',value});
test('Высоты всех ярусов заменяют переданную общую высоту; исходный массив сохранен',()=>{const rows=[count(2),height(1,0.1),height(2,0.2),total(99)];assert.equal(normalizeSizes(rows).find(x=>x.name==='Суммарная высота').value,0.3);assert.equal(rows[3].value,99);});
test('Незаполненные ярусы суммируют введённые высоты, сохраняя произвольные замеры',()=>{const rows=[count(2),height(1,8),total(30),{name:'Диаметр',unit:'см',value:25}];assert.equal(normalizeSizes(rows).find(x=>x.name==='Суммарная высота').value,8);assert.deepEqual(normalizeSizes(rows).find(x=>x.name==='Диаметр'),rows[3]);assert.deepEqual(normalizeSizes([]),[]);});
test('Дробное количество, лишние ярусы, неверные единицы и повторения отклоняются',()=>{for(const rows of [[count(1.5)],[count(51)],[height(1,5)],[count(1),height(2,5)],[count(1),height(0,5)],[count(1),count(1)],[{...height(1,5),unit:'м'},count(1)]])assert.throws(()=>normalizeSizes(rows));});
