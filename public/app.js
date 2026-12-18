import './responsive.js';
import {openImageViewer} from './image-viewer.js';
import {$,$$,e,n,money,day,time,duration,state,api,send,button,actions,heading,table,field,getValues,nullable,toast,closeModal,showModal,openForm,confirmAction,fileImage,photo,quantities,printView} from './ui.js';

import {dimensionsForm,bindDimensions,readDimensions,dimensionsView,extraSizes} from './dimensions-ui.js';
const canManageProducts=()=>['director','master'].includes(state.user.role);
const productKinds=[{value:'finished',label:'Готовое изделие'},{value:'semifinished',label:'Полуфабрикат'}];
const productKindName=kind=>kind==='semifinished'?'Полуфабрикат':'Готовое изделие';
const roleNames={director:'Директор','client-manager':'Менеджер по работе с клиентами','purchase-manager':'Менеджер по закупкам',master:'Мастер',customer:'Заказчик'};
const labels={orders:'Заказы',inventory:'Учет инвентаря',consumables:'Учет продуктов',products:'Изделия и спецификации',workshops:'Планировка цехов',report:'Отчет по остаткам',catalogs:'Справочники',users:'Пользователи',failures:'Сбои оборудования'};
const navigation={director:['orders','workshops','inventory','consumables','products','report','failures','catalogs','users'],'client-manager':['orders','products'],'purchase-manager':['orders','consumables','inventory','report','catalogs'],master:['orders','products','consumables','inventory','failures'],customer:['orders']};
const statusNames={new:'Новый',specification:'Составление спецификации',confirmation:'Подтверждение',procurement:'Закупка',production:'Производство',quality:'Контроль',ready:'Готов',completed:'Выполнен',cancelled:'Отменен'};
const statusClass={new:'new',specification:'spec',confirmation:'confirm',procurement:'purchase',production:'production',quality:'control',ready:'ready',completed:'done',cancelled:'cancel'};
const status=s=>`<span class="status status-${statusClass[s]||'new'}">${e(statusNames[s]||s)}</span>`;
const canEditMaterials=()=>['director','purchase-manager'].includes(state.user.role);
let renderId=0;
async function lookups(){if(state.user&&state.user.role!=='customer')state.lookups=await api('/lookups');}
function renderHeader(){
 $('#account').innerHTML=state.user?`${state.user.photo_id?`<img class="account-photo" src="/api/media/${state.user.photo_id}" alt="Фото пользователя">`:''}<div class="account-info"><strong>${e(state.user.full_name||state.user.login)}</strong><span>${e(roleNames[state.user.role])}</span></div>${button('Профиль','profile')}${button('Выход','logout')}`:'';
 const nav=$('#navigation');nav.hidden=!state.user;
 nav.innerHTML=state.user?navigation[state.user.role].map(page=>`<button type="button" data-action="navigate" data-page="${page}" class="sub-btn ${state.page===page?'active':''}" ${state.page===page?'aria-current="page"':''}>${e(labels[page])}</button>`).join(''):'';
}
async function refreshSession(){Object.assign(state,await api('/session'));renderHeader();}
function auth(mode=state.setup?'setup':'login') {
 state.authMode=mode;renderHeader();
 const registering=mode!=='login';
 $('#content').innerHTML=heading(mode==='setup'?'Первоначальная настройка':registering?'Регистрация заказчика':'Авторизация')+`<div class="auth-wrapper"><div class="auth-card"><h2>${mode==='setup'?'Создание аккаунта директора':registering?'Создание аккаунта':'Вход в систему'}</h2>${mode==='setup'?'<p class="notice">Создайте первый аккаунт директора. Через него можно добавить сотрудников и заполнить справочники.</p>':''}<form id="auth-form" class="form"><div id="auth-error" class="error" role="alert" hidden></div>${field('login','Логин','',{required:true,autocomplete:'username'})}${field('password',registering?'Пароль: 5–20 символов, заглавная и строчная буквы':'Пароль','',{type:'password',required:true,autocomplete:registering?'new-password':'current-password'})}${registering?field('password2','Повторите пароль','',{type:'password',required:true,autocomplete:'new-password'})+field('full_name','ФИО')+field('email','Электронная почта','',{type:'email'}):''}<button class="btn btn-primary" type="submit">${registering?'Создать аккаунт':'Войти'}</button>${mode==='login'?button('Регистрация','auth-mode',{mode:'register'}):mode==='register'?button('Назад','auth-mode',{mode:'login'}):''}</form></div></div>`;
 $('#auth-form').addEventListener('submit',async ev=>{
  ev.preventDefault();const form=ev.target;const values=getValues(form);const errorBox=$('#auth-error');errorBox.hidden=true;
  if(registering&&values.password!==values.password2){errorBox.textContent='Пароли не совпадают.';errorBox.hidden=false;return;}
  const controls=$$('input,button',form);const data={...values};controls.forEach(c=>c.disabled=true);
  let blocked=false;
  try {
   if(registering){await send(mode==='setup'?'/setup':'/register',data);state.setup=false;toast('Аккаунт создан. Войдите в систему.');auth('login');}
   else{const result=await send('/login',data);Object.assign(state,result);await lookups();state.page='orders';await renderPage();}
  }catch(error){errorBox.textContent=error.message;errorBox.hidden=false;if(error.retryAfter){blocked=true;let seconds=error.retryAfter;const timer=setInterval(()=>{seconds--;errorBox.textContent=seconds>0?`Вход заблокирован. Повторите через ${seconds} сек.`:'Можно повторить вход.';if(seconds<=0){clearInterval(timer);controls.forEach(c=>c.disabled=false);}},1000);}}
  finally{if(!blocked)controls.forEach(c=>c.disabled=false);}
 });
}
async function renderPage(){
 if(!state.user)return auth();const current=++renderId;renderHeader();$('#content').innerHTML='<p class="empty">Загрузка…</p>';
 try{
  const html=await ({orders:ordersPage,consumables:materialsPage,inventory:inventoryPage,products:productsPage,catalogs:catalogsPage,users:usersPage,failures:failuresPage,workshops:workshopsPage,report:reportPage}[state.page])();
  if(current!==renderId)return;$('#content').innerHTML=html;
  if(state.page==='workshops')bindPlan();
 }catch(error){if(current!==renderId)return;if(error.status===401){state.user=null;await refreshSession();auth();return;}$('#content').innerHTML=heading(labels[state.page])+`<div class="error">${e(error.message)}</div>${button('Повторить загрузку','refresh')}`;}
}
const orderFilters=[{value:'',label:'Все заказы'},{value:'new',label:'Новые заказы'},{value:'current',label:'Текущие заказы'},{value:'completed',label:'Выполненные заказы'},{value:'cancelled',label:'Отклоненные заказы'}];
async function ordersPage(){
 state.rows=await api('/orders'+(state.filters.group?'?group='+state.filters.group:''));
 return heading(state.user.role==='customer'?'Мои заказы':'Список заказов')+`<div class="toolbar">${['director','customer','client-manager'].includes(state.user.role)?button('+ Новый заказ','new-order',{},'primary'):''}<label for="order-filter">Фильтр:</label><select id="order-filter" data-change="order-filter">${orderFilters.map(x=>`<option value="${x.value}" ${state.filters.group===x.value?'selected':''}>${x.label}</option>`).join('')}</select>${button('Обновить','refresh')}${button('Печать','print')}</div>`+table(['Номер / ID','Дата','Наименование','Статус','Стоимость / Оплачено','Заказчик','Плановая дата','Менеджер','Действия'],state.rows.map(o=>[
 `${e(o.number)}<div class="muted">ID ${o.id}</div>`,day(o.created_at),e(o.name),status(o.status),`${money(o.cost)}<div class="muted">Оплачено: ${money(o.paid)}</div>`,e(o.customer_name||o.customer_login),day(o.planned_on),e(o.manager_name||o.manager_login||'—'),orderActions(o)
 ]));
}
function orderActions(o){
 const r=state.user.role;const b=[button('Просмотр','view-order',{id:o.id})];
 const next=(label,value)=>b.push(button(label,'order-status',{id:o.id,status:value},'primary'));
 if(o.status==='new'&&r==='customer'){b.push(button('Редактировать','edit-order',{id:o.id}));b.push(button('Удалить','delete-order',{id:o.id},'danger'));}
 if(r==='customer'&&['new','specification','confirmation'].includes(o.status))b.push(button('Отменить','order-status',{id:o.id,status:'cancelled'},'danger'));
 if(['director','client-manager'].includes(r)){
  if(o.status==='new')next('Принять','specification');
  if(o.status==='specification'){b.push(button('Выбрать спецификацию','choose-specification',{id:o.id}));next('На подтверждение','confirmation');}
  if(o.status==='confirmation')next('Предоплата / В закупку','procurement');
  if(o.status==='ready')next('Отгрузка / Выполнен','completed');
  if(['new','specification','confirmation'].includes(o.status))b.push(button('Отклонить','order-status',{id:o.id,status:'cancelled'},'danger'));
  if(o.status!=='new')b.push(button('Оценка / Гант','estimate',{id:o.id}));
 }
 if(['director','purchase-manager'].includes(r)&&o.status==='procurement')next('В производство','production');
 if(['director','master'].includes(r)){
  if(o.product_id)b.push(button('Спецификация','view-product',{id:o.product_id}));
  if(o.status==='production')next('На контроль','quality');
  if(o.status==='quality'){b.push(button('Контроль качества','quality',{id:o.id}));next('Готов','ready');}
 }
 if(r==='director'){b.push(button('Редактировать','edit-order',{id:o.id}));if(o.status!=='quality')b.push(button('Контроль качества','quality',{id:o.id}));}
 if(['director','client-manager'].includes(r))b.push(button('История','history',{id:o.id}));
 return actions(b);
}
function repeatBlock(kind,title,rows=[]){return `<section class="repeat-block"><h3>${e(title)}</h3><div data-repeat="${kind}">${rows.map(row=>repeatRow(kind,row)).join('')}</div>${button('+ Добавить','add-repeat',{kind})}</section>`;}
function repeatRow(kind,v={}){
 let content='';
 if(kind==='sizes')content=field('size-name','Наименование замера',v.name||'',{required:true})+field('size-unit','Единица измерения',v.unit||'',{required:true})+field('size-value','Значение',v.value??'',{required:true,type:'number',min:0.0000001});
 if(['ingredients','decorations'].includes(kind))content=field('material_id',kind==='ingredients'?'Ингредиент':'Украшение для торта',v.material_id||'',{options:state.allMaterials.filter(x=>x.kind===(kind==='ingredients'?'ingredient':'decoration')).map(x=>({value:x.id,label:`${x.sku} · ${x.name} (${x.unit})`})),required:true})+field('quantity','Количество',v.quantity??'',{type:'number',min:0.0000001,required:true});
 if(kind==='components')content=field('component_id','Полуфабрикат',v.component_id||'',{options:state.products.filter(p=>p.id!==state.editProductId&&p.kind==='semifinished'),required:true})+field('quantity','Количество изделий',v.quantity??'',{type:'number',step:1,min:1,required:true});
 if(kind==='operations')content=field('operation-name','Операция',v.name||'',{required:true})+field('equipment_type_id','Тип оборудования',v.equipment_type_id||'',{options:state.lookups.equipment_types,empty:'Без оборудования'})+field('minutes','Время, минут',v.minutes??'',{type:'number',min:0.01,required:true});
 content+=button('Удалить','remove-repeat',{},'danger');
 if(kind==='operations')content+=field('operation-description','Описание выполнения',v.description||'',{type:'textarea',class:'operation-description'});
 return `<div class="repeat-row ${['ingredients','decorations'].includes(kind)?'material-row':kind==='components'?'component-row':kind==='operations'?'operation-row':''}" data-repeat-row="${kind}">${content}</div>`;
}
function readRepeats(form,kind){return $$(`[data-repeat-row="${kind}"]`,form).map(row=>{
 const value=name=>$(`[name="${name}"]`,row)?.value;
 if(kind==='sizes')return {name:value('size-name'),unit:value('size-unit'),value:Number(value('size-value'))};
 if(['ingredients','decorations'].includes(kind))return {material_id:Number(value('material_id')),quantity:Number(value('quantity'))};
 if(kind==='components')return {component_id:Number(value('component_id')),quantity:Number(value('quantity'))};
 return {name:value('operation-name'),equipment_type_id:nullable(value('equipment_type_id')),minutes:Number(value('minutes')),description:value('operation-description')};
 });}
async function orderForm(o=null,draft=null){
 if(['director','client-manager'].includes(state.user.role))await lookups();
 const p=o?await api('/orders/'+o.id):draft;const specifications=(await api('/products')).filter(p=>p.kind==='finished');
 openForm(o?'Редактирование заказа':'Новый заказ',`${o?`<p class="notice">Заказ №${e(o.number)} · ${day(o.created_at)}</p>`:'<p class="hint">Номер и дата будут назначены автоматически при сохранении.</p>'}${field('name','Наименование заказа',o?.name||draft?.name||'',{required:true})}${(['director','client-manager'].includes(state.user.role)&&!o||state.user.role==='director')?field('customer_id','Заказчик',p?.customer_id||draft?.customer_id||'',{options:state.lookups.customers.map(u=>({value:u.id,label:u.full_name||u.login})),required:true})+(!o?button('+ Создать заказчика','new-customer'):''):''}${field('specification_id','Спецификация изделия',p?.specification_id||draft?.specification_id||'',{options:specifications,empty:'Пока без спецификации'})}${field('description','Описание изделия',p?.description||'',{type:'textarea'})}${dimensionsForm(p?.sizes||[])}${extraSizes(p?.sizes).length?repeatBlock('sizes','Дополнительные размеры',extraSizes(p.sizes)):''}${state.user.role==='director'&&o?field('cost','Стоимость заказа, ₽',p.cost??'',{type:'number',min:0.01})+field('planned_on','Плановая дата готовности',p.planned_on||'',{type:'date'})+field('paid','Всего оплачено, ₽',p.paid??0,{type:'number',min:0})+field('manager_id','Ответственный менеджер',p.manager_id||'',{options:state.lookups.managers,empty:'Не назначен'}):''}${!o?field('photos','Изображения от заказчика','',{type:'file',multiple:true,hint:'PNG, JPEG, GIF, WebP; до 5 МБ на изображение, суммарно до 8 МБ.'}):'<p class="hint">Изображения можно добавить или удалить в просмотре заказа.</p>'}`,async form=>{
  const values=getValues(form);const payload={name:values.name,description:values.description,specification_id:nullable(values.specification_id),sizes:readDimensions(form,readRepeats(form,'sizes')),...(o?{version:p.version}:{})};
  if(values.customer_id)payload.customer_id=Number(values.customer_id);
  if(state.user.role==='director'&&o){if(values.cost)payload.cost=Number(values.cost);payload.paid=Number(values.paid);payload.planned_on=values.planned_on||null;payload.manager_id=nullable(values.manager_id);}
  if(!o){const files=[...$('[name=photos]',form).files];if(files.reduce((a,f)=>a+f.size,0)>8*1024*1024)throw new Error('Суммарный размер изображений превышает 8 МБ.');payload.images=(await Promise.all(files.map(fileImage))).filter(Boolean);}
  await send('/orders'+(o?'/'+o.id:''),payload,o?'PUT':'POST');return renderPage;
 },true);
 bindDimensions($('#modal-form'),p?.sizes||[]);
 if(draft?.files?.length){const transfer=new DataTransfer();draft.files.forEach(file=>transfer.items.add(file));const input=$('[name=photos]',$('#modal-form'));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));}
}
async function viewOrder(orderId){
 const o=state.rows.find(x=>x.id===orderId);if(!o)return;const p=await api('/orders/'+o.id);
 const canImages=state.user.role==='director'||state.user.role==='customer'&&o.status==='new'||state.user.role==='client-manager'&&o.manager_id===state.user.id&&o.status==='specification';
 showModal('Заказ №'+o.number,`<div class="details-grid"><p><strong>Наименование:</strong> ${e(o.name)}</p><p><strong>Статус:</strong> ${status(o.status)}</p><p><strong>Заказчик:</strong> ${e(o.customer_name||o.customer_login)}</p><p><strong>Менеджер:</strong> ${e(o.manager_name||o.manager_login||'—')}</p><p><strong>Создан:</strong> ${time(o.created_at)}</p><p><strong>Плановая дата:</strong> ${day(o.planned_on)}</p><p><strong>Стоимость:</strong> ${money(o.cost)}</p><p><strong>Оплачено:</strong> ${money(o.paid)}</p></div><h3>Описание изделия</h3><p class="prewrap">${e(p.description)||'Описание не указано'}</p><p><strong>Спецификация:</strong> ${e(p.specification_name||'Не выбрана')}</p>${dimensionsView(p.sizes)}<h3>Изображения</h3>${imagesHtml(p,canImages,{order:orderId})}${canImages?`<div class="no-print">${field('order-photos','Добавить изображения','',{type:'file',multiple:true})}${button('Загрузить изображения','order-images',{id:orderId},'primary')}</div>`:''}<div class="form-actions">${button('Печать','print')}${button('Закрыть','close-modal')}</div>`,true);
}
function imagesHtml(p,editable=false,data={}){return `<div class="images-preview">${p.images.length?p.images.map(m=>`<figure class="img-figure"><a href="/api/media/${m.id}" data-action="preview-image" data-id="${m.id}" data-name="${e(m.name)}" aria-label="Открыть изображение ${e(m.name)}"><img class="thumb-img" src="/api/media/${m.id}" alt="${e(m.name)}"></a><figcaption>${e(m.name)}${editable?button('Удалить',data.editor?'remove-spec-image':'delete-image',{id:m.id,product:p.id,...data},'danger'):''}</figcaption></figure>`).join(''):'<p class="muted">Изображения не загружены</p>'}</div>`;}
async function changeOrderStatus(o,next){
 let html=`<p>Заказ №${e(o.number)}: ${status(o.status)} → ${status(next)}</p>`;
 if(next==='confirmation')html+=field('cost','Стоимость заказа, ₽',o.cost??'',{type:'number',min:0.01,required:true})+field('planned_on','Плановая дата готовности',o.planned_on||'',{type:'date',required:true});
 if(next==='procurement')html+=`<p class="notice">Стоимость: ${money(o.cost)}. Предоплата должна составлять не менее 50%.</p>`+field('paid','Всего получено от заказчика, ₽','',{type:'number',min:0.01,required:true});
 if(next==='completed')html+=`<p class="notice">Для завершения зафиксируйте полную оплату: ${money(o.cost)}.</p>`+field('paid','Всего оплачено, ₽','',{type:'number',min:0.01,required:true});
 if(next==='production')html+='<p class="notice">Материалы для всего изделия и вложенных полуфабрикатов будут автоматически списаны со склада. При нехватке или истекшем сроке годности переход будет отклонён.</p>';
 html+=field('comment',next==='cancelled'?'Причина отмены':'Комментарий','',{type:'textarea',required:next==='cancelled'&&['director','client-manager'].includes(state.user.role)});
 openForm('Изменение статуса заказа',html,async form=>{const values=getValues(form);await send(`/orders/${o.id}/status`,{status:next,version:o.version,comment:values.comment,...(values.cost?{cost:Number(values.cost)}:{}),...(values.planned_on?{planned_on:values.planned_on}:{}),...(values.paid!==undefined?{paid:Number(values.paid)}:{})});return renderPage;});
}
async function showHistory(orderId){const rows=await api(`/orders/${orderId}/history`);showModal('История статусов',table(['Время (Москва)','Предыдущий статус','Новый статус','Пользователь','Комментарий'],rows.map(r=>[time(r.created_at),e(r.old_status_name||'—'),e(r.status_name),e(r.full_name||r.login),`<span class="prewrap">${e(r.comment)}</span>`]))+`<div class="form-actions">${button('Печать','print')}</div>`,true);}
async function showEstimate(orderId){
 const o=state.rows.find(x=>x.id===orderId);const r=await api(`/orders/${orderId}/estimate`);
 showModal('Расчёт заказа №'+o.number,`${r.warnings.map(x=>`<div class="notice">${e(x)}</div>`).join('')}<div class="summary-cards">${[['Материалы',money(r.cost)],['Доставка недостающего',r.delivery_days===null?'Не определена':n(r.delivery_days)+' дн.'],['Производство',duration(r.production?.minutes)],['Общий срок',duration(r.total_minutes)]].map(([label,value])=>`<div class="summary-card"><div class="card-label">${label}</div><div class="card-value">${value}</div></div>`).join('')}</div>${table(['Артикул','Наименование','Требуется','Пригодно на складе','Не хватает','Закупочная цена','Себестоимость','Доставка, дней'],r.rows.map(m=>[e(m.sku),e(m.name),n(m.required)+' '+e(m.unit),n(m.available)+' '+e(m.unit),n(m.shortage),`${money(m.price)} / ${n(m.price_quantity)} ${e(m.unit)}`,money(m.subtotal),m.delivery_days===null?'Не задана':n(m.delivery_days)]))}<h3>Диаграмма Ганта</h3>${r.gantt?gantt(r.gantt):'<p class="empty">Для диаграммы заполните операции и оборудование.</p>'}<p class="hint">На диаграмме каждый полуфабрикат показан один раз независимо от количества, включая повторные ссылки на него в составе. Длительность схемы не учитывает тираж; расчёт времени производства и материалов выше учитывает количество. Приоритетный заказ: другие заказы временно приостановлены. Операции одного изделия последовательны, полуфабрикаты выполняются параллельно с учётом доступного оборудования. Используется алгоритм списка готовых операций с приоритетом длинной цепочки.</p><div class="form-actions">${button('Печать расчёта и диаграммы','print')}</div>`,true);
}
function gantt(production){const total=production.minutes||1;return `<div class="gantt-container"><div class="gantt-header"><div class="gantt-label">Оборудование / Изделие / Операция</div><div class="gantt-timeline">${Array.from({length:9},(_,i)=>`<div class="gantt-time">${n(total*i/8)} м</div>`).join('')}</div></div>${production.rows.map((r,i)=>`<div class="gantt-row"><div class="gantt-label">${e(r.equipment)} · ${e(r.product)} · ${e(r.name)}</div><div class="gantt-timeline"><div class="gantt-bar ${['bar-blue','bar-green','bar-orange','bar-red'][i%4]}" style="left:${r.start/total*100}%;width:${r.minutes/total*100}%" title="${e(r.name)}: ${n(r.start)}–${n(r.end)} мин">${n(r.minutes)} м</div></div></div>`).join('')}<div class="gantt-caption">Длительность схемы без учёта количества полуфабрикатов: ${duration(total)}. Шкала в минутах от начала производства.</div></div>`;}

const materialKindName=kind=>kind==='ingredient'?'Ингредиент':'Украшение';
async function materialsPage(){
 const catalog=state.materialTab==='catalog',filters=state.materialFilters?.current||{},query=new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([,v])=>v)));
 const response=await api(catalog?'/material-catalog':'/material-batches?'+query);
 const rows=catalog?response.filter(m=>(!filters.kind||m.kind===filters.kind)&&(!filters.type_id||m.type_id===Number(filters.type_id))&&(!filters.search||(m.name+' '+m.sku).toLowerCase().includes(filters.search.toLowerCase()))):response.rows;state.rows=rows;
 const tabs=[['stock','Партии продуктов'],['catalog','Каталог продуктов']];
 const toolbar=`<form id="material-filters" class="toolbar">${canEditMaterials()?button('+ Добавить','new-material',{},'primary'):''}${field('kind','Категория',filters.kind||'',{options:[{value:'ingredient',label:'Ингредиент'},{value:'decoration',label:'Украшение'}],empty:'Все категории'})}${field('search','Наименование / артикул',filters.search||'')}${field('type_id','Тип',filters.type_id||'',{options:state.lookups.material_types.filter(t=>!filters.kind||t.kind===filters.kind),empty:'Все типы'})}${catalog?'':field('from','Срок годности от',filters.from||'',{type:'date'})+field('to','До',filters.to||'',{type:'date'})}<button class="btn btn-secondary btn-small" type="submit">Применить</button>${button('Сбросить','reset-material-filters')}${button('Печать','print')}</form>`;
 const controls=m=>actions([button('Подробнее','view-material',{id:m.id}),...(canEditMaterials()?[button('Редактировать','edit-material',{id:m.id}),button('Удалить','delete-material',{id:m.id},'danger')]:[])]);
 const data=catalog?table(['Категория продукта','Артикул продукта','Тип продукта','Наименование продукта','Поставщик','Закупочная цена','Количество товара в закупочной цене','Изображение','Действия'],rows.map(m=>[e(materialKindName(m.kind)),e(m.sku),e(m.type_name),e(m.name),e(m.supplier_name||'—'),money(m.price),n(m.price_quantity)+' '+e(m.unit),photo(m.photo_id),controls(m)])):table(['Изображение товара','Артикул товара','Категория товара','Название и тип товара','Количество товара на складе','Цена закупки и количество в цене закупки','Срок доставки, дней','До какого числа годен','Действия'],rows.map(m=>[photo(m.photo_id),e(m.sku),e(materialKindName(m.kind)),`${e(m.name)}<div class="muted">${e(m.type_name)} · Партия №${m.id}</div>`,n(m.quantity)+' '+e(m.unit),`${money(m.price)} / ${n(m.price_quantity)} ${e(m.unit)}`,n(m.delivery_days),day(m.expires_on),controls(m)]));
 return heading('Учет продуктов')+`<div class="sub-nav">${tabs.map(([value,label])=>`<button type="button" class="sub-btn ${((state.materialTab||'stock')===value)?'active':''}" data-action="material-tab" data-tab="${value}">${label}</button>`).join('')}</div><h2>${catalog?'Каталог продуктов':'Партии продуктов'}</h2>`+toolbar+`<div class="summary-info stock-total"><span>Позиций: ${rows.length}</span>${catalog?'':`<span>Закупочная стоимость: ${money(response.cost)}</span>`}</div>`+`<div class="consumables-table">${data}</div>`;
}
async function materialForm(m=null){
 if(state.page==='report'||state.materialTab!=='catalog')return batchForm(m);
 await lookups();
 openForm(m?'Редактирование продукта':'Добавление продукта в каталог',`<div class="form-row">${field('kind','Категория продукта',m?.kind||'',{options:[{value:'ingredient',label:'Ингредиент'},{value:'decoration',label:'Украшение'}],required:true,disabled:!!m})}${field('type_id','Тип продукта',m?.type_id||'',{options:state.lookups.material_types.filter(t=>t.kind===m?.kind),required:true})}</div>
 <div class="form-row"><div class="form-group"><label for="catalog-sku-number">Артикул продукта *</label><div class="sku-control"><span data-sku-prefix>${m?.kind==='ingredient'?'ИНГ-':m?.kind==='decoration'?'УКР-':'—'}</span><input id="catalog-sku-number" name="sku_number" type="text" inputmode="numeric" pattern="[0-9]{1,3}" maxlength="3" value="${e(m?.sku?.match(/^(?:ИНГ|УКР)-(\d{3})$/)?.[1]||'')}" required></div></div>${field('name','Наименование продукта',m?.name||'',{required:true})}</div>
 <div class="form-row">${field('unit','Единица складского учета',m?.unit||'',{options:['шт','кг','л'],required:true})}${field('photo','Изображение','',{type:'file'})}</div>
 ${field('supplier_id','Поставщик',m?.supplier_id||'',{options:state.lookups.suppliers,empty:'Не указан'})}
 <div class="form-row">${field('price','Закупочная цена',m?.price??'',{type:'number',required:true})}${field('price_quantity','Количество товара в закупочной цене',m?.price_quantity??1,{type:'number',min:0.0000001,required:true})}</div>
 ${field('description','Характеристики',m?.description||'',{type:'textarea'})}`,async form=>{
  const values=getValues(form),kind=m?.kind||values.kind,payload={...values,sku:(kind==='ingredient'?'ИНГ-':'УКР-')+values.sku_number.padStart(3,'0'),kind,type_id:Number(values.type_id),supplier_id:nullable(values.supplier_id),price:Number(values.price),price_quantity:Number(values.price_quantity),...(m?{version:m.version}:{})};delete payload.photo;delete payload.sku_number;
  const image=await fileImage($('[name=photo]',form).files[0]);if(image)payload.photo=image;await send('/material-catalog'+(m?'/'+m.id:''),payload,m?'PUT':'POST');return renderPage;
 },true);
 const form=$('#modal-form'),category=$('[name=kind]',form),number=$('[name=sku_number]',form);
 number.addEventListener('input',()=>{number.value=number.value.replace(/[^0-9]/g,'').slice(0,3);});
 const suggest=async()=>{const kind=m?.kind||category.value;$('[data-sku-prefix]',form).textContent=kind?(kind==='ingredient'?'ИНГ-':'УКР-'):'—';number.value='';if(!kind)return;try{const result=await api('/material-catalog/next-sku?kind='+kind);if(form.isConnected&&(m?.kind||category.value)===kind&&number.value==='')number.value=result.sku.slice(4);}catch(error){toast(error.message);}};
 category.addEventListener('change',()=>{$('[name=type_id]',form).innerHTML='<option value="">Выберите тип</option>'+state.lookups.material_types.filter(t=>t.kind===category.value).map(t=>`<option value="${t.id}">${e(t.name)}</option>`).join('');suggest();});
 if(m&&!/^(ИНГ|УКР)-[0-9]{3}$/.test(m.sku))await suggest();
}
async function batchForm(m=null){
 const catalog=await api('/material-catalog');
 openForm(m?'Редактирование партии':'Добавление партии продукта',`${field('batch_kind','Категория товара',m?.kind||'',{options:[{value:'ingredient',label:'Ингредиент'},{value:'decoration',label:'Украшение'}],required:true,disabled:!!m})}${field('material_id','Товар из каталога',m?.material_id||'',{options:catalog.filter(x=>x.kind===m?.kind),required:true,disabled:!!m})}<p class="hint">Новый продукт сначала добавьте в «Каталог продуктов». Каждая поставка с отдельными датами учитывается своей партией.</p>${field('quantity','Количество товара на складе',m?.quantity??'',{type:'number',required:true})}${field('manufactured_on','Дата изготовления',m?.manufactured_on||'',{type:'date'})}${field('expires_on','Дата срока годности',m?.expires_on||'',{type:'date'})}`,async form=>{
  const values=getValues(form);await send('/material-batches'+(m?'/'+m.id:''),{material_id:m?.material_id||Number(values.material_id),quantity:Number(values.quantity),manufactured_on:values.manufactured_on||null,expires_on:values.expires_on||null,...(m?{version:m.version}:{})},m?'PUT':'POST');return renderPage;
 });
 const form=$('#modal-form');$('[name=batch_kind]',form).addEventListener('change',()=>{$('[name=material_id]',form).innerHTML='<option value="">Выберите товар</option>'+catalog.filter(x=>x.kind===$('[name=batch_kind]',form).value).map(x=>`<option value="${x.id}">${e(x.sku+' · '+x.name+' ('+x.unit+')')}</option>`).join('');});
}
function viewMaterial(m){
 const details=[['Категория',materialKindName(m.kind)],['Артикул',m.sku],['Тип',m.type_name],['Поставщик',m.supplier_name||'—'],['Закупочная цена',money(m.price)],['Количество товара в закупочной цене',n(m.price_quantity)+' '+m.unit],['Срок доставки, дней',n(m.delivery_days)]];
 if(m.material_id)details.push(['Партия',m.id],['Количество на складе',n(m.quantity)+' '+m.unit],['Дата изготовления',day(m.manufactured_on)],['Годен до',day(m.expires_on)]);
 showModal(m.name,`${m.photo_id?`<img class="thumb-img" src="/api/media/${m.photo_id}" alt="${e(m.name)}">`:''}<div class="details-grid">${details.map(([label,value])=>`<p><strong>${e(label)}:</strong> ${e(value)}</p>`).join('')}</div><h3>Характеристики</h3><p class="prewrap">${e(m.description)||'Не указаны'}</p>`);
}

async function inventoryPage(){
 const canWrite=state.user.role==='director';
 const canViewTools=['director','master'].includes(state.user.role);const kind=canViewTools?(state.inventoryKind||'tools'):'equipment';state.inventoryKind=kind;
 const rows=await api(kind==='tools'?'/tools':'/catalog/equipment');
 if(state.page==='inventory'&&state.inventoryKind===kind)state.rows=rows;
 const categories=canViewTools?[['tools','Инструменты'],['equipment','Оборудование']]:[['equipment','Оборудование']];
 return heading('Учет инвентаря')+`<div class="sub-nav no-print" role="group" aria-label="Категории инвентаря">${categories.map(([value,label])=>`<button type="button" class="sub-btn ${kind===value?'active':''}" data-action="inventory-category" data-kind="${value}" aria-pressed="${kind===value}">${label}</button>`).join('')}</div><h2>${kind==='tools'?'Инструменты':'Оборудование'}</h2><div class="toolbar">${canWrite?button(kind==='tools'?'+ Добавить инструмент':'+ Добавить оборудование',kind==='tools'?'new-tool':'new-equipment',{},'primary'):''}${button('Печать отчёта','print')}</div>`+table(['Наименование','Тип','Описание / Характеристики','Возраст, мес.','Количество','Износ','Поставщик','Дата приобретения','Действия'],rows.map(item=>[
 e(item.name||'—'),e(kind==='tools'?item.type_name:state.lookups.equipment_types.find(t=>t.id===item.type_id)?.name||'—'),`<span class="prewrap">${e(item.description)}</span>`,n(item.age_months),n(item.quantity),e(item.wear||'—'),e(item.supplier_name||'—'),day(item.purchased_on),canWrite?actions([button('Редактировать',kind==='tools'?'edit-tool':'edit-equipment',{id:item.id}),button('Удалить',kind==='tools'?'delete-tool':'delete-equipment',{id:item.id},'danger')]):'—'
 ]));
}
async function toolForm(t=null,kind='tools'){
 await lookups();const equipment=kind==='equipment';const label=equipment?'оборудования':'инструмента';
 openForm((t?'Редактирование ':'Добавление ')+label,`${field('name','Наименование',t?.name||'',{required:true})}${field('description','Описание',t?.description||'',{type:'textarea'})}<div class="form-row">${field('type_id',equipment?'Тип оборудования':'Тип инструмента',t?.type_id||'',{options:equipment?state.lookups.equipment_types:state.lookups.tool_types,required:true})}${field('wear','Степень износа',t?.wear||'',{options:['Новый','Небольшой','Средний','Сильный','Требует замены'],required:true})}${field('supplier_id','Поставщик',t?.supplier_id||'',{options:state.lookups.suppliers,empty:'Не указан'})}${field('purchased_on','Дата приобретения',t?.purchased_on||'',{type:'date',required:true})}${field('quantity','Количество',t?.quantity??'',{type:'number',step:1,required:true})}</div>`,async form=>{const v=getValues(form);await send((equipment?'/catalog/equipment':'/tools')+(t?'/'+t.id:''),{...v,type_id:Number(v.type_id),supplier_id:nullable(v.supplier_id),quantity:Number(v.quantity)},t?'PUT':'POST');await lookups();return renderPage;});
}

async function productsPage(){state.rows=await api('/products');return heading('Изделия и спецификации')+`<div class="toolbar">${canManageProducts()?button('+ Добавить изделие','new-product',{},'primary'):''}<div class="sub-nav">${[{value:'',label:'Все изделия'},{value:'finished',label:'Готовые изделия'},{value:'semifinished',label:'Полуфабрикаты'}].map(item=>`<button type="button" class="sub-btn ${state.productKind===item.value||!state.productKind&&!item.value?'active':''}" data-action="product-category" data-kind="${item.value}">${e(item.label)}</button>`).join('')}</div>${button('Обновить','refresh')}</div>`+table(['ID','Наименование','Вид','Описание','Действия'],state.rows.filter(p=>!state.productKind||p.kind===state.productKind).map(p=>[p.id,e(p.name),e(productKindName(p.kind)),`<div class="prewrap long-description">${e(p.description)}</div>`,actions([button('Спецификация','view-product',{id:p.id}),...(canManageProducts()?[button('Редактировать','edit-product',{id:p.id})]:[]),...(state.user.role==='master'?[button('Удалить','delete-product',{id:p.id},'danger')]:[])])]));}
async function viewProduct(productId){
 const p=await api('/products/'+productId);state.viewedProduct=p;const editable=canManageProducts()&&(p.is_catalog===1||state.user.role==='director');
 showModal('Спецификация: '+p.name,`<p><strong>Вид:</strong> ${e(productKindName(p.kind))}</p><p class="prewrap description">${e(p.description)||'Описание не указано'}</p><h3>Схемы и фотографии</h3>${imagesHtml(p)}${editable?`<div class="no-print">${field('product-photos','Добавить изображения','',{type:'file',multiple:true})}${button('Загрузить','product-images',{id:p.id})}</div>`:''}<h3>Ингредиенты и украшения</h3>${table(['Наименование','Вид','Количество','Единица'],p.materials.map(x=>[e(x.name),x.kind==='ingredient'?'Ингредиент':'Украшение',n(x.quantity),e(x.unit)]))}<h3>Необходимые полуфабрикаты</h3>${table(['Наименование','Количество','Спецификация'],p.components.map(x=>[e(x.name),n(x.quantity),button('Открыть','view-product',{id:x.component_id})]))}<h3>Последовательность операций</h3>${table(['№','Операция','Оборудование','Время, мин.','Описание'],p.operations.map(x=>[x.position,e(x.name),e(state.lookups.equipment_types.find(t=>t.id===x.equipment_type_id)?.name||'Без оборудования'),n(x.minutes),`<span class="prewrap">${e(x.description)}</span>`]))}<div class="form-actions">${editable?button('Редактировать спецификацию','edit-product',{id:p.id},'primary'):''}${button('Печать спецификации','print')}</div>`,true);
}
async function productForm(productId=null){
 await lookups();state.products=await api('/products');state.allMaterials=(await api('/materials')).rows;state.editProductId=productId;
 const p=productId?await api('/products/'+productId):null;const deletedImages=new Set();
 openForm(p?'Редактирование спецификации':'Новое изделие',`${field('name','Наименование изделия',p?.name||'',{required:true})}${field('kind','Вид спецификации',p?.kind||'finished',{options:productKinds,blank:false,required:true})}${field('description','Описание изделия',p?.description||'',{type:'textarea'})}${p?`<section class="attached-product-images"><h3>Прикрепленные изображения</h3>${imagesHtml(p,true,{editor:true})}</section>`:''}${field('photos','Изображения','',{type:'file',multiple:true,hint:'Можно выбрать несколько изображений: до 5 МБ на файл, суммарно до 8 МБ.'})}${repeatBlock('ingredients','Ингредиенты',(p?.materials||[]).filter(m=>m.kind==='ingredient'))}${repeatBlock('decorations','Украшения для торта',(p?.materials||[]).filter(m=>m.kind==='decoration'))}${repeatBlock('components','Полуфабрикаты',p?.components||[])}${repeatBlock('operations','Операции в порядке выполнения',p?.operations||[])}`,async form=>{
  const v=getValues(form);const files=[...$('[name=photos]',form).files];if(files.length>10||files.reduce((sum,f)=>sum+f.size,0)>8*1024*1024)throw new Error('Можно загрузить до 10 изображений суммарным размером до 8 МБ.');const payload={name:v.name,kind:v.kind,description:v.description,...(p?{deleted_image_ids:[...deletedImages]}:{}),images:(await Promise.all(files.map(fileImage))).filter(Boolean)};
  Object.assign(payload,{materials:[...readRepeats(form,'ingredients'),...readRepeats(form,'decorations')],components:readRepeats(form,'components'),operations:readRepeats(form,'operations'),...(p?{version:p.version}:{})});
  const saved=await send('/products'+(p?'/'+p.id:''),payload,p?'PUT':'POST');return async()=>{await renderPage();await viewProduct(saved.id);};
 },true);
 const attachments=$('.attached-product-images',$('#modal-form'));
 attachments?.addEventListener('click',event=>{const target=event.target.closest('[data-action="remove-spec-image"]');if(!target)return;event.preventDefault();deletedImages.add(Number(target.dataset.id));target.closest('figure').remove();});
}

const dictionaryConfig={
 suppliers:{name:'Поставщики',write:['director','purchase-manager'],fields:()=>[['name','Наименование'],['address','Адрес','textarea'],['delivery_days','Срок доставки, дней','number']]},
 material_types:{name:'Типы расходников',write:['director','purchase-manager'],fields:()=>[['kind','Категория',[{value:'ingredient',label:'Ингредиент'},{value:'decoration',label:'Украшение для тортов'}]],['name','Наименование типа']]},
 inventory_types:{name:'Типы инвентаря',write:['director'],fields:()=>[['inventory_kind','Категория',[{value:'tool',label:'Инструмент'},{value:'equipment',label:'Оборудование'}]],['name','Наименование типа']]},
 tool_types:{name:'Типы инструментов',write:['director'],fields:()=>[['name','Наименование']]},
 equipment_types:{name:'Типы оборудования',write:['director'],fields:()=>[['name','Наименование']]},
 failure_reasons:{name:'Причины сбоев',write:['director','master'],fields:()=>[['name','Наименование']]}
};
async function catalogsPage(){
 const key=state.dictionary;const config=dictionaryConfig[key];state.rows=key==='inventory_types'?(await Promise.all(['tool_types','equipment_types'].map(async(table)=> (await api('/catalog/'+table)).map(row=>({...row,inventory_kind:table==='tool_types'?'tool':'equipment'}))))).flat():await api('/catalog/'+key);const write=config.write.includes(state.user.role);const fields=config.fields();const categoryField=key==='inventory_types'?'inventory_kind':key==='material_types'?'kind':null;const categoryFilter=state.typeFilters?.[key]||'';const visibleRows=categoryField&&categoryFilter?state.rows.filter(row=>row[categoryField]===categoryFilter):state.rows;
 return heading('Справочники')+`<div class="sub-nav">${Object.entries(dictionaryConfig).filter(([k])=>!['equipment','tool_types','equipment_types'].includes(k)).map(([k,v])=>`<button type="button" class="sub-btn ${key===k?'active':''}" data-action="dictionary" data-key="${k}">${e(v.name)}</button>`).join('')}</div><h2>${e(config.name)}</h2><div class="toolbar">${categoryField?field('type-category-filter','Категория',categoryFilter,{options:fields[0][2],empty:'Все категории'}):''}${write?button('+ Добавить','new-dictionary',{},'primary'):'<span class="hint">Доступен просмотр справочника</span>'}${button('Печать','print')}</div>`+table([...fields.map(x=>x[1]),'Действия'],visibleRows.map(row=>[...fields.map(([name,,type])=>Array.isArray(type)?e(type.find(x=>String(x.id??x.value)===String(row[name]))?.name||type.find(x=>String(x.id??x.value)===String(row[name]))?.label||'—'):e(row[name])),write?actions([button('Редактировать','edit-dictionary',{id:row.id,kind:row.inventory_kind||''}),button('Удалить','delete-dictionary',{id:row.id,kind:row.inventory_kind||''},'danger')]):'—']));
}
async function dictionaryForm(row=null,key=state.dictionary){
 await lookups();const config=dictionaryConfig[key];
 openForm((row?'Редактирование: ':'Добавление: ')+config.name,config.fields().map(([name,label,type])=>field(name,label,row?.[name]??'',{...(Array.isArray(type)?{options:type}:{type:type||'text'}),required:!['address','description'].includes(name),disabled:!!row&&name==='inventory_kind',hint:row&&name==='inventory_kind'?'Категория существующего типа сохраняется, чтобы не нарушать связи с инвентарем.':undefined})).join(''),async form=>{const v=getValues(form);if(v.type_id)v.type_id=Number(v.type_id);if(v.delivery_days)v.delivery_days=Number(v.delivery_days);const target=key==='inventory_types'?((row?.inventory_kind||v.inventory_kind)==='tool'?'tool_types':'equipment_types'):key;await send('/catalog/'+target+(row?'/'+row.id:''),v,row?'PUT':'POST');await lookups();return renderPage;});
}
async function usersPage(){state.rows=await api('/users');return heading('Управление пользователями')+`<div class="toolbar">${button('+ Создать пользователя','new-user',{},'primary')}</div>`+table(['Фото','Логин','ФИО','Электронная почта','Роль','Доступ','Действия'],state.rows.map(u=>[photo(u.photo_id),e(u.login),e(u.full_name),e(u.email),e(roleNames[u.role]),u.active?'Активен':'Отключён',button('Редактировать','edit-user',{id:u.id})]));}
function userFields(u={},isNew=true,customer=false){return field('login','Логин',u.login||'',{required:true,autocomplete:'off'})+field('full_name','ФИО',u.full_name||'')+field('email','Электронная почта',u.email||'',{type:'email'})+(!customer?field('role','Роль',u.role||'',{options:Object.entries(roleNames).map(([value,label])=>({value,label})),required:true}):'')+field('password',isNew?'Пароль':'Новый пароль (оставьте пустым, чтобы сохранить текущий)','',{type:'password',required:isNew,autocomplete:'new-password',hint:'5–20 символов; заглавная и строчная буквы; не должен содержать логин.'})+(!isNew?field('active','Аккаунт активен',u.active,{type:'checkbox'})+field('photo','Фото пользователя','',{type:'file'}):'');}
async function userForm(u=null,customer=false,draft=null){
 openForm(customer?'Создание заказчика':u?'Редактирование пользователя':'Создание пользователя',userFields(u||{},!u,customer),async form=>{
  const v=getValues(form);delete v.photo;if(u)v.active=$('[name=active]',form).checked;
  if(u){const image=await fileImage($('[name=photo]',form).files[0]);if(image)v.photo=image;}
  const saved=await send('/users'+(u?'/'+u.id:''),v,u?'PUT':'POST');await lookups();return customer?async()=>orderForm(null,{...draft,customer_id:saved.id}):renderPage;
 });
}
function profileForm(){const u=state.user;openForm('Профиль',`${field('full_name','ФИО',u.full_name)}${field('email','Электронная почта',u.email,{type:'email'})}${field('photo','Фотография','',{type:'file'})}${field('old_password','Текущий пароль (для смены пароля)','',{type:'password',autocomplete:'current-password'})}${field('password','Новый пароль','',{type:'password',autocomplete:'new-password'})}`,async form=>{const v=getValues(form);delete v.photo;const image=await fileImage($('[name=photo]',form).files[0]);if(image)v.photo=image;state.user=await send('/profile',v,'PUT');return renderPage;});}

async function failuresPage(){state.rows=await api('/failures');return heading('Сбои оборудования')+`<div class="toolbar">${canManageProducts()?button('+ Зарегистрировать сбой','new-failure',{},'primary'):''}${button('Печать отчёта','print')}</div>`+table(['Оборудование','Причина','Начало (Москва)','Возобновление (Москва)','Простой, мин.','Комментарий','Действия'],state.rows.map(f=>[e(f.marking),e(f.reason_name),time(f.started_at),time(f.ended_at),n(f.downtime_minutes),e(f.comment),canManageProducts()?button('Редактировать / Завершить','edit-failure',{id:f.id}):'—']));}
const localTimestamp=value=>value?new Date(new Date(value).getTime()+3*3600000).toISOString().slice(0,16):'';
const isoTimestamp=value=>value?new Date(value+':00+03:00').toISOString():null;
async function failureForm(f=null){await lookups();openForm(f?'Редактирование сбоя':'Регистрация сбоя',`${field('equipment_id','Оборудование',f?.equipment_id||'',{options:state.lookups.equipment,required:true})}${field('reason_id','Причина',f?.reason_id||'',{options:state.lookups.failure_reasons,required:true})}${field('started_at','Начало сбоя (Москва)',localTimestamp(f?.started_at),{type:'datetime-local',required:true})}${field('ended_at','Возобновление работы (Москва)',localTimestamp(f?.ended_at),{type:'datetime-local'})}${field('comment','Комментарий',f?.comment||'',{type:'textarea'})}`,async form=>{const v=getValues(form);await send('/failures'+(f?'/'+f.id:''),{...v,equipment_id:Number(v.equipment_id),reason_id:Number(v.reason_id),started_at:isoTimestamp(v.started_at),ended_at:isoTimestamp(v.ended_at)},f?'PUT':'POST');return renderPage;});}
async function qualityModal(orderId){state.qualityOrderId=orderId;state.qualityRows=await api(`/orders/${orderId}/quality`);showModal('Контроль качества заказа',`<div class="toolbar">${button('+ Добавить параметр','new-quality',{order:orderId},'primary')}</div>${table(['Параметр','Оценка','Комментарий','Дата проверки','Действия'],state.qualityRows.map(q=>[e(q.name),`<span class="${q.passed?'quality-plus':'quality-minus'}">${q.passed?'+':'−'}</span>`,e(q.comment),time(q.checked_at),button('Редактировать / Перепроверить','edit-quality',{id:q.id,order:orderId})]))}<p class="hint">Статус «Готов» доступен после положительной оценки всех параметров. Для повторной проверки откройте редактирование параметра.</p>`,true);}
function qualityForm(orderId,q=null){openForm(q?'Повторная проверка параметра':'Добавление параметра качества',`${field('name','Параметр качества',q?.name||'',{required:true})}${field('passed','Результат',q?String(q.passed):'',{options:[{value:'true',label:'+ Соответствует'},{value:'false',label:'− Требует исправления'}],required:true})}${field('comment','Комментарий',q?.comment||'',{type:'textarea'})}`,async form=>{const v=getValues(form);await send(`/orders/${orderId}/quality`,{...v,passed:v.passed==='true',...(q?{id:q.id}:{})});return ()=>qualityModal(orderId);});}

async function reportPage(){
 const f=state.reportFilters||{kind:'ingredient',type_id:''};const r=await api('/reports/stock?'+new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([,v])=>v))));
 state.rows=r.flatMap(group=>group.rows);
 return heading('Отчет по остаткам')+`<form id="report-filters" class="toolbar">${field('kind','Вид материалов',f.kind,{options:[{value:'ingredient',label:'Ингредиенты'},{value:'decoration',label:'Украшения'}],blank:false})}${field('type_id','Тип',f.type_id||'',{options:state.lookups.material_types.filter(t=>t.kind===f.kind),empty:'Все типы'})}<button class="btn btn-primary btn-small" type="submit">Сформировать</button>${button('Печать отчёта','print')}</form><p class="hint">Группы по 3 календарных дня, начиная с текущего дня. В каждой группе указан итог стоимости партий.</p><div class="report-groups">${r.length?r.map(g=>`<div class="report-group"><h3>${e(g.label)}</h3>${table(['Артикул','Наименование','Тип','Годен до','Количество','Стоимость',...(state.user.role==='director'?['Действия']:[])],g.rows.map(m=>[e(m.sku),e(m.name),e(m.type_name),day(m.expires_on),n(m.quantity)+' '+e(m.unit),money(m.quantity*m.price/m.price_quantity),...(state.user.role==='director'?[button('Редактировать','edit-material',{id:m.id})]:[])]))}<div class="group-total">Итого стоимость: ${money(g.cost)}</div></div>`).join(''):'<p class="empty">Записей пока нет</p>'}</div>`;
}

const markerNames={equipment:'Оборудование',fire:'Огнетушитель',aid:'Аптечка',exit:'Выход'};
const markerFiles={equipment:'Equipment.png',fire:'FireExtinguisher.png',aid:'FirstAid.png',exit:'Exit.jpg'};
let plan=null,workshops=[],selectedMarker=-1;
async function workshopsPage(){
 workshops=await api('/workshops');if(plan&&!workshops.some(w=>w.id===plan.id))plan=null;
 const saved=workshops.find(w=>w.id===(state.workshopId||workshops[0]?.id));plan=saved?structuredClone(saved):null;selectedMarker=-1;
 return heading('Планировка цехов')+`<div class="toolbar">${field('workshop','Цех',plan?.id||'',{options:workshops,empty:'Выберите цех'})}${button('+ Добавить цех','new-workshop',{},'primary')}${plan?button('Свойства / Схема','edit-workshop',{id:plan.id})+button('Удалить цех','delete-workshop',{id:plan.id},'danger'):''}</div>${plan?`<div class="planning-panel"><div class="planning-controls">${button('↶ Повернуть −90°','rotate-plan',{direction:-1})}${button('↻ Повернуть +90°','rotate-plan',{direction:1})}<span id="plan-angle" class="planning-angle"></span><span class="controls-spacer"></span>${button('Сохранить планировку','save-plan',{},'primary')}${button('Отменить изменения','reset-plan')}${button('Удалить значок','remove-marker',{},'danger')}</div><div class="plan-palette">${Object.entries(markerNames).map(([kind,label])=>`<button type="button" class="btn btn-secondary btn-small" draggable="true" data-marker-kind="${kind}" data-action="add-marker" data-kind="${kind}"><img src="/public/icons/${markerFiles[kind]}" alt="">${label}</button>`).join('')}</div><p class="hint">Перетащите значок с панели на схему или нажмите на него для добавления в центр. Значки можно перемещать мышью или касанием. Нажатие выбирает значок для удаления.</p><div id="planning-frame" class="planning-frame"><div id="plan-layer" class="plan-layer"></div></div></div>`:'<p class="empty">Цехов пока нет. Добавьте цех и загрузите его схему.</p>'}`;
}
function drawPlan(){
 if(!plan)return;const layer=$('#plan-layer');if(!layer)return;
 layer.innerHTML=(plan.photo_id?`<img src="/api/media/${plan.photo_id}" alt="Схема цеха ${e(plan.name)}">`:'<div class="empty">Схема не загружена. Откройте «Свойства / Схема».</div>')+plan.markers.map((m,i)=>`<div class="plan-marker ${i===selectedMarker?'selected':''}" data-marker-index="${i}" style="left:${m.x}%;top:${m.y}%" tabindex="0" role="button" aria-label="${e(markerNames[m.kind])}"><img src="/public/icons/${markerFiles[m.kind]}" alt="${e(markerNames[m.kind])}"><span>${e(m.label)}</span></div>`).join('');
 layer.querySelector(':scope > img')?.addEventListener('load',layoutPlan,{once:true});layoutPlan();$('#plan-angle').textContent=`Поворот: ${plan.rotation}°`;
}
function layoutPlan(){
 const layer=$('#plan-layer'),frame=$('#planning-frame');if(!layer||!frame||!plan)return;
 const image=layer.querySelector(':scope > img'),w=image?.naturalWidth||800,h=image?.naturalHeight||600,rotated=plan.rotation%180!==0;
 const scale=Math.min(frame.clientWidth/(rotated?h:w),frame.clientHeight/(rotated?w:h)),width=w*scale,height=h*scale;
 Object.assign(layer.style,{inset:'auto',width:width+'px',height:height+'px',left:(frame.clientWidth-width)/2+'px',top:(frame.clientHeight-height)/2+'px',transform:`rotate(${plan.rotation}deg)`});
}
function planPoint(clientX,clientY){
 const layer=$('#plan-layer'),rect=layer.getBoundingClientRect(),angle=-plan.rotation*Math.PI/180;
 const scale=rect.width/(plan.rotation%180?layer.clientHeight:layer.clientWidth);
 const dx=(clientX-(rect.left+rect.width/2))/scale,dy=(clientY-(rect.top+rect.height/2))/scale;
 return {x:Math.max(1,Math.min(99,50+(dx*Math.cos(angle)-dy*Math.sin(angle))/layer.clientWidth*100)),y:Math.max(1,Math.min(99,50+(dx*Math.sin(angle)+dy*Math.cos(angle))/layer.clientHeight*100))};
}
let planObserver;
function bindPlan(){
 planObserver?.disconnect();if(!plan)return;drawPlan();const frame=$('#planning-frame');planObserver=new ResizeObserver(layoutPlan);planObserver.observe(frame);
 $$('[data-marker-kind]').forEach(el=>el.addEventListener('dragstart',ev=>ev.dataTransfer.setData('text/plain',el.dataset.markerKind)));
 frame.addEventListener('dragover',ev=>ev.preventDefault());
 frame.addEventListener('drop',ev=>{ev.preventDefault();const kind=ev.dataTransfer.getData('text/plain');if(!markerNames[kind])return;plan.markers.push({kind,...planPoint(ev.clientX,ev.clientY),label:''});selectedMarker=plan.markers.length-1;drawPlan();});
 let dragging=null;
 frame.addEventListener('pointerdown',ev=>{
  const marker=ev.target.closest('[data-marker-index]');if(!marker)return;ev.preventDefault();selectedMarker=Number(marker.dataset.markerIndex);dragging=selectedMarker;frame.setPointerCapture(ev.pointerId);drawPlan();
 });
 frame.addEventListener('pointermove',ev=>{if(dragging===null)return;Object.assign(plan.markers[dragging],planPoint(ev.clientX,ev.clientY));const marker=$(`[data-marker-index="${dragging}"]`);if(marker){marker.style.left=plan.markers[dragging].x+'%';marker.style.top=plan.markers[dragging].y+'%';}});
 frame.addEventListener('pointerup',()=>dragging=null);frame.addEventListener('pointercancel',()=>dragging=null);
 frame.addEventListener('keydown',ev=>{if(ev.key==='Delete'&&selectedMarker>=0){plan.markers.splice(selectedMarker,1);selectedMarker=-1;drawPlan();}});
}
function workshopForm(w=null){openForm(w?'Свойства цеха':'Создание цеха',field('name','Наименование цеха',w?.name||'',{required:true})+field('photo','Схема цеха','',{type:'file'}),async form=>{const v=getValues(form);const image=await fileImage($('[name=photo]',form).files[0]);const body={name:v.name,...(image?{photo:image}:{}),...(w?{version:w.version,rotation:w.rotation,markers:w.markers}:{})};const saved=await send('/workshops'+(w?'/'+w.id:''),body,w?'PUT':'POST');state.workshopId=saved.id;return renderPage;});}

document.addEventListener('submit',async ev=>{
 if(ev.target.id==='material-filters'){ev.preventDefault();state.materialFilters||={};state.materialFilters.current=getValues(ev.target);await renderPage();}
 if(ev.target.id==='report-filters'){ev.preventDefault();state.reportFilters=getValues(ev.target);await renderPage();}
});
document.addEventListener('change',async ev=>{
 try{
  if(ev.target.name==='type-category-filter'){state.typeFilters||={};state.typeFilters[state.dictionary]=ev.target.value;await renderPage();}
  if(ev.target.id==='order-filter'){state.filters.group=ev.target.value;await renderPage();}
  if(ev.target.name==='workshop'){state.workshopId=Number(ev.target.value);await renderPage();}
  if(ev.target.closest('#report-filters')&&ev.target.name==='kind'){state.reportFilters={kind:ev.target.value,type_id:''};await renderPage();}
 }catch(error){toast(error.message);}
});
document.addEventListener('click',async ev=>{
 const el=ev.target.closest('[data-action]');if(!el||el.disabled)return;const a=el.dataset.action;const recordId=Number(el.dataset.id);const row=()=>state.rows.find(r=>r.id===recordId&&(!el.dataset.kind||r.inventory_kind===el.dataset.kind));
 try{
  if(a==='preview-image'){ev.preventDefault();return openImageViewer('/api/media/'+recordId,el.dataset.name||'Изображение');}
  if(a==='close-modal')return closeModal();
  if(a==='auth-mode')return auth(el.dataset.mode);
  if(a==='navigate'){state.page=el.dataset.page;state.filters={};return await renderPage();}
  if(a==='refresh')return await renderPage();
  if(a==='print')return printView();
  if(a==='logout'){await send('/logout',{});state.user=null;state.lookups={};closeModal();await refreshSession();return auth('login');}
  if(a==='profile')return profileForm();
  if(a==='add-repeat'){$(`[data-repeat="${el.dataset.kind}"]`,$('#modal-form')).insertAdjacentHTML('beforeend',repeatRow(el.dataset.kind));return;}
  if(a==='remove-repeat')return el.closest('[data-repeat-row]').remove();
  if(a==='new-order')return await orderForm();
  if(a==='edit-order')return await orderForm(row());
  if(a==='view-order')return await viewOrder(recordId);
  if(a==='choose-specification'){const o=row();const products=(await api('/products')).filter(p=>p.kind==='finished');return openForm('Выбор спецификации для заказа',field('specification_id','Спецификация изделия',o.specification_id||'',{options:products,required:true})+'<p class="hint">Спецификацию создаёт мастер или директор в каталоге. Одну спецификацию можно выбрать для нескольких заказов.</p>',async form=>{await send('/orders/'+o.id+'/specification',{specification_id:Number(getValues(form).specification_id),version:o.version},'PUT');return renderPage;});}
  if(a==='order-status')return await changeOrderStatus(row(),el.dataset.status);
  if(a==='delete-order')return await confirmAction('Удаление заказа','Удалить новый заказ №'+row().number+'?',async()=>{await api('/orders/'+recordId,{method:'DELETE'});await renderPage();});
  if(a==='history')return await showHistory(recordId);
  if(a==='estimate')return await showEstimate(recordId);
  if(a==='order-images'||a==='product-images'){
   const productId=Number(el.dataset.product||el.dataset.id);const input=$(a==='order-images'?'[name=order-photos]':'[name=product-photos]');const files=[...input.files];if(!files.length)throw new Error('Выберите изображения.');
   el.disabled=true;try{for(const file of files)await send(a==='order-images'?`/orders/${recordId}/images`:`/products/${productId}/images`,await fileImage(file));}finally{el.disabled=false;}
   toast('Изображения сохранены.');return a==='order-images'?await viewOrder(recordId):await viewProduct(productId);
  }
  if(a==='delete-image')return await confirmAction('Удаление изображения','Удалить изображение из изделия?',async()=>{await api(el.dataset.order?`/orders/${el.dataset.order}/images/${recordId}`:`/products/${el.dataset.product}/images/${recordId}`,{method:'DELETE'});setTimeout(()=>el.dataset.order?viewOrder(Number(el.dataset.order)):viewProduct(Number(el.dataset.product)),0);});
  if(a==='material-tab'){state.materialTab=el.dataset.tab;state.materialFilters={};return await renderPage();}
  if(a==='new-material')return await materialForm();
  if(a==='edit-material')return await materialForm(row());
  if(a==='view-material')return viewMaterial(row());
  if(a==='reset-material-filters'){state.materialFilters||={};state.materialFilters.current={};return await renderPage();}
  if(a==='delete-material')return await confirmAction('Удаление материала','Удалить позицию «'+row().name+'»? Остаток должен быть равен нулю.',async()=>{await api((state.page==='report'||state.materialTab!=='catalog'?'/material-batches/':'/materials/')+recordId,{method:'DELETE'});await renderPage();});
  if(a==='inventory-category'){if(state.inventoryKind===el.dataset.kind)return;state.inventoryKind=el.dataset.kind;return await renderPage();}
  if(a==='new-equipment')return await toolForm(null,'equipment');
  if(a==='edit-equipment')return await toolForm(row(),'equipment');
  if(a==='delete-equipment')return await confirmAction('Удаление оборудования','Удалить оборудование «'+row().name+'»? Используемое оборудование удалить нельзя.',async()=>{await api('/catalog/equipment/'+recordId,{method:'DELETE'});await lookups();await renderPage();});
  if(a==='new-tool')return await toolForm();
  if(a==='edit-tool')return await toolForm(row());
  if(a==='delete-tool')return await confirmAction('Удаление инструмента','Удалить инструмент «'+row().name+'»?',async()=>{await api('/tools/'+recordId,{method:'DELETE'});await renderPage();});
  if(a==='product-category'){state.productKind=el.dataset.kind;return await renderPage();}
  if(a==='new-product')return await productForm();
  if(a==='edit-product')return await productForm(recordId);
  if(a==='view-product')return await viewProduct(recordId);
  if(a==='delete-product')return await confirmAction('Удаление изделия','Удалить изделие? Изделия, связанные с заказами или спецификациями, удалить нельзя.',async()=>{await api('/products/'+recordId,{method:'DELETE'});await renderPage();});
  if(a==='dictionary'){state.dictionary=el.dataset.key;return await renderPage();}
  if(a==='new-dictionary')return await dictionaryForm();
  if(a==='edit-dictionary')return await dictionaryForm(row());
  if(a==='delete-dictionary')return await confirmAction('Удаление записи','Удалить запись? Связанные с другими данными записи удалить нельзя.',async()=>{await api(`/catalog/${state.dictionary==='inventory_types'?(el.dataset.kind==='tool'?'tool_types':'equipment_types'):state.dictionary}/${recordId}`,{method:'DELETE'});await lookups();await renderPage();});
  if(a==='new-user')return await userForm();
  if(a==='edit-user')return await userForm(row());
  if(a==='new-customer'){const form=$('#modal-form');const draft={...getValues(form),sizes:readDimensions(form,readRepeats(form,'sizes')),files:[...$('[name=photos]',form).files]};return await userForm(null,true,draft);}
  if(a==='new-failure')return await failureForm();
  if(a==='edit-failure')return await failureForm(row());
  if(a==='quality')return await qualityModal(recordId);
  if(a==='new-quality')return qualityForm(Number(el.dataset.order));
  if(a==='edit-quality')return qualityForm(Number(el.dataset.order),state.qualityRows.find(q=>q.id===recordId));
  if(a==='new-workshop')return workshopForm();
  if(a==='edit-workshop')return workshopForm(plan);
  if(a==='delete-workshop')return await confirmAction('Удаление цеха','Удалить цех и его планировку?',async()=>{await api('/workshops/'+recordId,{method:'DELETE'});plan=null;await renderPage();});
  if(a==='rotate-plan'){plan.rotation=(plan.rotation+Number(el.dataset.direction)*90+360)%360;return drawPlan();}
  if(a==='add-marker'){plan.markers.push({kind:el.dataset.kind,x:50,y:50,label:''});selectedMarker=plan.markers.length-1;return drawPlan();}
  if(a==='remove-marker'){if(selectedMarker<0)throw new Error('Сначала выберите значок на схеме.');plan.markers.splice(selectedMarker,1);selectedMarker=-1;return drawPlan();}
  if(a==='save-plan'){el.disabled=true;try{const saved=await send('/workshops/'+plan.id,{name:plan.name,version:plan.version,rotation:plan.rotation,markers:plan.markers.map(({kind,x,y,label})=>({kind,x,y,label}))},'PUT');plan.version=saved.version;toast('Планировка сохранена.');}finally{el.disabled=false;}return;}
  if(a==='reset-plan')return await renderPage();
 }catch(error){toast(error.message);}
});
window.addEventListener('resize',()=>{if(state.page==='workshops'&&plan)layoutPlan();});
try{await refreshSession();if(state.user){await lookups();await renderPage();}else auth();}catch(error){$('#content').innerHTML=`<div class="error">${e(error.message)}</div>${button('Повторить','refresh')}`;}
