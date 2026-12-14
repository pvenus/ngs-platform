import {isSpatialPuzzleTarget,spatialPuzzleRef,validSpatialPuzzles} from './spatial-puzzle-contract.mjs';
import {puzzleRecipeTarget,puzzleRecipeRef,validPuzzleRecipes} from './puzzle-production-contract.mjs';
import {ritualAssemblyTarget,ritualAssemblyRef,validRitualAssembly} from './ritual-assembly-contract.mjs';
import {mapStartRoot,runtimeMapStartRoot,mapStartRef,mapStartTarget,mapStartExpected,validMapStartContent,mapPortalTarget,mapPortalRef,validMapPortalContent,mapPresentationTarget,mapPresentationRef,validMapPresentation} from './map-start-contract.mjs';
import {backgroundPlacementRoot,backgroundPlacementBundleId,validateBackgroundPlacement} from './background-layer-placement-contract.mjs';
import {validCinematicTransitions} from "./assembly-contract.mjs";
import {titleUpdateRoot,officialTitleId,validTitleMeta} from './title-contract.mjs';
import {puzzleList,validStoryFlow,validAssemblyBgm,validAssemblyOutro,validAssemblyTrailLinks,validAssemblySceneStateLinks} from './assembly-contract.mjs';
import {mapFields, mapCanonical, mapText, officialId, validMapGraph} from './map-contract.mjs';

export const fileUpdateType='file.update',fileUpdateSchema='ngs.file-update.v1';
export const fileUpdateTaskKey='file_update',fileUpdatePds='/v1/storage/workflow-file-update';
export const assemblyUpdateRoot='canonical-files/binari/assemblies';
export const mapUpdateRoot='canonical-files/binari/maps';
export const spriteUpdateRoot='canonical-files/binari/npcs';
export const spriteTargetPattern='^(?:npc|character)\\.[A-Za-z0-9][A-Za-z0-9._-]{0,120}/spritesheets/request\\.official\\.[a-f0-9]{64}/(?:n|ne|e|se|s|sw|w|nw)/(?:quarter|pixel|source)/frames/(?:raw|pixel)-(?:[0-9]|1[0-5])\\.png$';
export const spriteTargetId=v=>typeof v==='string'&&new RegExp(spriteTargetPattern,'u').test(v)&&(/\/pixel\/frames\/pixel-/.test(v)||/\/(?:quarter|source)\/frames\/raw-/.test(v));
export const spriteSequenceTargetId=v=>typeof v==='string'&&new RegExp(spriteTargetPattern.slice(0,spriteTargetPattern.indexOf('/frames/'))+'/frames$','u').test(v);
const spriteHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const validOffset=(n)=>Number.isInteger(n)&&Math.abs(n)<=1024;
const spriteScale=v=>Number.isInteger(v)&&v>=25&&v<=400;
const spriteTransformFields=f=>mapFields(f,['index','x','y'])||
 (mapFields(f,['index','x','y','scaleX','scaleY'])&&spriteScale(f.scaleX)&&spriteScale(f.scaleY));
const spriteSequenceContent=p=>mapFields(p,['basis','frames'])&&Array.isArray(p.basis)&&p.basis.length>=1&&p.basis.length<=16&&
 p.basis.every(spriteHash)&&Array.isArray(p.frames)&&p.frames.length>=1&&p.frames.length<=p.basis.length&&
 new Set(p.frames.map(row=>row?.index)).size===p.frames.length&&p.frames.every(row=>spriteTransformFields(row)&&
 Number.isInteger(row.index)&&row.index>=0&&row.index<p.basis.length&&validOffset(row.x)&&validOffset(row.y));
export const spriteUpdateContent=p=>mapFields(p,['sha256','x','y'])&&typeof p.sha256==='string'&&/^[a-f0-9]{64}$/u.test(p.sha256)&&
 Number.isInteger(p.x)&&Math.abs(p.x)<=1024&&Number.isInteger(p.y)&&Math.abs(p.y)<=1024&&Boolean(p.x||p.y);
const pin=p=>mapFields(p,['revision','officialRequestId'])&&Number.isSafeInteger(p.revision)&&
 p.revision>=1&&p.revision<Number.MAX_SAFE_INTEGER&&officialId(p.officialRequestId);

// Adapters own content validation. Never accept arbitrary filesystem paths or partial patches.
const targets=Object.freeze({
 [mapStartRoot]:{
  id:id=>[mapStartTarget,mapPortalTarget,mapPresentationTarget].includes(id),
  content:(v,id)=>id===mapPresentationTarget?validMapPresentation(v):id===mapPortalTarget?validMapPortalContent(v):validMapStartContent(v),
  ref:id=>id===mapPresentationTarget?mapPresentationRef:id===mapPortalTarget?mapPortalRef:mapStartRef,
 },
 [runtimeMapStartRoot]:{
  id:id=>id===ritualAssemblyTarget||id===puzzleRecipeTarget||isSpatialPuzzleTarget(id),
  content:(v,id)=>isSpatialPuzzleTarget(id)?validSpatialPuzzles(v,id):id===ritualAssemblyTarget?Boolean(v?.production&&validRitualAssembly(v)):validPuzzleRecipes(v),
  ref:id=>isSpatialPuzzleTarget(id)?spatialPuzzleRef(id):id===ritualAssemblyTarget?ritualAssemblyRef:puzzleRecipeRef,
 },
 [backgroundPlacementRoot]:{
  id:backgroundPlacementBundleId,content:validateBackgroundPlacement,
  ref:(id,revision)=>'binari/background-layer/'+id+'/placement.json',
 },
 [spriteUpdateRoot]:{id:id=>spriteTargetId(id)||spriteSequenceTargetId(id),content:(content,id)=>spriteSequenceTargetId(id)?spriteSequenceContent(content):spriteUpdateContent(content),ref:id=>'binari/npcs/'+id},
 [titleUpdateRoot]:{id:officialTitleId,content:validTitleMeta,ref:(id,revision)=>'binari/titles/'+id+'/revisions/'+revision+'.json'},
 [assemblyUpdateRoot]:{
  id:officialId,
  content:v=>mapFields(v,['title','mapId','puzzles',...(Object.hasOwn(v??{},'storyFlow')?['storyFlow']:[]),...(Object.hasOwn(v??{},'bgm')?['bgm']:[]),...(Object.hasOwn(v??{},'outro')?['outro']:[]),...(Object.hasOwn(v??{},'cinematicTransitions')?['cinematicTransitions']:[])])&&(!Object.hasOwn(v??{},'cinematicTransitions')||validCinematicTransitions(v.cinematicTransitions,v.storyFlow,v.outro))&&(!Object.hasOwn(v??{},'outro')||v.outro===null&&v.storyFlow===null||Boolean(v.storyFlow?.finishAfterTriggerId)&&validAssemblyOutro(v.outro))&&(!Object.hasOwn(v??{},'bgm')||validAssemblyBgm(v.bgm))&&(!Object.hasOwn(v??{},'storyFlow')||validStoryFlow(v.storyFlow))&&mapText(v.title,100)&&officialId(v.mapId)&&puzzleList(v.puzzles)&&(!Object.hasOwn(v,'storyFlow')||validAssemblyTrailLinks(v.puzzles,v.storyFlow)&&validAssemblySceneStateLinks(v.puzzles,v.storyFlow)),
  ref:(id,revision)=>'binari/assemblies/'+id+'/'+revision+'.json',
 },
 [mapUpdateRoot]:{
  id:officialId, content:validMapGraph,
  ref:(id,revision)=>'binari/maps/'+id+'/'+revision+'.json',
 },
});
export function validFileUpdate(p){
 const t=p?.target,a=Object.hasOwn(targets,t?.root)?targets[t.root]:null;
 return mapFields(p,['schemaVersion','projectId','target','expected','content'])&&
  p.schemaVersion===fileUpdateSchema&&p.projectId==='binari'&&
  mapFields(t,['root','path','kind'])&&t.kind===(t.root===spriteUpdateRoot?'spritesheet':'metadata')&&a?.id(t.path)===true&&([mapStartRoot,runtimeMapStartRoot].includes(t.root)?mapStartExpected(p.expected):pin(p.expected))&&a.content(p.content,t.path)&&
  new TextEncoder().encode(mapCanonical(p)).length<=60*1024;
}
export function validateFileUpdate(p){
 if(!validFileUpdate(p))throw Error('NGS_FILE_UPDATE_PAYLOAD_INVALID');
 return mapCanonical(p);
}
export const spriteRedrawType='npc.animation.spritesheet.frame.redraw',spriteRedrawSchema='ngs.npc-spritesheet-frame-redraw.v1';
export function validSpriteRedraw(p){
 const t=p?.target,c=p?.content;
 return mapFields(p,['schemaVersion','projectId','target','expected','content'])&&p.schemaVersion===spriteRedrawSchema&&p.projectId==='binari'&&
  mapFields(t,['root','path','kind'])&&t.root===spriteUpdateRoot&&t.kind==='spritesheet'&&spriteTargetId(t.path)&&pin(p.expected)&&
  mapFields(c,['sha256','previousSha256','motionPrompt'])&&spriteHash(c.sha256)&&
  (/-0\.png$/u.test(t.path)?c.previousSha256===null:spriteHash(c.previousSha256))&&typeof c.motionPrompt==='string'&&
  c.motionPrompt.isWellFormed()&&c.motionPrompt===c.motionPrompt.trim()&&c.motionPrompt.length>0&&c.motionPrompt.length<=1000&&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(c.motionPrompt)&&new TextEncoder().encode(c.motionPrompt).length<=2000;
}
export const fileUpdateRef=p=>targets[p.target.root].ref(p.target.path,p.expected.revision+1);
