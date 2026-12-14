export const backgroundLayerCreateType='background.layer.workflow', backgroundLayerCreateSchema='ngs.background-layer-workflow.v1';
export const backgroundLayerUpdateType='background.layer.update', backgroundLayerUpdateSchema='ngs.background-layer-update.v1';
export const backgroundLayerTypes=Object.freeze([backgroundLayerCreateType,backgroundLayerUpdateType]);
export const layerAspectRatios=Object.freeze(['2:1','3:1','4:1']);
export const groundPropSlots=Object.freeze([
 {id:'far',role:'far',label:'원경'},
 {id:'whole-ground',role:'middle',label:'통바닥'},
 {id:'whole-props',role:'near',label:'전체 프랍'},
].map(Object.freeze));
export const isGroundPropRequest=v=>Boolean(v&&!Object.hasOwn(v,'depthGroup')&&!Object.hasOwn(v,'reference')&&hasOrderedLayerMembers(v.layers,groundPropSlots));
export const groundPropPublishedSpec=v=>(v?.depthGroup&&v.depthGroup!==regenerationGroup)||v?.decomposition||v?.aspectRatio?null:
 (hasOrderedLayerMembers(v?.layers,groundPropSlots)&&!v.skippedLayers?groundPropSlots:
  v?.skippedLayers?.['whole-props']==='no_props'&&Object.keys(v.skippedLayers).length===1&&hasOrderedLayerMembers(v.layers,groundPropSlots.slice(0,2))?groundPropSlots.slice(0,2):null);
export const fixedLayerRoles=Object.freeze(['far','middle','near']);
export const detailPropSheetGroup='detail-prop-sheet';
const propSheetSlot=Object.freeze({id:'prop-sheet',role:'near',label:'프랍 스프라이트 시트'});
export const detailPropSheetSlots=Object.freeze([
 Object.freeze({id:'sky',role:'far',label:'하늘'}),
 Object.freeze({id:'distant-scenery',role:'middle',label:'하늘 외 원경'}),
 propSheetSlot,
]);
const publishedSheetOnly=Object.freeze([propSheetSlot]);
export const backgroundPublishedSplitSpec=row=>row?.depthGroup===detailPropSheetGroup&&hasOrderedLayerMembers(row.layers,publishedSheetOnly)?publishedSheetOnly:regenerationSpec(row)??splitSpec(row?.depthGroup);
export const isPropSheetSource=row=>groundPropPublishedSpec(row)?.length===3&&validLayerPin(ownLayerPin(row));
export const detailDepthGroup='detail-middle-three';
const legacyDetailDepthGroup='detail-three';
export const detailEightResultGroup='detail-eight';
export const regenerationGroup='regenerate-three';
const regenerationLayers=Object.freeze(fixedLayerRoles.map(role=>Object.freeze({id:role,role,source:role,label:({far:'원경',middle:'중경',near:'근경'})[role]})));
const regenerationSpec=row=>row?.depthGroup===regenerationGroup&&hasOrderedLayerMembers(row.layers,groundPropSlots)?groundPropSlots:null;
export const splitSixGroup='split-six',splitSevenGroup='split-seven',sharedFarGroup='split-seven-far';
export const splitSixLayers=Object.freeze([
 Object.freeze({id:'sky',role:'far',label:'하늘',source:'far'}),
 Object.freeze({id:'distant-scenery',role:'middle',label:'하늘 외 원경',source:'far'}),
 Object.freeze({id:'middle-path',role:'middle',label:'중경 길',source:'middle'}),
 Object.freeze({id:'middle-props',role:'middle',label:'길 외 중경',source:'middle'}),
 Object.freeze({id:'near-path',role:'near',label:'근경 길',source:'near'}),
 Object.freeze({id:'near-props',role:'near',label:'길 외 근경',source:'near'}),
]);
export const splitSevenLayers=Object.freeze([...splitSixLayers.slice(0,2),Object.freeze({id:'near-backdrop',role:'middle',label:'가까운 배경',source:'middle',band:'far',depth:.28}),...splitSixLayers.slice(2)]);
export const sharedFarLayers=Object.freeze(splitSevenLayers.map(slot=>slot.id==='near-backdrop'?Object.freeze({...slot,source:'far'}):slot));
export const visionGroup=group=>group==='vision-six'||group==='vision-seven';
export const splitSpec=group=>group===detailPropSheetGroup?detailPropSheetSlots:group===regenerationGroup?regenerationLayers:group===detailDepthGroup?detailMiddleLayers:group===detailEightResultGroup?detailEightLayers:[splitSixGroup,legacyDetailDepthGroup,'vision-six'].includes(group)?splitSixLayers:group===sharedFarGroup?sharedFarLayers:[splitSevenGroup,'vision-seven'].includes(group)?splitSevenLayers:null;
const middleBackground=Object.freeze({id:'middle-background',role:'middle',label:'중경 자연 배경',source:'middle'});
const detailMiddleLayers=Object.freeze([...splitSixLayers.slice(0,3),middleBackground,
 Object.freeze({...splitSixLayers[3],label:'중경 건축물'}),...splitSixLayers.slice(4)]);
const detailEightLayers=Object.freeze([...detailMiddleLayers.slice(0,5),
 Object.freeze({id:'near-background',role:'near',source:'near',label:'근경 자연 배경'}),
 detailMiddleLayers[5],Object.freeze({...detailMiddleLayers[6],label:'근경 건축물'})]);
export const freshFinalLayers=Object.freeze([...sharedFarLayers.slice(0,3),middleBackground,...sharedFarLayers.slice(3)]);
const finalLayerLabels=Object.freeze({
 sky:'원경-원경 · 하늘',
 'distant-scenery':'원경-중경 · 먼 배경',
 'near-backdrop':'원경-근경 · 가까운 배경',
 'middle-background':'중경-배경',
 'middle-path':'중경-땅',
 'middle-props':'중경-프랍',
 'near-path':'근경-길',
 'near-props':'근경-프랍',
});
export const finalLayerLabel=id=>Object.hasOwn(finalLayerLabels,id)?finalLayerLabels[id]:null;
export const visionSourceGroup=row=>row?.depthGroup===splitSixGroup?'vision-six':[splitSevenGroup,sharedFarGroup].includes(row?.depthGroup)?'vision-seven':null;
export const ownLayerPin=row=>row?.assets?.[0]?.role==='original'?{bundleId:row.id,officialRequestId:row.officialRequestId,sha256:row.assets[0].sha256}:null;
export function hasOrderedLayerMembers(rows,spec){
 return Array.isArray(rows)&&rows.length===spec.length&&spec.every((slot,i)=>rows[i]?.id===slot.id&&rows[i]?.role===slot.role);
}
export function isSplitSixSource(row){
 const spec=fixedLayerRoles.map(role=>({id:role,role}));
 return Boolean(row&&(!row.depthGroup||row.depthGroup===regenerationGroup)&&!row.decomposition&&!row.aspectRatio&&
  (hasOrderedLayerMembers(row.previewAssets,spec)||hasOrderedLayerMembers(row.layers,spec)&&hasOrderedLayerMembers(row.assets?.slice(1),spec))&&
  row.assets?.[0]?.id==='original'&&validLayerPin(ownLayerPin(row))&&
  (row.previewAssets??row.assets.slice(1)).every(a=>typeof a.sha256==='string'&&/^[a-f0-9]{64}$/u.test(a.sha256)));
}
export const groupedLayerRole=(group,i)=>group==='far'?(i===0?'far':'middle'):'near';
export const referencePin=row=>row?.reference??(row?.assets?.[0]?.role==='original'?{
 bundleId:row.id,officialRequestId:row.officialRequestId,sha256:row.assets[0].sha256}:null);
export const validLayerPin=p=>p&&Object.keys(p).length===3&&id(p.bundleId)&&
 typeof p.officialRequestId==='string'&&/^request[.]official[.][a-f0-9]{64}$/u.test(p.officialRequestId)&&
 typeof p.sha256==='string'&&/^[a-f0-9]{64}$/u.test(p.sha256);
const schema=backgroundLayerCreateSchema,editSchema=backgroundLayerUpdateSchema;
export const id=v=>typeof v==='string'&&/^background\.layers\.[a-f0-9]{64}$/u.test(v);
export const text=(v,n)=>typeof v==='string'&&v===v.trim()&&v.isWellFormed()&&[...v].length>=1&&[...v].length<=n&&!/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(v);
export const isSceneReferenceSource=row=>isSplitSixSource(row)||Boolean(groundPropPublishedSpec(row)&&validLayerPin(ownLayerPin(row)));
// Match the request's exact 3-plane shape to the current source shape.
export function isCurrentBackgroundLayerReference(payload,source){
 const wanted=payload.sceneReference??payload.reference,known=ownLayerPin(source);
 if(!wanted||!known||['bundleId','officialRequestId','sha256'].some(k=>known[k]!==wanted[k]))return false;
 if(payload.sceneReference)return isSceneReferenceSource(source);
 if(payload.depthGroup===detailPropSheetGroup)return isPropSheetSource(source);
 if(payload.depthGroup===regenerationGroup&&hasOrderedLayerMembers(payload.layers,groundPropSlots))
  return isPropSheetSource(source)&&hasOrderedLayerMembers(source.assets?.slice(1),groundPropSlots)&&
   source.assets.slice(1).every(a=>typeof a.sha256==='string'&&/^[a-f0-9]{64}$/u.test(a.sha256));
 return isSplitSixSource(source);
}
export function validSceneReference(v){
 return v&&Object.keys(v).length===4&&text(v.viewpoint,650)&&
  validLayerPin({bundleId:v.bundleId,officialRequestId:v.officialRequestId,sha256:v.sha256});
}
export const isDetailSectionReplacement=v=>v?.schemaVersion===editSchema&&v.depthGroup===detailPropSheetGroup&&
 (v.replaceSection==='far'||v.replaceSection==='props');
export function validLayerRequest(v){
 if(v?.depthGroup===detailEightResultGroup)return false; // Published layout, not a client-selectable workflow.
 const creating=v?.schemaVersion===schema;
 const split=regenerationSpec(v)??splitSpec(v?.depthGroup);
 const grouped=Object.hasOwn(v??{},'depthGroup')||Object.hasOwn(v??{},'reference');
 const keys=creating?['schemaVersion','projectId','title','scene','layers']:[
  'schemaVersion','projectId','title','scene','layers','targetId','expectedRevision'];
 if(grouped)keys.push('depthGroup','reference');
 if(isDetailSectionReplacement(v))keys.push('replaceSection');
 if(creating&&!grouped&&!isGroundPropRequest(v))return false;
 if(Object.hasOwn(v??{},'sceneReference')){
  if(!creating||grouped||!isGroundPropRequest(v)||!validSceneReference(v.sceneReference))return false;
  keys.push('sceneReference');
 }
 if(Object.hasOwn(v??{},'aspectRatio')){if(split||!grouped||!layerAspectRatios.includes(v.aspectRatio))return false;keys.push('aspectRatio');}
 if(!v||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||v.projectId!=='binari'||
   (!creating&&(v.schemaVersion!==editSchema||!id(v.targetId)||!Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<1))||
   !text(v.title,105)||!text(v.scene,1400)||!Array.isArray(v.layers)||grouped&&(!(['far','near'].includes(v.depthGroup)||split)||!validLayerPin(v.reference)||
   v.layers.length<1||v.layers.length>(split?.length??6))||!grouped&&v.layers.length!==fixedLayerRoles.length)return false;
 if(creating&&isGroundPropRequest(v))return v.layers.every(l=>Object.keys(l).length===3&&text(l.direction,650));
 if(split)return (creating||isDetailSectionReplacement(v))&&hasOrderedLayerMembers(v.layers,split)&&v.layers.every(l=>Object.keys(l).length===3&&text(l.direction,650));
 if(grouped)return v.layers.every((l,i)=>l&&Object.keys(l).length===3&&
  l.id===v.depthGroup+'-0'+(i+1)&&l.role===groupedLayerRole(v.depthGroup,i)&&text(l.direction,650));
 return fixedLayerRoles.every((role,i)=>{
  const layer=v.layers[i];
  return layer&&Object.keys(layer).length===3&&layer.id===role&&layer.role===role&&text(layer.direction,650);
 });
}

export const adaptiveLayerType='background.layer.decompose', adaptiveLayerSchema='ngs.background-layer-decompose.v1';
export const validAdaptiveLayerRequest=v=>Boolean(v&&Object.keys(v).length===5&&
 v.schemaVersion===adaptiveLayerSchema&&v.projectId==='binari'&&text(v.title,105)&&text(v.scene,1400)&&
 (v.source===null||Boolean(validLayerPin(v.source))));

// One typed background request contract for Local, Space and Viewer.
export function validBackgroundLayerCommand(requestType,payload){
 if(!backgroundLayerTypes.includes(requestType))return false;
 if(!validLayerRequest(payload))return false;
 if(isDetailSectionReplacement(payload))return requestType===backgroundLayerUpdateType;
 const create=requestType===backgroundLayerCreateType;
 if(payload.schemaVersion!==(create?backgroundLayerCreateSchema:backgroundLayerUpdateSchema))return false;
 if(isGroundPropRequest(payload))return create;
 const group=payload.depthGroup;
 if(!group)return !create;
 // The new pinned actions are creations and must never reach a revision route.
 if(group===detailDepthGroup)return create&&payload.layers.length===7&&
  payload.layers[2]?.id==='middle-path'&&payload.layers[3]?.id==='middle-background'&&payload.layers[4]?.id==='middle-props'&&
  !Object.hasOwn(payload,'aspectRatio');
 // These two create-only flows use the current shared request contract to
 // validate the exact ordered IDs, including whole-ground variation slots
 // and the independently rendered sky, scenery and atlas.
 if(group===detailPropSheetGroup||group===regenerationGroup)return create&&!Object.hasOwn(payload,'aspectRatio');
 if((visionGroup(group)||group===sharedFarGroup)&&!create)return false;
 return Boolean(splitSpec(group)||payload.aspectRatio);
}

// Shared main catalog: derived versions are visible in their parent detail, not as base rows.
export const isBackgroundLayerMainRow=row=>!row.depthGroup&&!row.reference;
export const backgroundLayerMainRows=rows=>rows.filter(isBackgroundLayerMainRow);
