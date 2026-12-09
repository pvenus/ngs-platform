import {backgroundPlacementBundleId,backgroundPlacementFiles,backgroundPlacementRenderPlan,backgroundActorPerspectiveScale,backgroundMapExtraHitsFoot,backgroundPropPerspectiveRow,createBackgroundPropInteraction,isBackgroundPlacementProp} from './background-layer-placement-contract.mjs';

import {hashReplicaBytes} from './workspace-read-storage.mjs';

const official=/^request[.]official[.][a-f0-9]{64}$/u;
export function validMapLayerBinding(value){
 return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===3&&
  backgroundPlacementBundleId(value.bundleId)&&Number.isSafeInteger(value.placementRevision)&&
  value.placementRevision>0&&typeof value.placementOfficialRequestId==='string'&&official.test(value.placementOfficialRequestId);
}

// Use the approved detailed placement renderer as the single source of image,
// prop, collision and height data. Never accept a stale or crossed placement.
export function mapLayerProjection(set,placement,binding){
 if(!validMapLayerBinding(binding)||binding.bundleId!==set?.id||
  binding.placementRevision!==placement?.revision||binding.placementOfficialRequestId!==placement?.officialRequestId)return null;
 const plan=backgroundPlacementRenderPlan(set,placement);
 if(!plan)return null;
 return {plan,actorScaleAtY(y){
  return backgroundActorPerspectiveScale(plan.actorPerspective,plan.canvas.height*(1-y/1000));
 }};
}

// Selection queries the authorized catalog. A persisted pin reads ONLY the
// placement revision it was saved with, never an updated head by accident.
export async function readMapLayer({read,projectId,bundleId,binding}){
 if(typeof read!=='function'||!backgroundPlacementBundleId(bundleId)||
  binding!==undefined&&(!validMapLayerBinding(binding)||binding.bundleId!==bundleId))
  throw Error('MAP_LAYER_REFERENCE_INVALID');
 const query=new URLSearchParams({projectId,placementBundleId:bundleId});
 const {set,placement}=await read('/api/background-layers',query)??{};
 if(set?.id!==bundleId||set.depthGroup!=='detail-prop-sheet'||!placement)return null;
 const pin=binding??{bundleId,placementRevision:placement.revision,placementOfficialRequestId:placement.officialRequestId};
 const projection=mapLayerProjection(set,placement,pin);
 return projection?{binding:structuredClone(pin),set,placement,...projection}:null;
}

// Copy only the fields needed to reconstruct the shared plan. Maps own one
// source snapshot per referenced placement; gameplay never re-reads its head.
export function captureMapLayerSnapshot(projected){
 const {set,placement,binding}=projected??{};
 if(!mapLayerProjection(set,placement,binding))return null;
 const files=backgroundPlacementFiles(set);
 return structuredClone({
  binding,
  set:{id:set.id,depthGroup:set.depthGroup,revision:set.revision,officialRequestId:set.officialRequestId,
   assets:files.map(({id,sha256,width,height,bytes,textureScale})=>({id,sha256,width,height,bytes,...(textureScale?{textureScale}:{})})),placementAssets:[]},
  placement,
 });
}

export function projectMapLayerSnapshot(snapshot,binding){
 if(!validMapLayerBinding(binding)||!validMapLayerBinding(snapshot?.binding)||
  Object.keys(binding).some(key=>binding[key]!==snapshot.binding[key]))return null;
 return mapLayerProjection(snapshot.set,snapshot.placement,binding);
}

// Upload to a map-owned content-addressed staging area first. The caller must
// commit the map manifest only after all pins have been verified and retained.
export async function retainMapLayerAssets({snapshot,binding,readPng,retainPng}){
 const projection=projectMapLayerSnapshot(snapshot,binding);
 if(!projection||typeof readPng!=='function'||typeof retainPng!=='function')throw Error('MAP_LAYER_REFERENCE_INVALID');
 const retained=new Map();
 for(const layer of projection.plan.layers){
  const prior=retained.get(layer.sha256);
  if(prior){
   if(prior.bytes!==layer.bytes||prior.imageWidth!==layer.imageWidth||prior.imageHeight!==layer.imageHeight||prior.textureScale!==layer.textureScale)
    throw Error('MAP_LAYER_ASSET_MISMATCH');
   continue;
  }
  const png=await readPng(layer.sha256,layer.bytes);
  if(!(png instanceof Uint8Array)||png.byteLength!==layer.bytes||await hashReplicaBytes(png)!==layer.sha256||
   png[0]!==137||png[1]!==80||png[2]!==78||png[3]!==71||png[4]!==13||png[5]!==10||png[6]!==26||png[7]!==10||
   png[12]!==73||png[13]!==72||png[14]!==68||png[15]!==82||
   new DataView(png.buffer,png.byteOffset,png.byteLength).getUint32(16)!==layer.imageWidth*(layer.textureScale??1)||
   new DataView(png.buffer,png.byteOffset,png.byteLength).getUint32(20)!==layer.imageHeight*(layer.textureScale??1))
    throw Error('MAP_LAYER_ASSET_MISMATCH');
  await retainPng(layer.sha256,png);
  retained.set(layer.sha256,layer);
 }
 return [...retained.keys()];
}

// Assembly and layout preview can consume the same source masks without
// falling back to the obsolete map collision rectangles for a layered zone.
export function mapLayerCollision(projected,masks){
 if(!projected?.plan||!projected.placement||!(masks instanceof Map))return null;
 const {plan,placement}=projected;
 const layers=new Map(plan.layers.map(l=>[l.id,l]));
 const props=[];
 for(const row of placement.content.assets){
  if(!row.visible||!isBackgroundPlacementProp(row.id))continue;
  const l=layers.get(row.id),mask=masks.get(row.id);
  if(!l||mask?.width!==l.imageWidth||mask?.height!==l.imageHeight)return null;
  const interaction=createBackgroundPropInteraction(row,mask);
  if(!interaction)return null;
  props.push({row,layer:l,interaction});
 }
 const overrides=plan.collisionOverrides;
 return Object.freeze({
  hitsFoot(foot){
   if(!Number.isFinite(foot?.x)||!Number.isFinite(foot.y)||!Number.isFinite(foot.radius)||foot.radius<=0)return false;
   return backgroundMapExtraHitsFoot(overrides,foot)||props.some(({row,layer,interaction})=>
    interaction.collidesWithActor(foot,backgroundPropPerspectiveRow(layer.perspective,row,foot.y),overrides?.clearances));
  },
 });
}
