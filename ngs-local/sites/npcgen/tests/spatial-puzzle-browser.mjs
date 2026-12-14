import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

test('NGS published 3D map tab connects exact prop resources and reopens saved placements', {skip:!process.env.CHROME_BIN}, async t=>{
 const script=String.raw`
import {renderPublishedMapLayout} from '/map-layout-ui.mjs';
import {hashBrowserMap} from '/map-contract.mjs';
import {spatialPuzzleSchema} from '/spatial-puzzle-contract.mjs';
import {validFileUpdate} from '/file-update-envelope.mjs';
import {catalog,map,recipe,pin,bid,oid} from '/spatial-puzzle-fixture.mjs';
import {backgroundPlacementIds} from '/background-layer-placement-contract.mjs';
import {backgroundSpatialPlacement} from '/background-spatial-placement.mjs';
import {mapLayerProjection} from '/map-layer-source.mjs';
const root=document.querySelector('main');
const qs=q=>document.querySelector(q);
const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text);
const change=(node,value)=>{node.value=value;node.dispatchEvent(new Event('change'));};
const wait=async (yes,msg)=>{for(let n=0;n<150;n++){if(yes())return;await new Promise(r=>setTimeout(r,25));}throw Error(msg);};
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const queueId='ngs.local.00000000-0000-4000-8000-000000000000';
const png={mediaType:'image/png',width:64,height:64,url:'/api/prop-workspace?fixture=1'};
let current=null,submissions=0;
const testZone=(binding,title,obstacles)=>{
 const assetRows=backgroundPlacementIds.map((id,i)=>({id,sha256:String(i+1).repeat(64),width:2560,height:1440,bytes:100}));
 const set={id:binding.bundleId,title,revision:1,officialRequestId:oid('b'),depthGroup:'detail-prop-sheet',
  assets:assetRows.slice(0,2),placementAssets:assetRows.slice(2)};
 const placement={schemaVersion:'ngs.background-layer-placement.v1',projectId:'binari',bundleId:set.id,revision:binding.placementRevision,
  officialRequestId:binding.placementOfficialRequestId,updatedAt:2,source:{bundleId:set.id,revision:1,officialRequestId:set.officialRequestId,sha256:'c'.repeat(64)},
  content:{canvas:{width:2560,height:1440},assets:assetRows.map(a=>({id:a.id,sourceBundleId:set.id,sha256:a.sha256,x:0,y:0,scale:100,visible:true}))}};
 return {set,placement,placementMeta:{spatial:backgroundSpatialPlacement(mapLayerProjection(set,placement,binding).plan,{obstacles})}};
};
const l1=map.graph.layers[0],l2={bundleId:bid('c'),placementRevision:2,placementOfficialRequestId:oid('f')};
const zones={
 [l1.bundleId]:testZone(l1,'동굴 상세 레이어',[{shape:'ellipse',x:500,y:940,width:400,height:250,angle:20},
   {shape:'box',x:940,y:970,width:300,height:200,angle:0}]),
 [l2.bundleId]:testZone(l2,'마당 상세 레이어',[{shape:'box',x:940,y:970,width:300,height:200,angle:-15}]),
};
const request=async path=>{
 if(path.includes('placementBundleId='))return zones[new URL(path,location.origin).searchParams.get('placementBundleId')];
 if(path.includes('spatialPuzzleMap='))return {spatialPuzzles:current};
 if(path.includes('puzzles=1'))return {puzzleRecipes:catalog};
 if(path.includes('portals=1'))return {mapPortals:null};
 if(path.includes('/api/map-start?'))return {startMap:null,mapPresentation:null};
 if(path.includes('propId='))return {prop:{propId:pin.propId,source:{revision:pin.revision,sha256:pin.sha256},media:{detail:png},scaleVariants:[{scalePercent:20,spirit:{...png,url:'/api/prop-workspace?fixture=scaled'}}]}};
 return {sets:[]};
};
const submit=async cmd=>{
 const f=cmd.payload;
 assert(validFileUpdate(f),'invalid payload');
 assert(f.target.path==='spatial-puzzles.'+map.mapId.slice(-64)&&!f.content.start&&!f.content.portals,'wrong meta target');
 assert(f.content.pieces[0].position.x===.5&&f.content.pieces[0].position.y===1.5&&f.content.pieces[0].position.z===0,'incorrect snap');
 assert(f.content.pieces[0].inspectPortrait===true&&f.content.pieces[0].imageScalePercent===20,'inspection selection not published');
 assert(f.content.pieces[0].resources.on.sha256===pin.sha256&&f.content.pieces[0].recipeId===recipe.id,'resource pin not retained');
 current={schemaVersion:spatialPuzzleSchema,projectId:'binari',revision:1,officialRequestId:await hashBrowserMap('binari',queueId),content:f.content};
 submissions++;
 return Response.json({queueId,status:'queued'},{status:202});
};
try{
 const ctrl=new AbortController();
 renderPublishedMapLayout(root,{...map,graph:{...map.graph,mode:'2d'}},{request,submit,signal:ctrl.signal});
 assert(!button('3D 퍼즐 배치')&&button('시작 맵')&&button('이동 연결'),'2D route tabs or 3D gating wrong');
 renderPublishedMapLayout(root,null,{projectId:'binari',initialTab:'start',request,submit,signal:ctrl.signal});
 assert(qs('[role=tab][aria-selected=true]').textContent==='시작 맵'&&!root.querySelector('a[href*="item=start"]'),'legacy bookmark did not open inline Start Map');
 assert(!root.querySelector('.concept-category-heading')&&!root.textContent.includes('왼쪽에서 게시된 맵을 선택하세요'),'old unselected placeholder remains');

 const editor=renderPublishedMapLayout(root,map,{request,submit,signal:ctrl.signal});
 assert([...root.querySelectorAll('[role=tab]')].map(n=>n.textContent).join('|')==='시작 맵|이동 연결|3D 퍼즐 배치','published map editor tabs missing');
 assert(!root.textContent.includes('상세 레이어 열기')&&!root.textContent.includes('배치가 저장됐어요'),'published info links leaked back in');
 assert(root.querySelector('h3').textContent===map.graph.title&&!root.querySelector('a[href*="item=start"]'),'selected map title or start tab link wrong');
 await wait(()=>qs('#published-map-panel-start button'),'inline Start Map did not mount');
 qs('#published-map-tab-start').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
 await wait(()=>qs('#published-map-panel-links button'),'portal editor did not mount inline');
 assert(qs('#published-map-panel-start').hidden&&!qs('#published-map-panel-links').hidden&&qs('#published-map-tab-links').getAttribute('aria-selected')==='true','tab controls or keyboard incorrect');
 button('3D 퍼즐 배치').click();
 await wait(()=>qs('select[aria-label="제작 퍼즐 선택"] option[value="recipe-candle"]'),'missing recipe');
 await wait(()=>root.querySelectorAll('[data-map-obstacle]').length===2,'two 3D footprints missing');
 assert(root.querySelectorAll('[data-existing-prop]').length===3&&!qs('select[aria-label="배치 구역"]'),'no exact props, or selectable single zone');
 assert(root.textContent.includes('이 맵의 구역 · 동굴 상세 레이어'),'single zone name missing');
 const collision=[...root.querySelectorAll('label')].find(l=>l.textContent.includes('충돌 표시')).querySelector('input');
 collision.click();assert(root.querySelectorAll('[data-map-obstacle]').length===0,'collision toggle did not clear');
 collision.click();assert(root.querySelectorAll('[data-map-obstacle]').length===2,'collision toggle did not restore');
 change(qs('select[aria-label="제작 퍼즐 선택"]'),recipe.id);
 button('퍼즐 배치 추가').click();
 qs('button[aria-label="X +0.5"]').click();
 change(qs('input[aria-label="Y"]'),'1.6');
 assert(qs('input[aria-label="Y"]').value==='1.5'&&!editor.canRefresh(),'position/draft not retained');
 await wait(()=>qs('img[alt="저장할 ON 리소스"]')&&qs('svg image'),'missing linked sprite preview');
 const scale=qs('select[aria-label="3D 배치 이미지 배율"]');
 assert(scale&&qs('input[aria-label="3D 프랍 원본 조사"]').disabled,'inspection enabled without explicit scale');
 change(scale,'20');qs('input[aria-label="3D 프랍 원본 조사"]').click();
 assert([...document.querySelectorAll('svg image')].some(img=>img.getAttribute('href')?.endsWith('fixture=scaled')),'3D preview did not use chosen scale');
 button('시작 맵').click();button('3D 퍼즐 배치').click();
 assert(qs('input[aria-label="X"]').value==='0.5','tab lost draft');
 button('3D 퍼즐 배치 저장').click();
 await wait(()=>root.textContent.includes('r1 게시를 확인했어요'),'settled revision not shown');
 assert(submissions===1&&editor.canRefresh(),'save did not settle');
 ctrl.abort();
 renderPublishedMapLayout(root,map,{request,signal:new AbortController().signal});
 button('3D 퍼즐 배치').click();
 await wait(()=>qs('select[aria-label="배치된 퍼즐 선택"] option:nth-child(2)'),'published head did not reopen');
 const list=qs('select[aria-label="배치된 퍼즐 선택"]');change(list,list.options[1].value);
 await wait(()=>qs('select[aria-label="3D 배치 이미지 배율"]')?.value==='20','saved scale did not reopen');
 assert(qs('input[aria-label="3D 프랍 원본 조사"]').checked&&qs('input[aria-label="3D 프랍 원본 조사"]').disabled,'saved inspection not presented in read-only mode');
 assert(qs('input[aria-label="X"]').value==='0.5'&&qs('input[aria-label="Y"]').value==='1.5'&&button('3D 퍼즐 배치 저장').disabled,'read-only published values');
 renderPublishedMapLayout(root,{...map,graph:{...map.graph,layers:[l1,l2]}},{request,signal:new AbortController().signal,initialTab:'puzzles'});
 await wait(()=>root.querySelectorAll('[data-map-obstacle]').length===2,'multi-zone first overlay missing');
 const choose=qs('select[aria-label="배치 구역"]');assert(choose?.options.length===2,'multi-zone must be selectable');
 change(choose,l2.bundleId);
 await wait(()=>root.querySelectorAll('[data-map-obstacle]').length===1,'multi-zone did not refresh obstacle metadata');
 assert(choose.selectedOptions[0].textContent==='마당 상세 레이어','wrong selected zone');
 qs('#result').textContent='SPATIAL_PUZZLE_PASS';
}catch(e){qs('#result').textContent='SPATIAL_PUZZLE_FAIL '+e.message;}
`;
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><main></main><output id="result"></output><script type="module" src="/run.mjs"></script>');return;}
  if(path==='/run.mjs'){res.setHeader('content-type','text/javascript');res.end(script);return;}
  if(path==='/spatial-puzzle-fixture.mjs'){res.setHeader('content-type','text/javascript');res.end((await readFile(new URL('./spatial-puzzle-fixture.mjs',import.meta.url),'utf8')).replaceAll('../build/','/'));return;}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL('../build'+path,import.meta.url));res.setHeader('content-type','text/javascript');res.end(bytes);}
  catch{res.writeHead(404).end();}
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close());
 const profile=await mkdtemp(join(tmpdir(),'ngs-roster-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--user-data-dir='+profile,'--dump-dom','--virtual-time-budget=10000','http://127.0.0.1:'+server.address().port+'/']);
 assert.match(stdout,/<output id="result">SPATIAL_PUZZLE_PASS<\/output>/,stdout.match(/<output id="result">([^<]*)<\/output>/)?.[1]??stdout);
});
