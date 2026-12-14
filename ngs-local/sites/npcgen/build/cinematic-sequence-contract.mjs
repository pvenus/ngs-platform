import {MASTER_FPS,validCinematicPlayback,validBackgroundLoopPlayback,isShortBackgroundLoop} from './cinematic-timeline.mjs';
import {cinematicId,cinematicHash,cinematicMotion} from './cinematic-contract.mjs';
export const cinematicSequenceType='cinematic.sequence.generate';
export const backgroundAnimationUpscaleType='background.animation.upscale', backgroundAnimationUpscaleSchema='ngs.background-animation-upscale.v1';
export const validBackgroundAnimationUpscale=p=>p?.schemaVersion===backgroundAnimationUpscaleSchema&&
 validCinematicUpscale({...p,schemaVersion:cinematicUpscaleSchema});
export const cinematicUpscaleType='cinematic.sequence.upscale';
export const cinematicUpscaleSchema='ngs.cinematic-sequence-upscale.v1';
export const validCinematicUpscale=p=>exact(p,['schemaVersion','projectId','sequenceId','sourceSha256','expectedRevision','playback'])&&
 p.schemaVersion===cinematicUpscaleSchema&&p.projectId==='binari'&&cinematicId(p.sequenceId)&&cinematicHash(p.sourceSha256)&&
 Number.isSafeInteger(p.expectedRevision)&&p.expectedRevision>=0&&p.expectedRevision<Number.MAX_SAFE_INTEGER&&validCinematicPlayback(p.playback);
export const cinematicSequenceSchema='ngs.cinematic-sequence-generate.v1';
export const cinematicSequenceNamedSchema='ngs.cinematic-sequence-generate.v4';
const native81Schema='ngs.cinematic-sequence-generate.v3';
export const validCinematicSeed=v=>Number.isSafeInteger(v)&&v>=0&&v<2**48;
const settings=v=>[16,24].includes(v?.fps)&&[4,8,12,16,20].includes(v?.steps)&&Number.isInteger(v?.frameCount)&&v.frameCount>=17&&v.frameCount<=81&&(v.frameCount-1)%4===0;
const legacyNamedSchema='ngs.cinematic-sequence-generate.v2';
export const nativeCinematicPlayback=count=>({durationFrames:count,speedCurve:[{frame:0,rate:1}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]});
export const cinematicSequenceResultSchema='ngs.cinematic-sequence-result.v1';
export const cinematicSequencePrefix='cinematics/sequences';
export const cinematicSequenceFrameLimit=4*1024*1024;
export const backgroundQhdWidth=2560,backgroundQhdHeight=1440,backgroundQhdPngLimit=16*1024*1024;
export const isBackgroundQhd=(width,height)=>width===backgroundQhdWidth&&height===backgroundQhdHeight;
export const sequenceFrameByteLimit=sequence=>sequence?.group&&(sequence.upscale?.finalGeometry||sequence.upscale?.sourceSequenceId)?backgroundQhdPngLimit:cinematicSequenceFrameLimit;
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function validCinematicSequencePayload(p){
 const custom=p?.schemaVersion===cinematicSequenceNamedSchema,seeded=Object.hasOwn(p??{},'seed');
 if(seeded&&(!custom||!validCinematicSeed(p.seed)))return false;
 if(custom||[legacyNamedSchema,native81Schema].includes(p?.schemaVersion))
  return exact(p,['schemaVersion','projectId','sourceSha256','motionPrompt','title',...(custom?['fps','steps','frameCount',...(seeded?['seed']:[])]:[])])&&(!custom||settings(p))&&p.projectId==='binari'&&
   cinematicHash(p.sourceSha256)&&cinematicMotion(p.motionPrompt)&&boundedText(p.title,480,120);
 return exact(p,['schemaVersion','projectId','sourceSha256','motionPrompt','playback'])&&p.schemaVersion===cinematicSequenceSchema&&
  p.projectId==='binari'&&cinematicHash(p.sourceSha256)&&cinematicMotion(p.motionPrompt)&&validCinematicPlayback(p.playback);
}
export function validCinematicSequenceResult(m){
 const upscale=Object.hasOwn(m??{},'upscale'),grouped=Object.hasOwn(m??{},'group');
 const fields=['schemaVersion','projectId','officialRequestId','sourceSha256','width','height','masterFps','frameCount','frames','playback'];
 if(grouped)fields.push('group');
 if(Object.hasOwn(m??{},'title')){if(grouped||!boundedText(m.title,480,120))return false;fields.push('title');}
 if(upscale)fields.push('upscale');
 if(Object.hasOwn(m??{},'generation')){
  const g=m.generation;
  if(grouped||upscale||!m.title||!exact(g,['motionPrompt','seed','steps'])||!cinematicMotion(g.motionPrompt)||!validCinematicSeed(g.seed)||![4,8,12,16,20].includes(g.steps))return false;
  fields.push('generation');
 }
 const baseSize=n=>Number.isInteger(n)&&n>=128&&n<=512&&n%32===0;
 const u=m?.upscale;
 const short=grouped&&isShortBackgroundLoop(m.playback);
 const compact=grouped&&m.playback?.durationFrames===84&&m.playback?.speedCurve?.[0]?.rate===1/6;
 const cinemaFrames=Number.isInteger(m?.frameCount)&&m.frameCount>=17&&m.frameCount<=81&&(m.frameCount-1)%4===0;
 const count=short?17:compact?8:grouped?45:m?.frameCount,reduced=(compact||short)&&m.group?.variant==='pixel';
 const hasCorrection=Object.hasOwn(u??{},'pixelCorrection'),c=u?.pixelCorrection;
 const derived=upscale&&!grouped;
 const final=Object.hasOwn(u??{},'finalGeometry'),output=u?.finalGeometry;
 const finalized=(compact||short)&&u?.sourceWidth===512&&u?.sourceHeight===288&&
  exact(output,['method','width','height'])&&output.method==='uniform-resize-v1'&&
  isBackgroundQhd(output.width,output.height)&&m.width===output.width&&m.height===output.height;
 const backgroundDerivative=grouped&&Object.hasOwn(u??{},'sourceSequenceId');
 const dimensions=backgroundDerivative?exact(u,['model','scale','sourceWidth','sourceHeight','sourceSequenceId'])&&
  m.group?.requestId===m.officialRequestId&&cinematicId(u.sourceSequenceId)&&u.sourceSequenceId!==m.officialRequestId&&
  u.model==='seedvr2-7b-fp16'&&u.scale===2&&[u.sourceWidth,u.sourceHeight].every(n=>Number.isInteger(n)&&n>=128&&n<=2560)&&
  u.sourceWidth*9===u.sourceHeight*16&&m.width===2*u.sourceWidth&&m.height===2*u.sourceHeight:upscale?(grouped||cinematicId(u?.sourceSequenceId)&&u.sourceSequenceId!==m.officialRequestId)&&exact(u,['model','scale','sourceWidth','sourceHeight',...(derived?['sourceSequenceId']:[]),...(hasCorrection?['pixelCorrection']:[]),...(final?['finalGeometry']:[])])&&
  (!reduced||hasCorrection)&&
  (!hasCorrection||m.group?.variant==='pixel'&&exact(c,['method','upscaledFramesSha256',...(reduced?['downscale']:[])])&&
   c.method==='reference-palette-v1'&&cinematicHash(c.upscaledFramesSha256)&&(!reduced||c.downscale===2))&&
  u.model==='seedvr2-7b-fp16'&&u.scale===2&&baseSize(u.sourceWidth)&&baseSize(u.sourceHeight)&&
  (final?finalized:m.width===u.sourceWidth*(reduced?1:2)&&m.height===u.sourceHeight*(reduced?1:2)):[m?.width,m?.height].every(baseSize);
 return exact(m,fields)&&(!grouped||validBackgroundAnimationGroup(m.group))&&
  m.schemaVersion===cinematicSequenceResultSchema&&m.projectId==='binari'&&cinematicId(m.officialRequestId)&&cinematicHash(m.sourceSha256)&&
  dimensions&&(grouped?m.masterFps===(short?16:MASTER_FPS):cinemaFrames&&[16,24].includes(m.masterFps))&&
  (!(compact||short)||upscale)&&(!short||validBackgroundLoopPlayback(m.playback))&&m.frameCount===count&&Array.isArray(m.frames)&&m.frames.length===m.frameCount&&
  m.frames.every((f,i)=>exact(f,['index','sha256','bytes'])&&f.index===i&&cinematicHash(f.sha256)&&Number.isSafeInteger(f.bytes)&&f.bytes>=57&&f.bytes<=sequenceFrameByteLimit(m))&&
  m.frames.reduce((a,b)=>a+b.bytes,0)<=(upscale?128:64)*1024*1024&&validCinematicPlayback(m.playback);
}
export const cinematicSequenceFramePath=(id,i)=>cinematicSequencePrefix+'/'+id+'/frames/'+String(i).padStart(4,'0')+'.png';

export const cinematicPlaybackUpdateType='cinematic.playback.update';
export const cinematicPlaybackUpdateSchema='ngs.cinematic-playback-update.v1';
export const cinematicPlaybackStateSchema='ngs.cinematic-playback-state.v1';
const revision=n=>Number.isSafeInteger(n)&&n>=0&&n<Number.MAX_SAFE_INTEGER;
export const validCinematicPlaybackUpdate=p=>exact(p,['schemaVersion','projectId','sequenceId','expectedRevision','playback'])&&
 p.schemaVersion===cinematicPlaybackUpdateSchema&&p.projectId==='binari'&&cinematicId(p.sequenceId)&&
 revision(p.expectedRevision)&&validCinematicPlayback(p.playback);
export const validCinematicPlaybackState=p=>exact(p,['schemaVersion','projectId','sequenceId','revision','playback'])&&
 p.schemaVersion===cinematicPlaybackStateSchema&&p.projectId==='binari'&&cinematicId(p.sequenceId)&&
 revision(p.revision)&&p.revision>=1&&validCinematicPlayback(p.playback);
export const cinematicNativeTypes=Object.freeze([cinematicSequenceType,cinematicPlaybackUpdateType]);

export const cinematicSourceGenerateType='cinematic.source.generate';
export const cinematicSourceGenerateSchema='ngs.cinematic-source-generate.v1';
export const cinematicSourceResultSchema='ngs.cinematic-source-result.v1';
export const cinematicSequencesRemoveType='cinematic.sequences.remove';
export const cinematicSequencesRemoveSchema='ngs.cinematic-sequences-remove.v1';
export const cinematicArchivePath='cinematics/sequence-archive.json';
export const cinematicArchiveSchema='ngs.cinematic-sequence-archive.v1';
export const maxSelection=30;
const boundedText=(value,max,chars=max)=>typeof value==='string'&&value.isWellFormed()&&value===value.trim()&&value.length>0&&
 [...value].length<=chars&&new TextEncoder().encode(value).length<=max&&!/[\x00-\x1f\x7f]/u.test(value);
const oneEach=(list,test,limit)=>Array.isArray(list)&&list.length>=1&&list.length<=limit&&
 list.every(test)&&new Set(list).size===list.length;
export const cinematicReferenceCharacterLimit=4,cinematicReferenceBeatLimit=24;
const npcReferenceId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(v);
const storyBeatId=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,63}$/u.test(v);
export const cinematicReferenceImageLimit=12;
const idRevision=v=>Number.isSafeInteger(v)&&v>0;
export function validCinematicImagePin(v){
 if(v?.kind==='story-direction')return exact(v,['kind','storyOwnerId','officialRequestId','sha256'])&&
  cinematicId(v.storyOwnerId)&&cinematicId(v.officialRequestId)&&v.storyOwnerId!==v.officialRequestId&&cinematicHash(v.sha256);
 if(v?.kind==='background-composite')return exact(v,['kind','bundleId','revision','officialRequestId','sha256'])&&
  /^background\.layers\.[a-f0-9]{64}$/u.test(v.bundleId??'')&&idRevision(v.revision)&&cinematicId(v.officialRequestId)&&cinematicHash(v.sha256);
 if(v?.kind==='prop')return exact(v,['kind','propId','revision','sha256','assetSha256'])&&
  typeof v.propId==='string'&&v.propId.length>=2&&v.propId.length<=80&&/^[a-z0-9]+(?:[-._][a-z0-9]+)*$/u.test(v.propId)&&
  idRevision(v.revision)&&cinematicHash(v.sha256)&&cinematicHash(v.assetSha256);
 return exact(v,['kind','npcId','posePreset','sha256'])&&v.kind==='portrait'&&npcReferenceId(v.npcId)&&
  /^(?:representative|idle|combat|named-[a-z0-9][a-z0-9_-]{0,47})$/u.test(v.posePreset??'')&&cinematicHash(v.sha256);
}
export function validCinematicSourceReferences(r){
 const ordered=Object.hasOwn(r??{},'images');
 if(!exact(r,['backgroundSha256','characters','story',...(ordered?['images']:[])])||(r.backgroundSha256!==null&&!cinematicHash(r.backgroundSha256))||
  !Array.isArray(r.characters)||r.characters.length>cinematicReferenceCharacterLimit||
  !r.characters.every(c=>exact(c,['npcId','portraitSha256'])&&npcReferenceId(c.npcId)&&cinematicHash(c.portraitSha256))||
  new Set(r.characters.map(c=>c.npcId)).size!==r.characters.length)return false;
 if(r.story!==null){
  const s=r.story;
  if(!exact(s,['storyId','revision','beatIds'])||!cinematicId(s.storyId)||!Number.isSafeInteger(s.revision)||s.revision<1||
   !Array.isArray(s.beatIds)||s.beatIds.length>cinematicReferenceBeatLimit||!s.beatIds.every(storyBeatId)||
   new Set(s.beatIds).size!==s.beatIds.length)return false;
 }
 if(ordered&&(r.backgroundSha256!==null||r.characters.length||r.story===null||r.story.beatIds.length!==1||
  !Array.isArray(r.images)||r.images.length<1||r.images.length>cinematicReferenceImageLimit||!r.images.every(validCinematicImagePin)||
  (r.images.some(p=>p.kind==='story-direction')&&(r.images.length!==1||r.images[0].storyOwnerId===r.story.storyId))||
  new Set(r.images.map(x=>x.kind==='prop'?x.assetSha256:x.sha256)).size!==r.images.length))return false;
 return r.backgroundSha256!==null||r.characters.length>0||r.story!==null;
}
export function validCinematicSourceGenerate(p){
 const selected=Object.hasOwn(p??{},'references');
 return exact(p,['schemaVersion','projectId','title','prompt',...(selected?['references']:[])])&&
  p.schemaVersion===cinematicSourceGenerateSchema&&p.projectId==='binari'&&boundedText(p.title,480,120)&&cinematicMotion(p.prompt)&&
  (!selected||validCinematicSourceReferences(p.references));
}
export const validCinematicSourceResult=p=>exact(p,['schemaVersion','projectId','officialRequestId','title','sha256','bytes','width','height',...(p&&Object.hasOwn(p,'storyDirection')?['storyDirection','storyOwnerId']:[])])&&
 (!Object.hasOwn(p,'storyDirection')||cinematicId(p.storyOwnerId)&&p.storyOwnerId!==p.storyDirection?.storyId&&p.storyDirection!==null&&validCinematicSourceReferences({backgroundSha256:null,characters:[],story:p.storyDirection})&&p.storyDirection.beatIds.length===1)&&
 p.schemaVersion===cinematicSourceResultSchema&&p.projectId==='binari'&&cinematicId(p.officialRequestId)&&boundedText(p.title,480,120)&&
 cinematicHash(p.sha256)&&Number.isSafeInteger(p.bytes)&&p.bytes>=57&&p.bytes<=8*1024*1024&&
 validCinematicGeometry(p.width,p.height);
export const validCinematicSequencesRemove=p=>exact(p,['schemaVersion','projectId','sequenceIds'])&&
 p.schemaVersion===cinematicSequencesRemoveSchema&&p.projectId==='binari'&&oneEach(p.sequenceIds,cinematicId,maxSelection);
export const validCinematicArchive=p=>exact(p,['schemaVersion','projectId','sequenceIds'])&&p.schemaVersion===cinematicArchiveSchema&&p.projectId==='binari'&&
 (Array.isArray(p.sequenceIds)&&p.sequenceIds.length===0||oneEach(p.sequenceIds,cinematicId,4096));
export const cinematicFolderCatalogPath='cinematics/meta/content.json';
export const cinematicBackgroundSequencePrefix='cinematics/background-archive/sequences';
const validCatalogRecord=(value,check)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length<=4096&&Object.entries(value).every(([id,entry])=>cinematicId(id)&&check(entry));
export const validCinematicFolderCatalog=catalog=>
 exact(catalog,['schemaVersion','sequenceLocations','resultLocations','archiveSequenceIds'])&&
 catalog.schemaVersion==='ngs.cinematic-folder-catalog.v1'&&
 validCatalogRecord(catalog.sequenceLocations,entry=>exact(entry,['kind','sourceSha256'])&&
  ['scene','background'].includes(entry.kind)&&cinematicHash(entry.sourceSha256))&&
 validCatalogRecord(catalog.resultLocations,cinematicHash)&&
 validCinematicArchive({schemaVersion:cinematicArchiveSchema,projectId:'binari',sequenceIds:catalog.archiveSequenceIds})&&
 catalog.archiveSequenceIds.every(id=>!Object.hasOwn(catalog.sequenceLocations,id));
export const backgroundResultSchema='ngs.background-source-result.v1';
export const backgroundPath='/api/background-workspace';
export const backgroundFields=Object.freeze([
 ['title','배경 이름',120],['timeOfDay','시간대',80],['season','계절',80],['mood','분위기',160],
 ['color','주조색',120],['location','장소',160],['requirements','필수 요청 사항',900],
 ['additionalNotes','추가 요청 사항 (선택)',900]
]);
const bounds=(value,n,multi)=>typeof value==='string'&&value.isWellFormed()&&value.trim()===value&&
 [...value].length>0&&[...value].length<=n&&
 !(multi?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|\bembedding:/iu:/[\x00-\x1f\x7f-\x9f]|\bembedding:/iu).test(value);
const validBackgroundDesign=p=>exact(p,['projectId',...backgroundFields.map(x=>x[0])])&&
 p.projectId==='binari'&&backgroundFields.every(([key,,n])=>
  key==='additionalNotes'&&p[key]===''||bounds(p[key],n,key==='requirements'||key==='additionalNotes'));
export const backgroundVisionType='background.vision.workflow',backgroundVisionSchema='ngs.background-vision-workflow.v1';
export function validBackgroundVisionRequest(p){
 if(p?.schemaVersion!==backgroundVisionSchema)return false;
 const {sourceSceneSha256,spiritualRequirements,schemaVersion,...fields}=p;
 return bounds(spiritualRequirements,900,true)&&(!Object.hasOwn(p,'sourceSceneSha256')||cinematicHash(sourceSceneSha256))&&
  typeof p.title==='string'&&[...p.title].length<=105&&validBackgroundDesign(fields);
}
export const backgroundPixelType='background.pixel.workflow';
export const legacyBackgroundPixelSchema='ngs.background-pixel-workflow.v1';
export const backgroundPixelSchema='ngs.background-pixel-workflow.v2';
export function validBackgroundPixelRequest(p){
 if(![backgroundPixelSchema,legacyBackgroundPixelSchema].includes(p?.schemaVersion))return false;
 const {sourceSceneSha256,spiritualRequirements,schemaVersion,...body}=p;
 return (!Object.hasOwn(p,'spiritualRequirements')||p.schemaVersion===backgroundPixelSchema&&bounds(spiritualRequirements,900,true))&&
  (!Object.hasOwn(p,'sourceSceneSha256')||p.schemaVersion===backgroundPixelSchema&&cinematicHash(sourceSceneSha256))&&
  typeof p.title==='string'&&[...p.title].length<=105&&validBackgroundDesign(body);
}
export const backgroundSourceByteLimit=(width,height)=>isBackgroundQhd(width,height)?backgroundQhdPngLimit:8*1024*1024;
export const backgroundVariantSchema='ngs.background-source-result.v2';
export const isBackgroundVisionNormal=p=>p?.schemaVersion===backgroundVariantSchema&&p.variant==='original'&&
 typeof p.title==='string'&&p.title.endsWith(' · 비영안');
export const backgroundVariantVisible=p=>p.schemaVersion!==backgroundVariantSchema||['spiritual','pixel'].includes(p.variant)||isBackgroundVisionNormal(p);
export function validBackgroundResult(p){
 const fields=['schemaVersion','projectId','officialRequestId','title','sha256','bytes','width','height'];
 const modern=p?.schemaVersion===backgroundVariantSchema;
 if(modern)fields.push('variant','parentRequestId','sourceSha256');
 return exact(p,fields)&&(modern?['original','spiritual','pixel-draft','pixel'].includes(p.variant)&&cinematicId(p.parentRequestId)&&
  (p.variant==='original'&&p.sourceSha256===null||cinematicHash(p.sourceSha256))&&p.sourceSha256!==p.sha256:
  p.schemaVersion===backgroundResultSchema)&&p.projectId==='binari'&&cinematicId(p.officialRequestId)&&boundedText(p.title,480,120)&&
  cinematicHash(p.sha256)&&Number.isSafeInteger(p.bytes)&&p.bytes>=57&&p.bytes<=backgroundSourceByteLimit(p.width,p.height)&&
  (isBackgroundQhd(p.width,p.height)||p.width===1536&&p.height===1024);
}
export const backgroundAnimationType='background.animation.workflow',backgroundAnimationSchema='ngs.background-animation-workflow.v3';
export const splitBackgroundAnimationSchema='ngs.background-animation-workflow.v4';
export const priorBackgroundAnimationSchema='ngs.background-animation-workflow.v2';
const legacyBackgroundAnimationSchema='ngs.background-animation-workflow.v1';
export const backgroundLoopInstruction='Continuous seamless ambient loop, static camera.';
export const backgroundLoopPrompt=intent=>backgroundLoopInstruction+
 ' Keep motion present throughout, with no hold or one-shot event. Treat the following as cyclic ambient motion only: '+intent.trim();
export const validBackgroundAnimation=p=>exact(p,['schemaVersion','projectId','backgroundSha256','references','motionPrompt','playback'])&&
 [splitBackgroundAnimationSchema,backgroundAnimationSchema,priorBackgroundAnimationSchema,legacyBackgroundAnimationSchema].includes(p.schemaVersion)&&p.projectId==='binari'&&cinematicHash(p.backgroundSha256)&&
 (p.schemaVersion!==splitBackgroundAnimationSchema||isShortBackgroundLoop(p.playback))&&
 p.references&&typeof p.references==='object'&&!Array.isArray(p.references)&&Object.keys(p.references).length>=1&&
 (p.schemaVersion!==splitBackgroundAnimationSchema||Object.keys(p.references).length===1)&&
 Object.entries(p.references).every(([variant,hash])=>(p.schemaVersion===splitBackgroundAnimationSchema?['normal','spiritual']:p.schemaVersion===backgroundAnimationSchema?['spiritual','pixel']:['cinematic','pixel']).includes(variant)&&cinematicHash(hash))&&
 new Set(Object.values(p.references)).size===Object.keys(p.references).length&&cinematicMotion(p.motionPrompt)&&
 p.motionPrompt.startsWith(backgroundLoopInstruction+' ')&&validBackgroundLoopPlayback(p.playback)&&
 (p.schemaVersion!==legacyBackgroundAnimationSchema||p.playback.durationFrames===264)&&
 ([backgroundAnimationSchema,splitBackgroundAnimationSchema].includes(p.schemaVersion)||!isShortBackgroundLoop(p.playback));
export const validBackgroundAnimationGroup=g=>exact(g,['requestId','variant','backgroundSha256'])&&
 cinematicId(g.requestId)&&['normal','cinematic','spiritual','pixel'].includes(g.variant)&&cinematicHash(g.backgroundSha256);
export const cinematicNewTypes=Object.freeze([...cinematicNativeTypes,cinematicUpscaleType,backgroundAnimationUpscaleType,cinematicSourceGenerateType,backgroundVisionType,backgroundAnimationType,cinematicSequencesRemoveType]);

export const cinematicCropType='cinematic.source.crop',cinematicCropSchema='ngs.cinematic-source-crop.v1';
export const validCinematicGeometry=(w,h)=>[w,h].every(n=>Number.isInteger(n)&&n>=1&&n<=4096)&&w*h<=8388608;
const cropKeys=['width','height','left','top','right','bottom'];
export function cinematicCropPresets(width,height){
 if(!validCinematicGeometry(width,height)||width===2*height)return [];
 const wide=width>height*2;
 // An odd width cannot be preserved exactly in a vertical-only 2:1 crop.
 // Drop one right-edge pixel explicitly; the preview shows that second edge.
 const w=wide?height*2:width-width%2,h=wide?height:w/2;
 if(w<2||h<1)return [];
 const dx=width-w,dy=height-h;
 return (wide?[['좌측 자르기',dx,0],['우측 자르기',0,0],['좌우 자르기',Math.floor(dx/2),0]]:
  [['상단 자르기',0,dy],['하단 자르기',0,0],['상하 자르기',0,Math.floor(dy/2)]])
  .map(([label,left,top])=>({label,width,height,left,top,right:left+w,bottom:top+h}));
}
export const validCinematicCrop=p=>exact(p,['schemaVersion','projectId','title','sourceSha256',...cropKeys])&&
 p.schemaVersion===cinematicCropSchema&&p.projectId==='binari'&&boundedText(p.title,480,120)&&cinematicHash(p.sourceSha256)&&
 validCinematicGeometry(p.width,p.height)&&p.width!==2*p.height&&cropKeys.slice(2).every(k=>Number.isInteger(p[k])&&p[k]>=0)&&
 p.left<p.right&&p.right<=p.width&&p.top<p.bottom&&p.bottom<=p.height&&p.right-p.left===2*(p.bottom-p.top);

export const retiredStandaloneBackgroundReason='NGS_STANDALONE_BACKGROUND_RETIRED';
export const isRetiredStandaloneBackground=type=>[
 'background.source.generate',backgroundVisionType,backgroundPixelType,backgroundAnimationType,backgroundAnimationUpscaleType,
].includes(type);
