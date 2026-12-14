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
test('V2V detail selects all scales without changing frame or direction',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-spritesheet-browser-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><h3>목록</h3><span id="tools"></span><ul id="items"></ul></aside>
 <section id="detail"></section></main><p id="result">running</p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 const el=id=>document.getElementById(id),controller=new AbortController(),fail=m=>{throw Error(m);};
 const check=(ok,m)=>{if(!ok)fail(m);};
 const npc={id:'npc.fixture',name:'서진'},id='request.official.'+'a'.repeat(64),sha='b'.repeat(64);
 const media=parts=>'/api/npc-workspace?'+new URLSearchParams({projectId:'binari',npcId:npc.id,media:parts.join('/'),sha256:sha});
 const scaleLevels=[1,2,4,8].map(scale=>({scale,width:256*scale,height:256*scale,
  previewUrl:media(['sprite-scale-preview',id,'se','quarter',scale]),
  frames:Array.from({length:16},(_,i)=>({url:media(['sprite-scale-frame',id,'se','quarter',scale,i])}))}));
 const sheet={scaleLevels,width:256,height:256,columns:4,rows:4,frameCount:16};
 const published={id,name:'걷기',v2vItemId:'animation.'+'c'.repeat(64),variants:['quarter'],portraitLabel:'대표',directions:[{direction:'se',artifacts:{quarter:sheet}}]};
 const data={projectId:'binari',npc,npcs:[npc],spriteAnimations:[published],animationCatalog:[],eightWayReferences:[],i2vPortraits:[]};
 try{
  await loadNpcFolder({search:new URLSearchParams(location.search),projectId:'binari',signal:controller.signal,note:()=>{},
   request:async url=>new URL(url,location.origin).searchParams.has('npcId')?data:{npcs:[npc]},
   items:el('items'),detail:el('detail'),workspace:el('workspace'),listTools:el('tools')});
  const trigger=el('detail').querySelector('[data-direction=se] button');
  check(trigger,'published direction is selectable');
  trigger.click();
  const dlg=document.querySelector('dialog[open]');
  const byText=t=>[...dlg.querySelectorAll('button')].find(b=>b.textContent===t);
  const image=()=>new URL(dlg.querySelector('img').src).searchParams.get('media');
  check([...dlg.querySelectorAll('[aria-label="시트 배율"] button')].map(b=>b.textContent).join(',')==='1×,2×,4×,8×','four tiers');
  check(image().endsWith('/se/quarter/4'),'default overview is 4×');
  byText('개별 프레임').click();
  byText('다음 프레임').click();byText('다음 프레임').click();
  check(image().endsWith('/se/quarter/4/2'),'third frame');
  byText('8×').click();
  check(image().endsWith('/se/quarter/8/2')&&byText('8×').getAttribute('aria-pressed')==='true','same direction and frame at 8×');
  byText('시트 전체').click();check(image().endsWith('/se/quarter/8'),'8× overview');
  byText('2×').click();byText('개별 프레임').click();
  check(image().endsWith('/se/quarter/2/2'),'frame index survives overview and tier switch');
  el('result').textContent='PASS';
 }catch(error){el('result').textContent=error.message;}finally{controller.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(url.pathname==='/api/npc-workspace'){
   res.setHeader('Content-Type','image/svg+xml');
   return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="301" height="259"><rect x="10" y="10" width="4" height="4"/></svg>');
  }
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+url.pathname,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/?projectId=binari&catalogArea=npcs&item=npc.fixture&npcTab=spritesheet';
 const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
  '--user-data-dir='+profile,'--window-size=1200,900','--virtual-time-budget=12000','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
