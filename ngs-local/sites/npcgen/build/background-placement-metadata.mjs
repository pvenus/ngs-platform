import {backgroundSpatialPlacement} from './background-spatial-placement.mjs';

// Separate public documents keyed by the same published layer. Older publishers
// still persist their atomic envelope; these are lossless consumer views.
export function splitBackgroundPlacementMetadata(placement,plan,presentation){
 const {bundleId,revision,officialRequestId,content}=placement;
 const refs={bundleId,revision,officialRequestId};
 const planarAssets=content.assets.flatMap(({id,heightBand})=>heightBand?[{id,heightBand:structuredClone(heightBand)}]:[]);
 const sharedAssets=content.assets.map(({heightBand,...asset})=>structuredClone(asset));
 const config=presentation?.content.maps.find(map=>map.bundleId===bundleId);
 const spatialPlacement=backgroundSpatialPlacement(plan,config?{perspective:config,obstacles:config.obstacles}:{});
 return {
  common:{schemaVersion:'ngs.background-placement.common.v1',...refs,canvas:structuredClone(content.canvas),assets:sharedAssets},
  planar:{schemaVersion:'ngs.background-placement.2d.v1',...refs,assets:planarAssets,
   ...Object.fromEntries(['collisionOverrides','actorPerspective','hillZones'].filter(key=>Object.hasOwn(content,key)).map(key=>[key,structuredClone(content[key])]))},
  spatial:{schemaVersion:'ngs.background-placement.3d.v1',...spatialPlacement,
   settingsRevision:config?presentation.revision:0,settingsOfficialRequestId:config?presentation.officialRequestId:null}
 };
}
