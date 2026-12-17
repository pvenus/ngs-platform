import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

test('background tabs share the left roster and submit only their own formal workflow',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'ngs-bg-depth-ui-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <div id="view"></div><p id="result">running</p><script type="module">
 import {hashBrowserMap} from '/map-contract.mjs';
 import {validFileUpdate} from '/file-update-envelope.mjs';
 import {mountBackgroundLayerWorkspace} from '/background-layer-workspace-ui.mjs';
 import {backgroundLayerFolderDeletePayload,fileDeleteType} from '/prop-folder-delete-contract.mjs';
 const $=q=>document.querySelector(q), all=(q,node=document)=>[...node.querySelectorAll(q)];
 const labels=['배경 이미지','3단 레이어','상세 레이어 분리'], sent=[], deleted=[], depth=['far','middle','near'];
 const sha=n=>String(n).padStart(64,'a'), assets=['original',...depth].map((id,i)=>({id,role:id,sha256:sha(i)}));
 const rows=[1,2].map(n=>({id:'background.layers.'+sha(n),title:'폐가 '+n,revision:1,publishedAt:n,
  assets,layers:depth.map(id=>({id,role:id,direction:'방향'})),officialRequestId:'request.official.'+sha(n)}));
 const variant={...rows[1],id:'background.layers.'+sha(9),title:'영안 변형',publishedAt:0,
  officialRequestId:'request.official.'+sha(9),depthGroup:'regenerate-three',
  reference:{bundleId:rows[1].id,officialRequestId:rows[1].officialRequestId,sha256:assets[0].sha256}};
 rows.push(variant);
 const ok=(v,m)=>{if(!v)throw Error(m);};
 const sleep=()=>new Promise(r=>setTimeout(r,0));
 let ac,spatialFixture=null;
 const queueId='ngs.local.00000000-0000-4000-8000-000000000000';
 async function mount(panel,selectedId,hosted=false,failRead=false){
  ac?.abort();ac=new AbortController();
  $('#view').innerHTML='<aside><div id="tools"></div><ul id="items"></ul></aside><main id="detail"></main>';
  await mountBackgroundLayerWorkspace({items:$('#items'),detail:$('#detail'),tools:$('#tools'),projectId:'binari',panel,item:selectedId,
   signal:ac.signal,hostedGeneration:hosted,navigate:x=>'/?'+new URLSearchParams(x),
   deleteItem:async row=>deleted.push({type:fileDeleteType,payload:backgroundLayerFolderDeletePayload(row)}),
   request:async path=>{
    if(spatialFixture&&path.startsWith('/api/map-start'))return {startMap:spatialFixture.startMap,mapPresentation:spatialFixture.head};
    if(spatialFixture&&path.includes('placementBundleId='))return {set:spatialFixture.set,placement:{revision:2}};
    if(failRead)throw Error('catalog temporarily unavailable');return {sets:rows,createEnabled:!hosted,regenerateEnabled:!hosted,detailSplitEnabled:!hosted,replaceEnabled:!hosted,deleteEnabled:!hosted};},
   submit:async req=>{
    sent.push(req);
    if(req.payload.target?.path==='map-presentation'){
     ok(validFileUpdate(req.payload),'invalid 3D metadata payload');
     spatialFixture.head={revision:req.payload.expected.revision+1,officialRequestId:await hashBrowserMap('binari',queueId),content:req.payload.content};
    }
    return Response.json({queueId,status:'queued'},{status:202});
   }});
  if(failRead)return;
  ok(all('#detail [role=tablist] [role=tab]').map(n=>n.textContent).join()===labels.join(),'wrong tabs');
  const heading=$('#detail > header.npc-detail-heading'),tabs=$('#detail > nav.npc-detail-tabs'),content=$('#detail > [role=tabpanel]');
  ok(!heading&&$('#detail').firstElementChild===tabs&&tabs.nextElementSibling===content,'duplicate heading above tabs');
  const active=tabs.querySelector('[aria-selected="true"]');
  ok(content.id===active.getAttribute('aria-controls')&&content.getAttribute('aria-labelledby')===active.id,'tabs are not linked to content');
  ok($('#items a')?.textContent.includes('폐가 2')&&!all('#items a').some(x=>x.textContent.includes('영안 변형')),'common roster changed between tabs');
  ok($('#background-layer-search')&&$('[aria-label="목록 새로고침"]'),'roster controls missing');
 }
 try{
  await mount('image');
  ok(all('#detail fieldset input').length===3,'expected three toggles');
  ok($('#detail canvas')&&$('#detail figure img')&&!!($('#detail canvas').compareDocumentPosition($('#detail figure'))&Node.DOCUMENT_POSITION_FOLLOWING),'original should follow the composite');
  ok(!all('#detail button').some(x=>x.textContent==='3단 레이어 변형'||x.getAttribute('aria-label')==='3단 레이어 변형'),
   'duplicate direct variation action remains on the image tab');
  await mount('image',undefined,true,true);
  const add=$('#tools button[aria-label="새 장면 배경 생성"]');
  ok(add&&!add.disabled,'catalog failure blocked unreferenced Space creation');
  add.click();
  const createForm=$('dialog[open] form'),inputs=all('label:not([hidden]) textarea',createForm);
  ok(inputs.length===4&&createForm.querySelectorAll('select').length===1,'legacy depth selector/fields still in main creation');
  ok(!createForm.querySelector('select').required,'scene reference is incorrectly mandatory');
  createForm.querySelector('input').value='참조 없는 새 장면';
  inputs[0].value='새 숲길';
  createForm.dispatchEvent(new Event('input',{bubbles:true}));
  createForm.querySelector('button[type=submit]').click();await sleep();await sleep();
  const create=sent.at(-1)?.payload;
  ok(create&&create.layers.map(x=>x.id).join()===['far','whole-ground','whole-props'].join()&&!Object.hasOwn(create,'sceneReference'),'wrong unpinned background create payload');
  await mount('image');
  const localSearch=$('#background-layer-search'),selected=all('#items a')[1];
  selected.click();
  ok($('#background-layer-search')===localSearch&&selected.getAttribute('aria-current')==='page','click should update selection without rebuilding roster');
  ok($('#detail figure img')&&$('#background-layer-tab-base').href.includes(encodeURIComponent(rows[0].id)),'existing detail should update in place');
  await mount('image',rows[0].id);
  ok($('#detail figure img')&&$('#items a[aria-current=page]').textContent==='폐가 1','explicit URL selection was discarded before the list loaded');
  for(const [panel,caption,group] of [['base','3단 레이어 변형','regenerate-three'],['detail','상세 레이어 분리 생성','detail-middle-three']]){
   await mount(panel);
   const split=$('#detail .cinematic-animation-split'),left=split?.querySelector('.cinematic-animation-list'),right=split?.querySelector('.cinematic-animation-preview');
   ok(!right?.querySelector(':scope > h4'),'duplicate selected layer title in '+panel);
   ok(left&&right&&split.children[0]===left&&split.children[1]===right,'not the animation tab split');
   ok(left.getBoundingClientRect().right<right.getBoundingClientRect().left,'inner list not left of preview');
   if(panel==='base'){
    ok(all('li a',left).length===2&&right.querySelector('canvas'),'base sources missing');
    ok(right.textContent.includes('최초 3단 분리본')&&right.textContent.includes('삭제할 수 없습니다'),'baseline lock is not shown');
   }else{
    ok(all('li a',left).length===0&&!right.querySelector('canvas'),'source rendered as a detail result');
    ok(right.textContent.includes('표시할 레이어가 없습니다.'),'empty detail result not shown');
   }
   const button=left.querySelector('button[aria-label="'+caption+'"]');ok(button,'wrong workflow action');
   button.click();const fields=all('dialog[open] label:not([hidden]) textarea');
   ok(fields.length===(panel==='base'?3:6),'depth input count');
   const ref=$('dialog[open] select'),send=$('dialog[open] button[type=submit]');
   ok(ref.required&&ref.value===rows[1].id&&ref.options.length===3,'required 3-step reference not available');
   ref.value='';ref.dispatchEvent(new Event('change',{bubbles:true}));ok(send.disabled,'missing source accepted');
   ref.value=variant.id;ref.dispatchEvent(new Event('change',{bubbles:true}));ok(!send.disabled,'alternative 3-step reference rejected');
   const name=$('dialog[open] input');name.value='깊이 테스트 새 버전';name.dispatchEvent(new Event('input',{bubbles:true}));
   fields[1].value='중경만 변경';fields[1].dispatchEvent(new Event('input',{bubbles:true}));
   $('dialog[open] button[type=submit]').click();await sleep();await sleep();
   const request=sent.at(-1);ok(request?.payload.depthGroup===group,'wrong formal request');
   ok(request.payload.reference.bundleId===variant.id&&request.payload.reference.officialRequestId===variant.officialRequestId,'did not pin the selected alternate set');
   ok(request.payload.title==='깊이 테스트 새 버전','new record does not retain its name');
   ok(request.payload.layers.filter(l=>l.direction.includes('중경만 변경')).length===1,'depth note leaked');
  }
  const detailed={...rows[1],id:'background.layers.'+sha(7),title:'별도 상세 분리',publishedAt:-1,
   officialRequestId:'request.official.'+sha(7),depthGroup:'detail-three',assets:assets.slice(0,1),
   reference:{bundleId:rows[1].id,officialRequestId:rows[1].officialRequestId,sha256:assets[0].sha256}};
  rows.push(detailed);
  await mount('image',undefined,true);
  const mainRoster=$('#view aside');
  mainRoster.querySelector('[aria-label="목록 편집"]').click();
  const originals=all('li input.catalog-roster-checkbox',mainRoster);
  ok(originals.length===2&&originals.every(x=>!x.disabled),'full background selection disabled');
  originals.find(x=>x.getAttribute('aria-label')===rows[1].title+' 선택').click();
  mainRoster.querySelector('button.prop-animation-delete').click();
  const wholeDialog=$('dialog[open]');
  ok(wholeDialog.textContent.includes('변형·상세 레이어가 함께 삭제'),'missing full delete warning');
  all('button',wholeDialog).find(x=>x.textContent==='삭제 요청').click();await sleep();await sleep();
  const wholeDelete=deleted.at(-1)?.payload;
  ok(wholeDelete?.target?.path===rows[1].id&&wholeDelete.expected.family.map(x=>x.id).join()===[detailed.id,variant.id].join(),
   'whole delete did not pin exactly its descendants');
  for(const [panel,target,selector] of [
   ['base',variant,'#detail .cinematic-animation-list'],
   ['detail',detailed,'#detail .cinematic-animation-list'],
  ]){
   await mount(panel,undefined,true);
   const container=$(selector),modify=container.querySelector('[aria-label="목록 편집"]');
   ok(modify&&!modify.disabled,'shared Modify missing in '+panel);
   modify.click();
   const boxes=all('li input.catalog-roster-checkbox',container);
   const baseline=boxes.find(x=>x.getAttribute('aria-label').includes(rows[1].title));
   const selected=boxes.find(x=>x.getAttribute('aria-label')===target.title+' 선택');
   ok((panel==='detail'?!baseline:baseline&&baseline.disabled)&&selected&&!selected.disabled,'invalid eligible folders in '+panel);
   selected.click();container.querySelector('button.prop-animation-delete').click();
   const dialog=$('dialog[open]');
   ok(all('li',dialog).map(x=>x.textContent).join()===target.title,'confirmation scopes the wrong folder in '+panel);
   all('button',dialog).find(x=>x.textContent==='삭제 요청').click();await sleep();await sleep();
   const order=deleted.at(-1);
   ok(order?.type==='file.delete'&&order.payload.target.kind==='directory'&&
      order.payload.target.path===target.id&&order.payload.expected.officialRequestId===target.officialRequestId&&
      !Object.hasOwn(order.payload.expected,'family'),
      'formal pinned folder target missing in '+panel);
  }
  detailed.reference={bundleId:variant.id,officialRequestId:variant.officialRequestId,sha256:assets[0].sha256};
  await mount('base');
  const list=$('#detail .cinematic-animation-list');
  list.querySelector('[aria-label="목록 편집"]').click();
  ok(all('li input.catalog-roster-checkbox',list).some(x=>x.getAttribute('aria-label')===variant.title+' 선택'&&!x.disabled),'completed reference still prevents deletion');
  // A whole-ground set is still a 3-step source, and its variant is selectable only within that family's list.
  const slots=[['far','far'],['whole-ground','middle'],['whole-props','near']];
  const whole={...rows[1],id:'background.layers.'+sha(4),title:'통바닥 기준',publishedAt:-10,
   officialRequestId:'request.official.'+sha(4),assets:[assets[0],...slots.map(([id,role],i)=>({id,role,sha256:sha(i+1)}))],
   layers:slots.map(([id,role])=>({id,role,direction:'방향'}))};
  const wholeVariant={...whole,id:'background.layers.'+sha(5),title:'통바닥 영안',publishedAt:-11,
   officialRequestId:'request.official.'+sha(5),depthGroup:'regenerate-three',
   reference:{bundleId:whole.id,officialRequestId:whole.officialRequestId,sha256:assets[0].sha256}};
  rows.push(whole,wholeVariant);
  for(const [panel,caption,group] of [['base','3단 레이어 변형','regenerate-three'],['detail','상세 레이어 분리 생성','detail-prop-sheet']]){
   await mount(panel,panel==='base'?whole.id:wholeVariant.id);
   const button=$('#detail .cinematic-animation-list button[aria-label="'+caption+'"]');ok(button,'whole-ground action missing');
   button.click();
   const ref=$('dialog[open] select'),send=$('dialog[open] button[type=submit]');
   ok(ref.value===(panel==='base'?whole.id:wholeVariant.id),'wrong default source');
   ok(ref.options.length===3&&[...ref.options].some(o=>o.value===wholeVariant.id),'selector does not match 3-step family');
   if(panel==='base'){
    ok($('dialog[open]').textContent.includes('통바닥 요청 사항')&&$('dialog[open]').textContent.includes('전체 프랍 요청 사항'),'plate-specific labels missing');
    ok(!$('dialog[open]').textContent.includes('중경 요청 사항'),'old depth labels leaked into current plate form');
   }
   ref.value=wholeVariant.id;ref.dispatchEvent(new Event('change',{bubbles:true}));send.click();await sleep();await sleep();
   const result=sent.at(-1)?.payload;
   ok(result?.depthGroup===group&&result.reference.bundleId===wholeVariant.id,'did not submit chosen whole-ground variation');
   ok(result.layers.map(x=>x.id).join()===(panel==='base'?'far,whole-ground,whole-props':'sky,distant-scenery,prop-sheet'),'wrong whole-ground input layout');
  }
  const displayIds=['sky','distant-scenery','prop-sheet'],placementIds=['whole-ground','scene-props','left-foreground-props','right-foreground-props'];
  const detailSet={...detailed,id:'background.layers.'+sha(8),title:'교체 상세',scene:'상세 분리 출력',depthGroup:'detail-prop-sheet',
   officialRequestId:'request.official.'+sha(8),revision:3,
   reference:{bundleId:whole.id,officialRequestId:whole.officialRequestId,sha256:assets[0].sha256},
   layers:displayIds.map((id,i)=>({id,role:depth[i],direction:'방향'})),
   assets:[assets[0],...displayIds.map((id,i)=>({id,role:depth[i],sha256:sha(i+31)}))],
   placementAssets:placementIds.map((id,i)=>({id,sha256:sha(i+41),width:1920,height:1080}))};
  rows.push(detailSet); await mount('detail',detailSet.id);
  ok(!$('#detail .cinematic-animation-preview > h4'),'populated detail preview repeated its selected title');
  const groupEls=all('.background-detail-layer-group');
  ok(groupEls.map(g=>g.querySelector('h5').textContent).join()==='원경,프랍,땅','detail grouping');
  ok(groupEls.map(g=>all('img',g).length).join()==='2,3,1','individual previews missing');
  ok(!$('#detail a[download]')&&!$('#detail').textContent.includes('보관된 프랍 시트 원본'),'download UI or atlas remained');
  ok(all('.background-detail-layer-heading button').map(x=>x.textContent).join()==='원경 교체,프랍 교체','wrong replace affordances');
  groupEls[0].querySelector('button').click(); $('dialog[open] button[type=submit]').click();await sleep();await sleep();
  const replacing=sent.at(-1);
  ok(replacing.requestType==='background.layer.update'&&replacing.payload.replaceSection==='far'&&
   replacing.payload.targetId===detailSet.id&&replacing.payload.expectedRevision===3,'replace did not pin its exact set and section');
  $('dialog[open]')?.close();
  const other={bundleId:'background.layers.'+sha(55),strength:.4,depthUnits:22,obstacles:[]};
  const startMap={content:{layers:[{bundleId:detailSet.id},{bundleId:other.bundleId}]}};
  spatialFixture={set:detailSet,startMap,head:{revision:4,officialRequestId:'request.official.'+sha(44),
   content:{mode:'2d',maps:[other]}}};
  await mount('detail',detailSet.id);
  all('#detail button').find(b=>b.textContent==='3D 배치 메타').click();await sleep();await sleep();
  const spatial=$('dialog[open]'),findButton=name=>all('button',spatial).find(b=>b.textContent===name);
  ok(spatial?.textContent.includes('3D 배치 메타 · '+detailSet.title),'spatial settings not under the selected detail layer');
  ok(!spatial.querySelector('[aria-label="Unity 배치 방식"]'),'mode selector shown in the background editor');
  findButton('독립 충돌체 추가').click();
  const shape=spatial.querySelector('[aria-label="충돌 도형 1"]');shape.value='ellipse';shape.onchange();
  const strength=spatial.querySelector('[aria-label="원근 강도"]');strength.value='.65';strength.onchange();
  // A mode switch while the detail editor is open must be preserved.
  spatialFixture.head={revision:5,officialRequestId:'request.official.'+sha(45),content:{mode:'3d',maps:[other]}};
  findButton('3D 메타 저장').click();await new Promise(r=>setTimeout(r,750));
  const spatialWrite=sent.at(-1)?.payload;
  ok(spatialWrite.expected.revision===5&&spatialWrite.content.mode==='3d','overwrote concurrently changed route mode');
  ok(spatialWrite.content.maps[0].depthUnits===22&&spatialWrite.content.maps[1].bundleId===detailSet.id,'wrong scope or lost another layer');
  ok(spatialWrite.content.maps[1].strength===.65&&spatialWrite.content.maps[1].obstacles[0].shape==='ellipse','settings not saved');
  ok(spatial.querySelector('[role=status]').textContent==='3D 메타가 게시됐어요.','publication not confirmed');
  spatial.close();
  $('#result').textContent='PASS';
 }catch(e){$('#result').textContent=e.message;}
 </script>`;
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);return;}
  if(!/^\/[a-z0-9.-]+\.(mjs|css)$/.test(path)){res.writeHead(404).end();return;}
  try{
   const bytes=await readFile(new URL('../build'+path,import.meta.url));
   res.writeHead(200,{'content-type':path.endsWith('.css')?'text/css':'text/javascript'}).end(bytes);
  }catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking',
  '--no-first-run','--user-data-dir='+profile,'--window-size=1100,800','--virtual-time-budget=4000','--dump-dom',
  'http://127.0.0.1:'+server.address().port+'/'],{timeout:30000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
