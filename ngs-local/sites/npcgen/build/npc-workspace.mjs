import {validNpcDesignRows,npcDesignVariantId} from './npc-image-design-contract.mjs';
import {npcSpriteId,npcSpriteDirections,validNpcSpriteResult,npcSpriteFrameIndex,npcSpriteScaleTiers,npcSpriteScaleMediaLimit} from './npc-spritesheet-contract.mjs';
import {npcI2vResultId,npcI2vPortraitInfo,npcI2vFps,npcI2vSteps,npcI2vFrameCounts} from './npc-i2v-contract.mjs';
/** Shared NPC presentation from exact roster, category, and typed media records. */
import {validAnimationPortraitPin} from './npc-motion-selection.mjs';
import {readReplicaObject,hashReplicaBytes} from './workspace-read-storage.mjs';

const mediaLimit=8*1024*1024;
const designMediaLimit=16*1024*1024;
const npcKeys=['id','name','role','kind','chapters','status','summary','publicFace','actualTruth','arc',
 'behavior','belief','desire','fear','relationships','traits','values','voice','numericProfile','openQuestions'];

const invalid=()=>fault('NPC_WORKSPACE_INPUT_INVALID',400);
const missing=()=>fault('NPC_WORKSPACE_NOT_FOUND',404);
const unavailable=()=>fault('NPC_WORKSPACE_MEDIA_UNAVAILABLE',503);
const fault=(code,status)=>Object.assign(Error(code),{status});
const direction=['n','ne','e','se','s','sw','w','nw'];
const pose=['representative','idle','combat'];
const reference=['portrait','pixel','pixel-source'];
const layers={pixel:'assetId',raw:'rawAssetId',alpha:'alphaAssetId'};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)&&!/[\x00-\x20\x7f]/.test(value);
const ids=(value,limit=256)=>Array.isArray(value)?[...new Set(value.filter(id))].slice(0,limit):[];
const string=(s,fallback='')=>typeof s==='string'&&s.trim()?s.trim().slice(0,160):fallback;
const count=n=>Number.isSafeInteger(n)&&n>0&&n<=512;
const fps=n=>Number.isFinite(n)&&n>0&&n<=240;
const pick=(value,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
const split=(value,length)=>typeof value==='string'&&value.length<=384&&value.split('/').length===length
 ?value.split('/').every(id)?value.split('/'):null:null;
function tokens(values,length){
 return Array.isArray(values)?[...new Set(values.slice(0,256))].map(key=>split(key,length)).filter(Boolean):[];
}
function mediaAsset(value,ext){
 return typeof value==='string'&&value.length===64+ext.length&&value.endsWith(ext)&&/^[a-f0-9]{64}$/.test(value.slice(0,64));
}
const url=(npcId,locator,binding)=>'/api/npc-workspace?'+new URLSearchParams({projectId:'binari',npcId,media:locator,sha256:binding.asset.slice(0,64)});
const pngHead=[137,80,78,71,13,10,26,10],mp4Head=[102,116,121,112];
const bytesMatch=(bytes,wanted,offset=0)=>wanted.every((n,i)=>bytes[offset+i]===n);
async function sequenceMap(input,map){
 const rows=[];
 for(let i=0;i<input.length;i+=6)rows.push(...await Promise.all(input.slice(i,i+6).map(map)));
 return rows;
}
const poseLabel={representative:'대표',idle:'대기',combat:'전투'};
const portraitSlots={portrait:'portraitAssetId',pixel:'pixelAssetId','pixel-source':'pixelSourceAssetId'};
const portraitLabel={portrait:'포트레이트',pixel:'픽셀', 'pixel-source':'픽셀 원본'};
function picture(npc,pos,ref){
 if(!pose.includes(pos)||!Object.hasOwn(portraitSlots,ref))return null;
 const pair=npc.portraitSets?.[pos],asset=pair?.[portraitSlots[ref]];
 if(!mediaAsset(asset,'.png'))return null;
 // Workflows that publish an explicit proof cannot carry a pixel preview
 // across a different current original. Old rows without that proof remain readable.
 const proof=pair?.pixelProvenance;
 if(ref!=='portrait'&&Object.hasOwn(proof?.postprocess??{},'workflowTaskId')){
  const p=proof.pipeline;
  if(typeof proof.postprocess.workflowTaskId!=='string'||!/^workflow\.task\.[a-f0-9]{64}$/.test(proof.postprocess.workflowTaskId)
   ||!['portraitAssetId','pixelAssetId','pixelSourceAssetId'].every(k=>mediaAsset(pair[k],'.png'))
   ||p?.postprocessCompleted!==true||pair.pixelSourceAssetId!==pair.portraitAssetId
   ||!mediaAsset(pair.referencePortraitAssetId,'.png')
   ||pair.referencePortraitAssetId!==npc.portraitSets?.representative?.portraitAssetId
   ||p.portraitSha256+'.png'!==pair.portraitAssetId||p.pixelSha256+'.png'!==pair.pixelAssetId
   ||p.pixelSourceSha256+'.png'!==pair.pixelSourceAssetId||p.postprocessInputSha256!==p.pixelSourceSha256)return null;
 }
 return {asset,path:'npcs/'+npc.id+'/assets/portraits/'+pos+'/'+ref+'.png',ext:'.png'};
}
async function poseViewRow(project,npc,pos,ref,d){
 if(!pose.includes(pos)||!reference.includes(ref)||!direction.includes(d))return null;
 const base=[pos,ref,d].join('/');
 const row=await readReplicaObject(project,'npcs/'+npc.id+'/pose-views/'+base+'.json');
 if(row?.schemaVersion!=='ngs.npc-pose-view.v1'||row.posePreset!==pos||row.referenceType!==ref||row.direction!==d
   ||!mediaAsset(row.assetId,'.png')||row.mimeType!=='image/png')return null;
 return row;
}
async function view(project,npc,pos,ref,d){
 const row=await poseViewRow(project,npc,pos,ref,d);
 if(!row)return null;
 if(ref==='pixel'&&Object.hasOwn(row,'referenceArtifactId')){
  const center=picture(npc,pos,'pixel'),key=[pos,'portrait',d].join('/');
  const original=tokens(npc.poseViewKeys,3).some(parts=>parts.join('/')===key)
   ?await poseViewRow(project,npc,pos,'portrait',d):null;
  if(!center||center.asset!==row.referenceArtifactId||!original||original.referenceArtifactId!==center.asset
   ||original.assetId!==row.sourceArtifactId||row.sourceHash!==original.assetId.slice(0,64))return null;
 }
 return {asset:row.assetId,path:'npcs/'+npc.id+'/assets/pose-views/'+[pos,ref,d].join('/')+'/image.png',ext:'.png'};
}
async function video(project,npc,pos,preset,d){
 if(!pose.includes(pos)||!id(preset)||!direction.includes(d))return null;
 const base=[pos,preset,d].join('/');
 const row=await readReplicaObject(project,'npcs/'+npc.id+'/animations/'+base+'.json');
 if(row?.schemaVersion!=='ngs.npc-animation-slot.v1'||row.posePreset!==pos||row.presetId!==preset||row.direction!==d
   ||!mediaAsset(row.assetId,'.mp4')||row.mimeType!=='video/mp4'||!fps(row.fps)||!count(row.frameCount))return null;
 return {asset:row.assetId,path:'npcs/'+npc.id+'/assets/animations/'+base+'/video.mp4',ext:'.mp4',fps:row.fps,frameCount:row.frameCount};
}
async function frameSet(project,npc,pos,preset){
 if(!pose.includes(pos)||!id(preset))return null;
 const base=pos+'/'+preset;
 const row=await readReplicaObject(project,'npcs/'+npc.id+'/animation-frames/'+base+'.json');
 if(row?.schemaVersion!=='ngs.npc-animation-frame-set.v1'||row.posePreset!==pos||row.presetId!==preset)return null;
 return {directions:row.directions,base:'npcs/'+npc.id+'/assets/animation-frames/'+base};
}
function sequence(set,d){
 const row=set?.directions?.[d];
 if(!direction.includes(d)||!fps(row?.fps)||!count(row?.frameCount)||!Array.isArray(row.frames)||
  row.frames.length!==row.frameCount||!row.frames.every((frame,index)=>frame?.index===index&&mediaAsset(frame.assetId,'.png')))return null;
 return row;
}
function frame(set,d,row,index,layer){
 const field=Object.hasOwn(layers,layer)?layers[layer]:null;
 const asset=field&&row?.frames?.[index]?.[field];
 return mediaAsset(asset,'.png')?{asset,path:set.base+'/'+d+'/'+layer+'-'+index+'.png',ext:'.png'}:null;
}
async function mediaInventory(project,npcId){
 const prefix='npcs/'+npcId+'/assets/',rows=await project.listFiles(prefix.slice(0,-1));
 const paths=new Set(rows.flatMap(row=>typeof row?.path==='string'&&row.path.startsWith(prefix)&&
  (row.size===undefined||Number.isSafeInteger(row.size)&&row.size>=0&&row.size<=mediaLimit)?[row.path]:[]));
 return binding=>binding&&paths.has(binding.path);
}
const nativePoses=['idle','combat'];
const nativeMetadataLimit=2*1024*1024,nativeTrackLimit=256;
// Cached projections made before the delete pin was exposed are not current.
const rosterCacheView='npc-workspace.roster-cinematic-reference.v2';
const detailCacheView='npc-workspace.native-dynamic.v16';
const nativeFiles={
 raw:['animation-sequences','ngs.animation-native-png-sequence.v1','assetId'],
 alpha:['animation-alpha','ngs.animation-alpha-output.v1','alphaAssetId'],
 pixel:['animation-processed-directions','workflow.animation-pixel-direction.v1','assetId'],
};
const nativeIdentity=['npcId','generationId','posePreset','presetId','direction','sourceBindingHash','frameCount','fps'];
const hash=s=>typeof s==='string'&&s.length===64&&/^[a-f0-9]{64}$/.test(s);
const nativeAddress=(pos,preset,d)=>nativePoses.includes(pos)&&id(preset)&&direction.includes(d);
async function nativeTrack(project,npc,pos,preset,d,markPartial=()=>{},through='pixel'){
 if(!nativeAddress(pos,preset,d)||!Object.hasOwn(nativeFiles,through))return null;
 const base=[pos,preset,d].join('/'),prefix='npcs/'+npc.id+'/';
 const read=async layer=>{
  const [directory,schema,assetKey]=nativeFiles[layer];
  const path=prefix+directory+'/'+base+'.json',bytes=await project.readBytes(path,nativeMetadataLimit);
  if(bytes===null)return null;
  let row;
  try{
   if(!(bytes instanceof Uint8Array)||bytes.length>nativeMetadataLimit)throw unavailable();
   row=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }catch{markPartial();return null;}
  const valid=row?.schemaVersion===schema&&row.npcId===npc.id&&row.posePreset===pos&&row.presetId===preset&&row.direction===d&&
   id(row.generationId)&&hash(row.sourceBindingHash)&&fps(row.fps)&&
   Number.isSafeInteger(row.frameCount)&&row.frameCount>0&&row.frameCount<=1000&&Array.isArray(row.frames)&&
   row.frames.length===row.frameCount&&row.frames.every((frame,index)=>frame?.index===index&&mediaAsset(frame[assetKey],'.png')&&
    (!Object.hasOwn(frame,'sha256')||frame.sha256+'.png'===frame[assetKey])&&
    (!Object.hasOwn(frame,'mimeType')||frame.mimeType==='image/png'));
  if(!valid){markPartial();return null;}
  return {row,bytes};
 };
 const r=await read('raw');
 if(!r)return null;
 const raw=r.row;
 if(through==='raw')return {base,prefix,raw};
 const [a,p]=await Promise.all([read('alpha'),through==='pixel'?read('pixel'):null]);
 const same=row=>row&&nativeIdentity.every(k=>raw[k]===row[k])&&
  row.frames.every((frame,i)=>frame.rawAssetId===raw.frames[i].assetId);
 const pinnedRaw=(a&&Object.hasOwn(a.row,'rawManifestHash'))||(p&&Object.hasOwn(p.row,'rawManifestHash'));
 const rawSha=pinnedRaw?await hashReplicaBytes(r.bytes):null;
 const optional=(row,key,expected)=>!Object.hasOwn(row,key)||expected!=null&&row[key]===expected;
 const alpha=same(a?.row)&&optional(a.row,'rawManifestId','canonical-files/binari/'+prefix+'animation-sequences/'+base+'.json')&&
  optional(a.row,'rawRequestId',raw.requestId)&&optional(a.row,'rawManifestHash',rawSha)?a.row:null;
 const alphaSha=alpha&&p&&Object.hasOwn(p.row,'alphaManifestHash')?await hashReplicaBytes(a.bytes):null;
 const pixel=alpha&&same(p?.row)&&optional(p.row,'rawManifestHash',rawSha)&&optional(p.row,'alphaManifestHash',alphaSha)&&
  p.row.frames.every((f,i)=>f.alphaAssetId===alpha.frames[i].alphaAssetId)?p.row:null;
 if(a&&!alpha||p&&!pixel)markPartial();
 return {base,prefix,raw,alpha,pixel};
}
async function nativeAddresses(project,npcId,markPartial){
 // Detached publications live beneath the NPC, never in the project-wide
 // motion catalog or the aggregate character document. Do not read media bytes.
 const roots=['animation-sequences','animation-processed-directions'].map(dir=>'npcs/'+npcId+'/'+dir);
 const lists=await Promise.all(roots.map(async root=>{
  try{return await project.listFiles(root);}catch{markPartial();return [];}
 }));
 const addresses=new Map();
 for(const [i,rows] of lists.entries())for(const row of rows){
  const path=row?.path,prefix=roots[i]+'/';
  if(typeof path!=='string'||!path.startsWith(prefix)||!path.endsWith('.json'))continue;
  const key=path.slice(prefix.length,-5),parts=key.split('/');
  if(parts.length===3&&nativeAddress(...parts))addresses.set(key,parts);
 }
 if(addresses.size>nativeTrackLimit)markPartial();
 return [...addresses.keys()].sort().slice(0,nativeTrackLimit).map(key=>addresses.get(key));
}
function nativeFrame(track,index,layer){
 if(!track||!Object.hasOwn(nativeFiles,layer))return null;
 const [directory,,assetKey]=nativeFiles[layer];
 const asset=track[layer]?.frames[index]?.[assetKey];
 return mediaAsset(asset,'.png')?{asset,path:track.prefix+'assets/'+directory+'/'+track.base+'/'+layer+'-'+index+'.png',ext:'.png'}:null;
}
function frameFolder(binding,layer){
 const path=binding?.path;
 return typeof path==='string'&&path.endsWith('/'+layer+'-0.png')?{layer,folderPath:path.slice(0,path.lastIndexOf('/'))}:null;
}
async function nativeFrameSets(project,npc,sets,materialized,markPartial){
 const addresses=await nativeAddresses(project,npc.id,markPartial);
 const bySlot=new Map(sets.map(set=>[[set.posePreset,set.presetId].join('/'),
  new Map(set.directions.map(row=>[row.direction,row]))]));
 const tracks=await sequenceMap(addresses,async ([pos,preset,d])=>{
  try{return await nativeTrack(project,npc,pos,preset,d,markPartial);}catch{markPartial();return null;}
 });
 for(const [i,[pos,preset,d]] of addresses.entries()){
  const track=tracks[i];
  if(!track){markPartial();continue;}
  const frames=track.raw.frames.map((_,index)=>{
   const layerUrl=layer=>{
    const binding=nativeFrame(track,index,layer),available=materialized(binding);
    if(binding&&!available)markPartial();
    return available?url(npc.id,['native-frame',pos,preset,d,String(index),layer].join('/'),binding):null;
   };
   return {index,pixelUrl:layerUrl('pixel'),rawUrl:layerUrl('raw'),alphaUrl:layerUrl('alpha')};
  });
  if(!frames.every(f=>f.rawUrl))continue;
  for(const layer of ['pixelUrl','alphaUrl']){
   if(!frames.every(f=>f[layer]))for(const f of frames)f[layer]=null;
  }
  const key=pos+'/'+preset;
  if(!bySlot.has(key))bySlot.set(key,new Map());
  const frameFolders=['pixel','alpha','raw'].flatMap(layer=>
   frames.every(f=>f[layer+'Url'])?[frameFolder(nativeFrame(track,0,layer),layer)].filter(Boolean):[]);
  bySlot.get(key).set(d,{direction:d,fps:track.raw.fps,frameCount:frames.length,frames,frameFolders});
 }
 return [...bySlot.entries()].map(([key,merged])=>{
  const [posePreset,presetId]=key.split('/');
  return {posePreset,presetId,directions:direction.flatMap(d=>merged.has(d)?[merged.get(d)]:[])};
 });
}
const animationItemId=value=>typeof value==='string'&&/^animation\.[a-f0-9]{64}$/u.test(value);
const itemRoot=(npc,item)=>'npcs/'+npc.id+'/animation-items/'+item+'/';
const canonicalJson=x=>Array.isArray(x)?'['+x.map(canonicalJson).join(',')+']':
 x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonicalJson(x[k])).join(',')+'}':JSON.stringify(x);
function namedAnimation(npc,key){
 const item=animationItemId(key)&&Object.hasOwn(npc.animationItems??{},key)&&npc.animationItems[key];
 return item?.schemaVersion==='ngs.npc-animation-item.v1'&&item.id===key&&item.npcId===npc.id&&
  typeof item.name==='string'&&item.name.length>0&&item.name.length<=100&&
  typeof item.generationId==='string'&&/^[a-f0-9]{48}$/u.test(item.generationId)&&
  typeof item.officialRequestId==='string'&&/^request\.official\.[a-f0-9]{64}$/u.test(item.officialRequestId)&&
  nativePoses.includes(item.posePreset)&&id(item.motion)&&hash(item.assetSetSha256)&&validAnimationPortraitPin(item.portraitExpansion)&&
  item.directions&&typeof item.directions==='object'&&!Array.isArray(item.directions)&&Object.keys(item.directions).length>0&&
  Object.entries(item.directions).every(([d,proof])=>direction.includes(d)&&hash(proof?.rawSha256))?item:null;
}
async function namedAnimationTrack(project,npc,item,d,layer){
 if(!direction.includes(d)||layer!=='raw'||!Object.hasOwn(item.directions,d))return null;
 const root=itemRoot(npc,item.id),read=async path=>{
  const bytes=await project.readBytes(root+path,nativeMetadataLimit);
  if(!(bytes instanceof Uint8Array)||bytes.length>nativeMetadataLimit)return null;
  try{return {bytes,row:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};}catch{return null;}
 };
 const result=await read(layer+'/'+d+'.json'),row=result?.row;
 const schema=nativeFiles.raw[1],proof=item.directions[d];
 const common=row?.schemaVersion===schema&&row.npcId===npc.id&&row.presetId===item.motion&&
  row.posePreset===item.posePreset&&row.generationId===item.generationId&&row.direction===d&&
  hash(row.sourceBindingHash)&&fps(row.fps)&&Number.isSafeInteger(row.frameCount)&&row.frameCount>=1&&row.frameCount<=1000&&
  Array.isArray(row.frames)&&row.frames.length===row.frameCount&&
  row.frames.every((f,i)=>f?.index===i&&mediaAsset(f.assetId,'.png'));
 if(!common||await hashReplicaBytes(result.bytes)!==proof[layer+'Sha256'])return null;
 return {root,row};
}
function namedAnimationFrame(track,d,layer,index){
 const asset=track?.row.frames[index]?.assetId;
 return asset?{asset,ext:'.png',path:track.root+'assets/'+layer+'/'+d+'/'+layer+'-'+index+'.png'}:null;
}
async function namedAnimationCatalog(project,npc,markPartial){
 const entries=Object.keys(npc.animationItems??{});
 const rows=await sequenceMap(entries,async key=>{
  const item=namedAnimation(npc,key);
  if(!item){markPartial();return null;}
  try{
   const meta=await project.readBytes(itemRoot(npc,key)+'metadata.json',nativeMetadataLimit);
   if(!(meta instanceof Uint8Array)||canonicalJson(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(meta)))!==canonicalJson(item)){
    markPartial();return null;
   }
   const rawRoot=itemRoot(npc,key)+'assets/raw';
   const files=new Map((await project.listFiles(rawRoot)).filter(row=>
    typeof row?.path==='string'&&row.path.startsWith(rawRoot+'/')).map(row=>[row.path,row]));
   const candidates=direction.filter(d=>Object.hasOwn(item.directions,d));
   const complete=await sequenceMap(candidates,async d=>{
    try{
     const raw=await namedAnimationTrack(project,npc,item,d,'raw');
     if(!raw)return null;
     const frames=raw.row.frames.map((_,index)=>{
      const binding=namedAnimationFrame(raw,d,'raw',index),entry=files.get(binding.path);
      if(!entry||entry.size!==undefined&&(!Number.isSafeInteger(entry.size)||entry.size<8||entry.size>mediaLimit)||
         entry.sha256!==undefined&&entry.sha256!==binding.asset.slice(0,64))return null;
      return {index,pixelUrl:null,alphaUrl:null,rawUrl:url(npc.id,['named-animation-frame',key,d,index,'raw'].join('/'),binding)};
     });
     return frames.every(Boolean)?{direction:d,fps:raw.row.fps,frameCount:raw.row.frameCount,frames,
      frameFolders:[frameFolder(namedAnimationFrame(raw,d,'raw',0),'raw')].filter(Boolean)}:null;
    }catch{return null;}
   });
   const angles=complete.filter(Boolean);
   if(angles.length!==direction.length)markPartial();
   if(!angles.length)return null;
   return {id:key,name:item.name,posePreset:item.posePreset,presetId:item.motion,officialRequestId:item.officialRequestId,
    directionCount:angles.length,totalDirections:direction.length,
    expected:{officialRequestId:item.officialRequestId,sha256:await hashReplicaBytes(meta)},
    frameSets:[{posePreset:item.posePreset,presetId:item.motion,directions:angles}],animations:[]};
  }catch{markPartial();return null;}
 });
 return rows.filter(Boolean);
}
async function planningDocuments(project,npc,markPartial){
 const prefix='npcs/'+npc.id+'/planning/';
 return (await sequenceMap(ids(npc.planningCategoryOrder),async category=>{
  const info=await readReplicaObject(project,prefix+category+'.json');
  if(info?.id!==category){markPartial();return [];}
  const row={...pick(info,['id','planningRole']),name:string(info.name,category)};
  if(!Object.hasOwn(info,'contentFormat')&&!Object.hasOwn(info,'contentSha256'))
   return [{...row,...pick(info,['content'])}];
  // Indexed Markdown is the only authority once a marker exists. A failed
  // planning-body read never downgrades to cached JSON or breaks media tabs.
  const typed={...row,contentFormat:'markdown.v1'};
  if(info.contentFormat!=='markdown.v1'||Object.hasOwn(info,'content')||
     typeof info.contentSha256!=='string'||!/^[a-f0-9]{64}$/.test(info.contentSha256)){markPartial();return [typed];}
  try{
   const bytes=await project.readBytes(prefix+category+'/content.md',1024*1024);
   if(bytes&&await hashReplicaBytes(bytes)===info.contentSha256)
    typed.markdown=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }catch{/* Unavailable for this document only; no fallback. */}
  if(typeof typed.markdown!=='string')markPartial();
  return [typed];
 })).flat();
}
function namedPicture(npc,key){
 const set=npc.namedPortraits,entry=Object.hasOwn(set??{},key)?set[key]:null;
 if(!/^[a-z0-9][a-z0-9_-]{0,47}$/u.test(key)||!mediaAsset(entry?.assetId,'.png')||typeof entry.name!=='string'||!entry.name.trim())return null;
 return {asset:entry.assetId,path:'npcs/'+npc.id+'/assets/portraits/'+key+'/image.png',ext:'.png',name:entry.name};
}
function eightSourcePicture(npc,id){
 if(typeof id!=='string')return null;
 if(id.startsWith('standard-'))return picture(npc,id.slice(9),'portrait');
 if(id.startsWith('named-'))return namedPicture(npc,id.slice(6));
 return null;
}
function eightPicture(npc,source,d){
 if(!direction.includes(d))return null;
 const center=eightSourcePicture(npc,source),item=npc.portraitEightWay?.[source]?.[d];
 if(!center||item?.sourceSha256!==center.asset.slice(0,64)||!mediaAsset(item?.assetId,'.png'))return null;
 return {asset:item.assetId,path:'npcs/'+npc.id+'/assets/portraits/eight-way/'+source+'/'+d+'.png',ext:'.png'};
}
const productionVariants={original:'portrait',quarter:'quarter',pixel:'pixel'};
const spritePortraitStages=['sprite-quarter','sprite-pixel'];
const i2vPortraitVariants={...productionVariants,...Object.fromEntries(spritePortraitStages.map(stage=>[stage,stage]))};
function spritePortraitBinding(item,officialRequestId,parents,path){
 if(item?.officialRequestId!==officialRequestId||!mediaAsset(item?.assetId,'.png')||
    ![item.width,item.height].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=1024)||
    !parents.some(parent=>parent?.asset.slice(0,64)===item.sourceSha256))return null;
 const original=parents[0];
 if(!(item.width===448&&item.height===352)&&(!original||original.asset.slice(0,64)!==item.sourceSha256||
    item.width!==Math.floor((original.width+2)/4)||item.height!==Math.floor((original.height+2)/4)))return null;
 return {asset:item.assetId,path,ext:'.png',width:item.width,height:item.height};
}
function productionPicture(npc,key,d,stage){
 if(!['center',...direction].includes(d))return null;
 if(spritePortraitStages.includes(stage)){
  if(d==='e'||d==='w')return null;
  const center=namedPicture(npc,key),officialRequestId=center&&npc.namedPortraits[key].officialRequestId;
  if(!officialRequestId)return null;
  const item=npc.portraitProduction?.[key]?.[d]?.[stage];
  const parents=[d==='center'?center:productionPicture(npc,key,d,'original'),productionPicture(npc,key,d,stage.slice(7))];
  return spritePortraitBinding(item,officialRequestId,parents,'npcs/'+npc.id+'/assets/portraits/production/'+key+'/'+d+'/'+stage+'.png');
 }
 if(!Object.hasOwn(productionVariants,stage)&&stage!=='pixel-source')return null;
 const center=namedPicture(npc,key),item=npc.portraitProduction?.[key]?.[d]?.[stage];
 if(!center||!item?.officialRequestId||item.officialRequestId!==npc.namedPortraits[key].officialRequestId||
     !mediaAsset(item.assetId,'.png')||!Number.isSafeInteger(item.width)||!Number.isSafeInteger(item.height))return null;
 return {asset:item.assetId,path:'npcs/'+npc.id+'/assets/portraits/production/'+key+'/'+d+'/'+stage+'.png',ext:'.png',width:item.width,height:item.height};
}
const expansionVariants={...productionVariants,'pixel-source':'pixel-source'};
const expansionDirections=['center',...direction.filter(d=>d!=='e'&&d!=='w')];
function portraitExpansionGroup(npc,source){
 if(typeof source!=='string'||!/^(?:standard-(?:representative|idle|combat)|named-[a-z0-9][a-z0-9_-]{0,47})$/u.test(source))return null;
 const center=eightSourcePicture(npc,source),groups=npc.portraitExpansions;
 const group=Object.hasOwn(groups??{},source)?groups[source]:null;
 return center&&group?.sourceSha256===center.asset.slice(0,64)&&id(group.officialRequestId)?group:null;
}
function expansionPicture(npc,source,d,stage,group=portraitExpansionGroup(npc,source)){
 if(!group||!expansionDirections.includes(d))return null;
 if(spritePortraitStages.includes(stage)){
  const item=group.directions?.[d]?.[stage];
  const parents=[d==='center'?eightSourcePicture(npc,source):expansionPicture(npc,source,d,'original',group),
   expansionPicture(npc,source,d,stage.slice(7),group)];
  return spritePortraitBinding(item,group.officialRequestId,parents,'npcs/'+npc.id+'/assets/portraits/expansions/'+source+'/'+d+'/'+stage+'.png');
 }
 if(!Object.hasOwn(expansionVariants,stage)||d==='center'&&stage==='original')return null;
 const staged=group.directions?.[d];
 const chain=d==='center'?['quarter','pixel-source','pixel']:['original','quarter','pixel-source','pixel'];
 let pin=group.sourceSha256,item;
 for(const step of chain){
  item=staged?.[step];
  if(!item||item.officialRequestId!==group.officialRequestId||item.sourceSha256!==pin||
     !mediaAsset(item.assetId,'.png')||!Number.isSafeInteger(item.width)||item.width<1||
     !Number.isSafeInteger(item.height)||item.height<1)return null;
  if(step===stage)break;
  pin=item.assetId.slice(0,64);
 }
 return {asset:item.assetId,path:'npcs/'+npc.id+'/assets/portraits/expansions/'+source+'/'+d+'/'+stage+'.png',
  ext:'.png',width:item.width,height:item.height};
}
const sixRawDirections=['n','ne','se','s','sw','nw'];
function sixRawPicture(npc,oid,source,d){
 if(!/^request\.official\.[a-f0-9]{64}$/u.test(oid)||! /^(?:standard-(?:representative|idle|combat)|named-[a-z0-9][a-z0-9_-]{0,47})$/u.test(source)||!sixRawDirections.includes(d))return null;
 const group=npc.portraitRawExpansions?.[oid]?.[source],item=group?.directions?.[d];
 if(!hash(group?.sourceSha256)||!mediaAsset(item?.assetId,'.png')||
    ![item.width,item.height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=4096)||item.width*item.height>8388608)return null;
 return {asset:item.assetId,path:'npcs/'+npc.id+'/assets/portraits/raw-expansions/'+oid+'/'+source+'/'+d+'.png',
  ext:'.png',width:item.width,height:item.height,sourceSha256:group.sourceSha256};
}
const i2vDirections={n:'북',ne:'북동',se:'남동',s:'남',sw:'남서',nw:'북서'};
const i2vRoot=npc=>'npcs/'+npc.id+'/i2v-animations/';
async function i2vItem(project,npc,key){
 if(!npcI2vResultId.test(key))return null;
 const root=i2vRoot(npc)+key+'/',row=await readReplicaObject(project,root+'metadata.json');
 const portrait=npcI2vPortraitInfo(row?.portrait,npc.id);
 if(row?.schemaVersion!=='ngs.npc-animation-i2v-result.v1'||row.officialRequestId!==key||row.npcId!==npc.id||
    row.projectId!=='binari'||!hash(row.sha256)||row.mimeType!=='video/mp4'||!Number.isSafeInteger(row.bytes)||row.bytes<24||row.bytes>mediaLimit||
    !portrait||!hash(row.portrait?.sha256)||
    typeof row.name!=='string'||typeof row.motionPrompt!=='string'||typeof row.publishedAt!=='string')return null;
 return {row,portrait,video:{asset:row.sha256+'.mp4',path:root+'video.mp4',ext:'.mp4'}};
}
async function i2vCatalog(project,npc,markPartial){
 const root=i2vRoot(npc);let listing;
 try{listing=await project.listFiles(root.slice(0,-1));}catch{markPartial();return [];}
 const files=new Set(listing.map(row=>row.path));
 const keys=[...new Set([...files].flatMap(path=>{
  if(typeof path!=='string'||!path.startsWith(root))return [];
  const [key,file,...more]=path.slice(root.length).split('/');
  return !more.length&&file==='metadata.json'&&npcI2vResultId.test(key)?[key]:[];
 }))];
 const rows=(await sequenceMap(keys,async key=>{
  const item=await i2vItem(project,npc,key);
  if(!item||!files.has(item.video.path)){markPartial();return null;}
  const {row,video,portrait}=item;
  const label=eightSourcePicture(npc,portrait.sourceId)?.name??portrait.sourceId;
  return {id:key,npcId:npc.id,name:row.name,fps:npcI2vFps.includes(row.fps)?row.fps:16,steps:npcI2vSteps.includes(row.steps)?row.steps:4,frameCount:npcI2vFrameCounts.includes(row.frameCount)?row.frameCount:(npcI2vFps.includes(row.fps)?row.fps:16)+1,motionPrompt:row.motionPrompt,portrait:{...row.portrait,...portrait},publishedAt:row.publishedAt,...(Number.isSafeInteger(row.seed)&&row.seed>=0&&row.seed<2**48?{seed:row.seed}:{}),
    sha256:row.sha256,...(Number.isSafeInteger(row.width)&&Number.isSafeInteger(row.height)&&row.width>0&&row.height>0&&row.width<=512&&row.height<=512?{width:row.width,height:row.height}:{}),sourceLabel:label,directionLabel:i2vDirections[portrait.direction],url:url(npc.id,'i2v-video/'+key,video)};
 })).filter(Boolean);
 return rows.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)||a.id.localeCompare(b.id));
}

const spriteRoot=npc=>'npcs/'+npc.id+'/spritesheets/';
async function spriteItem(project,npc,key,direction){
 if(!npcSpriteId.test(key)||!npcSpriteDirections.includes(direction))return null;
 const root=spriteRoot(npc)+key+'/'+direction+'/';
 const legacy=await readReplicaObject(project,root+'metadata.json');
 const parsed=validNpcSpriteResult(legacy,{npc:npc.id,key,direction,mediaLimit})?
  [[legacy,root]]:
  (await Promise.all(['quarter','pixel','source'].map(async variant=>{
   const dir=root+variant+'/',row=await readReplicaObject(project,dir+'metadata.json');
   return validNpcSpriteResult(row,{npc:npc.id,key,direction,mediaLimit})&&row.variants.length===1&&row.variants[0]===variant?[row,dir]:null;
  }))).filter(Boolean);
 if(!parsed.length)return null;
 const [row]=parsed[0];
 if(parsed.some(([p])=>p.name!==row.name||p.portraitName!==row.portraitName||p.motionPrompt!==row.motionPrompt||p.v2vItemId!==row.v2vItemId))return null;
 const artifacts=Object.fromEntries(parsed.flatMap(([row,dir])=>row.variants.map(variant=>{
  const info=row.artifacts[variant],split=dir!==root;
  if(split&&row.v2vItemId&&Array.isArray(info.scaleLevels)){
   const bound=(f,path)=>({asset:f.sha256+'.png',path:path+'-'+f.sha256+'.png',ext:'.png'});
   const levels=info.scaleLevels.map(({scale,width,height,preview,frames})=>{
    const root=dir+'scales/'+scale+'/';
    return {scale,width,height,preview:bound(preview,root+'preview'),frames:frames.map((f,i)=>bound(f,root+'frame-'+i))};
   });
   const {scaleLevels,...shape}=info;
   return [variant,{info:shape,levels}];
  }
  if(split&&Array.isArray(info.frames)){
   const layer=variant==='pixel'?'pixel':'raw',folderPath=dir+'frames';
   const frames=info.frames.map((f,i)=>({sha256:f.sha256,bytes:f.bytes,
    editBasis:f.edit??{revision:1,officialRequestId:key},
    binding:{asset:f.sha256+'.png',path:folderPath+'/'+layer+'-'+i+'.png',ext:'.png'}}));
   const {sourceSheet,...frameInfo}=info;
   const source=sourceSheet?{...sourceSheet,columns:info.columns,rows:info.rows,frameCount:info.columns*info.rows,
    binding:{asset:sourceSheet.sha256+'.png',path:dir+'source-sheet.png',ext:'.png'}}:null;
   return [variant,{info:{...frameInfo,...(source?{autoUpscaled:true}:{}),frameFolders:[{layer,folderPath}]},frames,source}];
  }
  const edit=split&&row.edit&&Number.isSafeInteger(row.edit.revision)&&row.edit.revision>=2&&npcSpriteId.test(row.edit.officialRequestId)?row.edit:null;
  const binding={asset:info.sha256+'.png',path:dir+variant+(edit?'-'+info.sha256:'')+'.png',ext:'.png'};
  return [variant,{info,binding}];
 })));
 return {row:{...row,variants:Object.keys(artifacts)},artifacts};
}
async function spriteCatalog(project,npc,markPartial){
 const root=spriteRoot(npc);let listing;
 try{listing=await project.listFiles(root.slice(0,-1));}catch{markPartial();return [];}
 const files=new Set(listing.map(row=>row.path));
 const candidates=[...files].flatMap(path=>{
  if(typeof path!=='string'||!path.startsWith(root))return [];
  const [key,direction,leaf,file,...more]=path.slice(root.length).split('/');
  return !more.length&&(leaf==='metadata.json'&&!file||['quarter','pixel','source'].includes(leaf)&&file==='metadata.json')&&npcSpriteId.test(key)&&npcSpriteDirections.includes(direction)?[key+'/'+direction]:[];
 });
 const items=[...new Set(candidates)].map(key=>key.split('/')).sort(([ak,ad],[bk,bd])=>ak.localeCompare(bk)||npcSpriteDirections.indexOf(ad)-npcSpriteDirections.indexOf(bd));
 const parsed=await sequenceMap(items,async ([key,direction])=>{
  const item=await spriteItem(project,npc,key,direction);
  if(!item){markPartial();return null;}
  const artifacts=Object.fromEntries(Object.entries(item.artifacts).filter(([,x])=>{
   const present=x.levels?x.levels.every(l=>files.has(l.preview.path)&&l.frames.every(f=>files.has(f.path))):x.frames?x.frames.every(f=>files.has(f.binding.path)):files.has(x.binding.path);
   if(!present)markPartial();
   return present;
  }));
  const variants=Object.keys(artifacts);
  return variants.length?[key,direction,{row:{...item.row,variants},artifacts}]:null;
 });
 const groups=new Map(),invalid=new Set();
 for(const found of parsed.filter(Boolean)){
  const [key,direction,{row,artifacts}]=found;
  if(!groups.has(key))groups.set(key,{id:key,npcId:npc.id,name:row.name,portraitName:row.portraitName,
   portraitLabel:eightSourcePicture(npc,row.portraitName)?.name??row.portraitName,variants:row.variants,
   motionPrompt:row.motionPrompt,...(row.upscaleSource?{upscaleSource:row.upscaleSource}:{}),...(row.v2vItemId?{v2vItemId:row.v2vItemId}:{}),publishedAt:row.publishedAt,directions:[]});
  const group=groups.get(key);
  if(group.name!==row.name||group.portraitName!==row.portraitName||group.motionPrompt!==row.motionPrompt||group.v2vItemId!==row.v2vItemId){
   invalid.add(key);markPartial();continue;
  }
  group.variants=[...new Set([...group.variants,...row.variants])];
  const base=artifacts.quarter?.source;
  if(base&&!files.has(base.binding.path))markPartial();
  const sourceSheet=base&&files.has(base.binding.path)?{
   width:base.width,height:base.height,columns:base.columns,rows:base.rows,frameCount:base.frameCount,
   url:url(npc.id,['spritesheet',key,direction,'source'].join('/'),base.binding)
  }:null;
  group.directions.push({direction,...(sourceSheet?{sourceSheet}:{}),artifacts:Object.fromEntries(Object.entries(artifacts).map(([variant,{info,binding,frames,levels}])=>
   [variant,levels?{...info,scaleLevels:levels.map(({scale,width,height,preview,frames})=>({
    scale,width,height,previewUrl:url(npc.id,['sprite-scale-preview',key,direction,variant,scale].join('/'),preview),
    frames:frames.map((f,i)=>({sha256:f.asset.slice(0,64),url:url(npc.id,['sprite-scale-frame',key,direction,variant,scale,i].join('/'),f)})),
   }))}:frames?{...info,frames:frames.map(({binding,...f},i)=>({...f,url:url(npc.id,['sprite-frame',key,direction,variant,i].join('/'),binding)}))}:
    {...info,url:url(npc.id,['spritesheet',key,direction,variant].join('/'),binding)}]))});
  if(Date.parse(group.publishedAt)<Date.parse(row.publishedAt))group.publishedAt=row.publishedAt;
 }
 return [...groups.values()].filter(row=>!invalid.has(row.id)).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.id.localeCompare(b.id));
}

async function detail(project,npc,markPartial){
 const np=npc.id,[planning,materialized]=await Promise.all([planningDocuments(project,npc,markPartial),mediaInventory(project,np)]);
 const portraits=[],portraitReferences=[],eightWayReferences=[];
 for(const key of Object.keys(npc.namedPortraits??{})){
  const binding=namedPicture(npc,key),locator='named-portrait/'+key;
  if(!materialized(binding)){markPartial();continue;}
  const reference={key,name:binding.name,assetId:binding.asset,url:url(np,locator,binding)};
  portraitReferences.push(reference);
  eightWayReferences.push({id:'named-'+key,name:reference.name,sha256:binding.asset.slice(0,64)});
  portraits.push({id:locator,label:binding.name,posePreset:'named-'+key,portraitKey:key,portraitName:binding.name,
   referenceType:'portrait',direction:'center',production:Object.hasOwn(npc.portraitProduction??{},key),url:reference.url});
  for(const d of ['center',...direction])for(const [stage,ref] of Object.entries(i2vPortraitVariants)){
   const produced=productionPicture(npc,key,d,stage);
   if(!produced){
    if(d!=='e'&&d!=='w'&&spritePortraitStages.includes(stage)&&Object.hasOwn(npc.portraitProduction?.[key]?.[d]??{},stage))markPartial();
    continue;
   }
   if(!materialized(produced)){markPartial();continue;}
   const short=['portrait-production',key,d,stage].join('/');
   portraits.push({id:short,label:binding.name,posePreset:'named-'+key,portraitKey:key,portraitName:binding.name,
    referenceType:ref,direction:d,production:true,width:produced.width,height:produced.height,url:url(np,short,produced)});
  }
 }
 for(const pos of pose)for(const ref of Object.keys(portraitSlots)){
  const locator=['portrait',pos,ref].join('/');
  const binding=picture(npc,pos,ref);
  if(npc.portraitSets?.[pos]?.[portraitSlots[ref]]&&!materialized(binding))markPartial();
  if(materialized(binding)&&ref==='portrait')
   eightWayReferences.push({id:'standard-'+pos,name:pos==='idle'?'아이들':poseLabel[pos],sha256:binding.asset.slice(0,64)});
  if(materialized(binding))portraits.push({id:locator,label:poseLabel[pos]+' '+portraitLabel[ref],
   posePreset:pos,referenceType:ref,url:url(np,locator,binding)});
 }
 for(const source of eightWayReferences)for(const d of direction){
  const binding=eightPicture(npc,source.id,d);
  if(!binding)continue;
  if(!materialized(binding)){markPartial();continue;}
  const locator=['eight-way',source.id,d].join('/');
  const pos=source.id.startsWith('standard-')?source.id.slice(9):source.id;
  portraits.push({id:locator,label:source.name+' '+d.toUpperCase(),posePreset:pos,portraitName:source.name,
   referenceType:'portrait',direction:d,url:url(np,locator,binding)});
 }
 for(const [pos,ref,d] of tokens(npc.poseViewKeys,3)){
  const locator=['pose',pos,ref,d].join('/');
  const binding=await view(project,npc,pos,ref,d);
  if(!materialized(binding))markPartial();
  if(materialized(binding))portraits.push({id:locator,label:poseLabel[pos]+' '+d.toUpperCase(),
   posePreset:pos,referenceType:ref,direction:d,url:url(np,locator,binding)});
 }
 const rawSixWay=[];
 for(const [oid,sources] of Object.entries(npc.portraitRawExpansions??{}).reverse())for(const sourceId of Object.keys(sources??{})){
  const source=eightWayReferences.find(x=>x.id===sourceId),posePreset='six-original/'+oid+'/'+sourceId;
  const portraitName=(source?.name??sourceId)+' · 6방향 원본 · '+oid.slice(-8);
  const views=sixRawDirections.flatMap(direction=>{
   const binding=sixRawPicture(npc,oid,sourceId,direction);
   if(!binding)return [];
   if(!materialized(binding)){markPartial();return [];}
   const locator=['portrait-six-original',oid,sourceId,direction].join('/');
   return [{id:locator,label:portraitName,posePreset,portraitName,referenceType:'portrait',direction,
    width:binding.width,height:binding.height,sourceSha256:binding.sourceSha256,url:url(np,locator,binding)}];
  });
  if(!views.length)continue;
  const center=eightSourcePicture(npc,sourceId);
  if(center&&source?.sha256===views[0].sourceSha256&&materialized(center)){
   const locator=sourceId.startsWith('named-')?'named-portrait/'+sourceId.slice(6):'portrait/'+sourceId.slice(9)+'/portrait';
   views.unshift({id:locator,label:portraitName,posePreset,portraitName,referenceType:'portrait',direction:'center',
    url:url(np,locator,center)});
  }
  rawSixWay.push(...views);
 }
 const portraitExpansionStates=[],i2vPortraits=[];
 for(const source of eightWayReferences){
  const group=portraitExpansionGroup(npc,source.id);
  if(!group){
   if(source.id.startsWith('named-')){
    const key=source.id.slice(6);
    for(const d of Object.keys(i2vDirections))for(const [stage,ref] of Object.entries(i2vPortraitVariants)){
     const binding=productionPicture(npc,key,d,stage);
     if(!materialized(binding))continue;
     const locator=['portrait-production',key,d,stage].join('/');
     i2vPortraits.push({id:locator,sourceId:source.id,referencePath:binding.path,stage,portraitName:source.name,direction:d,referenceType:ref,
      sha256:binding.asset.slice(0,-4),width:binding.width,height:binding.height,url:url(np,locator,binding)});
    }
   }
   // Historical all-in-one named requests can be reviewed without regenerating.
   if(source.id.startsWith('named-')){
    const key=source.id.slice(6),named=Object.hasOwn(npc.namedPortraits??{},key)?npc.namedPortraits[key]:null;
    const old=npc.portraitProduction?.[key];
    if(named?.officialRequestId&&old){
     const complete=expansionDirections.every(d=>Object.keys(expansionVariants).every(stage=>{
      if(d==='center'&&stage==='original')return true;
      const binding=productionPicture(npc,key,d,stage);
      return binding&&old[d]?.[stage]?.officialRequestId===named.officialRequestId&&materialized(binding);
     }));
     portraitExpansionStates.push({sourceId:source.id,sourceSha256:source.sha256,officialRequestId:named.officialRequestId,complete});
    }
   }
   continue;
  }
  const pos=source.id.startsWith('standard-')?source.id.slice(9):source.id,expanded=[];
  let complete=true;
  for(const d of expansionDirections)for(const [stage,ref] of Object.entries(expansionVariants)){
   if(d==='center'&&stage==='original')continue;
   const binding=expansionPicture(npc,source.id,d,stage,group);
   if(!materialized(binding)){complete=false;continue;}
   const locator=['portrait-expansion',source.id,d,stage].join('/');
   expanded.push({id:locator,referencePath:binding.path,label:source.name,posePreset:pos,portraitName:source.name,
    referenceType:ref,direction:d,production:true,expansion:true,sha256:binding.asset.slice(0,-4),width:binding.width,height:binding.height,url:url(np,locator,binding)});
  }
  portraitExpansionStates.push({sourceId:source.id,sourceSha256:group.sourceSha256,officialRequestId:group.officialRequestId,complete,
   ...(complete&&!Object.hasOwn(group.directions??{},'e')&&!Object.hasOwn(group.directions??{},'w')?{repairable:true}:{})});
  for(const d of expansionDirections)for(const stage of spritePortraitStages){
   if(!Object.hasOwn(group.directions?.[d]??{},stage))continue;
   const binding=expansionPicture(npc,source.id,d,stage,group);
   if(!materialized(binding)){markPartial();continue;}
   const locator=['portrait-expansion',source.id,d,stage].join('/');
   const row={id:locator,referencePath:binding.path,label:source.name,posePreset:pos,portraitName:source.name,
    referenceType:stage,direction:d,production:true,expansion:true,sha256:binding.asset.slice(0,-4),
    width:binding.width,height:binding.height,url:url(np,locator,binding)};
   portraits.push(row);
   if(Object.hasOwn(i2vDirections,d)&&source.id!=='standard-representative')i2vPortraits.push({...row,sourceId:source.id,stage});
  }
  if(source.id!=='standard-representative')i2vPortraits.push(...expanded.flatMap(row=>{
   const [,sourceId,d,stage]=row.id.split('/');
   return Object.hasOwn(i2vDirections,d)&&Object.hasOwn(productionVariants,stage)?[{...row,sourceId,stage}]:[];
  }));
  if(complete)portraits.push(...expanded);
  else markPartial();
 }
 const animations=(await sequenceMap(tokens(npc.animationSlotKeys,3),async ([pos,preset,d])=>{
  const binding=await video(project,npc,pos,preset,d);
  if(!materialized(binding))markPartial();
  return materialized(binding)?[{posePreset:pos,presetId:preset,direction:d,fps:binding.fps,frameCount:binding.frameCount,
   url:url(np,['animation',pos,preset,d].join('/'),binding)}]:[];
 })).flat();
 const frameSets=(await sequenceMap(tokens(npc.animationFrameSetKeys,2).slice(0,24),async ([pos,preset])=>{
  const set=await frameSet(project,npc,pos,preset);
  if(!set)markPartial();
  const directions=direction.flatMap(d=>{
   const row=sequence(set,d);
   if(!row){if(set?.directions?.[d])markPartial();return [];}
   const frames=row.frames.map((_,index)=>{
    const layerUrl=layer=>{
     const binding=frame(set,d,row,index,layer);
     if(binding&&!materialized(binding))markPartial();
     return materialized(binding)?url(np,['frame',pos,preset,d,String(index),layer].join('/'),binding):null;
    };
    return {index,pixelUrl:layerUrl('pixel'),rawUrl:layerUrl('raw'),alphaUrl:layerUrl('alpha')};
   });
   return frames.every(f=>f.pixelUrl)?[{direction:d,fps:row.fps,frameCount:row.frameCount,frames,
    frameFolders:[frameFolder(frame(set,d,row,0,'pixel'),'pixel')].filter(Boolean)}]:[];
  });
  return directions.length?[{posePreset:pos,presetId:preset,directions}]:[];
 })).flat();
 const [legacyFrames,animationCatalog,i2vAnimations,spriteAnimations]=await Promise.all([
  nativeFrameSets(project,npc,frameSets,materialized,markPartial),namedAnimationCatalog(project,npc,markPartial),i2vCatalog(project,npc,markPartial),spriteCatalog(project,npc,markPartial),
 ]);
 return {npc:pick(npc,npcKeys),planning,portraits,portraitReferences,eightWayReferences,portraitExpansionStates,rawSixWay,animations,frameSets:legacyFrames,animationCatalog,i2vAnimations,i2vPortraits,spriteAnimations};
}
async function designManifest(project,owner){
 const manifest=await readReplicaObject(project,'npcs/'+owner+'/design/metadata.json',256*1024);
 if(manifest!==null&&!validNpcDesignRows(manifest,owner))throw unavailable();
 return manifest;
}
function designBinding(npc,row,mode){
 return {asset:row.sha256+'.png',path:'npcs/'+npc.id+'/design/'+(mode==='original'?'original':'variants/'+row.id)+'/image.png',ext:'.png'};
}
async function designDetail(project,npc){
 const m=await designManifest(project,npc.id);
 if(!m){
  const older=picture(npc,'representative','portrait');
  return {original:older?{id:'original',sha256:older.asset.slice(0,64),name:'기존 대표 이미지',url:url(npc.id,'portrait/representative/portrait',older),legacy:true}:null,variants:[],needsMigration:!!older};
 }
 const view=(row,mode)=>({id:row.id,sha256:row.sha256,name:row.name,
  url:url(npc.id,mode==='original'?'design/original':'design/variant/'+row.id,designBinding(npc,row,mode)),
  ...(row.locked===true?{locked:true}:{}),...(row.source?{source:row.source}:{}),
  ...(m.legacy||row.legacy?{legacy:true}:{})});
 return {original:view(m.original,'original'),variants:m.variants.map(row=>view(row,'variant'))};
}

async function media(project,npc,locator,sha256,mediaCache=false){
 const fields=locator.split('/'),[kind,pos,a,b,c,d]=fields;
 let source;
 if(kind==='design'&&(pos==='original'&&fields.length===2||pos==='variant'&&fields.length===3&&npcDesignVariantId(a))){
  const m=await designManifest(project,npc.id);
  const row=pos==='original'?m?.original:m?.variants.find(x=>x.id===a);
  if(row)source=designBinding(npc,row,pos);
 }
 if(kind==='spritesheet'&&fields.length===4){
  const item=await spriteItem(project,npc,pos,a);
  if(item&&b==='source')source=item.artifacts.quarter?.source?.binding;
  else if(item&&Object.hasOwn(item.artifacts,b))source=item.artifacts[b].binding;
 }
 if(kind==='sprite-frame'&&fields.length===5&&npcSpriteFrameIndex.test(c)){
  const item=await spriteItem(project,npc,pos,a);
  if(item&&Object.hasOwn(item.artifacts,b))source=item.artifacts[b].frames?.[Number(c)]?.binding;
 }
 const scaleFrame=kind==='sprite-scale-frame'&&fields.length===6&&npcSpriteFrameIndex.test(d);
 const scalePreview=kind==='sprite-scale-preview'&&fields.length===5;
 if((scaleFrame||scalePreview)&&npcSpriteScaleTiers.map(String).includes(c)){
  const item=await spriteItem(project,npc,pos,a);
  const level=item&&Object.hasOwn(item.artifacts,b)?item.artifacts[b].levels?.find(l=>l.scale===Number(c)):null;
  source=scaleFrame?level?.frames[Number(d)]:level?.preview;
 }
 if(kind==='i2v-video'&&fields.length===2)source=(await i2vItem(project,npc,pos))?.video;
 if(kind==='portrait-six-original'&&fields.length===4)source=sixRawPicture(npc,pos,a,b);
 if(kind==='portrait-expansion'&&fields.length===4)source=expansionPicture(npc,pos,a,b);
 if(kind==='portrait-production'&&fields.length===4)source=productionPicture(npc,pos,a,b);
 if(kind==='eight-way'&&fields.length===3)source=eightPicture(npc,pos,a);
 if(kind==='named-portrait'&&fields.length===2)source=namedPicture(npc,pos);
 if(kind==='portrait'&&fields.length===3)source=picture(npc,pos,a);
 if(kind==='pose'&&fields.length===4&&tokens(npc.poseViewKeys,3).some(k=>k.join('/')===pos+'/'+a+'/'+b))source=await view(project,npc,pos,a,b);
 if(kind==='animation'&&fields.length===4&&tokens(npc.animationSlotKeys,3).some(k=>k.join('/')===pos+'/'+a+'/'+b))source=await video(project,npc,pos,a,b);
 if(kind==='frame'&&fields.length===6&&/^(?:0|[1-9][0-9]{0,2})$/.test(c)&&tokens(npc.animationFrameSetKeys,2).some(k=>k.join('/')===pos+'/'+a)){
  const set=await frameSet(project,npc,pos,a);
  source=frame(set,b,sequence(set,b),Number(c),d);
 }
 if(kind==='native-frame'&&fields.length===6&&nativeAddress(pos,a,b)&&Object.hasOwn(nativeFiles,d)&&/^(?:0|[1-9][0-9]{0,2})$/.test(c))
  source=nativeFrame(await nativeTrack(project,npc,pos,a,b,undefined,d),Number(c),d);
 if(kind==='named-animation-frame'&&fields.length===5&&/^(?:0|[1-9][0-9]{0,2})$/u.test(b)){
  const item=namedAnimation(npc,pos);
  if(item)source=namedAnimationFrame(await namedAnimationTrack(project,npc,item,a,c),a,c,Number(b));
 }
 if(!source)throw missing();
 if(source.asset.slice(0,64)!==sha256)throw fault('NPC_WORKSPACE_MEDIA_CHANGED',409);
 const mime=source.ext==='.png'?'image/png':'video/mp4';
 // Sprite atlases use the normal hash-verified reader; the portrait cache only accepts its own paths.
 if(kind!=='design'&&kind!=='spritesheet'&&kind!=='sprite-frame'&&!scaleFrame&&!scalePreview&&mediaCache&&mime==='image/png'&&typeof project.readVerifiedPng==='function'){
  const verified=await project.readVerifiedPng(source.path,sha256,mediaLimit);
  if(verified===null)throw missing();
  if(verified!==undefined)return {bytes:verified,mime};
 }
 const bytes=await project.readBytes(source.path,kind==='design'?designMediaLimit:scaleFrame?npcSpriteScaleMediaLimit:mediaLimit);
 if(!bytes)throw missing();
 if(await hashReplicaBytes(bytes)!==source.asset.slice(0,64)||
    mime==='image/png'&&!bytesMatch(bytes,pngHead)||
    mime==='video/mp4'&&!bytesMatch(bytes,mp4Head,4))throw unavailable();
 return {bytes,mime};
}
const mediaFolderParts=Object.freeze({
 design:['design'],
 portraits:['assets/portraits','pose-views','assets/pose-views'],
 animations:['spritesheets','i2v-animations','animation-frames','assets/animation-frames',
  ...Object.values(nativeFiles).flatMap(([dir])=>[dir,'assets/'+dir])],
});
function mediaScopes(projectId,npcId){
 const base=projectId+'/npcs/'+npcId+'/';
 return Object.fromEntries(Object.entries(mediaFolderParts).map(([key,values])=>[key,values.map(value=>base+value)]));
}
export function isOptionalNpcMediaScope(scope){
 const [project,folder,npc,...rest]=scope.split('/');
 return id(project)&&folder==='npcs'&&id(npc)&&rest.length>0
  &&Object.values(mediaFolderParts).some(values=>values.includes(rest.join('/')));
}
export async function npcWorkspaceRead({openProject,query,authorize,mediaCache=false}){
 const projectId=query.get('projectId'),npcId=query.get('npcId'),locator=query.get('media'),sha256=query.get('sha256'),keys=[...query.keys()];
 if(keys.length!==new Set(keys).size||keys.some(k=>!['projectId','npcId','media','sha256'].includes(k))||!id(projectId)||
   npcId!==null&&!id(npcId)||(locator===null)!==(sha256===null)||
   locator!==null&&(!npcId||!split(locator,locator.split('/').length)||sha256.length!==64||!/^[a-f0-9]{64}$/.test(sha256)))throw invalid();
 await authorize(projectId);
 if(projectId!=='binari')throw missing();
 const project=await openProject(projectId);
 const cache=locator===null?project?.npcCache:null;
 let generation;
 if(cache){
  try{
   generation=await cache.version();
   if(generation!==null){
    const cached=await cache.read(npcId,generation);
    const hit=cached?.view===(npcId===null?rosterCacheView:detailCacheView)?cached.data:null;
    if(hit?.projectId===projectId&&Array.isArray(hit.npcs)&&
       (npcId===null?!Object.hasOwn(hit,'npc'):hit.npc?.id===npcId&&Object.hasOwn(hit,'design'))&&
       await cache.version()===generation)return {json:hit};
   }
  }catch{generation=null;} // Cache is optional; source reads still carry normal errors.
 }
 const index=project?await readReplicaObject(project,'npcs/meta/content.json'):null;
 const actId=id(index?.actId)?index.actId:null;
 const allowed=ids(index?.characterOrder);
 const one=async np=>{
  const row=await readReplicaObject(project,'npcs/'+np+'/metadata.json');
  return row?.id===np?row:null;
 };
 if(locator!==null){
  const selected=allowed.includes(npcId)&&await one(npcId);
  if(!selected)throw missing();
  return media(project,selected,locator,sha256,mediaCache);
 }
 const roster=(await sequenceMap(allowed,one)).filter(Boolean);
 const base={projectId,actId,chapters:[...new Set(roster.flatMap(row=>ids(row.chapters)))].map(id=>({id,label:id})),
  npcs:roster.map(row=>({id:row.id,name:string(row.name,row.id),role:string(row.role),kind:string(row.kind),
   status:string(row.status),actId:id(row.actId)?row.actId:actId,chapters:ids(row.chapters),scope:projectId+'/npcs/'+row.id,
   ...(picture(row,'representative','portrait')?{representativePortraitSha256:row.portraitSets.representative.portraitAssetId.slice(0,64)}:{}),
   ...(typeof row.creationBasis?.requestId==='string'&&/^workflow\.task\.[a-f0-9]{64}$/u.test(row.creationBasis.requestId)?
    {creationTaskId:row.creationBasis.requestId}:{})}))};
 let full=Array.isArray(index?.characterOrder)&&roster.length===allowed.length;
 const markPartial=()=>{full=false;};
 let json=base;
 if(npcId){
  const npc=roster.find(row=>row.id===npcId);
  if(!npc)throw missing();
  json={...base,...await detail(project,npc,markPartial),design:await designDetail(project,npc).catch(()=>{markPartial();return {original:null,variants:[],unavailable:true};}),mediaScopes:mediaScopes(projectId,npcId)};
 }
 if(cache&&generation!=null&&full){
  try{await cache.store(npcId,generation,{view:npcId===null?rosterCacheView:detailCacheView,data:json});}catch{/* A cache write must not fail the authorized read. */}
 }
 return {json};
}
