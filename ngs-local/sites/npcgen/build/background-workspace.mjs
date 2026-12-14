import {cinematicSequencePrefix,cinematicArchivePath,validCinematicArchive,validCinematicSequenceResult,validBackgroundResult,backgroundVariantSchema,backgroundVariantVisible,isBackgroundVisionNormal,backgroundAnimationSchema,splitBackgroundAnimationSchema,backgroundSourceByteLimit,isBackgroundQhd,cinematicFolderCatalogPath,validCinematicFolderCatalog,cinematicBackgroundSequencePrefix} from './cinematic-sequence-contract.mjs';
import {backgroundIdFromRequest} from './map-contract.mjs';
import {isShortBackgroundLoop,validBackgroundLoopPlayback} from './cinematic-timeline.mjs';
import {cinematicHash,cinematicId} from './cinematic-contract.mjs';
import {hashReplicaBytes,readReplicaObject,replicaUnavailable} from './workspace-read-storage.mjs';
const root='cinematics/background-archive',failure=(message,status)=>Object.assign(Error(message),{status});
async function readBackgroundCatalog(p){
 const catalog=await readReplicaObject(p,root+'/meta/content.json');
 if(catalog===null)return null;
 const {schemaVersion,itemIds,entries}=catalog;
 if(schemaVersion!=='ngs.background-folder-catalog.v1'||!Array.isArray(itemIds)||itemIds.length>4096||
    !entries||typeof entries!=='object'||Array.isArray(entries)||Object.keys(entries).length!==itemIds.length||
    new Set(itemIds).size!==itemIds.length||!itemIds.every(id=>cinematicHash(id)&&Object.hasOwn(entries,id)&&cinematicHash(entries[id]?.sha256)))
  throw replicaUnavailable();
 return catalog;
}
const sourcePath=(sha,catalog,extension)=>root+'/'+sha+(catalog?'/source.':'.')+extension;
async function readBackgroundCreationOrder(p){
 const order=await readReplicaObject(p,root+'/meta/order.json',1024*1024);
 return order?.schemaVersion==='ngs.background-creation-order.v1'&&order.entries&&typeof order.entries==='object'&&!Array.isArray(order.entries)?order.entries:null;
}
async function record(p,sha,catalog,creationOrder=null){
 if(catalog&&!Object.hasOwn(catalog.entries,sha))return null;
 const path=sourcePath(sha,catalog,'json');
 let row;
 if(catalog){
  const bytes=await p.readBytes(path,4096);
  if(!(bytes instanceof Uint8Array)||bytes.length>4096||await hashReplicaBytes(bytes)!==catalog.entries[sha].sha256)throw replicaUnavailable();
  try{row=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw replicaUnavailable();}
 }else{
  row=await readReplicaObject(p,path,4096);
  if(row===null)return null;
 }
 if(!validBackgroundResult(row)||row.sha256!==sha)throw replicaUnavailable();
 const meta=await p.head(sourcePath(sha,catalog,'png'));
 if(!meta||meta.size!==row.bytes||meta.sha256!==undefined&&meta.sha256!==sha){
  if(catalog)throw replicaUnavailable();
  return null;
 }
 const time=catalog&&creationOrder&&Object.hasOwn(creationOrder,sha)?creationOrder[sha]:null;
 const publishedAtMs=time?.sha256===catalog?.entries[sha]?.sha256&&Number.isSafeInteger(time?.publishedAtMs)&&time.publishedAtMs>0?time.publishedAtMs:0;
 return {...row,...(publishedAtMs?{publishedAtMs}:{}),backgroundId:backgroundIdFromRequest(row.parentRequestId??row.officialRequestId),modifiedAtMs:Number.isSafeInteger(meta.modifiedAtMs)?meta.modifiedAtMs:0};
}
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const publicationId=async(id,key)=>'request.official.'+await hashReplicaBytes(encode([id,key]));
const suffix={original:' · 시네마틱 원본',draft:' · 픽셀 생성본',final:' · 픽셀 보정'};
function publicBackgrounds(rows,pairs=true){
 const originals=new Set(rows.flatMap(row=>row.cinematic?[row.cinematic.sha256]:[]));
 return rows.filter(row=>!row.title.endsWith(suffix.draft)&&(!pairs||!originals.has(row.sha256)));
}
const modernBackground=row=>row?.schemaVersion===backgroundVariantSchema;
const publicVariant=row=>({sha256:row.sha256,width:row.width,height:row.height});
export async function projectBackgrounds(rows){
 const sourceRows=rows.filter(modernBackground),families=new Map();
 const originalTimes=new Map(sourceRows.filter(row=>row.variant==='original'&&row.publishedAtMs)
  .map(row=>[row.parentRequestId,row.publishedAtMs]));
 for(const row of sourceRows){
  if(!backgroundVariantVisible(row))continue;
  const family=families.get(row.parentRequestId)??{};
  if(family[row.variant]&&family[row.variant].sha256!==row.sha256)throw replicaUnavailable();
  family[row.variant]=row;families.set(row.parentRequestId,family);
 }
 const modern=[];
 for(const {spiritual,pixel,original} of families.values()){
  if(!spiritual)continue;
  const safe=({sourceSha256,...rest})=>rest;
  if(isBackgroundVisionNormal(original)){
   if(pixel||spiritual.sourceSha256!==original.sha256||spiritual.width!==original.width||spiritual.height!==original.height||
     spiritual.title!==original.title.replace(/ · 비영안$/u,' · 영적 시야'))throw replicaUnavailable();
   modern.push({...safe(original),displayTitle:original.title.replace(/ · 비영안$/u,''),
    variants:{normal:publicVariant(original),spiritual:publicVariant(spiritual)}});
   continue;
  }
  if(!pixel)continue;
  modern.push({...safe(pixel),...(originalTimes.has(pixel.parentRequestId)?{publishedAtMs:originalTimes.get(pixel.parentRequestId)}:{}),displayTitle:pixel.title.replace(/ · 픽셀 보정$/u,''),
   variants:{pixel:publicVariant(pixel),spiritual:publicVariant(spiritual)}});
 }
 rows=rows.filter(row=>!modernBackground(row));
 const byRequest=new Map(rows.map(row=>[row.officialRequestId,row]));
 const paired=await Promise.all(rows.map(async row=>{
  if(!row.title.endsWith(suffix.final))return row;
  const title=row.title.slice(0,-suffix.final.length);
  const original=byRequest.get(await publicationId(row.officialRequestId,'background_cinematic_source'));
  const draft=byRequest.get(await publicationId(row.officialRequestId,'background_pixel_generate'));
  return {...row,...(original?.publishedAtMs?{publishedAtMs:original.publishedAtMs}:{}),displayTitle:title,cinematic:original?.title===title+suffix.original?original:null,
   draftAlias:draft?.title===title+suffix.draft?draft.sha256:null,pixel:row};
 }));
 return [...publicBackgrounds(paired),...modern].sort((a,b)=>(b.publishedAtMs??b.modifiedAtMs??0)-(a.publishedAtMs??a.modifiedAtMs??0)||
  a.title.localeCompare(b.title,'ko')||a.sha256.localeCompare(b.sha256));
}
async function allBackgrounds(p,catalog){
 let ids=catalog?.itemIds;
 if(!ids){
  const inventory=await p.listChildren(root);
  if(inventory.length>4096)throw replicaUnavailable();
  ids=inventory.filter(x=>x.kind==='file'&&x.name.endsWith('.json')&&cinematicHash(x.name.slice(0,-5))).map(x=>x.name.slice(0,-5));
 }
 const backgrounds=[],creationOrder=catalog?await readBackgroundCreationOrder(p):null;
 for(let i=0;i<ids.length;i+=12)backgrounds.push(...(await Promise.all(ids.slice(i,i+12).map(id=>record(p,id,catalog,creationOrder)))).filter(Boolean));
 return backgrounds.sort((a,b)=>b.modifiedAtMs-a.modifiedAtMs||a.title.localeCompare(b.title,'ko')||a.sha256.localeCompare(b.sha256));
}
export async function admitBackgroundSceneReference(p,sha){
 const catalog=await readBackgroundCatalog(p),row=await record(p,sha,catalog);
 const missing=()=>failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
 if(!row||row.title.endsWith(suffix.draft))throw missing();
 if(backgroundVariantVisible(row))return;
 // Permit an exact stored original only for generation. Neither public image
 // reads nor motion reference selection gain access to hidden variants.
 const parent=row.parentRequestId;
 if(row.variant!=='original'||row.officialRequestId!==await publicationId(parent,'background_original'))throw missing();
 const family=(await allBackgrounds(p,catalog)).filter(v=>modernBackground(v)&&v.parentRequestId===parent);
 const has=(variant,officialRequestId,sourceSha256)=>family.filter(v=>
  v.variant===variant&&v.officialRequestId===officialRequestId&&v.sourceSha256===sourceSha256);
 const spiritual=has('spiritual',await publicationId(parent,'background_spiritual'),sha);
 const draft=has('pixel-draft',await publicationId(parent,'background_pixel_generate'),sha);
 if(spiritual.length!==1||draft.length!==1||has('pixel',parent,draft[0].sha256).length!==1)throw missing();
}
export async function admitBackgroundReferences(p,payload){
 const catalog=await readBackgroundCatalog(p);
 const row=await record(p,payload.backgroundSha256,catalog);
 if(!row||row.title.endsWith(suffix.draft))throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
 if(payload.schemaVersion===splitBackgroundAnimationSchema){
  const refs=Object.entries(payload.references);
  const [variant,sha]=refs[0]??[];
  const normal=modernBackground(row)&&row.variant==='original'&&row.title.endsWith(' · 비영안');
  if(!normal||!isBackgroundQhd(row.width,row.height)||refs.length!==1)throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
  if(variant==='normal'&&sha===row.sha256)return;
  const linked=variant==='spiritual'?await record(p,sha,catalog):null;
  if(!modernBackground(linked)||linked.parentRequestId!==row.parentRequestId||linked.sourceSha256!==row.sha256||linked.variant!=='spiritual'||
     !isBackgroundQhd(linked.width,linked.height))throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
  return;
 }
 if(payload.schemaVersion===backgroundAnimationSchema){
  const qhd=isShortBackgroundLoop(payload.playback);
  if(!modernBackground(row)||!backgroundVariantVisible(row)||qhd&&!isBackgroundQhd(row.width,row.height))throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
  for(const [variant,sha] of Object.entries(payload.references)){
   const linked=sha===row.sha256?row:await record(p,sha,catalog);
   if(!modernBackground(linked)||linked.parentRequestId!==row.parentRequestId||linked.variant!==variant||qhd&&!isBackgroundQhd(linked.width,linked.height))
    throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
  }
  return;
 }
 if(modernBackground(row))throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
 const {cinematic,pixel}=payload.references;
 if(row.title.endsWith(suffix.final)){
  if(pixel&&pixel!==row.sha256)throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
  if(cinematic){
   const original=await record(p,cinematic,catalog);
   if(!original||original.officialRequestId!==await publicationId(row.officialRequestId,'background_cinematic_source')||
      original.title!==row.title.slice(0,-suffix.final.length)+suffix.original)throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
  }
 }else if(pixel||cinematic!==row.sha256)throw failure('BACKGROUND_REFERENCE_NOT_FOUND',404);
}
async function readGroups(p,backgroundSha256){
 const catalog=await readCinematicFolderCatalog(p);
 const archive=catalog===null?await readReplicaObject(p,cinematicArchivePath,512*1024):null;
 if(archive!==null&&!validCinematicArchive(archive))throw replicaUnavailable();
 const hidden=new Set(catalog?.archiveSequenceIds??archive?.sequenceIds??[]);
 const sequenceRoot=catalog?cinematicBackgroundSequencePrefix:cinematicSequencePrefix;
 const dirs=catalog?Object.entries(catalog.sequenceLocations).filter(([,entry])=>entry.kind==='background')
  .map(([name,entry])=>({name,kind:'directory',sourceSha256:entry.sourceSha256})):await p.listChildren(sequenceRoot);
 if(dirs.length>4096)throw replicaUnavailable();
 const groups=new Map(),jobs=dirs.filter(x=>x.kind==='directory'&&cinematicId(x.name)&&!hidden.has(x.name));
 for(let i=0;i<jobs.length;i+=12)for(const item of await Promise.all(jobs.slice(i,i+12).map(async ({name,sourceSha256})=>{
  const m=await readReplicaObject(p,sequenceRoot+'/'+name+'/manifest.json',128*1024);
  if(m!==null&&catalog&&(!m.group||m.sourceSha256!==sourceSha256))throw replicaUnavailable();
  if(m?.group?.backgroundSha256!==backgroundSha256)return null;
  if(!validBackgroundLoopPlayback(m.playback))return null; // Superseded one-shot previews stay stored but are not offered as backgrounds.
  const {group}=m;
  if(!validCinematicSequenceResult(m)||m.officialRequestId!==name||
     name!==(m.upscale?.sourceSequenceId?group.requestId:await publicationId(group.requestId,'background_animation_'+group.variant)))throw replicaUnavailable();
  const info=await p.head(sequenceRoot+'/'+name+'/manifest.json');
  return {group,id:name,sourceSha256:m.sourceSha256,derivative:Boolean(m.upscale?.sourceSequenceId),modifiedAtMs:info?.modifiedAtMs??0};
 })))if(item){
  const entry=groups.get(item.group.requestId)??{requestId:item.group.requestId,variants:{},modifiedAtMs:0,...(item.derivative?{upscaled:true}:{})};
  entry.variants[item.group.variant]={id:item.id,sourceSha256:item.sourceSha256};
  entry.modifiedAtMs=Math.max(entry.modifiedAtMs,item.modifiedAtMs);groups.set(entry.requestId,entry);
 }
 return [...groups.values()].sort((a,b)=>b.modifiedAtMs-a.modifiedAtMs||a.requestId.localeCompare(b.requestId));
}
export async function backgroundWorkspaceRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),image=query.get('image'),groups=query.get('groups'),keys=[...query.keys()];
 if(projectId!=='binari'||new Set(keys).size!==keys.length||keys.some(k=>!['projectId','image','groups'].includes(k))||
    (image!==null&&!cinematicHash(image))||(groups!==null&&(!cinematicHash(groups)||image!==null)))throw failure('BACKGROUND_QUERY_INVALID',400);
 await authorize(projectId);
 const p=await openProject(projectId);
 if(!p)throw replicaUnavailable();
 const catalog=await readBackgroundCatalog(p);
 if(groups!==null){const row=await record(p,groups,catalog);if(!row||!backgroundVariantVisible(row))throw failure('BACKGROUND_NOT_FOUND',404);return {json:{groups:await readGroups(p,groups)}};}
 if(image!==null){
  const m=await record(p,image,catalog);if(!m||!backgroundVariantVisible(m))throw failure('BACKGROUND_NOT_FOUND',404);
  const bytes=await p.readBytes(sourcePath(image,catalog,'png'),backgroundSourceByteLimit(m.width,m.height));
  if(!bytes||bytes.length!==m.bytes||await hashReplicaBytes(bytes)!==image)throw replicaUnavailable();
  if(isBackgroundQhd(m.width,m.height)){
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   if(view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||view.getUint32(12)!==0x49484452||
      view.getUint32(16)!==m.width||view.getUint32(20)!==m.height)throw replicaUnavailable();
  }
  return {bytes,mime:'image/png'};
 }
 const backgrounds=await projectBackgrounds(await allBackgrounds(p,catalog));
 return {json:{backgrounds}};
}

export async function readCinematicFolderCatalog(project){
 const catalog=await readReplicaObject(project,cinematicFolderCatalogPath);
 if(catalog!==null&&!validCinematicFolderCatalog(catalog))throw replicaUnavailable();
 return catalog;
}
