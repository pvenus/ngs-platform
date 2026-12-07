import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

test('common assembly-prop roster supports draft previews, refresh, pagination, reference selection, edit and safe delete',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'prop-assembly-browser-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <aside><div id="tools"></div><ul id="items"></ul></aside><main id="detail"></main><p id="result">running</p>
 <script type="module">
 import {mountPropAssemblyWorkspace} from '/prop-assembly-workspace-ui.mjs';
 const el=id=>document.getElementById(id),one=(sel,node=document)=>node.querySelector(sel),all=(sel,node=document)=>[...node.querySelectorAll(sel)];
 const check=(v,m)=>{if(!v)throw Error(m);};
 const wait=async fn=>{for(let n=0;n<100;n++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('condition not reached');};
 const bg='background.layers.'+'d'.repeat(64),a='a'.repeat(64),b='b'.repeat(64),pin={itemId:bg,revision:1,artifactKind:'near-01',sha256:b},
  assets=[{id:'original',role:'original',sha256:a,width:4096,height:1024},{id:'sprite-sheet',role:'sprite-sheet',sha256:b,width:4096,height:1024}],
  idAt=n=>'prop.assembly.'+String(n).padStart(64,'0'),base=n=>({id:idAt(n),name:'지붕 '+n,propKind:'roof',requirements:'고정 측면',
   status:'published',assets,reference:pin,revision:1,officialRequestId:'request.official.'+a,publishedAt:n}),
  draft={...base(30),name:'시트 대기 중 담벼락',status:'saving',propKind:'wall',assets:[assets[0]]};
 let versions=[draft,...Array.from({length:28},(_,i)=>base(i+1))],next={},
  submits=[],deleted=[],ac=new AbortController();
 const request=async url=>url.includes('/background-layers')?{sets:[{id:bg,title:'폐가 근경',revision:1,assets:[
  {id:'original',role:'original',sha256:a},{id:'near-01',role:'near',sha256:b}]}]}:
  {items:versions,createEnabled:true,updateEnabled:true,deleteEnabled:true,...next};
 const submit=async req=>{submits.push(req);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});};
 const change=(input,value)=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));};
 try{
  await mountPropAssemblyWorkspace({items:el('items'),detail:el('detail'),tools:el('tools'),projectId:'binari',
   signal:ac.signal,navigate:o=>'/?'+new URLSearchParams(o),request,submit,deleteItem:async row=>{deleted.push(row);}});
  check(one('#items li a strong').textContent===draft.name,'not newest first');
  check(all('#detail img').length===1,'draft original missing');
  check(one('#detail img').width<=window.innerWidth,'detail overflows');
  check(!all('#detail button').some(b=>b.textContent==='수정 요청'),'draft offered edit');
  const pencil=one('[aria-label="목록 편집"]');pencil.click();
  const draftBox=one('#items input[type=checkbox]');
  check(!draftBox.disabled,'a retained original cannot be selected for stopped-job cleanup');
  draftBox.click();
  all('#tools button').find(b=>b.textContent==='선택 삭제 (1)').click();
  check(one('dialog[open]').textContent.includes('작업을 먼저 취소'),'draft cleanup warning is missing');
  all('dialog[open] button').find(b=>b.textContent==='취소').click();pencil.click();
  one('[aria-label="다음 페이지"]').click();
  check(all('#items li').length===4,'common pagination missing');
  const search=one('#prop-assembly-search');change(search,'지붕 28');
  check(all('#items li').length===1&&one('#items li strong').textContent==='지붕 28','search did not filter');
  change(search,'');versions=[base(30),...versions.slice(1)];one('[aria-label="목록 새로고침"]').click();
  await wait(()=>all('#detail img').length===2);
  check(all('#detail button').some(b=>b.textContent==='수정 요청'),'published edit absent');
  all('#detail button').find(b=>b.textContent==='수정 요청').click();
  await wait(()=>one('dialog[open]'));
  check(one('dialog[open] input').value==='지붕 30','revision lost current name');
  check(one('dialog[open] select').disabled,'revision could change prop kind');
  check(one('dialog[open] select:not(:disabled)').selectedOptions[0].textContent.includes('근경 01'),'revision lost exact style pin');
  one('dialog[open] button[type="submit"]').click();await wait(()=>submits.length===1&&!one('dialog[open]'));
  check(submits[0].requestType==='prop.assembly.revise'&&submits[0].payload.targetId===idAt(30)&&submits[0].payload.expectedRevision===1,'revision not pinned');
  one('[aria-label="조립 프랍 생성 요청"]').click();
  const input=one('dialog[open] input'),selects=all('dialog[open] select'),requirements=one('dialog[open] textarea'),send=one('dialog[open] button[type="submit"]');
  check(send.disabled,'empty generation submitted');
  change(input,'새 지붕');change(selects[0],'roof');change(requirements,'지붕 원본 설정');
  check(send.disabled,'missing published style pin allowed');
  change(selects[1],'1');check(!send.disabled,'complete request unavailable');
  send.click();await wait(()=>submits.length===2&&!one('dialog[open]'));
  check(submits[1].requestType==='prop.assembly.generate'&&submits[1].payload.reference.artifactKind==='near-01'&&submits[1].payload.name==='새 지붕','wrong formal intake');
  one('[aria-label="목록 편집"]').click();
  one('#items input[type=checkbox]').click();
  const remove=all('#tools button').find(b=>b.textContent==='선택 삭제 (1)');
  check(remove&&!remove.disabled,'same prior missing Delete problem');
  remove.click();check(one('dialog[open]'),'confirmation missing');
  check(deleted.length===0,'deleted before explicit confirmation');
  all('dialog[open] button').find(b=>b.textContent==='취소').click();
  check(deleted.length===0,'cancel deleted an item');
  ac.abort();el('result').textContent='PASS';
 }catch(e){ac.abort();el('result').textContent=e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9.-]+\.(mjs|css)$/.test(path)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',path.endsWith('.css')?'text/css':'text/javascript');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking',
  '--no-first-run','--user-data-dir='+profile,'--window-size=1100,800','--virtual-time-budget=5000','--dump-dom',
  'http://127.0.0.1:'+server.address().port+'/'],{timeout:30000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
