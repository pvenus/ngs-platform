import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {npcRosterPage} from '../build/local-npc-workspace-ui.mjs';

test('NPC pagination applies search and grouping first, opens selected page and clamps shrinking lists',()=>{
 const rows=Array.from({length:53},(_,i)=>({id:'npc.'+i,name:'항목 '+i,role:i===50?'검색역할':'',chapters:i%2?['c']:[]}));
 const first=npcRosterPage(rows);
 assert.equal(first.rows.length,25);
 assert.equal(first.total,3);
 assert.deepEqual(first.rows.map(x=>x.id),rows.filter(x=>!x.chapters.length).slice(0,25).map(x=>x.id));
 const selected=npcRosterPage(rows,'',null,'npc.51');
 assert.equal(selected.number,3);
 assert.ok(selected.rows.some(x=>x.id==='npc.51'));
 assert.deepEqual(npcRosterPage(rows,'검색역할',3),{number:1,total:1,rows:[rows[50]]});
});

const browser=[process.env.CHROME_BIN].find(p=>{
 if(!p)return false;try{accessSync(p);return true;}catch{return false;}
});
test('NPC browser keeps search, nodes and scroll across selection and refresh', {skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-roster-test-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <style>aside{width:175px} #items {max-height:120px;overflow:auto} #items a{display:block;height:24px}</style>
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><div class="concept-category-heading"><h3>목록</h3><span id="tools" hidden></span></div><ul id="items"></ul></aside><section id="detail"></section></main>
 <p id="result">running</p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 const el=id=>document.getElementById(id), items=el('items'), detail=el('detail'), workspace=el('workspace');
 const row=i=>({id:'npc.test-'+i,name:i===0?'다른 인물':'서진 '+i,role:'인물',creationTaskId:'creation-'+i,actId:i===39?'act02':'act01',chapters:['chapter01'],scope:'binari/npcs/npc.test-'+i});
 let npcs=Array.from({length:42},(_,i)=>row(i));
 npcs[0]={...npcs[0],creationTaskId:null};
 const deleted=[];
 let rosterReads=0,detailReads=0;
 const params=new URLSearchParams(location.search);
 const control=new AbortController(), fail=message=>{throw Error(message);};
 const until=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}fail('condition timed out');};
 const read=async url=>{
  const id=new URL(url,location.origin).searchParams.get('npcId');
  const base={actId:'act01',chapters:[{id:'chapter01',label:'1'}],npcs:[...npcs]};
  if(!id){rosterReads++;return base;}
  detailReads++;
  return {...base,npc:npcs.find(n=>n.id===id),planning:[]};
 };
 try{
  await loadNpcFolder({search:params,projectId:'binari',signal:control.signal,request:read,post:async()=>fail('no sync calls are sent'),
   note:()=>{},items,detail,workspace,listTools:el('tools'),deleteItem:async row=>{deleted.push(row.id);},submitOneStop:()=>fail('no requests are sent'),basicPortraitRequests:params.get('basic')==='1'});
  if(workspace.querySelector('.npc-hierarchy-nav'))fail('Act filter should not render');
  if([...items.querySelectorAll('h4')].some(x=>x.textContent==='등장'))fail('appearance heading should not render');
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
  const pager=input.nextElementSibling,master=pager.querySelector('.catalog-roster-select-all input');
  if(!master||!master.parentElement.hidden)fail('master selection must start hidden');
  edit.click();
  if(master.parentElement.hidden||master.disabled)fail('master selection not available in edit mode');
  const protectedCheckbox=items.querySelector('input[type="checkbox"]:disabled:not([hidden])');
  if(!protectedCheckbox||protectedCheckbox.getAttribute('aria-label')!=='다른 인물 선택')fail('protected rows must show a disabled checkbox');
  input.value='다른';input.dispatchEvent(new Event('input'));
  if(master.parentElement.hidden||!master.disabled||master.checked)fail('master must be disabled when only protected rows are visible');
  input.value='없는 이름';input.dispatchEvent(new Event('input'));
  if(pager.hidden||!master.disabled)fail('editing empty page must keep master visibly disabled');
  input.value='';input.dispatchEvent(new Event('input'));
  items.querySelector('input[type="checkbox"]:disabled:not([hidden])').click();
  if(!left.firstElementChild.disabled||deleted.length)fail('protected row became a deletion target');
  const checkbox=items.querySelector('input[type="checkbox"]:not([hidden]):not(:disabled)');
  if(left.firstElementChild.hidden||!left.firstElementChild.disabled||!checkbox)fail('edit mode did not expose selection');
  checkbox.click();
  if(!master.indeterminate||master.checked)fail('partial page selection must be indeterminate');
  master.click();
  if(master.indeterminate||!master.checked||items.querySelectorAll('input[type="checkbox"]:checked').length!==24||deleted.length)
   fail('master selection must select only eligible current-page rows without deleting');
  pager.querySelector('[data-page="next"]').click();
  if(master.checked||master.indeterminate||items.querySelectorAll('input[type="checkbox"]:checked').length||deleted.length)
   fail('master selection leaked into another page');
  pager.querySelector('[data-page="previous"]').click();
  if(!master.checked||items.querySelectorAll('input[type="checkbox"]:checked').length!==24)fail('page selection was not retained');
  master.click();
  if(master.checked||master.indeterminate||items.querySelectorAll('input[type="checkbox"]:checked').length)fail('master did not clear the current page');
  items.querySelector('input[type="checkbox"]:not([hidden]):not(:disabled)').click();
  const [remove,actions]=[left.firstElementChild,right].map(x=>x.getBoundingClientRect());
  if(left.firstElementChild.disabled||remove.right>actions.left||actions.right>toolbar.getBoundingClientRect().right+.5)
   fail('selected delete is unavailable or overlaps actions at 175px');
  if(create&&getComputedStyle(create).fontFamily!==getComputedStyle(edit).fontFamily)fail('toolbar fonts differ');
  left.firstElementChild.click();
  await until(()=>deleted.length===1&&left.firstElementChild.hidden);
  if(deleted[0]!=='npc.test-1'||document.querySelector('dialog[open]'))fail('selected mock deletion was not submitted directly');
  input.value='서진';input.dispatchEvent(new Event('input'));
  const list=items.querySelector('li ul');items.scrollTop=300;
  const scroll=items.scrollTop;if(scroll<=0)fail('fixture must scroll');
  const reads=rosterReads;
  items.querySelector('a[href*="npc.test-18"]').click();
  await until(()=>detail.querySelector('h3')?.textContent==='서진 18');
  if(items.querySelector('li ul')!==list||items.scrollTop!==scroll||input.value!=='서진'||rosterReads!==reads)fail('selection reloaded roster or changed position');
  if(items.querySelector('[aria-current="page"]')?.textContent!=='서진 18인물')fail('active marker incorrect');
  if(toolbar.parentElement.querySelector('h3').hidden!==true||refresh.tagName!=='BUTTON'||
   pager.querySelector('output')?.textContent!=='1 / 2'||items.querySelectorAll('.npc-roster-entry').length!==25||
   pager.querySelector('[data-page="previous"]')?.disabled!==true)fail('pagination or hidden heading incorrect');
  const nextPage=pager.querySelector('[data-page="next"]');
  if(nextPage.getAttribute('aria-label')!=='다음 페이지'||!nextPage.querySelector('svg'))fail('shared pager icon is missing');
  nextPage.click();
  if(pager.querySelector('output').textContent!=='2 / 2'||items.querySelectorAll('.npc-roster-entry').length!==16||
   pager.querySelector('[data-page="next"]').disabled!==true)fail('second page incorrect');
  items.querySelector('a[href*="npc.test-39"]').click();
  await until(()=>detail.querySelector('h3')?.textContent==='서진 39');
  items.scrollTop=180;
  const pageTwoScroll=items.scrollTop,previousDetailReads=detailReads,selectedUrl=location.href;
  npcs=npcs.filter(n=>n.id!=='npc.test-40').concat(row(60)).map(n=>n.id==='npc.test-39'?{...n,name:'서진 39 수정'}:n);
  refresh.click();
  await until(()=>detail.querySelector('h3')?.textContent==='서진 39 수정');
  if(!items.querySelector('a[href*="npc.test-60"]')||items.querySelector('a[href*="npc.test-40"]')||
    items.scrollTop!==pageTwoScroll||input.value!=='서진'||
    pager.querySelector('output').textContent!=='2 / 2')fail('refresh lost filter, scroll, page or deleted row');
  if(detailReads!==previousDetailReads+1||location.href!==selectedUrl||!items.querySelector('a[href*="npc.test-39"][aria-current="page"]'))
   fail('refresh did not update only the same selected detail');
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
