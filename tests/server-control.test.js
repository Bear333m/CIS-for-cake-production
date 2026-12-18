import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const root=path.resolve(import.meta.dirname,'..');
test('Запуск сервера, остановка отдельной командой и повторная остановка',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'cake-control-'));
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',SQLITE_PATH:path.join(dir,'test.sqlite'),MEDIA_ROOT:dir,SERVER_RUNTIME_PATH:path.join(dir,'runtime.json'),SESSION_SECRET:'test-server-control-secret-1234567890'};
 const child=spawn(process.execPath,['server/index.js'],{cwd:root,env,stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);const exited=new Promise(resolve=>child.once('exit',resolve));
 try{
  let state;for(let i=0;i<100;i++){state=await readFile(env.SERVER_RUNTIME_PATH,'utf8').then(JSON.parse).catch(()=>null);if(state)break;if(child.exitCode!==null)throw new Error(output);await new Promise(resolve=>setTimeout(resolve,100));}
  assert.ok(state,output);assert.equal((await fetch(state.url)).status,200);
  const run=promisify(execFile);const stop=await run(process.execPath,['scripts/stop.js'],{cwd:root,env,timeout:20000});assert.match(stop.stdout,/остановлен/);assert.equal(await exited,0);assert.equal(await readFile(env.SERVER_RUNTIME_PATH).catch(()=>null),null);
  const again=await run(process.execPath,['scripts/stop.js'],{cwd:root,env});assert.match(again.stdout,/не запущен/);
 }finally{if(child.exitCode===null){child.kill();await exited;}await rm(dir,{recursive:true,force:true});}
});
