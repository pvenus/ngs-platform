import {spatialPuzzleSchema,spatialPuzzleTarget,validSpatialPuzzles} from './spatial-puzzle-contract.mjs';
import {puzzleRecipeSchema,validPuzzleRecipes} from './puzzle-production-contract.mjs';
import {ritualAssemblySchema,validRitualAssembly} from './ritual-assembly-contract.mjs';
import {mapStartPath,mapStartFolder,runtimeMapStartFolder,mapStartSchema,mapStartExpected,validMapStartContent,mapPortalSchema,validMapPortalContent,mapPresentationSchema,validMapPresentation} from './map-start-contract.mjs';
import {projectMapLayerSnapshot} from './map-layer-source.mjs';
import {hashReplicaBytes,readReplicaObject,replicaUnavailable} from './workspace-read-storage.mjs';

export {mapStartPath};
const base=mapStartFolder,runtimeBase=runtimeMapStartFolder;
const fail=(status,message)=>Object.assign(Error(message),{status});
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);

export async function readMapPresentation(project){
 const mapPresentation=await readReplicaObject(project,base+'/map-presentation.json',512*1024);
 if(mapPresentation!==null&&(mapPresentation.schemaVersion!==mapPresentationSchema||mapPresentation.projectId!=='binari'||
  mapPresentation.revision<1||!mapStartExpected({revision:mapPresentation.revision,officialRequestId:mapPresentation.officialRequestId})||
  !validMapPresentation(mapPresentation.content)))throw replicaUnavailable();
 return mapPresentation;
}

export async function mapStartRead({query,openProject,authorize}){
 const keys=[...query.keys()],asset=query.get('image'),portals=query.get('portals'),ritual=query.get('ritual'),puzzles=query.get('puzzles'),presentation=query.get('presentation'),spatial=query.get('spatialPuzzleMap');
 if(query.get('projectId')!=='binari'||new Set(keys).size!==keys.length||
  keys.some(k=>!['projectId','image','portals','ritual','puzzles','presentation','spatialPuzzleMap'].includes(k))||asset!==null&&!sha(asset)||portals!==null&&(portals!=='1'||asset!==null)||ritual!==null&&(ritual!=='1'||portals!==null)||puzzles!==null&&(puzzles!=='1'||ritual!==null||portals!==null||asset!==null)||presentation!==null&&(presentation!=='1'||asset!==null||portals!==null||ritual!==null||puzzles!==null))throw fail(400,'MAP_START_QUERY_INVALID');
 if(spatial!==null&&(!spatialPuzzleTarget(spatial)||keys.length!==2))throw fail(400,'MAP_START_QUERY_INVALID');
 await authorize('binari');
 const project=await openProject('binari');
 if(!project)throw replicaUnavailable();
 if(spatial!==null){
  const target=spatialPuzzleTarget(spatial);
  const state=await readReplicaObject(project,runtimeBase+'/'+target+'.json',64*1024);
  if(state!==null&&(state.schemaVersion!==spatialPuzzleSchema||state.projectId!=='binari'||!state.revision||
   !mapStartExpected({revision:state.revision,officialRequestId:state.officialRequestId})||!validSpatialPuzzles(state.content,target)))throw replicaUnavailable();
  return {json:{spatialPuzzles:state}};
 }
 if(puzzles!==null){
  const state=await readReplicaObject(project,runtimeBase+'/puzzle-recipes.json',64*1024);
  if(state!==null&&(state.schemaVersion!==puzzleRecipeSchema||state.projectId!=='binari'||
   state.revision<1||!mapStartExpected({revision:state.revision,officialRequestId:state.officialRequestId})||
   !validPuzzleRecipes(state.content)))throw replicaUnavailable();
  return {json:{puzzleRecipes:state}};
 }
 if(ritual!==null){
  const state=await readReplicaObject(project,runtimeBase+'/ritual-assembly.json',512*1024);
  if(state===null){
   if(asset!==null)throw fail(404,'RITUAL_ASSEMBLY_IMAGE_NOT_FOUND');
   return {json:{ritualAssembly:null}};
  }
  if(state.schemaVersion!==ritualAssemblySchema||state.projectId!=='binari'||state.revision===0||
   !state.route?.start||!state.route.portals||
   !mapStartExpected({revision:state.revision,officialRequestId:state.officialRequestId})||
   !validRitualAssembly(state.content,state.route.start,state.route.portals))throw replicaUnavailable();
  const pins=new Map(),images=new Map();
  for(const puzzle of state.content.puzzles)for(const pin of puzzle.placement?.maps??[]){
   const previous=pins.get(pin.bundleId);
   if(previous&&previous.placementOfficialRequestId!==pin.placementOfficialRequestId)throw replicaUnavailable();
   pins.set(pin.bundleId,pin);
  }
  if(!state.snapshots||Object.keys(state.snapshots).length!==pins.size)throw replicaUnavailable();
  for(const [id,pin] of pins){
   const source=projectMapLayerSnapshot(state.snapshots[id],pin);
   if(!source)throw replicaUnavailable();
   for(const row of source.plan.layers){
    if(images.has(row.sha256)&&images.get(row.sha256)!==row.bytes)throw replicaUnavailable();
    images.set(row.sha256,row.bytes);
   }
  }
  if(asset===null)return {json:{ritualAssembly:state}};
  const size=images.get(asset);
  if(!size)throw fail(404,'RITUAL_ASSEMBLY_IMAGE_NOT_FOUND');
  const bytes=await project.readBytes(runtimeBase+'/images/'+asset+'.png',size);
  if(!(bytes instanceof Uint8Array)||bytes.length!==size||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
  return {mime:'image/png',bytes};
 }
 if(portals!==null){
  const state=await readReplicaObject(project,base+'/portals.json',64*1024);
  if(state!==null&&(state.schemaVersion!==mapPortalSchema||state.projectId!=='binari'||state.revision===0||
   !mapStartExpected({revision:state.revision,officialRequestId:state.officialRequestId})||!validMapPortalContent(state.content)))throw replicaUnavailable();
  return {json:{mapPortals:state}};
 }
 const mapPresentation=await readMapPresentation(project);
 if(presentation!==null)return {json:{mapPresentation}};
 const state=await readReplicaObject(project,base+'/placement.json',512*1024);
 if(state===null){
  if(asset!==null)throw fail(404,'MAP_START_IMAGE_NOT_FOUND');
  return {json:{startMap:null,mapPresentation}};
 }
 if(state.schemaVersion!==mapStartSchema||state.projectId!=='binari'||state.revision===0||
  !mapStartExpected({revision:state.revision,officialRequestId:state.officialRequestId})||!validMapStartContent(state.content)||
  !state.snapshots||Object.keys(state.snapshots).length!==state.content.layers.length)throw replicaUnavailable();
 const imageSizes=new Map();
 for(const pin of state.content.layers){
  const snapshot=state.snapshots[pin.bundleId];
  const layer=projectMapLayerSnapshot(snapshot,pin);
  if(!layer||typeof snapshot.title!=='string'||!snapshot.title.trim())throw replicaUnavailable();
  for(const item of layer.plan.layers){
   if(imageSizes.has(item.sha256)&&imageSizes.get(item.sha256)!==item.bytes)throw replicaUnavailable();
   imageSizes.set(item.sha256,item.bytes);
  }
 }
 if(asset===null)return {json:{startMap:state,mapPresentation}};
 const size=imageSizes.get(asset);
 if(!size)throw fail(404,'MAP_START_IMAGE_NOT_FOUND');
 const bytes=await project.readBytes(base+'/images/'+asset+'.png',size);
 if(!(bytes instanceof Uint8Array)||bytes.length!==size||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
 return {mime:'image/png',bytes};
}
