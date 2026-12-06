export const backgroundLayerCreateType='background.layer.workflow', backgroundLayerCreateSchema='ngs.background-layer-workflow.v1';
export const backgroundLayerUpdateType='background.layer.update', backgroundLayerUpdateSchema='ngs.background-layer-update.v1';
export const backgroundLayerTypes=Object.freeze([backgroundLayerCreateType,backgroundLayerUpdateType]);
export const layerAspectRatios=Object.freeze(['2:1','3:1','4:1']);
export const fixedLayerRoles=Object.freeze(['far','middle','near']);
export const groupedLayerRole=(group,i)=>group==='far'?(i===0?'far':'middle'):'near';
export const referencePin=row=>row?.reference??(row?.assets?.[0]?.role==='original'?{
 bundleId:row.id,officialRequestId:row.officialRequestId,sha256:row.assets[0].sha256}:null);
export const validLayerPin=p=>p&&Object.keys(p).length===3&&id(p.bundleId)&&
 typeof p.officialRequestId==='string'&&/^request[.]official[.][a-f0-9]{64}$/u.test(p.officialRequestId)&&
 typeof p.sha256==='string'&&/^[a-f0-9]{64}$/u.test(p.sha256);
const schema=backgroundLayerCreateSchema,editSchema=backgroundLayerUpdateSchema;
export const id=v=>typeof v==='string'&&/^background\.layers\.[a-f0-9]{64}$/u.test(v);
export const text=(v,n)=>typeof v==='string'&&v===v.trim()&&v.isWellFormed()&&[...v].length>=1&&[...v].length<=n&&!/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(v);
export function validLayerRequest(v){
 const creating=v?.schemaVersion===schema;
 const grouped=Object.hasOwn(v??{},'depthGroup')||Object.hasOwn(v??{},'reference');
 const keys=creating?['schemaVersion','projectId','title','scene','layers']:[
  'schemaVersion','projectId','title','scene','layers','targetId','expectedRevision'];
 if(grouped)keys.push('depthGroup','reference');
 if(Object.hasOwn(v??{},'aspectRatio')){if(!grouped||!layerAspectRatios.includes(v.aspectRatio))return false;keys.push('aspectRatio');}
 if(!v||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||v.projectId!=='binari'||
   (!creating&&(v.schemaVersion!==editSchema||!id(v.targetId)||!Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<1))||
   !text(v.title,105)||!text(v.scene,1400)||!Array.isArray(v.layers)||grouped&&(!['far','near'].includes(v.depthGroup)||!validLayerPin(v.reference)||
   v.layers.length<1||v.layers.length>6)||!grouped&&v.layers.length!==fixedLayerRoles.length)return false;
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
