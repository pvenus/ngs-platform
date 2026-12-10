import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

test('start-map and point portals save separate metadata while retaining drafts across tabs',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'ngs-startmap-ui-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><aside><div id="tools"></div><ul id="items"></ul></aside><main id="view"></main><p id="result">running</p>
 <script type="module">
 import {mountMapPortals,mapPortalEntry} from '/map-portal-ui.mjs';
 import {mountStartMap} from '/map-start-ui.mjs';
 import {mountMapWorkspace} from '/map-workspace-ui.mjs';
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
  let head=null;const mapId=oid('f');
  const published={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',revision:17,updatedAt:4,mapId,officialRequestId:oid('e'),graph:{
   title:'기존 맵',startRegionId:'entrance',startPoint:{x:10,y:20},connections:[],
   regions:[{id:'entrance',name:'문',description:'이전 저장 데이터',backgroundId:'background.'+'8'.repeat(64),imageSha256:'9'.repeat(64)}]
  }};
  await mountMapWorkspace({items:$('#items'),tools:$('#tools'),item:mapId,enabled:true,updateEnabled:true,navigate:q=>'/?'+new URLSearchParams(q),detail:$('#view'),projectId:'binari',signal:new AbortController().signal,
   request:async path=>path.startsWith('/api/map-start')?{startMap:head}:path.includes('placementBundleId')?{set,placement}:
    path.startsWith('/api/background-layers')?{sets:[base,set]}:path.startsWith('/api/background-workspace')?{backgrounds:[]}:
    path.includes('item=')?{map:published}:{maps:[{mapId,title:'기존 맵',revision:17,officialRequestId:published.officialRequestId}]},

   submit:async row=>{
    const {payload}=row;check(validFileUpdate(payload),'typed file update invalid');sent.push(row);
    head={schemaVersion:'ngs.map-start-placement',projectId:'binari',revision:payload.expected.revision+1,
     officialRequestId:await hashBrowserMap('binari',qid),content:payload.content,snapshots:Object.fromEntries(payload.content.layers.map(binding=>
       [detailId,{...captureMapLayerSnapshot({binding,set,placement}),title:set.title}]))};
    return Response.json({queueId:qid,status:'queued'},{status:202});
   }});
  await tick();
  check(!button('시작 맵 적용','#view'),'former start editor still visible');
  button('맵 추가','#view').click();await tick();
  pick('배경 레이어 선택',rootId);pick('상세 레이어 분리 선택',detailId);await tick();
  check(all('dialog .map-start-preview img').length===6,'saved layers not visible in preview');
  const view=$('dialog .map-start-preview');check(!view.onclick,'original layout editable');
  button('확인','dialog').click();
  check(button('저장','#view').disabled,'saved without a global point');
  const sharedPanel=\$('.map-start-tab-content');
  \$('#map-tab-links').click();check(!\$('.map-start-tab-content')&&!!\$('.map-portal-tab-content'),'wrong editor in movement links');
  \$('#map-tab-start').click();
  check(\$('.map-start-tab-content')===sharedPanel&&\$('#view').textContent.includes('폐가 상세'),'new start draft lost on tab switch');
  $('[aria-label="시작점 X"]').value='450';$('[aria-label="시작점 Y"]').value='820';
  button('이 맵을 시작점으로 지정','#view').click();button('저장','#view').click();await tick();await tick();
  check(sent.length===1&&sent[0].payload.expected.revision===0,'first save not sent');
  check(sent[0].payload.target.path==='placement'&&published.graph.startPoint.x===10&&published.graph.startPoint.y===20,'saved into legacy graph');
  check(sent[0].payload.content.start.y===820&&sent[0].payload.content.layers[0].bundleId===detailId,'not one combined metadata update');
  button('저장 반영 확인','#view').click();await tick();
  check($('#view [role=status]').textContent==='저장했어요.','publication not confirmed');
  const entry=document.createElement('section'),entryTools=document.createElement('div'),entryItems=document.createElement('ul');
  document.body.append(entryTools,entryItems,entry);
  await mountStartMap({detail:entry,roster:{items:entryItems,tools:entryTools},projectId:'binari',request:async()=>({startMap:head})});
  const entryRow=entryItems.querySelector('button');
  check(entryRow?.textContent==='폐가 상세 · 시작 맵','saved map absent from entry roster');
  check(entryRow.getAttribute('aria-pressed')==='false'&&!entry.querySelector('.map-start-preview'),'entry selected a map before interaction');
  entryRow.click();
  check(entry.querySelectorAll('.map-start-preview img').length===6,'entry roster did not open map detail');
  entryTools.remove();entryItems.remove();entry.remove();
  const mode=document.createElement('section');mode.id='mode-check';document.body.append(mode);
  let modePayload, state=null;
  await mountStartMap({detail:mode,projectId:'binari',request:async()=>({startMap:head,mapPresentation:state}),
   submit:async ({payload})=>{
    modePayload=payload;check(validFileUpdate(payload),'invalid mode payload');
    state={revision:payload.expected.revision+1,officialRequestId:await hashBrowserMap('binari',qid),content:payload.content};
    return Response.json({queueId:qid,status:'queued'},{status:202});
   }});
  const selector=mode.querySelector('[aria-label="Unity 배치 방식"]');selector.value='3d';selector.dispatchEvent(new Event('change'));
  check(!mode.querySelector('[aria-label="원근 강도"]')&&!button('독립 충돌체 추가','#mode-check'),'3D editor remained in map creation');
  state={revision:1,officialRequestId:oid('9'),content:{mode:'2d',maps:[{bundleId:detailId,strength:.6,depthUnits:21,obstacles:[]}]}};
  button('배치 방식 저장','#mode-check').click();await new Promise(r=>setTimeout(r,750));
  check(modePayload?.content.mode==='3d'&&modePayload.expected.revision===1&&modePayload.content.maps[0].depthUnits===21,
   'mode save lost edits from the other screen');
  check(mode.textContent.includes('Unity 배치 방식이 게시됐어요.'),'mode publication not confirmed');
  mode.remove();
  check(!$('#map-tab-colliders')&&!$('#map-tab-perspective')&&!$('#map-tab-decorations'),'removed tabs still exist');
  const otherId='background.layers.'+'e'.repeat(64),otherBinding={bundleId:otherId,placementRevision:2,placementOfficialRequestId:oid('c')};
  const otherSet={...set,id:otherId},otherPlacement={...placement,bundleId:otherId,source:{...placement.source,bundleId:otherId},
   content:{...placement.content,assets:placement.content.assets.map(r=>({...r,sourceBundleId:otherId}))}};
  const two={...head,content:{...head.content,layers:[...head.content.layers,otherBinding]},
   snapshots:{...head.snapshots,[otherId]:{...captureMapLayerSnapshot({binding:otherBinding,set:otherSet,placement:otherPlacement}),title:'폐가 뒤'}}};
  const portalPanel=document.createElement('section');portalPanel.id='portal-check';document.body.append(portalPanel);
  let portals=null,portalSent;
  await mountMapPortals({detail:portalPanel,projectId:'binari',signal:new AbortController().signal,
   request:async p=>p.includes('portals=1')?{mapPortals:portals}:{startMap:two},
   submit:async row=>{
    check(validFileUpdate(row.payload),'portal payload is invalid');portalSent=row;
    portals={schemaVersion:'ngs.map-point-portals',projectId:'binari',revision:1,officialRequestId:await hashBrowserMap('binari',qid),content:row.payload.content};
    return Response.json({queueId:qid,status:'queued'},{status:202});
   }});
  button('포털 추가','#portal-check').click();
  check(all('#portal-check .map-portal-boards .map-start-preview').length===2,'two saved maps missing');
  check(all('#portal-check .map-portal-range').length===1,'portal radius not drawn');
  const angle=[...all('#portal-check label')].find(x=>x.textContent==='진입 반경 (QHD px)').querySelector('input');
  angle.value='60';angle.onchange();
  button('연결 저장','#portal-check').click();await tick();await tick();
  check(portalSent.payload.target.path==='portals'&&portalSent.payload.content.portals[0].range===60,'separate radius metadata not saved');
  const edge=portalSent.payload.content.portals[0];
  check(mapPortalEntry({x:450,y:650},{x:650,y:650},[edge],detailId)===edge,'fast move bypassed radius');
  check(mapPortalEntry({x:550,y:650},{x:650,y:650},[edge],detailId)===null,'warp did not require entering from outside');
  button('저장 반영 확인','#portal-check').click();await tick();
  check($('#portal-check [role=status]').textContent==='포털 연결을 저장했어요.','portal receipt not confirmed');
  portalPanel.remove();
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
