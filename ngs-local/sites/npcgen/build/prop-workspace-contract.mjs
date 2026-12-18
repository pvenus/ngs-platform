/** Same formal prop request envelopes in Local, Space and fixture. */
export const propWorkspacePath='/api/prop-workspace';
export const propTypes=Object.freeze({
 generate:'prop.generate',animation:'prop.animation.generate',scale:'prop.scale.generate',compact:'prop.metadata.compact',
});
const schema={generate:'ngs.prop-generate.v1',animation:'ngs.prop-animation-generate.v1',scale:'ngs.prop-scale-generate.v1',compact:'ngs.prop-metadata-compact.v1'};
const names=Object.keys(propTypes);
// Older authenticated Space sessions may still list the retired action. It never maps to an active request.
const knownCapabilityNames=[...names,'regenerate'];
export const propScalePercents=Object.freeze([100,90,80,70,60,50,40,30,20,10,5]);
export const validPropScalePercent=value=>propScalePercents.includes(value);
export const validPropScalePercents=value=>Array.isArray(value)&&value.length>=1&&value.length<=propScalePercents.length&&
 value.every(validPropScalePercent)&&new Set(value).size===value.length;
const utf8=new TextEncoder();
export const propSlug=v=>typeof v==='string'&&v.length>=2&&v.length<=80&&/^[a-z0-9]+(?:[-._][a-z0-9]+)*$/u.test(v)&&v===v.trim();
export const propSha=v=>typeof v==='string'&&v.length===64&&/^[a-f0-9]{64}$/u.test(v);
export const propRevision=v=>Number.isSafeInteger(v)&&v>0&&v<Number.MAX_SAFE_INTEGER;
export const propSpiritProfile='spirit-v2';
const supportedSpiritProfiles=['spirit-v1',propSpiritProfile,'original'];
export const propMotion=v=>v==='still'||v==='subtle';
export const exactPropKeys=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v,max)=>typeof v==='string'&&v.isWellFormed()&&v===v.trim()&&v.length>0&&utf8.encode(v).length<=max&&
 !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(v);
const source=v=>exactPropKeys(v,['revision','sha256'])&&propRevision(v.revision)&&propSha(v.sha256);
const validPropReferencePin=(v,target)=>exactPropKeys(v,['propId','revision','sha256'])&&
 propSlug(v.propId)&&v.propId!==target&&source({revision:v.revision,sha256:v.sha256});
export const validPropBackgroundLayerPin=v=>exactPropKeys(v,['bundleId','revision','officialRequestId','sha256'])&&
 typeof v.bundleId==='string'&&/^background[.]layers[.][a-f0-9]{64}$/u.test(v.bundleId??'')&&propRevision(v.revision)&&
 typeof v.officialRequestId==='string'&&/^request[.]official[.][a-f0-9]{64}$/u.test(v.officialRequestId??'')&&propSha(v.sha256);
export const propBackgroundLayerPin=row=>{
 const original=row?.assets?.find?.(a=>a?.id==='original'&&a?.role==='original');
 const pin={bundleId:row?.id,revision:row?.revision,officialRequestId:row?.officialRequestId,sha256:original?.sha256};
 return validPropBackgroundLayerPin(pin)&&Number.isSafeInteger(original.bytes)&&original.bytes>0&&original.bytes<=8*1024*1024?pin:null;
};
export const validPropGenerateReference=(v,target)=>validPropReferencePin(v,target)||
 exactPropKeys(v,['backgroundLayer'])&&validPropBackgroundLayerPin(v.backgroundLayer)||
 exactPropKeys(v,['backgroundLayer','prop'])&&validPropBackgroundLayerPin(v.backgroundLayer)&&validPropReferencePin(v.prop,target)||
 exactPropKeys(v,['prop','additionalProp'])&&validPropReferencePin(v.prop,target)&&validPropReferencePin(v.additionalProp,target)&&v.prop.propId!==v.additionalProp.propId;
export const propAction=type=>names.find(k=>propTypes[k]===type);
export function validPropActions(v){
 return Array.isArray(v)&&v.length>0&&v.length<=knownCapabilityNames.length&&v.every((name,i)=>knownCapabilityNames.includes(name)&&v.indexOf(name)===i);
}
export function validPropPayload(type,p){
 const k=propAction(type),base=['schemaVersion','projectId','propId'];
 if(!k||p?.schemaVersion!==schema[k]||p.projectId!=='binari'||!propSlug(p.propId))return false;
 if(k==='compact')return exactPropKeys(p,[...base,'source'])&&source(p.source);
 if(k==='scale')return exactPropKeys(p,[...base,'source','scalePercents'])&&source(p.source)&&validPropScalePercents(p.scalePercents);
 if(k==='generate'){
  const scales=Object.hasOwn(p,'scalePercents'),reference=Object.hasOwn(p,'reference'),profile=Object.hasOwn(p,'presentationProfile');
  const fields=[...base,'intent','designContextSha256',
   ...(Object.hasOwn(p,'motion')?['motion']:[]),...(reference?['reference']:[]),...(profile?['presentationProfile']:[]),...(scales?['scalePercents']:[])];
  return exactPropKeys(p,fields)&&(!scales||p.presentationProfile===propSpiritProfile&&validPropScalePercents(p.scalePercents))&&(!profile||supportedSpiritProfiles.includes(p.presentationProfile))&&(!reference||validPropGenerateReference(p.reference,p.propId)&&(!p.reference.additionalProp||p.presentationProfile==='original'))&&!(p.presentationProfile==='original'&&p.motion==='subtle')&&
   text(p.intent,4000)&&propSha(p.designContextSha256)&&(!Object.hasOwn(p,'motion')||propMotion(p.motion));
 }
 const profile=Object.hasOwn(p,'renderProfile');
 return exactPropKeys(p,[...base,'source','motionId','prompt',...(profile?['renderProfile']:[])])&&
  (!profile||p.renderProfile==='prop-loop-17-v1'||p.propId==='candle-brass-petal-unlit-clean'&&p.renderProfile==='candle-chroma-headroom-v1')&&
  source(p.source)&&propSlug(p.motionId)&&text(p.prompt,2000)&&!/\bembedding:/iu.test(p.prompt);
}
export const propPayload=(action,input)=>({...input,schemaVersion:schema[action],projectId:'binari'});

export const propAnimationRemoveType='prop.animation.remove';
export const propAnimationRemoveSchema='ngs.prop-animation-remove.v1';
export const validPropAnimationRemove=p=>exactPropKeys(p,['schemaVersion','projectId','propId','source','motionIds'])&&
 p.schemaVersion===propAnimationRemoveSchema&&p.projectId==='binari'&&propSlug(p.propId)&&source(p.source)&&
 Array.isArray(p.motionIds)&&p.motionIds.length>=1&&p.motionIds.length<=30&&p.motionIds.every(propSlug)&&new Set(p.motionIds).size===p.motionIds.length;
