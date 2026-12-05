export const backgroundLayerCreateType='background.layer.workflow', backgroundLayerCreateSchema='ngs.background-layer-workflow.v1';
export const backgroundLayerUpdateType='background.layer.update', backgroundLayerUpdateSchema='ngs.background-layer-update.v1';
export const backgroundLayerTypes=Object.freeze([backgroundLayerCreateType,backgroundLayerUpdateType]);
const roles=['far','middle','near','occluder'];
const schema=backgroundLayerCreateSchema,editSchema=backgroundLayerUpdateSchema;
export const id=v=>typeof v==='string'&&/^background\.layers\.[a-f0-9]{64}$/u.test(v);
const layerId=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,35}$/u.test(v)&&v!=='original';
export const text=(v,n)=>typeof v==='string'&&v===v.trim()&&v.isWellFormed()&&[...v].length>=1&&[...v].length<=n&&!/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(v);
export function validLayerRequest(v){
 const creating=v?.schemaVersion===schema;
 const keys=creating?['schemaVersion','projectId','title','scene','layers']:
  ['schemaVersion','projectId','title','scene','layers','targetId','expectedRevision'];
 if(!v||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||v.projectId!=='binari'||
   (!creating&&(v.schemaVersion!==editSchema||!id(v.targetId)||!Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<1))||
   !text(v.title,105)||!text(v.scene,1400)||!Array.isArray(v.layers)||v.layers.length<2||v.layers.length>6)return false;
 let prior=-1;
 const seen=new Set();
 for(const layer of v.layers){
  if(!layer||!layerId(layer.id)||!text(layer.direction,650)||seen.has(layer.id))return false;
  const index=roles.indexOf(layer.role);
  if(index<0||index<prior)return false;
  prior=index;seen.add(layer.id);
 }
 return true;
}
