import {mapCanonical,officialId,validMapLayout,validMapState} from './map-contract.mjs';
import {mapPortalSchema,mapPortalsMatchStart,validMapPortalContent,validMapStartContent} from './map-start-contract.mjs';
import {readMapLayer} from './map-layer-source.mjs';
const modeIsValid=mode=>mode==='2d'||mode==='3d';

// Shared read model. All layout data comes from authorized published endpoints.
// A catalog map owns exact pins; the established start flow still refreshes its pins on every start.
export async function loadPublishedMap({read,projectId,mapId,includeRitual=true}){
 if(typeof read!=='function'||projectId!=='binari'||mapId!==undefined&&!officialId(mapId))
  throw Error('MAP_LOAD_REFERENCE_INVALID');
 const query=extra=>new URLSearchParams({projectId,...extra});
 const start=extra=>read('/api/map-start',query(extra));
 let map=null,startMap=null,portals=null,mapPresentation=null,ritualAssembly=null,mode,pins;
 if(mapId!==undefined){
  ({map}=await read('/api/map-workspace',query({item:mapId}))??{});
  if(!validMapState(map)||map.mapId!==mapId||!validMapLayout(map.graph))throw Error('MAP_LOAD_LAYOUT_UNAVAILABLE');
  ({mapPresentation}=await start({})??{});
  ({mode,layers:pins}=map.graph);
 }else{
  const [head,publishedPortals,ritual]=await Promise.all([start({}),start({portals:'1'}),includeRitual?start({ritual:'1'}):null]);
  ({startMap,mapPresentation}=head??{});
  portals=publishedPortals?.mapPortals;
  ritualAssembly=ritual?.ritualAssembly??null;
  if(!validMapStartContent(startMap?.content)||portals?.schemaVersion!==mapPortalSchema||
     !validMapPortalContent(portals.content)||!mapPortalsMatchStart(portals.content,startMap))
   throw Error('MAP_LOAD_START_ROUTE_UNAVAILABLE');
  mode=mapPresentation?.content?.mode??'2d';
  pins=startMap.content.layers;
 }
 if(!modeIsValid(mode))throw Error('MAP_LOAD_MODE_INVALID');
 const layers=await Promise.all(pins.map(async pin=>{
  let metadata;
  const layer=await readMapLayer({projectId,bundleId:pin.bundleId,binding:map?pin:undefined,
   read:async(path,params)=>{
    const data=await read(path,params);
    metadata=data?.placementMeta;
    return data;
   }});
  if(!layer||layer.binding.placementRevision<pin.placementRevision||
     (layer.binding.placementRevision===pin.placementRevision&&
      layer.binding.placementOfficialRequestId!==pin.placementOfficialRequestId))
   throw Error('MAP_LOAD_PLACEMENT_UNAVAILABLE: '+pin.bundleId);
  const {binding,plan}=layer;
  const matches=value=>value?.bundleId===binding.bundleId&&value.revision===binding.placementRevision&&
   value.officialRequestId===binding.placementOfficialRequestId;
  const common=metadata?.common,spatial=metadata?.spatial;
  if(common?.schemaVersion!=='ngs.background-placement.common.v1'||!matches(common)||
     common.assets?.length!==plan.layers.length||common.assets.some((item,i)=>{
      const l=plan.layers[i];return item.id!==l.id||item.sha256!==l.sha256||item.visible!==l.visible||item.x!==l.left||item.y!==l.top;
     }))throw Error('MAP_LOAD_COMMON_PLACEMENT_MISMATCH: '+pin.bundleId);
  if(mode==='3d'||spatial){
   const config=mapPresentation?.content?.maps?.find(row=>row.bundleId===pin.bundleId);
   if(spatial?.schemaVersion!=='ngs.background-placement.3d.v1'||spatial.schema!=='ngs.background-spatial-placement'||!matches(spatial)||
      spatial.settingsRevision!==(config?mapPresentation.revision:0)||
      spatial.settingsOfficialRequestId!==(config?mapPresentation.officialRequestId:null)||
      (config&&(spatial.perspective?.strength!==config.strength||spatial.perspective?.depthUnits!==config.depthUnits||
       mapCanonical(spatial.obstacles)!==mapCanonical(config.obstacles))))
    throw Error('MAP_LOAD_SPATIAL_PLACEMENT_MISMATCH: '+pin.bundleId);
  }
  return {...layer,metadata};
 }));
 return {mode,map,startMap,mapPresentation,portals,ritualAssembly,layers};
}
