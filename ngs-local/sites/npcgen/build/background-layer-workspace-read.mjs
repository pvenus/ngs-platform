import {splitBackgroundPlacementMetadata} from './background-placement-metadata.mjs';
import {readMapPresentation} from './map-start-read.mjs';
import {backgroundPlacementRenderPlan,validBackgroundPlacementHead,validBackgroundPlacementTexture,isBackgroundPlacementProp,backgroundPropMaxWidth,backgroundPropMaxHeight,backgroundPlacementPngLimit,backgroundPropTexturePngLimit} from './background-layer-placement-contract.mjs';
import {backgroundPublishedSplitSpec,groundPropPublishedSpec,hasOrderedLayerMembers,splitSpec,visionGroup,sharedFarGroup,sharedFarLayers,freshFinalLayers,fixedLayerRoles,validLayerPin,ownLayerPin} from './background-layer-request-contract.mjs';
import {validBackgroundLayerComparison} from './background-layer-comparison-contract.mjs';
import {hashReplicaBytes, readReplicaObject, replicaUnavailable} from './workspace-read-storage.mjs';
const base='background-layers',catalogPath=base+'/meta/content.json';
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const setId=v=>typeof v==='string'&&/^background\.layers\.[a-f0-9]{64}$/u.test(v);
const key=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,35}$/u.test(v);
const projectId='binari';
const invalid=(code,status)=>Object.assign(Error(code),{status});
const paths=new Set(['projectId','assetSha256','placementBundleId','mapStoryId']);
const roles=new Set(['original','far','middle','near','occluder']);

const validFarSource=s=>s.depthGroup!==sharedFarGroup?!Object.hasOwn(s,'farSourceAsset'):
 digest(s.farSourceAsset?.sha256)&&s.farSourceAsset.sha256===s.sourceDepthSha256?.far&&
 Number.isSafeInteger(s.farSourceAsset.bytes)&&s.farSourceAsset.bytes>=57&&s.farSourceAsset.bytes<=16*1024*1024&&
 s.farSourceAsset.width===2560&&s.farSourceAsset.height===1440;
function validPreview(s){
 if(!Object.hasOwn(s,'previewAssets'))return true;
 return !Object.hasOwn(s,'depthGroup')&&!Object.hasOwn(s,'reference')&&!s.decomposition&&!s.aspectRatio&&
  [sharedFarLayers,freshFinalLayers].some(spec=>hasOrderedLayerMembers(s.layers,spec))&&hasOrderedLayerMembers(s.previewAssets,fixedLayerRoles.map(role=>({id:role,role})))&&
  s.previewAssets.every(a=>digest(a.sha256)&&Number.isSafeInteger(a.bytes)&&a.bytes>=57&&a.bytes<=16*1024*1024&&a.width===2560&&a.height===1440);
}
const farPlacement=Object.freeze({sky:[0,'top'],'distant-scenery':[270,'center'],'near-backdrop':[480,'bottom']});
function validPlacement(asset,set){
 if(asset==null)return false;
 if(!Object.hasOwn(asset,'placement'))return !Object.hasOwn(set,'previewAssets')||asset.width===2560&&asset.height===1440;
 const p=asset.placement;
 if(!Object.hasOwn(set,'previewAssets')||!Object.hasOwn(farPlacement,asset.id)||!p||
    !Number.isSafeInteger(asset.width)||!Number.isSafeInteger(asset.height)||
    asset.width<128||asset.width>4096||asset.height<64||asset.height>2160||
    asset.width<asset.height||asset.width*asset.height>8388608)return false;
 const [y,align]=farPlacement[asset.id];
 return Object.keys(p).length===6&&p.x===0&&p.y===y&&p.width===2560&&p.height===960&&p.fit==='contain'&&p.alignY===align;
}
function matchingSplit(s){
 const spec=backgroundPublishedSplitSpec(s),skips=s.skippedLayers;
 if(skips!==undefined&&groundPropPublishedSpec(s)?.length===2)return true;
 if(skips===undefined)return !spec||hasOrderedLayerMembers(s.layers,spec);
 if(s.depthGroup!=='detail-eight'||!spec||!skips||typeof skips!=='object'||Array.isArray(skips))return false;
 const ids=Object.keys(skips);
 return ids.length>0&&ids.every(id=>['middle-props','near-props','middle-background','near-background'].includes(id)&&
  skips[id]===(id.endsWith('-props')?'no_architecture':'no_nature'))&&
  hasOrderedLayerMembers(s.layers,spec.filter(l=>!Object.hasOwn(skips,l.id)));
}
function validPlacementFiles(s){
 const files=s.placementAssets;
 if(files===undefined)return true;
 const ids=['whole-ground','scene-props','left-foreground-props','right-foreground-props'];
 return s.depthGroup==='detail-prop-sheet'&&Array.isArray(files)&&files.length===ids.length&&files.every((a,i)=>
  a?.id===ids[i]&&digest(a.sha256)&&validBackgroundPlacementTexture(a)&&
  Number.isInteger(a.width)&&a.width>=8&&a.width<=(isBackgroundPlacementProp(a.id)?backgroundPropMaxWidth:2560)&&
  Number.isInteger(a.height)&&a.height>=8&&a.height<=(isBackgroundPlacementProp(a.id)?backgroundPropMaxHeight:1440));
}
function detailAtlas(a,s){
 return s.depthGroup==='detail-prop-sheet'&&a?.id==='prop-sheet'&&a.width===5120&&a.height===2880;
}
function validSet(s) {
 return setId(s?.id)&&validFarSource(s)&&validPreview(s)&&validPlacementFiles(s)&&typeof s.title==='string'&&s.title.trim().length>0&&s.title.length<=210&&
  Number.isSafeInteger(s.revision)&&s.revision>0&&Number.isSafeInteger(s.publishedAt)&&s.publishedAt>0&&
  typeof s.scene==='string'&&s.scene.length<=2800&&Array.isArray(s.layers)&&s.layers.length>=(s.decomposition||s.depthGroup?1:2)&&
  (s.decomposition?validBackgroundLayerComparison(s):s.layers.length<=(backgroundPublishedSplitSpec(s)?.length??(s.previewAssets?8:6)))&&
  (!splitSpec(s.depthGroup)||(!s.decomposition&&!Object.hasOwn(s,'aspectRatio')&&validLayerPin(s.reference)&&
   s.reference.sha256===s.assets?.[0]?.sha256))&&matchingSplit(s)&&
  (!visionGroup(s.depthGroup)||s.sourceLayerSha256&&Object.keys(s.sourceLayerSha256).length===s.layers.length&&
   s.layers.every(l=>digest(s.sourceLayerSha256[l.id])))&&
  s.layers.every(l=>key(l?.id)&&roles.has(l.role)&&l.role!=='original'&&typeof l.direction==='string')&&
  new Set(s.layers.map(l=>l.id)).size===s.layers.length&&
  Array.isArray(s.assets)&&s.assets.length===s.layers.length+1&&s.assets.every((a,i)=>
   validPlacement(a,s)&&!Object.hasOwn(a,'textureScale')&&digest(a.sha256)&&Number.isSafeInteger(a.bytes)&&a.bytes>=57&&
   a.bytes<=(detailAtlas(a,s)?backgroundPropTexturePngLimit:backgroundPlacementPngLimit)&&
   (i===0?a.id==='original'&&a.role==='original':a.id===s.layers[i-1].id&&a.role===s.layers[i-1].role));
}
export async function backgroundLayerWorkspaceRead({query,openProject,authorize,capabilities=()=>({})}){
 const fields=[...query.keys()],asset=query.get('assetSha256'),placementBundle=query.get('placementBundleId'),mapStoryId=query.get('mapStoryId');
 if(new Set(fields).size!==fields.length||fields.some(x=>!paths.has(x))||query.get('projectId')!==projectId||
  mapStoryId!==null&&(!/^request\.official\.[a-f0-9]{64}$/u.test(mapStoryId)||asset!==null||placementBundle!==null)||
  asset!==null&&!digest(asset)||placementBundle!==null&&(!setId(placementBundle)||asset!==null))throw invalid('BACKGROUND_LAYER_QUERY_INVALID',400);
 await authorize(projectId);
 const p=await openProject(projectId);
 if(!p)throw replicaUnavailable();
 const catalog=await readReplicaObject(p,catalogPath,1024*1024);
 const sets=[];
 let unavailableSets=0;
 if(catalog!==null){
  const {schemaVersion,itemIds,entries}=catalog;
  if(schemaVersion!=='ngs.background-layer-folder-catalog.v1'||!Array.isArray(itemIds)||itemIds.length>512||
   new Set(itemIds).size!==itemIds.length||!entries||typeof entries!=='object'||Array.isArray(entries)||
   Object.keys(entries).length!==itemIds.length||itemIds.some(id=>!setId(id)||!Object.hasOwn(entries,id)||!digest(entries[id]?.sha256)))
   throw replicaUnavailable();
  for(let i=0;i<itemIds.length;i+=8){
   const group=await Promise.all(itemIds.slice(i,i+8).map(async id=>{
    let data;
    try{data=await p.readBytes(base+'/'+id+'/source.json',64*1024);}
    catch(error){
     if(error?.code==='ENOENT'||[404,413,503].includes(error?.status))return null;
     throw error;
    }
    if(!(data instanceof Uint8Array)||data.length>64*1024||await hashReplicaBytes(data)!==entries[id].sha256)return null;
    let set;
    try{set=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));}catch{return null;}
    return validSet(set)&&set.id===id?set:null;
   }));
   for(const row of group)if(row)sets.push(row);else unavailableSets++;
  }
 }
 if(asset!==null){
  const refs=set=>[...set.assets,...(set.previewAssets??[]),...(set.placementAssets??[]),...(set.farSourceAsset?[set.farSourceAsset]:[])];
  const owner=sets.find(s=>refs(s).some(a=>a.sha256===asset));
  const row=owner&&refs(owner).find(a=>a.sha256===asset);
  if(!row){
   // The normal half of a vision comparison can be retained by the published
   // vision set even after the original directory leaves the catalogue.
   const limit=16*1024*1024;
   for(const set of sets){
    if(!visionGroup(set.depthGroup)||!Object.values(set.sourceLayerSha256).includes(asset))continue;
    let bytes;
    try{bytes=await p.readBytes(base+'/'+set.id+'/'+asset+'.png',limit);}
    catch(error){if(error?.code==='ENOENT'||error?.status===404)continue;throw error;}
    if(bytes==null)continue;
    if(!(bytes instanceof Uint8Array)||bytes.length>limit||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
    return {mime:'image/png',bytes};
   }
   throw invalid('BACKGROUND_LAYER_ASSET_NOT_FOUND',404);
  }
  const bytes=await p.readBytes(base+'/'+owner.id+'/'+asset+'.png',row.bytes);
  if(!(bytes instanceof Uint8Array)||bytes.length!==row.bytes||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
  if(isBackgroundPlacementProp(row.id)||detailAtlas(row,owner)){
   const h=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   if(h.getUint32(0)!==0x89504e47||h.getUint32(4)!==0x0d0a1a0a||h.getUint32(12)!==0x49484452||
      h.getUint32(16)!==row.width||h.getUint32(20)!==row.height)throw replicaUnavailable();
  }
  return {mime:'image/png',bytes};
 }
 if(mapStoryId!==null){
  const story=await readReplicaObject(p,'stories/'+mapStoryId+'/overview/metadata.json',64*1024);
  if(!story||story.storyId!==mapStoryId||story.design)throw invalid('STORY_NOT_FOUND',404);
  const allowed=new Set((Array.isArray(story.backgroundReferences)?story.backgroundReferences:[]).filter(setId));
  const byId=new Map(sets.map(s=>[s.id,s]));
  function root(set){
   const seen=new Set();
   while(set?.reference){
    if(seen.has(set.id))return null;
    seen.add(set.id);
    const source=byId.get(set.reference.bundleId),pin=ownLayerPin(source);
    if(!pin||pin.officialRequestId!==set.reference.officialRequestId||pin.sha256!==set.reference.sha256)return null;
    set=source;
   }
   return set&&!set.depthGroup&&allowed.has(set.id)?set:null;
  }
  const candidates=sets.filter(s=>s.depthGroup==='detail-prop-sheet').flatMap(set=>{
   const parent=root(set);return parent?[{set,parent}]:[];
  });
  const maps=[];
  for(let i=0;i<candidates.length;i+=8)await Promise.all(candidates.slice(i,i+8).map(async ({set,parent})=>{
   let placement;
   try{placement=await readReplicaObject(p,base+'/'+set.id+'/placement.json',64*1024);}
   catch(error){if([404,413,503].includes(error?.status)||error?.code==='ENOENT')return;throw error;}
   if(!placement||!validBackgroundPlacementHead(placement,set)||placement.source.sha256!==catalog.entries[set.id].sha256||!backgroundPlacementRenderPlan(set,placement))return;
   maps.push({backgroundId:parent.id,backgroundTitle:parent.title,bundleId:set.id,title:set.title,sourceSha256:placement.source.sha256,
    placementRevision:placement.revision,placementOfficialRequestId:placement.officialRequestId});
  }));
  const backgrounds=sets.filter(s=>!s.depthGroup&&!s.reference&&allowed.has(s.id))
   .map(s=>({id:s.id,title:s.title})).sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.id.localeCompare(b.id));
  return {json:{storyId:mapStoryId,backgrounds,backgroundForBundle:Object.fromEntries(candidates.map(({set,parent})=>[set.id,parent.id])),maps:maps.sort((a,b)=>a.backgroundTitle.localeCompare(b.backgroundTitle,'ko')||a.title.localeCompare(b.title,'ko')||a.bundleId.localeCompare(b.bundleId))}};
 }
 if(placementBundle!==null){
  const set=sets.find(s=>s.id===placementBundle);
  if(!set||set.depthGroup!=='detail-prop-sheet')throw invalid('BACKGROUND_PLACEMENT_NOT_FOUND',404);
  const placement=await readReplicaObject(p,base+'/'+placementBundle+'/placement.json',64*1024);
  if(placement&&!validBackgroundPlacementHead(placement,set))throw replicaUnavailable();
  if(placement&&placement.source.sha256!==catalog.entries[set.id].sha256)throw replicaUnavailable();
  const plan=placement&&backgroundPlacementRenderPlan(set,placement);
  const placementMeta=plan?splitBackgroundPlacementMetadata(placement,plan,await readMapPresentation(p)):null;
  const {schemaVersion,settingsRevision,settingsOfficialRequestId,...spatialPlacement}=placementMeta?.spatial??{};
  return {json:{set,placement,placementMeta,spatialPlacement:placementMeta?spatialPlacement:null}};
 }
 const caps=await capabilities();
 return {json:{sets,...(unavailableSets?{unavailableSets}:{}),createEnabled:caps?.createEnabled===true,updateEnabled:caps?.updateEnabled===true,deleteEnabled:caps?.deleteEnabled===true,...(caps?.visionEnabled===true?{visionEnabled:true}:{}),...(caps?.regenerateEnabled===true?{regenerateEnabled:true}:{}),...(caps?.detailSplitEnabled===true?{detailSplitEnabled:true}:{}),...(caps?.replaceEnabled===true?{replaceEnabled:true}:{}),...(caps?.adaptiveEnabled===true?{adaptiveEnabled:true}:{})}};
}
