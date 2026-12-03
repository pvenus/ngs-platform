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
test('shared cinematic pages keep search, selection and visible anchor on replica refresh and reopen', {skip:!browser},async t=>{
 accessSync(browser);
 const profile=await mkdtemp(join(tmpdir(),'cinematic-roster-browser-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8">
 <style>#items{max-height:104px;overflow:auto;padding:0;margin:0;list-style:none}#items li{height:28px}</style>
 <aside><div id="tools"></div><ul id="items"></ul></aside><article id="detail"></article><p id="result">running</p>
 <script type="module">
 import {mountCinematicWorkspace} from '/cinematic-workspace-ui.mjs';
 const params=new URLSearchParams(location.search),phase=params.get('p');
 const el=id=>document.getElementById(id), items=el('items'),detail=el('detail');
 const row=(i,title='프롤로그 '+i)=>({sourceSha256:i.toString(16).padStart(64,'0'),title,sequences:[],clips:[]});
 const scenes=Array.from({length:40},(_,i)=>row(40-i));
 let reads=0;
 if(phase==='second')scenes.unshift(row(41));
 scenes.push(row(100,'다른 장면'));
 try{
  await mountCinematicWorkspace({items,detail,tools:el('tools'),projectId:'binari',signal:new AbortController().signal,
   request:async()=>{reads++;return {scenes:[...scenes]};},source:params.get('cineSource'),navigate:options=>'/?'+new URLSearchParams({p:'second',projectId:'binari',catalogArea:'cinematic',...options})});
  const input=el('cinematic-search'),list=()=>[...items.querySelectorAll('strong')].map(o=>o.textContent);
  const visible=()=>[...items.querySelectorAll('li')].find(x=>x.getBoundingClientRect().bottom>items.getBoundingClientRect().top)?.querySelector('strong')?.textContent;
  if(phase!=='second'){
   input.value='프롤로그';input.dispatchEvent(new Event('input'));
   items.scrollTop=284;items.dispatchEvent(new Event('scroll'));
   if(list().length!==25||!visible()||items.scrollTop<200)throw Error('fixture did not scroll/filter');
   sessionStorage.setItem('assertVisible',visible());
   const activeLink=items.querySelectorAll('a')[15];
   activeLink.click();
   if(input!==el('cinematic-search')||reads!==1||activeLink.getAttribute('aria-current')!=='page'||detail.querySelector('h3')?.textContent!=='프롤로그 25')
    throw Error('scene selection should not reload or re-read the index');
   scenes.unshift(row(41));
   el('tools').querySelector('[aria-label="목록 새로고침"]').click();
   for(let i=0;i<20&&list()[0]!=='프롤로그 41';i++)await new Promise(r=>setTimeout(r,1));
   if(input!==el('cinematic-search')||list()[0]!=='프롤로그 41'||reads!==2||
      sessionStorage.getItem('assertVisible')!==visible()||activeLink.isConnected)
    throw Error('refresh should preserve search and anchor, and read the current replica once');
   const next=input.nextElementSibling.querySelector('[data-page=next]');
   next.click();
   if(list().length!==16||list()[0]!=='프롤로그 16')throw Error('second page was not shared');
   input.nextElementSibling.querySelector('[data-page=previous]').click();
   // Re-export a scroll anchor after returning from another list page.
   items.scrollTop=284;items.dispatchEvent(new Event('scroll'));
   sessionStorage.setItem('assertVisible',visible());
   location.reload();
  }else{
   if(input.value!=='프롤로그')throw Error('query lost: '+input.value);
   if(list()[0]!=='프롤로그 41'||list().includes('다른 장면'))throw Error('new row or filtering missing');
   if(sessionStorage.getItem('assertVisible')!==visible())throw Error('scroll anchor lost: '+visible());
   if(items.querySelector('[aria-current="page"]')?.querySelector('strong').textContent!=='프롤로그 25')throw Error('wrong selection');
   el('result').textContent='PASS';
  }
 }catch(e){el('result').textContent=e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+url.pathname,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:'+server.address().port+'/?p=first'],
  {timeout:25000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});

test('cinematic source dialog loads catalog choices and submits one still with optional exact references',{skip:!browser},async t=>{
 accessSync(browser);
 const profile=await mkdtemp(join(tmpdir(),'cinematic-reference-browser-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8">
 <aside><div id="tools"></div><ul id="items"></ul></aside><article id="detail"></article><p id="result">running</p>
 <script type="module">
 import {mountCinematicWorkspace} from '/cinematic-workspace-ui.mjs';
 const el=id=>document.getElementById(id), bg='a'.repeat(64),npc='npc.test',portrait='b'.repeat(64),storyId='request.official.'+'c'.repeat(64);
 const reads=[],submitted=[];
 const request=async path=>{
  const {pathname}=new URL(path,location.origin);reads.push(pathname);
  switch(pathname){
   case '/api/cinematic-workspace':return {scenes:[]};
   case '/api/background-workspace':return {backgrounds:[{title:'달빛굿',sha256:bg}]};
   case '/api/npc-workspace':return {npcs:[{id:npc,name:'서진',representativePortraitSha256:portrait},{id:'npc.no-media',name:'미게시'}]};
   case '/api/story-workspace':return {stories:[{storyId,revision:3,title:'돌아오는 물',script:{beats:[{id:'water',direction:'샘에 파문이 번진다.'}]}}]};
   default:throw Error('unexpected read '+path);
  }
 };
 const submit=async command=>{submitted.push(command);return Response.json({status:'queued',queueId:'ngs.local.a82bf7f5-c880-49e5-b490-3712b02eef72'},{status:202});};
 try{
  await mountCinematicWorkspace({items:el('items'),detail:el('detail'),tools:el('tools'),projectId:'binari',
   signal:new AbortController().signal,sourceEnabled:true,request,submit,navigate:()=>location.href});
  if(reads.length!==1)throw Error('reference catalogs loaded before opening the modal');
  el('tools').querySelector('[aria-label="시네마틱 원본 생성"]').click();
  const ctl=el('detail').querySelector('dialog'),selects=ctl.querySelectorAll('select');
  const set=(control,value)=>{control.value=value;control.dispatchEvent(new Event(control.tagName==='SELECT'?'change':'input',{bubbles:true}));};
  for(let i=0;i<20&&[...selects].some(x=>x.disabled);i++)await new Promise(r=>setTimeout(r,1));
  if(selects.length!==3||[...selects].some(x=>x.disabled))throw Error('catalog choices unavailable');
  if(selects[1].options.length!==2)throw Error('NPC without an exact representative portrait was offered');
  set(selects[0],bg);set(selects[1],npc);set(selects[2],storyId);
  const beat=ctl.querySelector('input[type=checkbox]');beat.click();
  set(ctl.querySelector('input:not([type=checkbox])'),'샘에 번지는 파문');
  set(ctl.querySelector('textarea'),'Ink wash at the moonlit well.');
  ctl.querySelector('button[type=submit]').click();
  for(let i=0;i<20&&!submitted.length;i++)await new Promise(r=>setTimeout(r,1));
  const cmd=submitted[0],expected={backgroundSha256:bg,characters:[{npcId:npc,portraitSha256:portrait}],story:{storyId,revision:3,beatIds:['water']}};
  if(submitted.length!==1||cmd.requestType!=='cinematic.source.generate'||JSON.stringify(cmd.payload.references)!==JSON.stringify(expected))
   throw Error('wrong still request '+JSON.stringify(cmd));
  if(reads.length!==4)throw Error('unexpected media or duplicate read');
  el('result').textContent='PASS';
 }catch(e){el('result').textContent=e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+url.pathname,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],
  {timeout:25000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
