import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const browser=process.env.CHROME_BIN;
const available=()=>{try{accessSync(browser);return true;}catch{return false;}};
test('old NPC planning link opens the original tab without planning or trait actions',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-planning-layout-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><h3>목록</h3><span id="tools"></span><ul id="items"></ul></aside>
 <section id="detail"></section></main><p id="result">running</p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 const el=id=>document.getElementById(id),controller=new AbortController(),fail=m=>{throw Error(m);};
 const check=(ok,m)=>{if(!ok)fail(m);};
 const until=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,5));}fail('timeout');};
 const npc={id:'npc.fixture',name:'서진',traits:{action:'legacy'}},detail=el('detail');
 try{
  await loadNpcFolder({search:new URLSearchParams(location.search),projectId:'binari',signal:controller.signal,note:()=>{},
   request:async url=>new URL(url,location.origin).searchParams.has('npcId')?{npcs:[npc],npc,planning:[{id:'historic'}]}:{npcs:[npc]},
   items:el('items'),detail,workspace:el('workspace'),listTools:el('tools')});
  const tabs=[...detail.querySelectorAll('[role=tab]')].map(x=>x.textContent);
  check(!tabs.includes('기획')&&!tabs.includes('성향'),'retired tab is visible');
  check(detail.querySelector('[aria-selected=true]').textContent==='원본','old URL must select the original');
  check(!detail.querySelector('.npc-planning-page, .npc-traits-grid'),'retired UI still mounted');
  el('result').textContent='PASS';
 }catch(error){el('result').textContent=error.message;}finally{controller.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+url.pathname,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 for(const width of [1200,600]){
  const url='http://127.0.0.1:'+server.address().port+'/?projectId=binari&catalogArea=npcs&item=npc.fixture&npcTab=planning';
  const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
   '--user-data-dir='+profile,'--window-size='+width+',900','--virtual-time-budget=5000','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
  assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
 }
});
