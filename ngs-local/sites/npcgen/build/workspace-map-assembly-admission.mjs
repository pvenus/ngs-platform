import {isSpatialPuzzleTarget,spatialPuzzleMatchesMap,spatialPuzzleBindingsMatch} from './spatial-puzzle-contract.mjs';
import {puzzleProductionMatches,puzzleRecipeTarget,stablePuzzleData} from './puzzle-production-contract.mjs';
import {ritualAssemblyTarget,validRitualAssembly} from './ritual-assembly-contract.mjs';
import {backgroundLayerTypes,validBackgroundLayerCommand} from './background-layer-request-contract.mjs';
import {mapStartRoot,runtimeMapStartRoot,mapStartPath,mapPortalTarget,mapPortalsMatchStart,mapPresentationTarget} from './map-start-contract.mjs';
import {readMapLayer} from './map-layer-source.mjs';
import {backgroundPlacementRoot,backgroundPlacementPin} from './background-layer-placement-contract.mjs';
import {mapBackgroundVariantsForGroups} from './background-playback.mjs';
/** Shared map and assembly validation. Transport supplies authorized reads and readiness. */
import {titleType,titleUpdateRoot,validTitleGenerate} from './title-contract.mjs';
import {fileUpdateType,assemblyUpdateRoot,spriteUpdateRoot,validFileUpdate} from './file-update-envelope.mjs';
import {storyTypes,storyPath,propDocumentView,validStoryRequest} from './story-contract.mjs';
import {actorTypes,actorPath,validActorRequest} from './actor-contract.mjs';
import {mapTypes,validMapRequest} from './map-contract.mjs';
import {assemblyTypes,validAssemblyRequest,assemblyReachable} from './assembly-contract.mjs';
import {fileDeleteType,workspaceDeleteFamily} from './prop-folder-delete-contract.mjs';

export function mapAssemblyAction(type,payload){
 if(backgroundLayerTypes.includes(type))return 'mapEnabled';
 if(type===titleType)return 'fileUpdateEnabled';
 if(type===fileUpdateType)return 'fileUpdateEnabled';
 if(mapTypes.includes(type))return 'mapEnabled';
 if(actorTypes.includes(type))return 'actorEnabled';
 if(storyTypes.includes(type))return 'storyEnabled';
 if(assemblyTypes.includes(type))return 'assemblyEnabled';
 if(type===fileDeleteType){
  const family=workspaceDeleteFamily(payload);
  if(family?.valid(payload))return family.action;
 }
 return null;
}

export function validWorkspaceMapAssemblyCommand(type,payload){
 if(backgroundLayerTypes.includes(type))return validBackgroundLayerCommand(type,payload);
 if(type===titleType)return validTitleGenerate(payload);
 if(type===fileUpdateType)return validFileUpdate(payload);
 if(mapTypes.includes(type))return validMapRequest(payload,type);
 if(actorTypes.includes(type))return validActorRequest(payload,type);
 if(storyTypes.includes(type))return validStoryRequest(payload,type);
 if(assemblyTypes.includes(type))return validAssemblyRequest(payload,type);
 return type===fileDeleteType&&workspaceDeleteFamily(payload)?.valid(payload)===true;
}

const need=(okay,status,code)=>{if(!okay)throw Object.assign(Error(code),{status});};
export async function admitWorkspaceMapAssembly({command,read,puzzleProofReady=false}){
 const type=command.requestType,p=command.payload;
 need(validWorkspaceMapAssemblyCommand(type,p),400,type===titleType?'NGS_TITLE_GENERATE_PAYLOAD_INVALID':type===fileUpdateType?'NGS_FILE_UPDATE_PAYLOAD_INVALID':
  storyTypes.includes(type)?'NGS_STORY_PAYLOAD_INVALID':actorTypes.includes(type)?'NGS_ACTOR_PAYLOAD_INVALID':mapTypes.includes(type)?'NGS_MAP_PAYLOAD_INVALID':assemblyTypes.includes(type)?'NGS_ASSEMBLY_PAYLOAD_INVALID':'NGS_FILE_DELETE_PAYLOAD_INVALID');
 need(p.schemaVersion!=='ngs.assembly-generate.v4'||puzzleProofReady===true,503,'PUZZLE_CSHARP_NOT_READY');
 // The Request Service and planner verify any pinned source through canonical PDS.
 if(backgroundLayerTypes.includes(type))return;
 // Deletes are bound to an exact protected root, directory, revision and
 // producing request. Filex validates the current head under its write lock;
 // using the hosted replica as authority would reject a valid retry after sync.
 if(type===fileDeleteType||type===titleType||type===fileUpdateType&&[titleUpdateRoot,spriteUpdateRoot].includes(p.target.root))return;
 const query=new URLSearchParams({projectId:p.projectId});
 if(type===fileUpdateType&&[mapStartRoot,runtimeMapStartRoot].includes(p.target.root)){
  if(isSpatialPuzzleTarget(p.target.path)){
   const [{map},{spatialPuzzles},{puzzleRecipes}]=await Promise.all([
    read('/api/map-workspace',new URLSearchParams({projectId:p.projectId,item:p.content.mapId})),
    read(mapStartPath,new URLSearchParams({projectId:p.projectId,spatialPuzzleMap:p.content.mapId})),
    read(mapStartPath,new URLSearchParams({projectId:p.projectId,puzzles:'1'})),
   ]);
   need((spatialPuzzles?.revision??0)===p.expected.revision&&(spatialPuzzles?.officialRequestId??null)===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
   need(spatialPuzzleMatchesMap(p.content,map),409,'SPATIAL_PUZZLE_MAP_CHANGED');
   need(spatialPuzzleBindingsMatch(p.content,spatialPuzzles,puzzleRecipes),409,'SPATIAL_PUZZLE_RECIPE_CHANGED');
   const selections=new Map(p.content.pieces.filter(row=>row.imageScalePercent!==undefined).map(row=>[
    JSON.stringify([row.resources.on.propId,row.resources.on.revision,row.resources.on.sha256,row.imageScalePercent]),row]));
   const pins=[...selections.values()];
   for(let i=0;i<pins.length;i+=6)await Promise.all(pins.slice(i,i+6).map(async row=>{
    const source=row.resources.on;
    const {prop}=await read('/api/prop-workspace',new URLSearchParams({projectId:p.projectId,
     propId:source.propId,revision:String(source.revision),sha256:source.sha256}));
    need(prop?.propId===source.propId&&prop.source?.revision===source.revision&&prop.source?.sha256===source.sha256&&
     prop.media?.detail?.mediaType==='image/png'&&prop.scaleVariants?.some(v=>v.scalePercent===row.imageScalePercent&&v.spirit?.mediaType==='image/png'),
     409,'SPATIAL_PUZZLE_RESOURCE_UNAVAILABLE');
   }));
   return;
  }
  if(p.target.path===puzzleRecipeTarget){
   const {puzzleRecipes}=await read(mapStartPath,new URLSearchParams({projectId:p.projectId,puzzles:'1'}));
   need((puzzleRecipes?.revision??0)===p.expected.revision&&(puzzleRecipes?.officialRequestId??null)===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
   return;
  }
  if(p.target.path===mapPresentationTarget){
   const {mapPresentation,startMap}=await read(mapStartPath,query);
   need((mapPresentation?.revision??0)===p.expected.revision&&(mapPresentation?.officialRequestId??null)===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
   const ids=new Set(startMap?.content.layers.map(m=>m.bundleId)??[]);
   need(Boolean(startMap)&&p.content.maps.every(m=>ids.has(m.bundleId)),409,'MAP_PRESENTATION_UNKNOWN_MAP');
   return;
  }
  const {startMap}=await read(mapStartPath,query);
  if(p.target.path===ritualAssemblyTarget){
   const [{mapPortals},{ritualAssembly},{puzzleRecipes}]=await Promise.all([
    read(mapStartPath,new URLSearchParams({projectId:p.projectId,portals:'1'})),
    read(mapStartPath,new URLSearchParams({projectId:p.projectId,ritual:'1'})),
    read(mapStartPath,new URLSearchParams({projectId:p.projectId,puzzles:'1'})),
   ]);
   need((ritualAssembly?.revision??0)===p.expected.revision&&(ritualAssembly?.officialRequestId??null)===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
   need(validRitualAssembly(p.content,startMap,mapPortals),409,'RITUAL_MAP_OR_PORTAL_CHANGED');
   const prior=ritualAssembly?.content?.production;
   need(prior&&stablePuzzleData(prior)===stablePuzzleData(p.content.production)||puzzleProductionMatches(p.content.production,puzzleRecipes),
    409,'PUZZLE_PRODUCTION_CHANGED');
   const pins=new Map();
   for(const puzzle of p.content.puzzles)for(const pin of puzzle.placement?.maps??[])
    pins.set(pin.bundleId+':'+pin.placementOfficialRequestId,pin);
   for(const pin of pins.values())
    need(await readMapLayer({read,projectId:p.projectId,bundleId:pin.bundleId,binding:pin}),409,'RITUAL_DETAIL_PLACEMENT_CHANGED');
   return;
  }
  if(p.target.path===mapPortalTarget){
   const {mapPortals}=await read(mapStartPath,new URLSearchParams({projectId:p.projectId,portals:'1'}));
   need((mapPortals?.revision??0)===p.expected.revision&&(mapPortals?.officialRequestId??null)===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
   need(mapPortalsMatchStart(p.content,startMap),409,'MAP_PORTAL_START_CHANGED');
   return;
  }
  const rev=startMap?.revision??0,id=startMap?.officialRequestId??null;
  need(rev===p.expected.revision&&id===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
  const previous=new Map(startMap?.content.layers.map(pin=>[pin.bundleId,pin])??[]);
  for(const pin of p.content.layers){
   const old=previous.get(pin.bundleId);
   if(old?.placementRevision===pin.placementRevision&&old?.placementOfficialRequestId===pin.placementOfficialRequestId)continue;
   need(await readMapLayer({read,projectId:p.projectId,bundleId:pin.bundleId,binding:pin}),409,'MAP_START_PLACEMENT_STALE');
  }
  return;
 }
 if(type===fileUpdateType&&p.target.root===backgroundPlacementRoot){
  query.set('placementBundleId',p.target.path);
  const {set,placement}=await read('/api/background-layers',query);
  const pin=backgroundPlacementPin({...set,placement});
  need(pin.revision===p.expected.revision&&pin.officialRequestId===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
  const byId=new Map([...set.assets,...(set.placementAssets??[])].map(a=>[a.id,a.sha256]));
  need(p.content.assets.every(a=>a.sourceBundleId===set.id&&a.sha256===byId.get(a.id)),409,'BACKGROUND_PLACEMENT_ASSET_CHANGED');
  return;
 }
 if(type===storyTypes[5]){
  if(p.action==='generate')return;
  query.set('view',propDocumentView);query.set('item',p.source.id);
  const {story}=await read(storyPath,query);
  need(story?.propDocument&&story.storyId===p.source.id&&story.revision===p.source.revision&&
   story.officialRequestId===p.source.officialRequestId,409,'STORY_REVISION_CONFLICT');
  if(p.action==='link-images'){
   const old=new Set(story.propDocument.imagePropIds),added=p.imagePropIds.filter(id=>!old.has(id));
   if(added.length){
    const {props}=await read('/api/prop-workspace',new URLSearchParams({projectId:p.projectId}));
    const known=new Set((props??[]).map(row=>row.propId));
    need(added.every(id=>known.has(id)),409,'PROP_IMAGE_LINK_MISSING');
   }
  }
  return;
 }
 if(type===storyTypes[4]){
  if(p.action==='generate')return;
  query.set('view','characters');
  query.set('item',p.source.id);
  const {story}=await read(storyPath,query);
  need(story?.character?.kind===(p.action==='regenerate-plan'?'plan':'overview')&&
   (p.action!=='regenerate-plan'||story.character.base?.id===p.parentId)&&story.storyId===p.source.id&&
   story.revision===p.source.revision&&story.officialRequestId===p.source.officialRequestId,409,'STORY_REVISION_CONFLICT');
  return;
 }
 if(storyTypes.includes(type)){
  if(type===storyTypes[1]||type===storyTypes[2]||type===storyTypes[3]&&p.storyId){
   query.set('item',p.storyId);
   const {story}=await read(storyPath,query);
   need(story.revision===p.expectedRevision&&story.officialRequestId===p.expectedOfficialRequestId,409,'STORY_REVISION_CONFLICT');
   if(type===storyTypes[3])need(story.design?.kind==='chapter'&&story.design.story.id===p.design.story.id&&story.title===p.title,409,'STORY_REVISION_CONFLICT');
   if(p.propDocumentReferences||p.propReferences||p.backgroundReferences)need(!story.design&&!story.character&&typeof story.markdown==='string',409,'STORY_REVISION_CONFLICT');
   if(p.propDocumentReferences){
    const old=new Set(story.propDocumentReferences??[]),added=p.propDocumentReferences.filter(id=>!old.has(id));
    if(added.length){
     const {rows}=await read(storyPath,new URLSearchParams({projectId:p.projectId,view:propDocumentView}));
     const known=new Set((rows??[]).map(row=>row.storyId));
     need(added.every(id=>known.has(id)),409,'PROP_DOCUMENT_LINK_MISSING');
    }
   }
   if(p.characterReferences){
    need(!story.design,409,'STORY_REVISION_CONFLICT');
    const combined=(story.references??[]).filter(r=>!r.kind.startsWith('character-')).length+p.characterReferences.length;
    need(combined<=16,400,'NGS_STORY_PAYLOAD_INVALID');
   }
  }
  return;
 }
 if(actorTypes.includes(type)){
  if(type===actorTypes[1]){
   query.set('item',p.actorId);
   const {actor}=await read(actorPath,query);
   need(actor.revision===p.expectedRevision&&actor.officialRequestId===p.expectedOfficialRequestId,409,'ACTOR_REVISION_CONFLICT');
  }
  return;
 }
 if(type===fileUpdateType&&p.target.root===assemblyUpdateRoot){
  query.set('item',p.target.path);
  const {assembly}=await read('/api/assembly-workspace',query);
  need(assembly.revision===p.expected.revision&&assembly.officialRequestId===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
  need(assembly.title===p.content.title&&assembly.map.mapId===p.content.mapId,409,'ASSEMBLY_IDENTITY_IMMUTABLE');
  query.set('item',assembly.map.mapId);
  const {map}=await read('/api/map-workspace',query);
  need(assemblyReachable(map.graph,p.content.puzzles),400,'ASSEMBLY_LAYOUT_UNREACHABLE');
  return;
 }
 if(type===mapTypes[0]){
  for(const pin of p.graph.layers)
   need(await readMapLayer({read,projectId:p.projectId,bundleId:pin.bundleId,binding:pin}),409,'MAP_LAYOUT_PLACEMENT_STALE');
  return;
 }
 if(mapTypes.includes(type)||type===fileUpdateType){
  const {backgrounds}=await read('/api/background-workspace',query);
  const pins=new Map(backgrounds.filter(b=>!b.title.endsWith(' · 시네마틱 원본')).map(b=>[b.backgroundId,b.sha256]));
  const graph=type===fileUpdateType?p.content:p.graph;
  need(graph.regions.every(r=>pins.get(r.backgroundId)===r.imageSha256),404,'MAP_BACKGROUND_NOT_FOUND');
  const assets=new Map(backgrounds.map(asset=>[asset.backgroundId,asset])),checked=new Map();
  for(const region of graph.regions){
   if(!region.backgroundPlayback)continue;
   if(!checked.has(region.imageSha256)){
    const scoped=new URLSearchParams({projectId:p.projectId,groups:region.imageSha256});
    const {groups}=await read('/api/background-workspace',scoped);
    checked.set(region.imageSha256,mapBackgroundVariantsForGroups(groups,assets.get(region.backgroundId)));
   }
   const valid=checked.get(region.imageSha256);
   for(const variant of ['pixel','spiritual']){
    const pin=region.backgroundPlayback[variant];
    need(pin===null||valid[variant].some(row=>row.id===pin),404,'MAP_BACKGROUND_ANIMATION_NOT_FOUND');
   }
  }
  if(type===fileUpdateType){
   query.set('item',p.target.path);
   const {map}=await read('/api/map-workspace',query);
   need(map.revision===p.expected.revision&&map.officialRequestId===p.expected.officialRequestId,409,'FILE_UPDATE_REVISION_CONFLICT');
   need(map.graph.title===graph.title,409,'MAP_TITLE_IMMUTABLE');
  }
  if(type===mapTypes[1]){
   query.set('item',p.mapId);
   const {map}=await read('/api/map-workspace',query);
   need(map.revision===p.expectedRevision,409,'MAP_REVISION_CONFLICT');
   need(map.graph.title===p.graph.title,409,'MAP_TITLE_IMMUTABLE');
  }
 }else if(type===assemblyTypes[1]){
  query.set('item',p.assemblyId);
  const {assembly}=await read('/api/assembly-workspace',query);
  need(assembly.revision===p.expectedRevision,409,'ASSEMBLY_REVISION_CONFLICT');
  query.set('item',assembly.map.mapId);
  const {map}=await read('/api/map-workspace',query);
  need(assemblyReachable(map.graph,p.puzzles),400,'ASSEMBLY_LAYOUT_UNREACHABLE');
 }else{
  query.set('item',p.mapId);
  await read('/api/map-workspace',query);
 }
}
