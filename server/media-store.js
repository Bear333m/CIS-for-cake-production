import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root=path.resolve(import.meta.dirname,'..');
// Tests use a temporary root; production files always live under the project.
const mediaRoot=path.resolve(process.env.MEDIA_ROOT||root);
const extensions={'image/png':'.png','image/jpeg':'.jpg','image/gif':'.gif','image/webp':'.webp'};
export function mediaFilePath(relative){
 if(typeof relative!=='string'||!/^uploads\/media\/[a-f0-9]{64}\.(png|jpg|gif|webp)$/.test(relative))throw new Error('Некорректный путь изображения.');
 return path.join(mediaRoot,...relative.split('/'));
}
export function storeMediaFile(buffer,mime){
 const extension=extensions[mime];if(!extension)throw new Error('Неподдерживаемый тип изображения.');
 const relative='uploads/media/'+crypto.createHash('sha256').update(buffer).digest('hex')+extension,absolute=mediaFilePath(relative);
 fs.mkdirSync(path.dirname(absolute),{recursive:true});let created=false;
 try{fs.writeFileSync(absolute,buffer,{flag:'wx'});created=true;}catch(error){if(error.code!=='EEXIST')throw error;if(!fs.readFileSync(absolute).equals(buffer))throw new Error('Существующий файл изображения поврежден.');}
 return {path:relative,created};
}
export function removeMediaFile(relative){fs.rmSync(mediaFilePath(relative),{force:true});}
