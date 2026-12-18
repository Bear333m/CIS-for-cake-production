import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {chromium} from 'playwright';

const testDir=await mkdtemp(path.join(os.tmpdir(),'cake-sqlite-'));
process.env.MEDIA_ROOT=testDir;
process.env.SQLITE_PATH=path.join(testDir,'test.sqlite');
const {pool,migrate}=await import('../server/db.js');
await migrate();
const {createApp}=await import('../server/app.js');const app=createApp();const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
const base='http://127.0.0.1:'+server.address().port;
let browser;
const errors=[];
try{
 const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
 browser=await chromium.launch({headless:true,...(await fs.stat(edge).catch(()=>null)?{executablePath:edge}:{})});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.setDefaultTimeout(10000);
 page.on('pageerror',err=>errors.push(err.message));
 page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
 const main=page.locator('#content');const modal=page.locator('#modal');
 const save=async()=>{await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.waitFor({state:'hidden'});};
 const login=async(name)=>{await main.getByLabel('Логин').fill(name);await main.locator('[name=password]').fill('SecurePass8');await main.getByRole('button',{name:'Войти',exact:true}).click();await page.locator('#navigation').waitFor({state:'visible'});await main.getByRole('heading',{name:/заказ/i}).waitFor();};
 const logout=async()=>{await page.locator('#account').getByRole('button',{name:'Выход',exact:true}).click();await main.getByRole('button',{name:'Войти',exact:true}).waitFor();};
 const request=async(url,body,method='POST')=>page.evaluate(async({url,body,method})=>{const s=await(await fetch('/api/session')).json();const r=await fetch('/api'+url,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':s.csrf},body:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw new Error(JSON.stringify(result));return result;},{url,body,method});
 const nav=async(name)=>{await page.locator('#navigation').getByRole('button',{name,exact:true}).click();await main.getByRole('heading',{level:1}).waitFor();};
 await test('Браузер: создание директора, вход и навигация роли',async()=>{
  await page.goto(base);await main.getByRole('heading',{name:'Первоначальная настройка'}).waitFor();
  assert.equal(await main.locator('input').evaluateAll(nodes=>nodes.every(n=>n.value==='')),true);
  await main.getByLabel('Логин').fill('chief');await main.getByLabel('Пароль:').fill('SecurePass8');await main.getByLabel('Повторите пароль').fill('SecurePass8');await main.getByLabel('ФИО').fill('Директор');
  await main.getByRole('button',{name:'Создать аккаунт'}).click();await main.getByRole('button',{name:'Войти',exact:true}).waitFor();await login('chief');
  assert.equal(await page.locator('#navigation button').count(),9);
  assert.equal(await main.getByRole('cell',{name:'Записей пока нет'}).count(),1);
 });
 await test('Браузер: модальные формы справочников и инструмента загружают текущие значения',async()=>{
  await nav('Справочники');await main.getByRole('button',{name:'+ Добавить',exact:true}).click();await modal.getByLabel('Наименование').fill('Поставщик UI');await modal.getByLabel('Срок доставки').fill('2');await save();
  await main.getByRole('cell',{name:'Поставщик UI',exact:true}).waitFor();
  await main.getByRole('button',{name:'Типы инвентаря',exact:true}).click();await main.getByRole('button',{name:'+ Добавить',exact:true}).click();await modal.getByLabel('Категория').selectOption('tool');await modal.getByLabel('Наименование типа').fill('Тип инструмента UI');await save();
  await nav('Учет инвентаря');await main.getByRole('button',{name:'+ Добавить инструмент'}).click();
  await modal.getByLabel('Наименование').fill('Форма UI');await modal.getByLabel('Тип инструмента').selectOption({label:'Тип инструмента UI'});await modal.getByLabel('Степень износа').selectOption({label:'Новый'});await modal.getByLabel('Поставщик').selectOption({label:'Поставщик UI'});await modal.getByLabel('Дата приобретения').fill('2020-01-01');await modal.getByLabel('Количество').fill('3');await save();
  await main.getByRole('button',{name:'Редактировать',exact:true}).click();await modal.waitFor({state:'visible'});assert.equal(await modal.getByLabel('Наименование').inputValue(),'Форма UI');assert.equal(await modal.getByLabel('Количество').inputValue(),'3');await modal.getByLabel('Количество').fill('5');await save();
  await main.getByRole('cell',{name:'5',exact:true}).waitFor();
 });
 await test('Браузер: категории и фильтры типов расходников и инвентаря',async()=>{
  await nav('Справочники');assert.equal(await main.getByRole('button',{name:'Типы инструментов',exact:true}).count(),0);assert.equal(await main.getByRole('button',{name:'Типы оборудования',exact:true}).count(),0);
  await main.getByRole('button',{name:'Типы инвентаря',exact:true}).click();
  for(const [kind,name] of [['tool','Тип фильтра инструмент'],['equipment','Тип фильтра оборудование']]){
   await main.getByRole('button',{name:'+ Добавить',exact:true}).click();await modal.getByLabel('Категория').selectOption(kind);await modal.getByLabel('Наименование типа').fill(name);await save();
  }
  assert.deepEqual((await main.locator('thead th').allTextContents()).slice(0,2),['Категория','Наименование типа']);
  await main.getByLabel('Категория').selectOption('equipment');await main.getByRole('cell',{name:'Тип фильтра оборудование',exact:true}).waitFor();assert.equal(await main.getByRole('cell',{name:'Тип фильтра инструмент',exact:true}).count(),0);
  const equipmentRow=main.locator('tbody tr').filter({hasText:'Тип фильтра оборудование'});await equipmentRow.getByRole('button',{name:'Редактировать',exact:true}).click();await modal.waitFor({state:'visible'});assert.equal(await modal.getByLabel('Наименование типа').inputValue(),'Тип фильтра оборудование');await modal.getByLabel('Наименование типа').fill('Тип фильтра оборудование изменен');await save();
  assert.ok((await pool.query("SELECT 1 FROM equipment_types WHERE name='Тип фильтра оборудование изменен'")).rowCount);assert.ok((await pool.query("SELECT 1 FROM tool_types WHERE name='Тип фильтра инструмент'")).rowCount);
  await main.getByLabel('Категория').selectOption('tool');await main.getByRole('cell',{name:'Тип фильтра инструмент',exact:true}).waitFor();assert.equal(await main.getByRole('cell',{name:'Тип фильтра оборудование изменен',exact:true}).count(),0);
  await main.getByRole('button',{name:'Типы расходников',exact:true}).click();
  for(const [kind,name] of [['ingredient','Тип фильтра ингредиент'],['decoration','Тип фильтра украшение']]){
   await main.getByRole('button',{name:'+ Добавить',exact:true}).click();await modal.getByLabel('Категория').selectOption(kind);await modal.getByLabel('Наименование типа').fill(name);await save();
  }
  assert.deepEqual((await main.locator('thead th').allTextContents()).slice(0,2),['Категория','Наименование типа']);
  await main.getByLabel('Категория').selectOption('decoration');await main.getByRole('cell',{name:'Тип фильтра украшение',exact:true}).waitFor();assert.equal(await main.getByRole('cell',{name:'Тип фильтра ингредиент',exact:true}).count(),0);
  await main.getByLabel('Категория').selectOption('ingredient');await main.getByRole('cell',{name:'Тип фильтра ингредиент',exact:true}).waitFor();assert.equal(await main.getByRole('cell',{name:'Тип фильтра украшение',exact:true}).count(),0);
 });
 await test('Браузер: оборудование перенесено в инвентарь и использует общую таблицу',async()=>{
  const type=await request('/catalog/equipment_types',{name:'Тип оборудования проверки'});
  await nav('Справочники');assert.equal(await main.getByRole('button',{name:'Оборудование',exact:true}).count(),0);
  await nav('Учет инвентаря');await main.getByRole('cell',{name:'Форма UI',exact:true}).waitFor();
  const columns=await main.locator('thead th').allTextContents();let navigations=0;const listener=()=>navigations++;page.on('framenavigated',listener);
  await main.getByRole('button',{name:'Оборудование',exact:true}).click();await main.getByRole('button',{name:'+ Добавить оборудование'}).click();await modal.getByLabel('Тип оборудования').selectOption(String(type.id));await modal.getByLabel('Наименование',{exact:false}).fill('Печь UI');await modal.getByLabel('Описание').fill('Характеристики проверки');await modal.getByLabel('Степень износа').selectOption('Новый');await modal.getByLabel('Дата приобретения').fill('2020-01-01');await modal.getByLabel('Количество').fill('2');await save();
  await main.getByRole('cell',{name:'Печь UI',exact:true}).waitFor();assert.deepEqual(await main.locator('thead th').allTextContents(),columns);assert.equal(await main.getByRole('cell',{name:'Форма UI',exact:true}).count(),0);
  await main.getByRole('button',{name:'Редактировать',exact:true}).click();await modal.waitFor({state:'visible'});assert.equal(await modal.getByLabel('Маркировка').count(),0);assert.equal(await modal.getByLabel('Наименование',{exact:false}).inputValue(),'Печь UI');assert.equal(await modal.getByLabel('Количество').inputValue(),'2');assert.equal(await modal.getByLabel('Дата приобретения').inputValue(),'2020-01-01');await modal.getByLabel('Наименование',{exact:false}).fill('Печь UI изменена');await save();
  await main.getByRole('cell',{name:'Печь UI изменена',exact:true}).waitFor();await main.getByRole('button',{name:'Удалить',exact:true}).click();await modal.getByRole('button',{name:'Подтвердить',exact:true}).click();await modal.waitFor({state:'hidden'});
  await main.getByRole('button',{name:'Инструменты',exact:true}).click();await main.getByRole('cell',{name:'Форма UI',exact:true}).waitFor();assert.equal(navigations,0);page.off('framenavigated',listener);
 });
 await test('Браузер: каталог продуктов и отдельные партии с разными сроками',async()=>{
  const type=await request('/catalog/material_types',{kind:'ingredient',name:'Тип каталога UI'});await nav('Учет продуктов');await main.getByRole('button',{name:'Каталог продуктов',exact:true}).click();await main.getByRole('button',{name:'+ Добавить',exact:true}).click();
  await modal.getByLabel('Категория продукта').selectOption('ingredient');await page.waitForFunction(()=>/^[0-9]{3}$/.test(document.querySelector('[name=sku_number]').value));assert.equal(await modal.locator('[data-sku-prefix]').textContent(),'ИНГ-');await modal.getByLabel('Артикул продукта').fill('101');await modal.getByLabel('Тип продукта').selectOption(String(type.id));await modal.getByLabel('Наименование продукта').fill('Продукт каталога UI');await modal.getByLabel('Единица складского учета').selectOption('кг');await modal.getByLabel('Закупочная цена',{exact:false}).fill('100');await modal.getByLabel('Количество товара в закупочной цене').fill('2');assert.equal(await modal.locator('[name=quantity]').count(),0);await page.screenshot({path:'work/ui-catalog-layout.png',fullPage:true});await save();
  await main.getByRole('cell',{name:'ИНГ-101',exact:true}).waitFor();assert.equal(await main.getByRole('columnheader',{name:'Характеристики',exact:true}).count(),0);await main.getByRole('button',{name:'Редактировать',exact:true}).click();await modal.getByLabel('Наименование продукта').waitFor();assert.equal(await modal.getByLabel('Наименование продукта').inputValue(),'Продукт каталога UI');await save();const product=(await pool.query("SELECT * FROM materials WHERE sku='ИНГ-101'")).rows[0];assert.equal((await pool.query('SELECT COUNT(*) n FROM material_batches WHERE material_id=$1',[product.id])).rows[0].n,0);
  await main.getByRole('button',{name:'Партии продуктов',exact:true}).click();
  for(const [quantity,date] of [['4','2099-01-01'],['6','2099-01-10']]){await main.getByRole('button',{name:'+ Добавить',exact:true}).click();await modal.getByLabel('Категория товара').selectOption('ingredient');await modal.getByLabel('Товар из каталога').selectOption(String(product.id));await modal.getByLabel('Количество товара на складе').fill(quantity);await modal.getByLabel('Дата изготовления').fill('2026-01-01');await modal.getByLabel('Дата срока годности').fill(date);await save();}
  assert.equal(await main.getByRole('cell',{name:'ИНГ-101',exact:true}).count(),2);assert.equal(await main.locator('.stock-total').getByText(/Количество:/).count(),0);await page.screenshot({path:'work/ui-material-batches.png',fullPage:true});
  const row=main.locator('tbody tr').filter({hasText:'ИНГ-101'}).first();await row.getByRole('button',{name:'Редактировать',exact:true}).click();assert.equal(await modal.getByLabel('Количество товара на складе').inputValue(),'4');await modal.getByLabel('Количество товара на складе').fill('5');await save();
  await nav('Отчет по остаткам');assert.equal(await main.locator('.group-total').filter({hasText:/кг|шт/}).count(),0);assert.ok((await main.locator('.group-total').allTextContents()).every(x=>x.startsWith('Итого стоимость:')));
  for(const batch of (await pool.query('SELECT * FROM material_batches WHERE material_id=$1',[product.id])).rows){await request('/material-batches/'+batch.id,{...batch,quantity:0},'PUT');await request('/material-batches/'+batch.id,undefined,'DELETE');}await request('/materials/'+product.id,undefined,'DELETE');
 });
 await test('Браузер: ингредиенты и украшения видны вместе, каталог переключается без перехода страницы',async()=>{
  const it=await request('/catalog/material_types',{name:'Ингредиенты проверки',kind:'ingredient'}),dt=await request('/catalog/material_types',{name:'Украшения проверки',kind:'decoration'});
  const i=await request('/materials',{kind:'ingredient',sku:'SWITCH-I',name:'Ингредиент проверки',unit:'кг',type_id:it.id,quantity:0,price:1}),d=await request('/materials',{kind:'decoration',sku:'SWITCH-D',name:'Украшение проверки',unit:'шт',type_id:dt.id,quantity:0,price:1});
  await nav('Учет продуктов');await main.getByRole('cell',{name:'SWITCH-I',exact:true}).waitFor();await main.getByRole('cell',{name:'SWITCH-D',exact:true}).waitFor();assert.equal(await main.getByRole('button',{name:'Ингредиенты',exact:true}).count(),0);
  await main.getByRole('button',{name:'Каталог продуктов',exact:true}).click();await main.getByRole('cell',{name:'SWITCH-D',exact:true}).waitFor();await main.getByRole('button',{name:'Партии продуктов',exact:true}).click();await main.getByRole('cell',{name:'SWITCH-I',exact:true}).waitFor();await request('/materials/'+i.id,undefined,'DELETE');await request('/materials/'+d.id,undefined,'DELETE');
 });
 await test('Браузер: планировка сохраняет значки, координаты и поворот',async()=>{
  await nav('Планировка цехов');await main.getByRole('button',{name:'+ Добавить цех'}).click();await modal.getByLabel('Наименование цеха').fill('Цех UI');await save();
  await main.locator('.plan-palette').getByRole('button',{name:'Выход',exact:true}).click();
  const marker=main.locator('.plan-marker');await marker.waitFor();const bounds=await marker.boundingBox();
  await page.mouse.move(bounds.x+10,bounds.y+10);await page.mouse.down();await page.mouse.move(bounds.x+90,bounds.y+55);await page.mouse.up();
  await main.getByRole('button',{name:'↻ Повернуть +90°'}).click();await main.getByRole('button',{name:'Сохранить планировку',exact:true}).click();await page.getByRole('status').filter({hasText:'Планировка сохранена'}).waitFor();
  await main.getByRole('button',{name:'Отменить изменения',exact:true}).click();await main.locator('.plan-marker').waitFor();assert.equal(await main.locator('#plan-angle').textContent(),'Поворот: 90°');
  const saved=(await pool.query('SELECT x,y FROM workshop_markers')).rows[0];assert.ok(saved.x>50&&saved.y>50);
 });
 await test('Браузер: создание заказчика, пустая форма заказа, редактирование и изображения',async()=>{
  await nav('Пользователи');await main.getByRole('button',{name:'+ Создать пользователя'}).click();await modal.getByLabel('Логин').fill('client');await modal.getByLabel('ФИО').fill('Клиент UI');await modal.locator('[name=role]').selectOption('customer');await modal.locator('[name=password]').fill('SecurePass8');await save();
  await page.locator('#account').getByRole('button',{name:'Выход',exact:true}).click();await main.getByRole('button',{name:'Войти',exact:true}).waitFor();await login('client');assert.equal(await page.locator('#navigation button').count(),1);
  await main.getByRole('button',{name:'+ Новый заказ'}).click();assert.equal(await modal.getByLabel('Наименование заказа').inputValue(),'');assert.equal(await modal.locator('[data-repeat-row]').count(),0);
  await modal.getByLabel('Наименование заказа').fill('Заказ UI');await modal.getByLabel('Описание изделия').fill('Описание UI');assert.equal(await modal.getByRole('heading',{name:'Размеры готового изделия'}).count(),0);
  await modal.getByLabel('Изображения от заказчика').setInputFiles({name:'cake.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlWQAAAAASUVORK5CYII=','base64')});await modal.getByLabel('Изображения от заказчика').setInputFiles({name:'cake-2.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlWQAAAAASUVORK5CYII=','base64')});assert.equal(await modal.locator('.image-picker figure').count(),2);await save();await main.getByRole('cell',{name:'Заказ UI',exact:true}).waitFor();
  await main.getByRole('button',{name:'Редактировать',exact:true}).click();await modal.waitFor({state:'visible'});assert.equal(await modal.getByLabel('Наименование заказа').inputValue(),'Заказ UI');assert.equal(await modal.locator('[data-repeat-row=sizes]').count(),0);await modal.getByLabel('Наименование заказа').fill('Заказ UI изменён');await save();
  await main.getByRole('button',{name:'Просмотр',exact:true}).click();await modal.getByRole('heading',{name:'Изображения',exact:true}).waitFor();assert.equal(await modal.getByRole('heading',{name:'Размеры',exact:true}).count(),1);assert.equal(await modal.locator('.thumb-img').count(),2);await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'work/ui-mobile.png',fullPage:true});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false,'На мобильном экране не должно быть горизонтального скролла всей страницы');
 });
 await test('Браузер: менеджер, мастер и закупщик обрабатывают заказ до отгрузки',async()=>{
  await page.setViewportSize({width:1440,height:1000});await logout();await login('chief');
  for(const [role,loginName] of [['client-manager','manager'],['purchase-manager','buyer'],['master','technologist']])await request('/users',{login:loginName,role,password:'SecurePass8',full_name:loginName});
  const type=await request('/catalog/material_types',{name:'Тип UI',kind:'ingredient'});
  await request('/materials',{kind:'ingredient',sku:'UI-1',name:'Материал UI',unit:'кг',type_id:type.id,quantity:10,price:50});
  await logout();await login('manager');assert.deepEqual(await page.locator('#navigation button').allTextContents(),['Заказы','Изделия и спецификации']);
  await main.getByRole('button',{name:'Принять',exact:true}).click();await save();await main.getByRole('button',{name:'На подтверждение',exact:true}).waitFor();
  // Creating a customer from an order preserves the draft instead of losing entered data.
  await main.getByRole('button',{name:'+ Новый заказ'}).click();await modal.getByLabel('Наименование заказа').fill('Черновик UI');await modal.getByRole('button',{name:'+ Создать заказчика'}).click();await modal.getByLabel('Логин').fill('newclient');await modal.locator('[name=password]').fill('SecurePass8');await modal.getByRole('button',{name:'Сохранить',exact:true}).click();
  await modal.getByRole('button',{name:'+ Создать заказчика'}).waitFor();assert.equal(await modal.getByLabel('Наименование заказа').inputValue(),'Черновик UI');assert.ok(await modal.locator('[name=customer_id]').inputValue());await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await logout();await login('technologist');await nav('Изделия и спецификации');await main.getByRole('cell',{name:'Записей пока нет',exact:true}).waitFor();await main.getByRole('button',{name:'+ Добавить изделие',exact:true}).click();await modal.getByLabel('Наименование изделия').fill('Каталог UI');await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();await modal.getByRole('button',{name:'Закрыть окно'}).click();await main.getByRole('button',{name:'Редактировать',exact:true}).click();
  await modal.locator('section').filter({has:page.getByRole('heading',{name:'Ингредиенты',exact:true})}).getByRole('button',{name:'+ Добавить',exact:true}).click();await modal.getByLabel('Ингредиент',{exact:false}).selectOption({label:'UI-1 · Материал UI (кг)'});await modal.locator('[data-repeat-row=ingredients] [name=quantity]').fill('2');
  await modal.locator('section').filter({has:page.getByRole('heading',{name:'Операции в порядке выполнения',exact:true})}).getByRole('button',{name:'+ Добавить',exact:true}).click();await modal.getByLabel('Операция',{exact:false}).fill('Сборка UI');await modal.getByLabel('Время, минут').fill('15');await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await logout();await login('manager');await main.getByRole('button',{name:'Выбрать спецификацию',exact:true}).click();await modal.getByLabel('Спецификация изделия').selectOption({label:'Каталог UI'});await save();await main.getByRole('button',{name:'Оценка / Гант'}).click();await modal.getByRole('heading',{name:'Диаграмма Ганта'}).waitFor();assert.equal(await modal.locator('.gantt-bar').count(),1);await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await main.getByRole('button',{name:'На подтверждение',exact:true}).click();await modal.getByLabel('Стоимость заказа').fill('500');await modal.getByLabel('Плановая дата готовности').fill('2099-01-01');await save();
  await main.getByRole('button',{name:'Предоплата / В закупку'}).click();await modal.getByLabel('Всего получено').fill('250');await save();
  await logout();await login('buyer');await main.getByRole('button',{name:'В производство',exact:true}).click();await save();await main.getByRole('cell',{name:'Записей пока нет'}).waitFor();
  await logout();await login('technologist');await main.getByRole('button',{name:'На контроль',exact:true}).click();await save();await main.getByRole('button',{name:'Контроль качества',exact:true}).click();await modal.getByRole('button',{name:'+ Добавить параметр'}).click();await modal.getByLabel('Параметр качества').fill('Проверка UI');await modal.getByLabel('Результат').selectOption('true');await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'+ Добавить параметр'}).waitFor();await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await main.getByRole('button',{name:'Готов',exact:true}).click();await save();
  await logout();await login('manager');await main.getByRole('button',{name:'Отгрузка / Выполнен'}).click();await modal.getByLabel('Всего оплачено').fill('500');await save();await main.locator('.status-done').waitFor();
  assert.equal((await pool.query('SELECT quantity FROM materials')).rows[0].quantity,8);
 });
 await test('Браузер: мастер видит инструменты и создает изделие с несколькими изображениями',async()=>{
  await logout();await login('technologist');assert.equal(await page.locator('#navigation').getByRole('button',{name:'Справочники',exact:true}).count(),0);
  await nav('Учет инвентаря');await main.getByRole('button',{name:'Инструменты',exact:true}).click();await main.getByRole('cell',{name:'Форма UI',exact:true}).waitFor();assert.equal(await main.getByRole('button',{name:'+ Добавить инструмент'}).count(),0);assert.equal(await main.getByRole('button',{name:'Редактировать',exact:true}).count(),0);
  await nav('Изделия и спецификации');await main.getByRole('button',{name:'+ Добавить изделие',exact:true}).click();await modal.waitFor({state:'visible'});assert.equal(await modal.getByRole('heading',{name:'Индивидуальные размеры',exact:true}).count(),0);
  await modal.getByLabel('Наименование изделия').fill('Изделие с инструкцией UI');assert.equal(await modal.getByLabel('Инструкция по изготовлению').count(),0);assert.equal(await modal.locator('[data-cake-sizes]').count(),0);
  const buffer=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlWQAAAAASUVORK5CYII=','base64');
  await modal.getByLabel('Изображения',{exact:false}).setInputFiles([{name:'sample-1.png',mimeType:'image/png',buffer},{name:'sample-2.png',mimeType:'image/png',buffer}]);assert.equal(await modal.locator('.image-picker figure').count(),2);await modal.getByLabel('Изображения',{exact:false}).setInputFiles({name:'sample-3.png',mimeType:'image/png',buffer});assert.equal(await modal.locator('.image-picker figure').count(),3);await modal.getByRole('button',{name:'Удалить sample-2.png',exact:true}).click();assert.equal(await modal.locator('.image-picker figure').count(),2);await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();assert.equal(await modal.locator('.thumb-img').count(),2);assert.equal(await modal.getByRole('heading',{name:'Инструкция по изготовлению',exact:true}).count(),0);
  await modal.getByRole('button',{name:'Закрыть окно'}).click();await main.locator('tbody tr').filter({hasText:'Изделие с инструкцией UI'}).getByRole('button',{name:'Редактировать',exact:true}).click();await modal.waitFor({state:'visible'});assert.equal(await modal.getByLabel('Инструкция по изготовлению').count(),0);
  const attached=modal.locator('.attached-product-images .thumb-img');await attached.first().waitFor({state:'visible'});assert.equal(await attached.count(),2);assert.deepEqual(await attached.evaluateAll(nodes=>nodes.map(node=>node.alt)),['sample-1.png','sample-3.png']);
  const originalSources=await attached.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('src')));assert.ok(await attached.evaluateAll(nodes=>nodes.every(node=>node.complete&&node.naturalWidth>0)));
  await page.screenshot({path:'work/ui-spec-edit-images.png',fullPage:true});
  await modal.getByLabel('Изображения',{exact:false}).setInputFiles({name:'sample-4.png',mimeType:'image/png',buffer});assert.equal(await attached.count(),2);assert.equal(await modal.locator('.image-picker figure').count(),1);
  await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();assert.equal(await modal.locator('.thumb-img').count(),3);assert.deepEqual((await modal.locator('.thumb-img').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('src')))).slice(0,2),originalSources);
  await modal.getByRole('button',{name:'Редактировать спецификацию'}).click();await modal.locator('.attached-product-images .thumb-img').first().waitFor();assert.equal(await modal.locator('.attached-product-images .thumb-img').count(),3);
  await modal.getByLabel('Описание изделия').fill('Несохраненный текст');const tabsBefore=page.context().pages().length;
  await modal.locator('.attached-product-images .thumb-img').first().click();const viewer=page.locator('#image-viewer');await viewer.waitFor({state:'visible'});assert.equal(page.context().pages().length,tabsBefore);assert.ok((await viewer.boundingBox()).width>=1400);await page.screenshot({path:'work/ui-image-fullscreen.png'});await viewer.getByRole('button',{name:'Закрыть изображение',exact:true}).click();assert.equal(await modal.getByLabel('Описание изделия').inputValue(),'Несохраненный текст');
  await modal.locator('[data-action=remove-spec-image]').first().click();assert.equal(await modal.locator('.attached-product-images .thumb-img').count(),2);await modal.getByRole('button',{name:'Отмена',exact:true}).click();
  await main.locator('tbody tr').filter({hasText:'Изделие с инструкцией UI'}).getByRole('button',{name:'Редактировать',exact:true}).click();await modal.locator('.attached-product-images .thumb-img').first().waitFor();assert.equal(await modal.locator('.attached-product-images .thumb-img').count(),3);
  await modal.locator('[data-action=remove-spec-image]').first().click();await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();assert.equal(await modal.locator('.thumb-img').count(),2);assert.equal(await modal.locator('[data-action=delete-image], [data-action=remove-spec-image]').count(),0);
  await modal.locator('.thumb-img').first().click();await viewer.waitFor({state:'visible'});await page.keyboard.press('Escape');await viewer.waitFor({state:'hidden'});assert.equal(await modal.isVisible(),true);await modal.getByRole('button',{name:'Закрыть окно'}).click();
 });
 await test('Браузер: разные заказы выбирают одну спецификацию без новых позиций каталога',async()=>{
  const before=(await pool.query('SELECT id FROM products WHERE is_catalog=1 ORDER BY id')).rows;
  await logout();await login('client');
  for(const name of ['Экземпляр UI один','Экземпляр UI два']){
   await main.getByRole('button',{name:'+ Новый заказ'}).click();await modal.getByLabel('Наименование заказа').fill(name);await modal.getByLabel('Спецификация изделия').selectOption({label:'Каталог UI'});await save();await main.getByRole('cell',{name,exact:true}).waitFor();
  }
  assert.deepEqual((await pool.query('SELECT id FROM products WHERE is_catalog=1 ORDER BY id')).rows,before);
  const orders=(await pool.query("SELECT product_id,specification_id FROM orders WHERE name IN('Экземпляр UI один','Экземпляр UI два')")).rows;assert.equal(orders.length,2);assert.equal(orders[0].specification_id,orders[1].specification_id);assert.equal(orders[0].product_id,null);assert.equal(orders[1].product_id,null);
 });
 await test('Браузер: рецепты без размеров, размеры заказа с суммой под высотой',async()=>{
  await logout();await login('chief');await nav('Изделия и спецификации');
  await main.getByRole('button',{name:'+ Добавить изделие',exact:true}).click();await modal.getByLabel('Наименование изделия').fill('Крем проверки');await modal.getByLabel('Вид спецификации').selectOption('semifinished');
  assert.equal(await modal.getByRole('heading',{name:'Размеры',exact:true}).count(),0);assert.equal(await modal.getByLabel('Это торт',{exact:true}).count(),0);
  await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await main.getByRole('button',{name:'Полуфабрикаты',exact:true}).click();await main.getByRole('cell',{name:'Крем проверки',exact:true}).waitFor();assert.equal(await main.getByRole('cell',{name:'Каталог UI',exact:true}).count(),0);
  await main.getByRole('button',{name:'+ Добавить изделие',exact:true}).click();await modal.getByLabel('Наименование изделия').fill('Типовой рецепт проверки');await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();
  assert.equal(await modal.getByRole('heading',{name:'Размеры',exact:true}).count(),0);await modal.getByRole('button',{name:'Редактировать спецификацию'}).click();assert.equal(await modal.getByLabel('Количество ярусов',{exact:true}).count(),0);await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await main.getByRole('button',{name:'Готовые изделия',exact:true}).click();await main.getByRole('cell',{name:'Типовой рецепт проверки',exact:true}).waitFor();assert.equal(await main.getByRole('cell',{name:'Крем проверки',exact:true}).count(),0);
  assert.deepEqual((await main.locator('thead th').allTextContents()).slice(1,3),['Наименование','Вид']);
  await nav('Заказы');await main.getByRole('button',{name:'+ Новый заказ'}).click();await modal.getByLabel('Наименование заказа').fill('Заказ директора UI');await modal.getByLabel(/^Заказчик/).selectOption({label:'Клиент UI'});await modal.getByLabel('Спецификация изделия').selectOption({label:'Типовой рецепт проверки'});
  assert.equal(await modal.locator('[name=total_height]').count(),0);const count=modal.getByLabel('Количество ярусов',{exact:true});assert.ok((await count.boundingBox()).width<=220);
  await count.fill('2');assert.equal(await modal.locator('[data-tier]').count(),2);assert.deepEqual(await modal.locator('.cake-dimensions thead th').allTextContents(),['Ярус','Диаметр, см','Высота, см']);
  await modal.getByLabel('Диаметр яруса 1, см',{exact:true}).fill('30');await modal.getByLabel('Высота яруса 1, см',{exact:true}).fill('8.5');await modal.getByLabel('Диаметр яруса 2, см',{exact:true}).fill('20');await modal.getByLabel('Высота яруса 2, см',{exact:true}).fill('6.25');
  assert.equal(await modal.locator('[data-total-height]').textContent(),'Суммарная высота: 14,75 см');assert.equal(await modal.locator('.cake-dimensions tfoot tr td').last().locator('[data-total-height]').count(),1);
  await modal.getByLabel('Высота яруса 2, см',{exact:true}).fill('');assert.equal(await modal.locator('[data-total-height]').textContent(),'Суммарная высота: 8,5 см (заполнено 1 из 2)');await modal.getByLabel('Высота яруса 2, см',{exact:true}).fill('6.25');
  await count.fill('1');assert.equal(await modal.locator('[data-tier]').count(),1);assert.equal(await modal.locator('[data-total-height]').textContent(),'Суммарная высота: 8,5 см');await count.fill('2');assert.equal(await modal.getByLabel('Диаметр яруса 2, см',{exact:true}).inputValue(),'20');
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.setViewportSize({width:1440,height:1000});await modal.locator('.cake-dimensions').scrollIntoViewIfNeeded();await page.screenshot({path:'work/ui-order-dimensions.png',fullPage:true});
  await save();const row=main.locator('tbody tr').filter({hasText:'Заказ директора UI'});await row.getByRole('button',{name:'Редактировать',exact:true}).click();assert.equal(await count.inputValue(),'2');assert.equal(await modal.locator('[data-total-height]').textContent(),'Суммарная высота: 14,75 см');await modal.getByLabel('Высота яруса 2, см',{exact:true}).fill('7');await modal.getByLabel('Наименование заказа').fill('Заказ директора UI исправлен');await save();
  await main.locator('tbody tr').filter({hasText:'Заказ директора UI исправлен'}).getByRole('button',{name:'Просмотр',exact:true}).click();await modal.getByText('Суммарная высота: 15,5 см',{exact:true}).waitFor();await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await nav('Изделия и спецификации');await main.locator('tbody tr').filter({hasText:'Типовой рецепт проверки'}).getByRole('button',{name:'Спецификация',exact:true}).click();assert.equal(await modal.getByRole('heading',{name:'Размеры',exact:true}).count(),0);await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await nav('Сбои оборудования');assert.equal(await main.getByRole('button',{name:'+ Зарегистрировать сбой'}).count(),1);
 });
 await test('Браузер: все разделы состава доступны при создании, материалы разделены по категориям',async()=>{
  const ingredientType=await request('/catalog/material_types',{name:'Тип ингредиента рецепта',kind:'ingredient'}),decorationType=await request('/catalog/material_types',{name:'Тип украшения рецепта',kind:'decoration'});
  const ingredient=await request('/materials',{kind:'ingredient',sku:'RECIPE-I',name:'Ингредиент рецепта',type_id:ingredientType.id,unit:'кг',quantity:5,price:20});
  const decoration=await request('/materials',{kind:'decoration',sku:'RECIPE-D',name:'Украшение рецепта',type_id:decorationType.id,unit:'шт',quantity:10,price:5});
  const component=await request('/products',{name:'Полуфабрикат рецепта',kind:'semifinished',operations:[{name:'Приготовить крем',minutes:5}]});
  await nav('Изделия и спецификации');await main.getByRole('button',{name:'+ Добавить изделие',exact:true}).click();
  await modal.getByLabel('Наименование изделия').waitFor({state:'visible'});
  const block=name=>modal.locator('section.repeat-block').filter({has:page.getByRole('heading',{name,exact:true})});
  assert.deepEqual(await modal.locator('section.repeat-block h3').allTextContents(),['Ингредиенты','Украшения для торта','Полуфабрикаты','Операции в порядке выполнения']);
  await modal.getByLabel('Наименование изделия').fill('Полный рецепт с первого сохранения');
  for(const name of ['Ингредиенты','Украшения для торта','Полуфабрикаты','Операции в порядке выполнения'])await block(name).getByRole('button',{name:'+ Добавить',exact:true}).click();
  const ingredients=block('Ингредиенты'),decorations=block('Украшения для торта');
  assert.equal(await ingredients.locator(`option[value="${decoration.id}"]`).count(),0);assert.equal(await decorations.locator(`option[value="${ingredient.id}"]`).count(),0);
  await ingredients.locator('[name=material_id]').selectOption(String(ingredient.id));await ingredients.locator('[name=quantity]').fill('2.5');
  await decorations.locator('[name=material_id]').selectOption(String(decoration.id));await decorations.locator('[name=quantity]').fill('3');
  await block('Полуфабрикаты').locator('[name=component_id]').selectOption(String(component.id));await block('Полуфабрикаты').locator('[name=quantity]').fill('2');
  await block('Операции в порядке выполнения').getByLabel('Операция',{exact:false}).fill('Сборка рецепта');await modal.getByLabel('Время, минут').fill('12');await modal.getByLabel('Описание выполнения').fill('Собрать торт и украсить.');
  await block('Украшения для торта').scrollIntoViewIfNeeded();await page.screenshot({path:'work/ui-recipe-create.png',fullPage:true});
  await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();
  const recipe=(await pool.query("SELECT id FROM products WHERE name='Полный рецепт с первого сохранения'")).rows[0];
  assert.equal((await pool.query('SELECT COUNT(*) count FROM product_materials WHERE product_id=$1',[recipe.id])).rows[0].count,2);assert.equal((await pool.query('SELECT quantity FROM product_components WHERE product_id=$1',[recipe.id])).rows[0].quantity,2);assert.equal((await pool.query('SELECT name FROM operations WHERE product_id=$1',[recipe.id])).rows[0].name,'Сборка рецепта');
  await modal.getByRole('button',{name:'Редактировать спецификацию'}).click();assert.equal(await ingredients.locator('[name=quantity]').inputValue(),'2.5');assert.equal(await decorations.locator('[name=quantity]').inputValue(),'3');assert.equal(await block('Полуфабрикаты').locator('[name=quantity]').inputValue(),'2');assert.equal(await modal.getByLabel('Описание выполнения').inputValue(),'Собрать торт и украсить.');
  await decorations.getByRole('button',{name:'Удалить',exact:true}).click();await ingredients.locator('[name=quantity]').fill('4');
  await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.getByRole('button',{name:'Печать спецификации'}).waitFor();assert.deepEqual((await pool.query('SELECT material_id,quantity FROM product_materials WHERE product_id=$1',[recipe.id])).rows,[{material_id:ingredient.id,quantity:4}]);await modal.getByRole('button',{name:'Закрыть окно'}).click();
 });
 await test('Браузер: мобильная компоновка, масштаб ниже 320 и неизменные пропорции схемы',async()=>{
  const photo=await fs.readFile(path.join(process.cwd(),'Материалы','Ресурсы - Сессия 2','Цеха','Заготовительный цех.png'));
  const workshop=await request('/workshops',{name:'Мобильная схема',photo:{name:'plan.png',data:photo.toString('base64')}});await nav('Планировка цехов');await main.getByLabel('Цех',{exact:true}).selectOption(String(workshop.id));await main.locator('.plan-layer>img').waitFor();await page.waitForFunction(()=>document.querySelector('.plan-layer>img')?.naturalWidth>0);
  await main.locator('.plan-palette').getByRole('button',{name:'Выход',exact:true}).click();
  for(const width of [1440,768,480,390,320,280,240]){
   await page.setViewportSize({width,height:900});await page.waitForTimeout(100);
   const metrics=await page.evaluate(()=>{const layer=document.querySelector('.plan-layer'),image=layer.querySelector(':scope>img');return {body:document.body.getBoundingClientRect().right,scale:Number(getComputedStyle(document.body).zoom),ratio:layer.clientWidth/layer.clientHeight,natural:image.naturalWidth/image.naturalHeight};});
   assert.ok(metrics.body<=width+1,JSON.stringify({width,...metrics}));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Переполнение страницы при ${width}px`);assert.ok(Math.abs(metrics.scale-Math.min(1,width/320))<0.001);assert.ok(Math.abs(metrics.ratio-metrics.natural)<0.02);
   const before=await main.locator('.plan-marker').evaluate(marker=>({left:marker.style.left,top:marker.style.top}));await main.getByRole('button',{name:'↻ Повернуть +90°'}).click();await page.waitForTimeout(50);assert.deepEqual(await main.locator('.plan-marker').evaluate(marker=>({left:marker.style.left,top:marker.style.top})),before);
   const ratio=await main.locator('.plan-layer').evaluate(layer=>layer.clientWidth/layer.clientHeight);assert.ok(Math.abs(ratio-metrics.natural)<0.02);
  }
  await page.screenshot({path:'work/ui-responsive-240.png',fullPage:true});
  await main.getByRole('button',{name:'Свойства / Схема'}).click();await modal.waitFor({state:'visible'});const box=await modal.boundingBox();assert.ok(box.x>=-1&&box.x+box.width<=241,JSON.stringify(box));await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'work/ui-responsive-workshop-mobile.png',fullPage:true});await page.setViewportSize({width:1440,height:1000});
 });
 await test('Браузер: на десктопе нет ошибок JavaScript и отсутствующих ресурсов',async()=>{
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'work/ui-orders.png',fullPage:true});assert.deepEqual(errors,[]);
 });
}finally{
 await browser?.close();await new Promise(resolve=>server.close(resolve));app.locals.sessionStore.close();await pool.end();await rm(testDir,{recursive:true,force:true});
}
