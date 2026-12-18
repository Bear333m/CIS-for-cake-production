export const $=(selector,root=document)=>root.querySelector(selector);
export const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
export const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const n=value=>value===null||value===undefined?'—':Number(value).toLocaleString('ru-RU',{maximumFractionDigits:7});
export const money=value=>value===null||value===undefined?'—':n(value)+' ₽';
export const day=value=>value?new Date(value.length===10?value+'T12:00:00+03:00':value).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'}):'—';
export const time=value=>value?new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',hour12:false}):'—';
export const duration=value=>value===null||value===undefined?'—':`${Math.floor(value/1440)?Math.floor(value/1440)+' д ':''}${Math.floor(value%1440/60)} ч ${n(Math.round(value%60*100)/100)} мин`;
export const state={user:null,csrf:'',setup:false,page:'orders',lookups:{},rows:[],filters:{},dictionary:'suppliers',kind:'ingredient'};
export async function api(url,options={}) {
 const response=await fetch('/api'+url,{credentials:'same-origin',...options,headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrf,...options.headers},...(options.body!==undefined?{body:JSON.stringify(options.body)}:{})});
 const body=await response.json().catch(()=>({error:'Не удалось прочитать ответ сервера.'}));
 if(!response.ok) {const error=new Error(body.error||'Ошибка запроса.');error.status=response.status;error.retryAfter=body.retryAfter;throw error;}
 return body;
}
export const send=(url,body,method='POST')=>api(url,{method,body});
export const button=(label,action,data={},style='secondary')=>`<button type="button" class="btn btn-${e(style)} btn-small" data-action="${e(action)}" ${Object.entries(data).map(([k,v])=>`data-${e(k)}="${e(v)}"`).join(' ')}>${e(label)}</button>`;
export const actions=items=>`<div class="actions no-print">${items.join('')}</div>`;
export const heading=title=>`<h1 class="section-title">${e(title)}</h1>`;
export function table(headers,rows) {
 return `<div class="table-scroll"><table class="data-table"><thead><tr>${headers.map(h=>`<th scope="col">${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(c=>`<td>${c??'—'}</td>`).join('')}</tr>`).join(''):`<tr><td class="empty" colspan="${headers.length}">Записей пока нет</td></tr>`}</tbody></table></div>`;
}
let fieldSequence=0;
export function field(name,label,value='',options={}) {
 const fid='field-'+(++fieldSequence);const common=`id="${fid}" name="${e(name)}" ${options.required?'required':''} ${options.readonly?'readonly':''} ${options.disabled?'disabled':''}`;
 let control;
 if(options.options) control=`<select ${common}>${options.blank===false?'':`<option value="">${e(options.empty||'Выберите значение')}</option>`}${options.options.map(o=>{const val=o.value??o.id??o;const label=o.label??o.name??o.marking??o;return `<option value="${e(val)}" ${String(value)===String(val)?'selected':''}>${e(label)}</option>`;}).join('')}</select>`;
 else if(options.type==='textarea') control=`<textarea ${common} rows="${options.rows||3}" maxlength="${options.maxlength||10000}">${e(value)}</textarea>`;
 else if(options.type==='checkbox') control=`<input ${common} type="checkbox" ${value?'checked':''}>`;
 else if(options.type==='file') control=`<input ${common} type="file" accept="image/png,image/jpeg,image/gif,image/webp" ${options.multiple?'multiple':''}>`;
 else control=`<input ${common} type="${e(options.type||'text')}" value="${e(value)}" ${options.type==='number'?`step="${options.step||'any'}" min="${options.min??0}" max="100000000"`:''} ${options.autocomplete?`autocomplete="${e(options.autocomplete)}"`:''} ${options.type==='text'?'maxlength="250"':''}>`;
 return `<div class="form-group ${e(options.class||'')}"><label for="${fid}">${e(label)}${options.required?' *':''}</label>${control}${options.hint?`<small>${e(options.hint)}</small>`:''}</div>`;
}
export const getValues=form=>Object.fromEntries(new FormData(form));
export const nullable=v=>v===''||v===undefined?null:Number(v);
export function toast(message) {
 const el=$('#toast');el.textContent=message;el.hidden=false;
 clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,6500);
}
let busy=false;
export function closeModal(){if(!busy) $('#modal').close();}
$('#modal').addEventListener('cancel',ev=>{if(busy)ev.preventDefault();});
export function showModal(title,html,wide=false) {
 const dialog=$('#modal');dialog.classList.toggle('wide',wide);$('#modal-title').textContent=title;$('#modal-content').innerHTML=html;
 if(!dialog.open) dialog.showModal();
 dialog.scrollTop=0;
}
export function openForm(title,html,onSave,wide=false) {
 showModal(title,`<form id="modal-form" class="form"><div id="form-error" class="error" role="alert" hidden></div>${html}<div class="form-actions">${'<button type="submit" class="btn btn-primary">Сохранить</button>'}${button('Отмена','close-modal')}</div></form>`,wide);
 const form=$('#modal-form');
 setupImagePicker(form);
 form.addEventListener('submit',async ev=>{
  ev.preventDefault();if(busy)return;
  $('#form-error').hidden=true;busy=true;
  const controls=$$('button',form);controls.forEach(b=>b.disabled=true);
  try {const after=await onSave(form);busy=false;closeModal();toast('Данные сохранены.');if(after)await after();}
  catch(error){busy=false;const el=$('#form-error');if(el){el.textContent=error.message;el.hidden=false;el.scrollIntoView({block:'nearest'});}else toast(error.message);}
  finally{busy=false;controls.forEach(b=>b.disabled=false);}
 });
}
export async function confirmAction(title,message,execute) {
 openForm(title,`<p class="prewrap">${e(message)}</p>`,async()=>{await execute();});
 $('#modal-form button[type=submit]').textContent='Подтвердить';
}
export async function fileImage(file) {
 if(!file?.size) return null;
 if(file.size>5*1024*1024) throw new Error('Изображение должно быть не больше 5 МБ.');
 const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('Ошибка чтения файла.'));reader.readAsDataURL(file);});
 return {name:file.name,data};
}
function setupImagePicker(form) {
 const input=$('input[name="photos"][multiple]',form);if(!input)return;
 let selected=[];
 const box=document.createElement('div');box.className='image-picker';
 box.innerHTML='<p class="hint">Можно выбрать несколько файлов сразу или добавлять их по очереди. До 10 изображений, не более 5 МБ на файл и 8 МБ суммарно.</p><p class="image-picker-count" role="status"></p><div class="images-preview"></div><p class="error" role="alert" hidden></p>';
 input.insertAdjacentElement('afterend',box);
 const sync=()=>{const transfer=new DataTransfer();selected.forEach(file=>transfer.items.add(file));input.files=transfer.files;};
 const render=()=>{
  $('.image-picker-count',box).textContent=`Выбрано изображений: ${selected.length} из 10`;
  const preview=$('.images-preview',box);preview.innerHTML='';
  selected.forEach((file,index)=>{
   const figure=document.createElement('figure');figure.className='img-figure';
   const caption=document.createElement('figcaption');caption.textContent=file.name;
   const remove=document.createElement('button');remove.type='button';remove.className='btn btn-danger btn-small';remove.textContent='Удалить';remove.setAttribute('aria-label','Удалить '+file.name);
   remove.addEventListener('click',()=>{if(busy)return;selected.splice(index,1);sync();render();});
   figure.append(caption,remove);preview.append(figure);
   if(['image/png','image/jpeg','image/gif','image/webp'].includes(file.type)){
    const img=document.createElement('img');img.className='thumb-img';img.alt=file.name;figure.prepend(img);
    const reader=new FileReader();reader.onload=()=>{img.src=reader.result;};reader.readAsDataURL(file);
   }
  });
 };
 input.addEventListener('change',()=>{
  if(busy){sync();return;}
  const next=[...selected];
  for(const file of input.files){if(!next.some(f=>f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified))next.push(file);}
  const error=$('[role=alert]',box);let message='';
  if(next.length>10)message='Можно прикрепить не более 10 изображений.';
  else if(next.some(file=>file.size>5*1024*1024))message='Каждое изображение должно быть не больше 5 МБ.';
  else if(next.reduce((sum,file)=>sum+file.size,0)>8*1024*1024)message='Суммарный размер изображений превышает 8 МБ.';
  error.textContent=message;error.hidden=!message;
  if(!message)selected=next;
  sync();render();
 });
 render();
}
export const photo=id=>id?`<img class="cell-img" src="/api/media/${Number(id)}" alt="Фотография">`:'—';
export const quantities=q=>Object.entries(q).map(([u,v])=>`${n(v)} ${e(u)}`).join('; ')||'0';
export function printView(){document.body.classList.toggle('print-modal',$('#modal').open);window.print();document.body.classList.remove('print-modal');}
