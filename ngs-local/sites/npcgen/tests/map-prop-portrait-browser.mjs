import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

test('classic map publishes the exact inspected prop selection and F opens the broken original',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'map-prop-portrait-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css"><aside><div id="tools"></div><ul id="items"></ul></aside><main id="view" style="width:900px"></main><p id="result">running</p>
 <script type="module">
 import {mountMapWorkspace} from '/map-workspace-ui.mjs';
 const $=q=>document.querySelector(q),act=name=>[...$('#view').querySelectorAll('button')].find(b=>b.textContent===name),
  check=(condition,msg)=>{if(!condition)throw Error(msg);},tick=()=>new Promise(r=>setTimeout(r,10));
 function image(propId,asset,size){
  return {url:'/api/prop-workspace?projectId=binari&propId='+propId+'&asset='+asset,mediaType:'image/png',width:size,height:size};
 }
 try{
  const oid='request.official.'+'a'.repeat(64),bg='background.'+'b'.repeat(64),bgSha='c'.repeat(64);
  const source={propId:'jar-base',revision:1,sha256:'d'.repeat(64),title:'온전한 태항아리'};
  const broken={propId:'jar-broken',revision:2,sha256:'e'.repeat(64),title:'깨진 태항아리',sourceProp:{propId:'jar-base',revision:1,sha256:source.sha256}};
  const {title,sourceProp,...pin}=broken;
  const original=image(broken.propId,'original',1000),scaled=image(broken.propId,'scaled',200);
  const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',revision:2,updatedAt:3,mapId:oid,officialRequestId:oid,graph:{
   title:'깨진 항아리가 있는 맵',startRegionId:'zone',startPoint:{x:500,y:650},connections:[],
   regions:[{id:'zone',name:'장소',description:'한 장소',backgroundId:bg,imageSha256:bgSha}],
   decorations:[{id:'jar',regionId:'zone',prop:pin,anchor:{x:500,y:650},scale:100,visibility:'both',imageScalePercent:20}]
  }};
  let queued=null;
  const controller=new AbortController();
  await mountMapWorkspace({items:$('#items'),tools:$('#tools'),detail:$('#view'),item:oid,projectId:'binari',
   navigate:q=>'/?'+new URLSearchParams(q),enabled:true,updateEnabled:true,signal:controller.signal,
   request:async path=>{
    if(path.startsWith('/api/map-start'))return {startMap:null};
    if(path.startsWith('/api/background-workspace'))return {backgrounds:[{backgroundId:bg,sha256:bgSha,title:'장소',width:900,height:600}]};
    if(path.startsWith('/api/prop-workspace')){
     if(!path.includes('propId='))return {props:[source,broken]};
     check(path.includes('propId=jar-broken'),'must load only the placed variant');
     return {prop:{propId:broken.propId,title,source:{revision:pin.revision,sha256:pin.sha256},media:{detail:original},
      scaleVariants:[{scalePercent:20,pixel:scaled,spirit:scaled}]}};
    }
    if(path.startsWith('/api/map-workspace'))return path.includes('item=')?{map:state}:{maps:[{mapId:oid,title:state.graph.title,revision:2,officialRequestId:oid}]};
    throw Error('unexpected '+path);
   },
   submit:async row=>{queued=row;return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}
  });
  check($('#map-tab-decorations'),'manual prop placement tab missing');$('#map-tab-decorations').click();
  await tick();await tick();
  $('[aria-label="배치 1 · 깨진 태항아리"]').click();
  const opt=$('[aria-label="F로 프랍 원본 조사"]');
  check(opt&&!opt.checked,'old decoration unexpectedly interactable');opt.click();
  check(!act('워프 플레이').disabled,'single-region inspect play missing');act('워프 플레이').click();
  await tick();await tick();
  check($('[data-decoration-id="jar"]')?.getAttribute('src')===scaled.url,'world requires separately scaled image');
  const board=$('[aria-label="장소 워프 플레이 · WASD로 이동"]');
  board.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyF',key:'f',bubbles:true,cancelable:true}));
  const dialog=$('dialog[open]');
  check(dialog?.getAttribute('aria-label')==='깨진 태항아리 조사','F did not open the placed variant');
  check(dialog.querySelector('img')?.getAttribute('src')===original.url,'inspection must use the full broken PNG');
  dialog.querySelector('button').click();await tick();
  check(!$('dialog[open]'),'dialog did not close');
  act('플레이 닫기').click();
  act('꾸미기 적용').click();await tick();await tick();
  const saved=queued?.payload.content.decorations[0];
  check(saved?.inspectPortrait===true&&saved.prop.propId===pin.propId&&saved.prop.revision===2&&saved.prop.sha256===pin.sha256,
   'wrong variant or inspection flag submitted');
  controller.abort();$('#result').textContent='PASS';
 }catch(error){$('#result').textContent=error.stack;}
 </script>`;
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;}
  if(path.startsWith('/api/')){res.setHeader('content-type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"></svg>');return;}
  if(!/^\/[a-z0-9.-]+\.(?:mjs|css)$/.test(path)){res.writeHead(404).end();return;}
  try{res.setHeader('content-type',path.endsWith('.css')?'text/css':'application/javascript');res.end(await readFile(new URL('../build'+path,import.meta.url)));}
  catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--disable-gpu','--no-sandbox','--disable-background-networking',
  '--no-first-run','--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],
 {timeout:30000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">[\s\S]*?<\/p>/)?.[0]);
});
