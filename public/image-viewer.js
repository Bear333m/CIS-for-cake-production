const viewer=document.createElement('dialog');
viewer.id='image-viewer';viewer.className='image-viewer';viewer.setAttribute('aria-label','Просмотр изображения');
viewer.innerHTML='<button type="button" class="image-viewer-close" aria-label="Закрыть изображение" autofocus>×</button><img alt="">';
document.body.append(viewer);
const picture=viewer.querySelector('img');
viewer.querySelector('button').addEventListener('click',()=>viewer.close());
viewer.addEventListener('cancel',event=>event.stopPropagation());
viewer.addEventListener('close',()=>{picture.removeAttribute('src');picture.alt='';});
export function openImageViewer(source,name){picture.src=source;picture.alt=name;if(!viewer.open)viewer.showModal();}
