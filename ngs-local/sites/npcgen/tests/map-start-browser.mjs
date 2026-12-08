import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

test('start-map dialog and global point save one metadata update, then delete only the membership',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'ngs-startmap-ui-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><main id="view"></main><p id="result">running</p>
 <script type="module">
 import {mountStartMap} from '/map-start-ui.mjs';
 import {backgroundPlacementIds} from '/background-layer-placement-contract.mjs';
 import {captureMapLayerSnapshot} from '/map-layer-source.mjs';
 import {hashBrowserMap} from '/map-contract.mjs';
 import {validFileUpdate} from '/file-update-envelope.mjs';
 const rootId='background.layers.'+'a'.repeat(64), detailId='background.layers.'+'b'.repeat(64), oid=c=>'request.official.'+c.repeat(64);
 const original='a'.repeat(64);
 const base={id:rootId,title:'폐가',revision:1,officialRequestId:oid('a'),assets:[{id:'original',role:'original',sha256:original}]};
 const a=backgroundPlacementIds.map((id,i)=>({id,sha256:String(i+1).repeat(64),width:2560,height:1440,bytes:100}));
 const set={id:detailId,title:'폐가 상세',depthGroup:'detail-prop-sheet',revision:1,officialRequestId:oid('b'),
  reference:{bundleId:rootId,officialRequestId:base.officialRequestId,sha256:original},assets:a.slice(0,2),placementAssets:a.slice(2)};
 const placement={schemaVersion:'ngs.background-layer-placement.v1',projectId:'binari',bundleId:detailId,revision:2,officialRequestId:oid('c'),updatedAt:2,
  source:{bundleId:detailId,revision:1,officialRequestId:set.officialRequestId,sha256:'d'.repeat(64)},
  content:{canvas:{width:2560,height:1440},assets:a.map((o,i)=>({id:o.id,sourceBundleId:detailId,sha256:o.sha256,x:i*30,y:0,scale:100,visible:true}))}};
 const qid='ngs.local.00000000-0000-4000-8000-000000000000',sent=[];
 const $=q=>document.querySelector(q), all=q=>[...document.querySelectorAll(q)];
 const button=(v,scope='')=>all(scope+' button').find(x=>x.textContent===v);
 const pick=(label,value)=>{const s=$('select[aria-label="'+label+'"]');s.value=value;s.dispatchEvent(new Event('change'));};
 const check=(v,m)=>{if(!v)throw Error(m);};
 const tick=()=>new Promise(r=>setTimeout(r,5));
 try{
  let head=null;
  await mountStartMap({detail:$('#view'),projectId:'binari',signal:new AbortController().signal,
   request:async path=>path.startsWith('/api/map-start')?{startMap:head}:path.includes('placementBundleId')?{set,placement}:{sets:[base,set]},
   submit:async row=>{
    const {payload}=row;check(validFileUpdate(payload),'typed file update invalid');sent.push(row);
    head={schemaVersion:'ngs.map-start-placement',projectId:'binari',revision:payload.expected.revision+1,
     officialRequestId:await hashBrowserMap('binari',qid),content:payload.content,snapshots:Object.fromEntries(payload.content.layers.map(binding=>
       [detailId,{...captureMapLayerSnapshot({binding,set,placement}),title:set.title}]))};
    return Response.json({queueId:qid,status:'queued'},{status:202});
   }});
  button('맵 추가','#view').click();await tick();
  pick('배경 레이어 선택',rootId);pick('상세 레이어 분리 선택',detailId);await tick();
  check(all('dialog .map-start-preview img').length===6,'saved layers not visible in preview');
  const view=$('dialog .map-start-preview');check(!view.onclick,'original layout editable');
  button('확인','dialog').click();
  check(button('저장','#view').disabled,'saved without a global point');
  $('[aria-label="시작점 X"]').value='450';$('[aria-label="시작점 Y"]').value='820';
  button('이 맵을 시작점으로 지정','#view').click();button('저장','#view').click();await tick();await tick();
  check(sent.length===1&&sent[0].payload.expected.revision===0,'first save not sent');
  check(sent[0].payload.content.start.y===820&&sent[0].payload.content.layers[0].bundleId===detailId,'not one combined metadata update');
  button('저장 반영 확인','#view').click();await tick();
  check($('#view [role=status]').textContent==='저장했어요.','publication not confirmed');
  button('삭제','#view').click();button('취소','dialog').click();await tick();
  check($('#view').textContent.includes('폐가 상세'),'cancel removed the row');
  button('삭제','#view').click();button('삭제','dialog').click();button('저장','#view').click();await tick();await tick();
  check(sent[1]?.payload.content.layers.length===0&&sent[1].payload.content.start===null,'last deletion left a broken start');
  $('#result').textContent='passed';
 }catch(e){$('#result').textContent=e.stack;}
 </script>`;
 const root=new URL('../build/',import.meta.url);
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html');return res.end(html);}
  if(!/^\/[a-z0-9-]+[.]mjs$/.test(path)){res.statusCode=404;return res.end();}
  try{res.setHeader('Content-Type','text/javascript');res.end(await readFile(new URL(path.slice(1),root)));}
  catch{res.statusCode=404;res.end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless=new','--disable-gpu','--no-first-run',
  '--disable-background-networking','--user-data-dir='+profile,'--dump-dom','--virtual-time-budget=8000',
  'http://127.0.0.1:'+server.address().port],{timeout:30000,maxBuffer:2*1024*1024});
 assert.match(stdout,/<p id="result">passed<\/p>/u,stdout.match(/<p id="result">[\s\S]{0,900}/u)?.[0]);
});
