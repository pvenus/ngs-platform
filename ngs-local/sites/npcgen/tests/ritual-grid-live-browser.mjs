import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readMapLayer} from '../build/map-layer-source.mjs';

test('NGS live-read rehearsal: current placement, Blueprint, published asset pins and composed results',
 {skip:!(process.env.CHROME_BIN&&process.env.NGS_RITUAL_LIVE_ORIGIN)},async t=>{
 const root=new URL('../build/',import.meta.url);
 const origin=process.env.NGS_RITUAL_LIVE_ORIGIN;
 // The live source is read-only. All writes in this browser test are intercepted.
 const cookie=(await fetch(new URL('/__npcgen_session',origin))).headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');
 const cache=new Map();
 const readLive=async p=>{
  if(!cache.has(p))cache.set(p,(async()=>{
   let remote;
   for(let n=0;n<4;n++){
    remote=await fetch(new URL(p,origin),{headers:{cookie}});
    if(remote.status<500)break;
    if(n<3){await remote.arrayBuffer();await new Promise(r=>setTimeout(r,300*(n+1)));}
   }
   return {code:remote.status,type:remote.headers.get('Content-Type')??'application/octet-stream',bytes:Buffer.from(await remote.arrayBuffer())};
  })());
  return cache.get(p);
 };
 const query='?projectId=binari', projectId='binari';
 const start=JSON.parse((await readLive('/api/map-start'+query)).bytes).startMap;
 await readLive('/api/map-start'+query+'&portals=1');
 await readLive('/api/prop-workspace'+query);
 for(const pin of start.content.layers){
   const latest=await readMapLayer({projectId,bundleId:pin.bundleId,read:async(path,params)=>JSON.parse((await readLive(path+'?'+params)).bytes)});
   const route=latest.binding.placementOfficialRequestId===pin.placementOfficialRequestId?
    '/api/map-start'+query+'&image=':'/api/background-layers'+query+'&assetSha256=';
   for(const l of latest.plan.layers)await readLive(route+l.sha256);
 }
 const script=String.raw`
import {mountRitualGrid} from '/ritual-grid-ui.mjs';
import {mountPuzzleProduction} from '/puzzle-production-ui.mjs';
import {validFileUpdate} from '/file-update-envelope.mjs';
const detail=document.querySelector('main'),end=document.querySelector('output');
const btn=label=>[...detail.querySelectorAll('button')].find(x=>x.textContent===label);
const select=(label,value)=>{
 const row=[...detail.querySelectorAll('label')].find(x=>x.firstChild?.textContent.trim()===label);
 const m=row?.querySelector('select');
 if(!m||![...m.options].some(x=>x.value===value))throw Error(label+': '+value);
 m.value=value;m.dispatchEvent(new Event('change'));
};
const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};
let recipes=null;
const request=async path=>{
 if(path.includes('puzzles=1'))return {puzzleRecipes:recipes};
 const r=await fetch(path);if(!r.ok)throw Error(path+' '+r.status);return r.json();
};
let saved;
const submit=async p=>{
 ensure(validFileUpdate(p.payload),'official file envelope invalid');
 if(p.payload.target.path==='puzzle-recipes')recipes={schemaVersion:'ngs.puzzle-production-catalog',revision:(recipes?.revision??0)+1,officialRequestId:'request.official.'+'d'.repeat(64),content:p.payload.content};
 else saved=p.payload.content;
 return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});
};
try{
 const ac=new AbortController(),items=document.querySelector('ul'),tools=document.querySelector('aside');
 await mountPuzzleProduction({items,tools,detail,request,projectId:'binari',signal:ac.signal,submit});
 const assets=[...(await request('/api/prop-workspace?projectId=binari')).props],variants={};
 const find=pattern=>assets.find(x=>pattern.test(x.propId)).propId;
 const wait=async f=>{for(let n=0;n<75;n++){if(f())return;await new Promise(r=>setTimeout(r,25));}throw Error('publication timed out');};
 for(const [role,art] of [['bell',find(/eave-bell/)],['candle',find(/seal-candle/)],['blocker',find(/hanji-charm/)],['goal',find(/seal-altar/)],['relay',find(/seal-candle/)],['bell',find(/seal-candle/)]]){
  const add=tools.querySelector('[aria-label="퍼즐 추가"]');add.click();
  const popup=document.querySelector('dialog[open]'),select=popup.querySelector('select');
  select.value='binari.resonance-'+role;select.dispatchEvent(new Event('change'));
  const name=popup.querySelector('input');name.value=role+' 외형 '+(recipes?.revision??0);name.dispatchEvent(new Event('input'));
  const on=popup.querySelectorAll('select')[1];on.value=art;on.dispatchEvent(new Event('change'));
  popup.querySelector('button[type=submit]').click();
  await wait(()=>!document.querySelector('dialog')&&!add.disabled);
  (variants[role]??=[]).push(recipes.content.recipes.at(-1).id);
 }
 ensure(recipes?.content.recipes.length===6,'component production did not publish');
 ensure(!('layout' in recipes.content.recipes[0]),'production contained map coordinates');
 ac.abort();
 await mountRitualGrid({detail,request,projectId:'binari',signal:new AbortController().signal,submit});
 ensure(btn('울림 예시 배치에 제작본 연결'),detail.textContent.slice(0,180));
 select('맵 제작 게시본','published');
 for(const [role,label] of [['bell','방울'],['candle','초'],['blocker','방해 프랍'],['goal','집결점'],['relay','울림 변환 프랍']])select(label+' 제작본',variants[role][0]);
 btn('울림 예시 배치에 제작본 연결').click();
 ensure(detail.querySelectorAll('canvas').length===3,'map count');
 ensure(detail.textContent.includes('조건 대기'),'dependency absent');
 btn('내부 연결 보기').click();
 ensure(detail.textContent.includes('블루프린트'),'missing Blueprint');
 ensure(detail.querySelectorAll('svg path').length>=7,'wires missing');
 select('편집 퍼즐','gate-clearing');
 select('프랍·포털','prep-bell');
 select('외형 제작본',variants.bell[1]);
 btn('배치 활성화').click();
 ensure(detail.textContent.includes('적용 중'),'cross puzzle result did not activate');
 select('편집 퍼즐','courtyard-ritual');
 select('프랍·포털','back-candle');
 ensure(detail.textContent.includes('미감지'),'candle lit before the bell');
 select('프랍·포털','back-bell');
 btn('배치 활성화').click();
 select('프랍·포털','back-candle');
 ensure(detail.textContent.includes('감지됨'),'candle did not detect when the bell was placed');
 ensure(detail.textContent.includes('조립 완료'),'not solvable');
 btn('조립 배치 공식 저장').click();
 await new Promise(requestAnimationFrame);
 ensure(saved?.puzzles.length===2&&saved.effects.length===1&&saved.production?.recipes.length===6&&saved.production?.bindings.some(b=>b.node==='prep-bell'&&b.recipeId===variants.bell[1]),'wrong official payload');
 ensure(!detail.textContent.includes('ON 그래픽'),'assembly can edit a recipe graphic');
 const pins=saved.puzzles.flatMap(p=>p.placement.graphics);
 ensure(pins.some(x=>x.on?.propId.includes('bell'))&&pins.some(x=>x.on?.propId.includes('candle')),'art binding missing');
 end.textContent='RITUAL_BROWSER_PASS';
}catch(e){end.textContent='RITUAL_BROWSER_FAIL '+e.message;}
`;
 const html='<!doctype html><meta charset="utf-8"><aside></aside><ul></ul><main></main><output>running</output><script type="module" src="/run.mjs"></script>';
 const server=createServer(async(req,res)=>{
  try{
   const path=new URL(req.url,'http://localhost');
   if(path.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
   if(path.pathname==='/run.mjs'){res.setHeader('Content-Type','text/javascript');res.end(script);return;}
   if(path.pathname==='/api/map-start'&&path.searchParams.get('ritual')==='1'){
    res.setHeader('Content-Type','application/json');res.end('{"ritualAssembly":null}');return;
   }
   if(['/api/map-start','/api/background-layers','/api/prop-workspace'].includes(path.pathname)){
    const remote=await readLive(req.url);res.statusCode=remote.code;res.setHeader('Content-Type',remote.type);res.end(remote.bytes);return;
   }
   if(/^\/[a-z0-9-]+\.(?:mjs|js)$/u.test(path.pathname)){
    const bytes=await readFile(fileURLToPath(new URL('.'+path.pathname,root)));
    res.setHeader('Content-Type','text/javascript');res.end(bytes);return;
   }
   res.writeHead(404).end();
  }catch{res.writeHead(500).end();}
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close());
 const profile=await mkdtemp(join(tmpdir(),'ngs-ritual-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--user-data-dir='+profile,'--dump-dom','--virtual-time-budget=20000','http://127.0.0.1:'+server.address().port+'/'],
  {timeout:120000,maxBuffer:6*1024*1024});
 assert.match(stdout,/<output>RITUAL_BROWSER_PASS<\/output>/u,stdout.match(/<output>([^<]*)<\/output>/u)?.[1]??'missing test result');
});
