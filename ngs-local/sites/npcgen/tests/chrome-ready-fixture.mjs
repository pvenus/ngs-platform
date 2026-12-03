import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

export async function verifyChromeFixture(t,{browser,profile,url,selector,chromeArgs=[]}){
 // Use a real elapsed clock: dump-dom can run virtual timeout loops to
 // completion before Linux Chrome schedules an actual image decode.
 const chrome=spawn(browser,['--headless','--disable-background-networking','--no-first-run',
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,
  ...chromeArgs,url],{stdio:'ignore'});
 t.after(()=>{chrome.kill();});
 let port;
 for(let n=0;n<120&&!port;n++){
  try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);}catch{}
  if(!port)await sleep(50);
 }
 assert.ok(port,'Chrome debug port was not available');
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(5000)})).json();
 const tab=tabs.find(x=>x.type==='page');
 assert.ok(tab?.webSocketDebuggerUrl,'Chrome did not open the fixture page');
 const socket=new WebSocket(tab.webSocketDebuggerUrl);
 t.after(()=>socket.close());
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Chrome debugger connection timed out')),5000);
  socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
  socket.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Chrome debugger error'));},{once:true});
 });
 let result,id=0;
 for(let attempts=0;attempts<150;attempts++){
  const command=++id;
  result=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{socket.removeEventListener('message',receive);reject(Error('Chrome evaluation timed out'));},3000);
   const receive=e=>{const data=JSON.parse(e.data);if(data.id!==command)return;clearTimeout(timer);socket.removeEventListener('message',receive);resolve(data.result?.result?.value);};
   socket.addEventListener('message',receive);
   socket.send(JSON.stringify({id:command,method:'Runtime.evaluate',params:{expression:"document.querySelector("+JSON.stringify(selector)+")?.textContent",returnByValue:true}}));
  });
  if(result&&result!=='pending')break;
  await sleep(60);
 }
 assert.equal(result,'PASS',String(result));

}
