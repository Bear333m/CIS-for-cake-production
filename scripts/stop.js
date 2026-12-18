import fs from 'node:fs/promises';
import net from 'node:net';
import {runtimePath} from '../server/runtime-control.js';
try{
 const state=await fs.readFile(runtimePath,'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
 if(!state)console.log('Сервер этого проекта не запущен.');
 else{
  await new Promise((resolve,reject)=>{
   const socket=net.createConnection(state.endpoint);let answer='';socket.setEncoding('utf8');socket.setTimeout(5000,()=>socket.destroy(new Error('Сервер не ответил на команду остановки.')));
   socket.on('connect',()=>socket.write(state.token+'\n'));socket.on('data',data=>answer+=data);socket.on('error',reject);socket.on('end',()=>answer.trim()==='stopping'?resolve():reject(new Error('Сервер отклонил команду остановки.')));
  }).catch(error=>{if(['ENOENT','ECONNREFUSED'].includes(error.code))throw new Error('Сервер уже остановлен; файл состояния устарел.');throw error;});
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){const current=await fs.readFile(runtimePath,'utf8').then(JSON.parse).catch(()=>null);if(current?.token!==state.token){console.log('Сервер остановлен.');process.exit(0);}await new Promise(resolve=>setTimeout(resolve,100));}
  throw new Error('Команда принята, но сервер ещё завершает активные запросы.');
 }
}catch(error){console.error(error.message);process.exitCode=1;}
