import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const root=path.resolve(import.meta.dirname,'..');
export const runtimePath=path.resolve(process.env.SERVER_RUNTIME_PATH||path.join(root,'work','server-runtime.json'));
const key=crypto.createHash('sha256').update(runtimePath).digest('hex').slice(0,24);
const endpoint=process.platform==='win32'?String.raw`\\.\pipe\cake-factory-${key}`:path.join(os.tmpdir(),`cake-factory-${key}.sock`);
export async function registerControl(url,shutdown){
 const token=crypto.randomBytes(32).toString('hex');
 const control=net.createServer(socket=>{
  let input='';socket.setTimeout(3000,()=>socket.destroy());socket.setEncoding('utf8');socket.on('error',()=>{});
  socket.on('data',data=>{input+=data;if(input.length>4096){socket.destroy();return;}if(!input.includes('\n'))return;
   if(input.trim()!==token){socket.end('denied\n');return;}socket.removeAllListeners('data');socket.end('stopping\n');shutdown();
  });
 });
 await new Promise((resolve,reject)=>{control.once('error',reject);control.listen(endpoint,resolve);});
 try{await fs.mkdir(path.dirname(runtimePath),{recursive:true});await fs.writeFile(runtimePath,JSON.stringify({pid:process.pid,endpoint,token,url}),{mode:0o600});}
 catch(error){control.close();throw error;}
 return async()=>{
  await new Promise(resolve=>control.close(resolve));
  const current=await fs.readFile(runtimePath,'utf8').then(JSON.parse).catch(()=>null);if(current?.token===token)await fs.unlink(runtimePath).catch(()=>{});
 };
}
