import {backgroundAnimationUpscaleType,validBackgroundAnimationUpscale,cinematicUpscaleType,validCinematicUpscale,cinematicSequencePrefix,cinematicSequenceFramePath,sequenceFrameByteLimit,cinematicSequenceType,cinematicPlaybackUpdateType,
 validCinematicSequencePayload,validCinematicSequenceResult,validCinematicPlaybackUpdate,validCinematicPlaybackState,
 cinematicCropType,validCinematicCrop,cinematicSourceGenerateType,backgroundVisionType,backgroundAnimationType,validBackgroundAnimation,validBackgroundVisionRequest,cinematicSequencesRemoveType,cinematicArchivePath,validCinematicSourceGenerate,validCinematicSourceResult,
 validCinematicSequencesRemove,validCinematicArchive,cinematicBackgroundSequencePrefix} from './cinematic-sequence-contract.mjs';
import {admitBackgroundReferences,admitBackgroundSceneReference,readCinematicFolderCatalog} from './background-workspace.mjs';
import {storyRoot,validStoryRecord} from './story-contract.mjs';
import {storyWorkspaceRead} from './story-workspace.mjs';
import {hashReplicaBytes,readReplicaObject,replicaUnavailable} from './workspace-read-storage.mjs';
import {cinematicHash,cinematicId,cinematicSourcePath,cinematicSourcePrefix,cinematicResultPrefix,maxCinematicBytes,
 validCinematicPayload,validCinematicResult} from './cinematic-contract.mjs';
const failure=(message,status)=>Object.assign(Error(message),{status});
const missing=()=>failure('CINEMATIC_ARTIFACT_NOT_FOUND',404);
const params=(q,allowed)=>[...q.keys()].every(k=>allowed.includes(k)&&q.getAll(k).length===1);
const pngMagic=[137,80,78,71,13,10,26,10];
const mp4=(bytes)=>bytes.length>=24&&String.fromCharCode(...bytes.subarray(4,8))==='ftyp';
const scenes='scenes',legacyScenes='cinematics/scenes',locations='cinematics/scene-index';
const sourceRoot=(sha,root=scenes)=>root+'/'+sha;
async function sceneRoot(project,sha){
 const current=sourceRoot(sha);
 return await project.head(current+'/source.json')&&await project.head(current+'/source.png')?current:sourceRoot(sha,legacyScenes);
}
const loc=(folder,id)=>locations+'/'+folder+'/'+id+'.json';
async function sourcePaths(project,sha,catalog){
 const root=await sceneRoot(project,sha),info=root+'/source.json';
 const path=root+'/source.png',head=await project.head(path);
 if(head&&await project.head(info))return {path,head,info};
 if(catalog)return {path,head:null,info};
 const old=cinematicSourcePath(sha);
 return {path:old,head:await project.head(old),info:cinematicSourcePrefix+'/'+sha+'.json'};
}
async function resultRoot(project,folder,id,catalog){
 if(catalog){
  if(folder==='results'){
   const source=Object.hasOwn(catalog.resultLocations,id)?catalog.resultLocations[id]:null;
   return source===null?null:{source,root:(await sceneRoot(project,source))+'/results'};
  }
  const entry=Object.hasOwn(catalog.sequenceLocations,id)?catalog.sequenceLocations[id]:null;
  if(!entry)return null;
  const {sourceSha256:source,kind}=entry;
  return {source,kind,root:kind==='background'?cinematicBackgroundSequencePrefix:(await sceneRoot(project,source))+'/sequences'};
 }
 const value=await readReplicaObject(project,loc(folder,id),256);
 if(value===null)return {source:null,root:folder==='sequences'?cinematicSequencePrefix:cinematicResultPrefix};
 if(Object.keys(value??{}).length!==1||!cinematicHash(value.sourceSha256))throw replicaUnavailable();
 return {source:value.sourceSha256,root:(await sceneRoot(project,value.sourceSha256))+'/'+folder};
}
async function sourceMeta(project,sha,catalog){
 const paths=await sourcePaths(project,sha,catalog);
 const h=paths.head;
 if(!h||!Number.isSafeInteger(h.size)||h.size<57||h.size>maxCinematicBytes)return null;
 if(h.sha256!==undefined)return h.sha256===sha?paths:null;
 const bytes=await project.readBytes(paths.path,maxCinematicBytes);
 return bytes&&bytes.length===h.size&&await hashReplicaBytes(bytes)===sha?paths:null;
}
async function result(project,id,catalog){
 const location=await resultRoot(project,'results',id,catalog);
 if(!location)return null;
 const {root,source}=location;
 const m=await readReplicaObject(project,root+'/'+id+'.json',4096);
 if(!m)return null;
 if(!validCinematicResult(m)||m.officialRequestId!==id||source!==null&&source!==m.sourceSha256)throw replicaUnavailable();
 const h=await project.head(root+'/'+id+'.mp4');
 if(!h)return null; // sidecar and bytes can arrive in either order
 if((h.sha256!==undefined&&h.sha256!==m.sha256)||h.size!==m.bytes)throw replicaUnavailable();
 return m;
}
const nativeMetadataLimit=128*1024;
async function archivedSequences(p,catalog){
 if(catalog)return new Set(catalog.archiveSequenceIds);
 const archive=await readReplicaObject(p,cinematicArchivePath,512*1024);
 if(!archive)return new Set();
 if(!validCinematicArchive(archive))throw replicaUnavailable();
 return new Set(archive.sequenceIds);
}
const validSequenceLocation=(m,id,location)=>validCinematicSequenceResult(m)&&m.officialRequestId===id&&
 (location.source===null||location.source===m.sourceSha256&&Boolean(m.group)===(location.kind==='background'));
async function getSequence(p,id,{timeline=true,includeGeneration=false,catalog}={}){
 if((await archivedSequences(p,catalog)).has(id))return null;
 const location=await resultRoot(p,'sequences',id,catalog);
 if(!location)return null;
 const root=location.root+'/'+id;
 const manifest=await p.readBytes(root+'/manifest.json',nativeMetadataLimit);
 if(!manifest)return null;
 let m;try{m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifest));}catch{throw replicaUnavailable();}
 if(!validSequenceLocation(m,id,location))throw replicaUnavailable();
 if(!timeline)return {sequence:m,revision:0,playback:m.playback};
 const state=await readReplicaObject(p,root+'/timeline.json',nativeMetadataLimit);
 if(state!==null&&(!validCinematicPlaybackState(state)||state.sequenceId!==id))throw replicaUnavailable();
 let generation;
 if(includeGeneration&&!m.group&&!m.upscale&&m.title){
  const data=await readReplicaObject(p,root+'/generation.json',8192);
  if(data!==null){
   const merged={...m,generation:data.generation};
   if(Object.keys(data).sort().join(',')!=='generation,manifestSha256'||
     data.manifestSha256!==await hashReplicaBytes(manifest)||!validCinematicSequenceResult(merged))throw replicaUnavailable();
   generation=data.generation;
  }
 }
 return {sequence:m,revision:state?.revision??0,playback:state?.playback??m.playback,...(generation?{generation}:{})};
}
async function admitCinematicSourceReferences(storage,projectId,refs,authorize){
 const source=refs.images?.[0];
 if(source?.kind==='story-direction'){
  const folder=storyRoot+'/'+source.storyOwnerId+'/directions/'+source.officialRequestId;
  const meta=await readReplicaObject(storage,folder+'/metadata.json',8192);
  if(!meta)throw failure('CINEMATIC_DIRECTION_SOURCE_NOT_FOUND',404);
  if(!validCinematicSourceResult(meta)||meta.storyOwnerId!==source.storyOwnerId||
     meta.officialRequestId!==source.officialRequestId||meta.sha256!==source.sha256||
     meta.storyDirection?.storyId!==refs.story.storyId||meta.storyDirection.revision!==refs.story.revision||
     meta.storyDirection.beatIds[0]!==refs.story.beatIds[0])
   throw failure('CINEMATIC_DIRECTION_SOURCE_CHANGED',409);
  const bytes=await storage.readBytes(folder+'/source.png',meta.bytes);
  if(!bytes||bytes.length!==meta.bytes||await hashReplicaBytes(bytes)!==source.sha256)
   throw failure('CINEMATIC_DIRECTION_SOURCE_CHANGED',409);
  return;
 }
 if(refs.characters.length&&await authorize(projectId,'npcs')===false)throw failure('PROJECT_OR_RESOURCE_DENIED',403);
 if(refs.backgroundSha256)await admitBackgroundSceneReference(storage,refs.backgroundSha256);
 if(refs.story){
  const {storyId,revision,beatIds}=refs.story;
  let story=await readReplicaObject(storage,storyRoot+'/'+storyId+'/metadata.json',64*1024);
  if(!story&&typeof storage.listChildren==='function'){
   try{
    const loaded=await storyWorkspaceRead({query:new URLSearchParams({projectId,item:storyId}),openProject:async()=>storage,authorize});
    story=loaded.json.story;
   }catch(e){if(e.status!==404)throw e;}
  }
  if(!story||story.storyId!==storyId||!validStoryRecord(story))throw failure('CINEMATIC_STORY_REFERENCE_NOT_FOUND',404);
  const beats=story.script?.beats??(story.design?.kind==='chapter'&&story.markdown?[{id:'chapter-source'}]:[]);
  if(story.revision!==revision||beatIds.some(id=>!beats.some(b=>b.id===id)))throw failure('CINEMATIC_STORY_REFERENCE_CHANGED',409);
 }
 if(refs.characters.length){
  const index=await readReplicaObject(storage,'npcs/meta/content.json');
  await Promise.all(refs.characters.map(async({npcId,portraitSha256})=>{
   if(!Array.isArray(index?.characterOrder)||!index.characterOrder.includes(npcId))
    throw failure('CINEMATIC_NPC_REFERENCE_NOT_FOUND',404);
   const npc=await readReplicaObject(storage,'npcs/'+npcId+'/metadata.json');
   if(npc?.id!==npcId||npc.portraitSets?.representative?.portraitAssetId!==portraitSha256+'.png')
    throw failure('CINEMATIC_NPC_REFERENCE_CHANGED',409);
  }));
 }
}
export async function admitCinematicRequest({command,openProject,authorize}){
 const p=command?.payload,type=command?.requestType;
 const validator=type===backgroundAnimationUpscaleType?validBackgroundAnimationUpscale:type===cinematicUpscaleType?validCinematicUpscale:type===backgroundAnimationType?validBackgroundAnimation:type===cinematicSequenceType?validCinematicSequencePayload:
  type===cinematicPlaybackUpdateType?validCinematicPlaybackUpdate:type===backgroundVisionType?validBackgroundVisionRequest:type===cinematicCropType?validCinematicCrop:type===cinematicSourceGenerateType?validCinematicSourceGenerate:
  type===cinematicSequencesRemoveType?validCinematicSequencesRemove:validCinematicPayload;
 if(!validator(p))throw failure('NGS_CINEMATIC_PAYLOAD_INVALID',400);
 if(await authorize(p.projectId,'cinematics')===false)throw failure('PROJECT_OR_RESOURCE_DENIED',403);
 const storage=await openProject(p.projectId);
 if(type===cinematicCropType||type===cinematicSourceGenerateType||type===backgroundVisionType){if(!storage)throw replicaUnavailable();if(type===backgroundVisionType&&p.sourceSceneSha256)await admitBackgroundSceneReference(storage,p.sourceSceneSha256);
  if(type===cinematicSourceGenerateType&&p.references)await admitCinematicSourceReferences(storage,p.projectId,p.references,authorize);return;}
 if(type===backgroundAnimationType){if(!storage)throw replicaUnavailable();return admitBackgroundReferences(storage,p);}
 if(type===cinematicSequencesRemoveType){
  if(!storage)throw replicaUnavailable();
  const catalog=await readCinematicFolderCatalog(storage);
  const archived=await archivedSequences(storage,catalog);
  if(p.sequenceIds.some(id=>archived.has(id)))throw failure('CINEMATIC_SEQUENCE_ALREADY_REMOVED',409);
  for(const id of p.sequenceIds)if(!await getSequence(storage,id,{timeline:false,catalog}))throw missing();
  return;
 }
 if(type===cinematicUpscaleType||type===backgroundAnimationUpscaleType){
  // The shared PDS validates exact input existence and revision. Intake checks shape only.
  if(!storage)throw replicaUnavailable();return;
 }
 if(type===cinematicPlaybackUpdateType){
  const sequence=storage&&await getSequence(storage,p.sequenceId,{catalog:await readCinematicFolderCatalog(storage)});
  if(!sequence)throw missing();
  if(sequence.revision!==p.expectedRevision)throw failure('CINEMATIC_PLAYBACK_REVISION_CONFLICT',409);
 }else if(!storage||!await sourceMeta(storage,p.sourceSha256,await readCinematicFolderCatalog(storage)))throw failure('CINEMATIC_SOURCE_NOT_FOUND',404);
}
const stamp=meta=>Number.isSafeInteger(meta?.modifiedAtMs)&&meta.modifiedAtMs>0?meta.modifiedAtMs:0;
const newest=(times)=>(a,b)=>(times.get(b)??0)-(times.get(a)??0)||a.localeCompare(b);
async function sceneList(p,sources,clips,sequences,sequenceTimes,details,catalog){
 const sourceTimes=new Map(),clipTimes=new Map();
 const bySource=new Map(sources.map(sourceSha256=>[sourceSha256,{sourceSha256,title:null,sequences:[],clips:[]}]));
 const jobs=[
  ...sources.map(id=>async()=>{
   const {info:path,head:sourceHead}=await sourcePaths(p,id,catalog);
   const info=await readReplicaObject(p,path,4096);
   sourceTimes.set(id,stamp(sourceHead));
   if(info!==null&&(!validCinematicSourceResult(info)||info.sha256!==id))throw replicaUnavailable();
   if(info){
    bySource.get(id).title=info.title;
    if(info.storyDirection)bySource.get(id).storyDirection=info.storyDirection;
   }
   if([sourceRoot(id),sourceRoot(id,legacyScenes)].some(root=>path===root+'/source.json'))bySource.get(id).sceneFolder=true;
  }),
  ...sequences.map(id=>async()=>{
   const location=await resultRoot(p,'sequences',id,catalog);
   const m=await readReplicaObject(p,location.root+'/'+id+'/manifest.json',nativeMetadataLimit);
   if(m===null)return;
   if(!validSequenceLocation(m,id,location))throw replicaUnavailable();
   if(!m.group){
    const scene=bySource.get(m.sourceSha256);
    scene?.sequences.push(id);
    if(scene&&details&&m.title)(scene.animationTitles??={})[id]=m.title;
    if(scene&&details)(scene.animationFolders??={})[id]=location.source!==null;
    if(scene&&m.upscale)(scene.upscaledSequences??=[]).push(id);
   }
  }),
  ...clips.map(id=>async()=>{
   const m=await result(p,id,catalog);
   if(m){
    bySource.get(m.sourceSha256)?.clips.push(id);
    clipTimes.set(id,stamp(await p.head((await resultRoot(p,'results',id,catalog)).root+'/'+id+'.mp4')));
   }
  })
 ];
 for(let i=0;i<jobs.length;i+=12)await Promise.all(jobs.slice(i,i+12).map(job=>job()));
 return [...bySource.values()].sort((a,b)=>newest(sourceTimes)(a.sourceSha256,b.sourceSha256))
  .map(s=>({...s,sequences:s.sequences.sort(newest(sequenceTimes)),clips:s.clips.sort(newest(clipTimes))}));
}
export async function cinematicWorkspaceRead({query,openProject,authorize}){
 if(!params(query,['projectId','source','sourceInfo','clip','video','sequence','frame','grouped','pin'])||query.get('projectId')!=='binari')
  throw failure('CINEMATIC_QUERY_INVALID',400);
 const sha=query.get('source'),id=query.get('clip'),video=query.get('video'),
  sequenceId=query.get('sequence'),frame=query.get('frame'),sourceInfo=query.get('sourceInfo'),grouped=query.get('grouped'),pin=query.get('pin');
 if(pin!==null&&(pin!=='1'||sequenceId===null||frame!==null||query.size!==3))throw failure('CINEMATIC_QUERY_INVALID',400);
 if(grouped!==null&&(!['1','2'].includes(grouped)||query.size!==2))throw failure('CINEMATIC_QUERY_INVALID',400);
 if(sourceInfo!==null&&(!['1','2'].includes(sourceInfo)||sha===null))throw failure('CINEMATIC_QUERY_INVALID',400);
 if(sequenceId!==null&&(!cinematicId(sequenceId)||sha!==null||id!==null||video!==null)||
   frame!==null&&(sequenceId===null||!/^(?:0|[1-9][0-9]?)$/.test(frame)))throw failure('CINEMATIC_QUERY_INVALID',400);
 if(sha!==null&&(!cinematicHash(sha)||id!==null||video!==null)||id!==null&&!cinematicId(id)||
   video!==null&&(video!=='1'||id===null))throw failure('CINEMATIC_QUERY_INVALID',400);
 if(await authorize('binari','cinematics')===false)throw failure('PROJECT_OR_RESOURCE_DENIED',403);
 const p=await openProject('binari');
 if(!p)throw replicaUnavailable();
 const catalog=await readCinematicFolderCatalog(p);
 if(sequenceId!==null){
  const state=await getSequence(p,sequenceId,{timeline:frame===null,includeGeneration:frame===null&&pin===null,catalog});
  if(!state)throw missing();
  if(pin!==null){
   const {root}=await resultRoot(p,'sequences',sequenceId,catalog);
   const bytes=await p.readBytes(root+'/'+sequenceId+'/manifest.json',nativeMetadataLimit);
   if(!bytes)throw missing();
   let sequence,manifest;
   try{manifest=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);sequence=JSON.parse(manifest);}catch{throw replicaUnavailable();}
   if(!validCinematicSequenceResult(sequence)||sequence.officialRequestId!==sequenceId||
      sequence.sourceSha256!==state.sequence.sourceSha256)throw replicaUnavailable();
   return {json:{sequence,sha256:await hashReplicaBytes(bytes),manifest}};
  }
  if(frame===null)return {json:state};
  const selected=state.sequence.frames[Number(frame)];
  if(!selected)throw missing();
  const {root}=await resultRoot(p,'sequences',sequenceId,catalog);
  const path=cinematicSequenceFramePath(sequenceId,selected.index).replace(cinematicSequencePrefix,root);
  const bytes=await p.readBytes(path,sequenceFrameByteLimit(state.sequence));
  if(!bytes)throw missing();
  const ihdr=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length!==selected.bytes||!pngMagic.every((n,i)=>n===bytes[i])||ihdr.getUint32(16)!==state.sequence.width||
    ihdr.getUint32(20)!==state.sequence.height||await hashReplicaBytes(bytes)!==selected.sha256)throw replicaUnavailable();
  return {bytes,mime:'image/png'};
 }
 if(sha!==null){
  const paths=await sourceMeta(p,sha,catalog);if(!paths)throw missing();
  if(sourceInfo!==null){
   const info=await readReplicaObject(p,paths.info,4096);
   if(info!==null&&(!validCinematicSourceResult(info)||info.sha256!==sha||info.bytes!==paths.head.size))throw replicaUnavailable();
   if(sourceInfo==='2'){
    const bytes=await p.readBytes(paths.path,maxCinematicBytes);
    if(!bytes||bytes.length<24||!pngMagic.every((n,i)=>n===bytes[i])||await hashReplicaBytes(bytes)!==sha)throw replicaUnavailable();
    const hdr=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    return {json:{sourceSha256:sha,width:hdr.getUint32(16),height:hdr.getUint32(20)}};
   }
   return {json:{sourceSha256:sha,title:info?.title??null,...([sourceRoot(sha),sourceRoot(sha,legacyScenes)].some(root=>paths.path===root+'/source.png')?{sceneFolder:true}:{})}};
  }
  const bytes=await p.readBytes(paths.path,maxCinematicBytes);
  if(!bytes)throw missing();
  if(!pngMagic.every((n,i)=>n===bytes[i])||await hashReplicaBytes(bytes)!==sha)throw replicaUnavailable();
  return {bytes,mime:'image/png'};
 }
 if(id!==null){
  const m=await result(p,id,catalog);
  if(!m)throw missing();
  if(video===null)return {json:{clip:m}};
  const bytes=await p.readBytes((await resultRoot(p,'results',id,catalog)).root+'/'+id+'.mp4',maxCinematicBytes);
  if(!bytes)throw missing();
  if(!mp4(bytes)||bytes.length!==m.bytes||await hashReplicaBytes(bytes)!==m.sha256)throw replicaUnavailable();
  return {bytes,mime:'video/mp4'};
 }
 const collectScenes=async()=>{
  const current=await p.listChildren(scenes);
  const legacy=await p.listChildren(legacyScenes);
  return [...new Map([...legacy,...current].map(row=>[row.name,row])).values()];
 };
 const [sourceRows,resultRows,physicalScenes,sequenceRows,indexSeq,indexResult]=catalog
  ?[[],[],await collectScenes(),[],[],[]]
  :await Promise.all([cinematicSourcePrefix,cinematicResultPrefix,null,cinematicSequencePrefix,locations+'/sequences',locations+'/results'].map(path=>path===null?collectScenes():p.listChildren(path)));
 if([sourceRows,resultRows,physicalScenes,sequenceRows,indexSeq,indexResult].some(rows=>rows.length>4096))throw replicaUnavailable();
 const sourceIds=new Set(sourceRows.flatMap(({name,kind})=>kind==='file'&&name.endsWith('.png')&&cinematicHash(name.slice(0,-4))?[name.slice(0,-4)]:[]));
 for(const {name,kind} of physicalScenes)if(kind==='directory'&&cinematicHash(name)&&
  (await sourcePaths(p,name,catalog)).head)sourceIds.add(name);
 const sources=[...sourceIds].sort();
 const videos=new Set(resultRows.filter(r=>r.kind==='file'&&r.name.endsWith('.mp4')).map(r=>r.name.slice(0,-4)));
 const clipIds=new Set(resultRows.flatMap(({name,kind})=>kind==='file'&&name.endsWith('.json')&&cinematicId(name.slice(0,-5))&&videos.has(name.slice(0,-5))?[name.slice(0,-5)]:[]));
 const indexed=rows=>rows.flatMap(({name,kind})=>kind==='file'&&name.endsWith('.json')&&cinematicId(name.slice(0,-5))?[name.slice(0,-5)]:[]);
 for(const id of catalog?Object.keys(catalog.resultLocations):indexed(indexResult)){
  const {root}=await resultRoot(p,'results',id,catalog);
  if(await p.head(root+'/'+id+'.json')&&await p.head(root+'/'+id+'.mp4'))clipIds.add(id);
 }
 const clips=[...clipIds].sort();
 const sequences=[],sequenceTimes=new Map(),archived=await archivedSequences(p,catalog);
 const sequenceIds=new Set(catalog?Object.keys(catalog.sequenceLocations):[...sequenceRows.filter(x=>x.kind==='directory'&&cinematicId(x.name)).map(x=>x.name),...indexed(indexSeq)]);
 for(const id of sequenceIds){
  if(archived.has(id)||grouped!==null&&catalog?.sequenceLocations[id]?.kind==='background')continue;
  const {root}=await resultRoot(p,'sequences',id,catalog);
  const meta=await p.head(root+'/'+id+'/manifest.json');
  if(meta){sequences.push(id);sequenceTimes.set(id,stamp(meta));}
 }
 if(grouped!==null)return {json:{scenes:await sceneList(p,sources,clips,sequences,sequenceTimes,grouped==='2',catalog)}};
 return {json:{sources,clips,sequences:sequences.sort()}};
}
// Only used for a verified bounded MP4. Ignore non-single-range syntaxes per
// the wire contract; do not let a media request assemble arbitrary ranges.
export function cinematicVideoResponse(bytes,header){
 const n=bytes.length,headers={'Accept-Ranges':'bytes','Content-Type':'video/mp4'};
 const m=typeof header==='string'?/^bytes=(\d*)-(\d*)$/u.exec(header):null;
 if(!m||(!m[1]&&!m[2]))return {status:200,bytes,headers:{...headers,'Content-Length':String(n)}};
 const start=m[1]?Number(m[1]):Math.max(0,n-Number(m[2]));
 const end=m[1]&&m[2]?Math.min(n-1,Number(m[2])):n-1;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=n||end<start)
  return {status:416,bytes:undefined,headers:{...headers,'Content-Range':'bytes */'+n}};
 const out=bytes.subarray(start,end+1);
 return {status:206,bytes:out,headers:{...headers,'Content-Range':`bytes ${start}-${end}/${n}`,'Content-Length':String(out.length)}};
}
