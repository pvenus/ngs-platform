#!/usr/bin/env node
import {isDeepStrictEqual} from 'node:util';
import {exportViewerActor} from './export-viewer-actor.mjs';
// Read the published Local NGS start map, point portals, and the latest saved detail placement for each map.
import {lstat,mkdir,mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {loadPublishedMap} from '../../ngs-local/sites/npcgen/build/published-map-load.mjs';
import {backgroundPropDepthMasks,backgroundPropOpaqueRects,backgroundFullCollisionMinAlpha,backgroundPlacementMaxMaskRects,backgroundPlacementMaxPlanBytes} from '../../ngs-local/sites/npcgen/build/background-layer-placement-contract.mjs';
import {decodeBackgroundPropMask} from '../../ngs-local/sites/npcgen/build/prop-package-contract.mjs';
const [dir,flag,mapId]=process.argv.slice(2);
if(!dir||!(process.argv.length===3||process.argv.length===5&&flag==='--map')) throw Error('Usage: export-point-route.mjs NEW_SNAPSHOT_DIRECTORY [--map PUBLISHED_MAP_ID]');
const out=resolve(dir), base='http://127.0.0.1:5281';
const status=await fetch(base+'/__viewer/status',{redirect:'error',signal:AbortSignal.timeout(5000)}).catch(()=>null);
if(!status?.ok)throw Error('로컬 NGS Viewer(5281)를 먼저 실행하세요.');
const viewer=await status.json();
if(!viewer.committed)throw Error('Viewer에서 Space에 연결한 뒤 비나리 데이터가 동기화될 때까지 기다려 주세요.');
const allowed=new Set(['/api/map-start','/api/map-workspace','/api/background-layers','/api/actor-workspace','/api/npc-workspace']);
async function read(path,query){
 if(!allowed.has(path))throw Error('지원하지 않는 Viewer 읽기 경로입니다.');
 const r=await fetch(base+path+(query?'?'+query:''),{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Viewer '+path+' '+r.status+' · 먼저 해당 맵과 배경 레이어가 동기화됐는지 확인해 주세요.');
 return r;
}
const load=()=>loadPublishedMap({projectId:'binari',mapId,includeRitual:false,read:async(path,query)=>(await read(path,query)).json()});
const initial=await load();
const {mode,map,startMap,mapPresentation,portals,layers:publishedLayers}=initial;
if(mode!=='3d')throw Error('Viewer의 시작 맵이 3D 모드로 게시돼 있어야 합니다.');
try{await lstat(out);throw Error('Output directory already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
await mkdir(dirname(out),{recursive:true});
const tmp=await mkdtemp(join(dirname(out),'.route-'));
const hash=b=>createHash('sha256').update(b).digest('hex');
try{
 const cache=new Map();
 for(const layer of publishedLayers){
  const {binding,plan}=layer;
  const spatial=layer.metadata.spatial;
  const folder=join(tmp,binding.bundleId);await mkdir(folder);
  const names=new Set();
  for(const l of plan.layers){
   let png=cache.get(l.sha256);
   if(!png){png=read('/api/background-layers',new URLSearchParams({projectId:'binari',assetSha256:l.sha256})).then(async r=>{
    const b=Buffer.from(await r.arrayBuffer());
    if(b.length!==l.bytes||hash(b)!==l.sha256)throw Error('PNG pin mismatch: '+l.id);
    return b;
   });cache.set(l.sha256,png);}
   const b=await png;
   if(b.readUInt32BE(16)!==l.imageWidth||b.readUInt32BE(20)!==l.imageHeight)throw Error('PNG size mismatch: '+l.id+' (expected '+l.imageWidth+'×'+l.imageHeight+', got '+b.readUInt32BE(16)+'×'+b.readUInt32BE(20)+')');
   if(!names.has(l.png)){await writeFile(join(folder,l.png),b,{flag:'wx'});names.add(l.png);}
   if(!(l.visible&&l.clip&&(l.depth||l.fullCollision)))continue;
   const mask=await decodeBackgroundPropMask(b,l.imageWidth,l.imageHeight);
   if(l.depth)Object.assign(l.depth,backgroundPropDepthMasks(l.depth,mask));
   else l.fullCollision=backgroundPropOpaqueRects(mask,0,mask.height,0,mask.width,backgroundFullCollisionMinAlpha);
   if((l.depth?.collisionRects??l.fullCollision??[]).length>backgroundPlacementMaxMaskRects||
      (l.depth?.frontOpaqueRects??[]).length>backgroundPlacementMaxMaskRects)throw Error('Collision geometry too complex: '+l.id);
  }
  const data=JSON.stringify(plan)+'\n';
  if(Buffer.byteLength(data)>backgroundPlacementMaxPlanBytes)throw Error('Placement too large');
  await writeFile(join(folder,'placement-render-plan.json'),data,{flag:'wx'});
  if(spatial)await writeFile(join(folder,'map-spatial-placement.json'),JSON.stringify(spatial,null,2)+'\n',{flag:'wx'});
 }
 const current=await load();
 if(!isDeepStrictEqual(current.map,map)||!isDeepStrictEqual(current.startMap,startMap)||
    !isDeepStrictEqual(current.portals,portals)||!isDeepStrictEqual(current.mapPresentation,mapPresentation)||
    current.layers.some((x,i)=>!isDeepStrictEqual(x.binding,publishedLayers[i].binding)||
      x.set.officialRequestId!==publishedLayers[i].set.officialRequestId||
      !isDeepStrictEqual(x.metadata,publishedLayers[i].metadata)))
  throw Error('NGS placement changed while importing; retry against the latest saved placement');
 if(map)await writeFile(join(tmp,'map-layout.json'),JSON.stringify({map,presentationMode:mode,presentationOfficialRequestId:mapPresentation?.officialRequestId??null})+'\n',{flag:'wx'});
 else{
  const content={...startMap.content,layers:publishedLayers.map(x=>x.binding)};
  await writeFile(join(tmp,'route.json'),JSON.stringify({start:{revision:startMap.revision,officialRequestId:startMap.officialRequestId,content},portals,presentationMode:mode,presentationOfficialRequestId:mapPresentation?.officialRequestId??null})+'\n',{flag:'wx'});
 }
 if(!map){
  try{const n=await exportViewerActor({directory:tmp,read});if(!n)console.log('서진 이동 프레임이 없어 테스트 표시를 사용합니다.');}
  catch{console.log('Viewer에서 서진 프레임을 읽지 못해 테스트 표시를 사용합니다.');}
 }
 await rename(tmp,out);
 console.log(mode+' / '+publishedLayers.map(x=>x.binding.bundleId.slice(18,26)+' r'+x.binding.placementRevision).join(', ')+' / '+(map?map.mapId+' (layout only)':portals.content.portals.length+' portals'));
}finally{await rm(tmp,{recursive:true,force:true});}
