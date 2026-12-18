import { migrate, pool } from './db.js';
import { createApp } from './app.js';
import {registerControl} from './runtime-control.js';
await migrate();
const app=createApp();
let disposeControl=async()=>{},stopping=false;
const server=app.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1');
async function shutdown(){
 if(stopping)return;stopping=true;
 try{await Promise.all([disposeControl(),new Promise(resolve=>server.close(resolve))]);await pool.end();console.log('Сервер остановлен.');process.exit(0);}
 catch(error){console.error(error.message);process.exit(1);}
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
server.once('listening',async()=>{
 const url=`http://${process.env.HOST||'127.0.0.1'}:${server.address().port}`;
 try{disposeControl=await registerControl(url,shutdown);console.log(`Система готова: ${url}`);}
 catch(error){console.error('Не удалось создать управление сервером: '+error.message);await new Promise(resolve=>server.close(resolve));await pool.end();process.exit(1);}
});
server.on('error',async error=>{console.error(error.message);await pool.end();process.exit(1);});
