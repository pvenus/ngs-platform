import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const browser=[process.env.CHROME_BIN].find(p=>{
 if(!p)return false;try{accessSync(p);return true;}catch{return false;}
});
test('NPC browser keeps search, nodes and scroll across selection and refresh', {skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-roster-test-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <style>aside{width:175px} #items ul {max-height:120px;overflow:auto} #items a{display:block;height:24px}</style>
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><div class="concept-category-heading"><h3>목록</h3><span id="tools" hidden></span></div><ul id="items"></ul></aside><section id="detail"></section></main>
 <p id="result">running</p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 const el=id=>document.getElementById(id), items=el('items'), detail=el('detail'), workspace=el('workspace');
 const row=i=>({id:'npc.test-'+i,name:i===0?'다른 인물':'서진 '+i,role:'인물',creationTaskId:'creation-'+i,actId:'act01',chapters:['chapter01'],scope:'binari/npcs/npc.test-'+i});
 let npcs=Array.from({length:42},(_,i)=>row(i));
 let rosterReads=0;
 const params=new URLSearchParams(location.search);
 const control=new AbortController(), fail=message=>{throw Error(message);};
 const until=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}fail('condition timed out');};
 const read=async url=>{
  const id=new URL(url,location.origin).searchParams.get('npcId');
  const base={actId:'act01',chapters:[{id:'chapter01',label:'1'}],npcs:[...npcs]};
  if(!id){rosterReads++;return base;}
  return {...base,npc:npcs.find(n=>n.id===id),planning:[]};
 };
 try{
  await loadNpcFolder({search:params,projectId:'binari',signal:control.signal,request:read,post:async()=>({groups:[]}),
   note:()=>{},items,detail,workspace,listTools:el('tools'),deleteItem:()=>fail('no deletes are sent'),submitOneStop:()=>fail('no requests are sent'),basicPortraitRequests:params.get('basic')==='1'});
  const create=document.querySelector('.npc-one-stop-trigger');
  if(params.get('basic')==='1'){
   if(!create||create.getAttribute('aria-label')!=='NPC 기본 생성')fail('Basic NPC trigger missing');
   create.click();
   const modal=document.querySelector('.npc-one-stop-dialog');
   if(!modal?.open||!modal.textContent.includes('목표·등장 이유')||!modal.textContent.includes('퍼스널 컬러')||
      !modal.textContent.includes('전투 대표 포트레이트 추가')||modal.textContent.includes('모션 프리셋 선택')||
      modal.textContent.includes('근거 참조'))fail('Basic NPC popup incorrect');
   modal.querySelector('header button').click();
  }else if(create)fail('Basic unavailable must not fall back to legacy');
  const input=document.querySelector('#npc-search'), toolbar=el('tools');
  const left=toolbar.querySelector('.category-roster-delete');
  const right=toolbar.querySelector('.category-roster-actions');
  const edit=right.querySelector('[aria-label="목록 편집"]');
  const refresh=right.querySelector('[aria-label="목록 새로고침"]');
  if(!edit||!refresh||!left.firstElementChild.hidden||toolbar.parentElement.nextElementSibling!==input)
   fail('toolbar order or initial delete visibility');
  edit.click();
  const checkbox=items.querySelector('input[type="checkbox"]:not([hidden])');
  if(left.firstElementChild.hidden||!left.firstElementChild.disabled||!checkbox)fail('edit mode did not expose selection');
  checkbox.click();
  const [remove,actions]=[left.firstElementChild,right].map(x=>x.getBoundingClientRect());
  if(left.firstElementChild.disabled||remove.right>actions.left||actions.right>toolbar.getBoundingClientRect().right+.5)
   fail('selected delete is unavailable or overlaps actions at 175px');
  if(create&&getComputedStyle(create).fontFamily!==getComputedStyle(edit).fontFamily)fail('toolbar fonts differ');
  edit.click();
  input.value='서진';input.dispatchEvent(new Event('input'));
  const list=items.querySelector('li ul');list.scrollTop=300;
  const scroll=list.scrollTop;if(scroll<=0)fail('fixture must scroll');
  const reads=rosterReads;
  items.querySelector('a[href*="npc.test-18"]').click();
  await until(()=>detail.querySelector('h3')?.textContent==='서진 18');
  if(items.querySelector('li ul')!==list||list.scrollTop!==scroll||input.value!=='서진'||rosterReads!==reads)fail('selection reloaded roster or changed position');
  if(items.querySelector('[aria-current="page"]')?.textContent!=='서진 18인물')fail('active marker incorrect');
  npcs=npcs.filter(n=>n.id!=='npc.test-39').concat(row(60));
  refresh.click();
  await until(()=>items.querySelector('a[href*="npc.test-60"]'));
  if(items.querySelector('a[href*="npc.test-39"]')||items.querySelector('li ul').scrollTop!==scroll||input.value!=='서진')fail('refresh lost filter, scroll or deleted row');
  if(detail.querySelector('h3')?.textContent!=='서진 18')fail('refresh replaced the selected detail');
  el('result').textContent='PASS';
 }catch(e){el('result').textContent=e.message;}
 finally{control.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  const file=new URL('../build'+url.pathname,import.meta.url);
  createReadStream(file).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 for(const basic of [0,1]){
  const url='http://127.0.0.1:'+server.address().port+'/?projectId=binari&catalogArea=npcs&item=npc.test-1&basic='+basic;
  const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
   '--user-data-dir='+profile,'--virtual-time-budget=4000','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
  assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
 }
});
