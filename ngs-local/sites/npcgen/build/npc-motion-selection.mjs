import {sha256Hex} from './browser-sha256.mjs';
/** Portable browser/Local/Space contract for explicit, immutable motion selections. */
// v2 requests derive a combat portrait branch from selected combat presets.
export const selectionSchemaVersion='ngs.npc-one-stop.selection.v2';
export const selectionReplaceSchemaVersion='ngs.npc-one-stop.selection.replace.v2';
export const selectionLegacySchemaVersion='ngs.npc-one-stop.selection.v1';
export const selectionLegacyReplaceSchemaVersion='ngs.npc-one-stop.selection.replace.v1';
export const motionCatalogSchema='ngs.motion-selection-catalog.v1';
export const motionDirections=Object.freeze(['n','ne','e','se','s','sw','w','nw']);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const isSelectionSchema=v=>v===selectionSchemaVersion||v===selectionReplaceSchemaVersion||
 v===selectionLegacySchemaVersion||v===selectionLegacyReplaceSchemaVersion;
export const isMotionPresetId=id=>typeof id==='string'&&id.trim()===id&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(id);
const sha=v=>typeof v==='string'&&v.length===64&&/^[a-f0-9]{64}$/u.test(v);
const pose=v=>v==='idle'||v==='combat';
export const motionSelectionFields=['presetId','posePreset','assetSetSha256'];
export const motionSelectionOf=({presetId,posePreset,assetSetSha256})=>({presetId,posePreset,assetSetSha256});
const validFields=v=>isMotionPresetId(v.presetId)&&pose(v.posePreset)&&sha(v.assetSetSha256);
export function validMotionSelection(value){
 return Array.isArray(value)&&value.length>=1&&
  value.every(row=>exact(row,motionSelectionFields)&&validFields(row))&&
  new Set(value.map(row=>row.presetId.toLowerCase())).size===value.length;
}
export function validMotionChoice(row){
 return exact(row,[...motionSelectionFields,'label'])&&validFields(row)&&typeof row.label==='string'&&row.label.trim().length>0&&row.label.length<=160;
}
export function sameMotionChoice(a,b){
 return a?.presetId===b?.presetId&&a?.posePreset===b?.posePreset&&a?.assetSetSha256===b?.assetSetSha256;
}
export const animationRegenerateType='npc.animation.regenerate';
// v2 uses only already-published direction views of each preset's pinned pose.
export const animationRegenerateSchema='ngs.npc-animation.regenerate.v2';
const animationRegenerateLegacySchema='ngs.npc-animation.regenerate.v1';
export const animationExpansionSchema='ngs.npc-animation.regenerate.v3';
export const validAnimationPortraitPin=p=>exact(p,['sourceId','sourceSha256','officialRequestId'])&&
 typeof p.sourceId==='string'&&/^(?:standard-(?:representative|idle|combat)|named-[a-z0-9][a-z0-9_-]{0,47})$/u.test(p.sourceId)&&
 sha(p.sourceSha256)&&typeof p.officialRequestId==='string'&&/^request\.official\.[a-f0-9]{64}$/u.test(p.officialRequestId);
const npcIdPattern=/^(?:npc|character)\.[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u;
export function validNpcAnimationTarget(id){return typeof id==='string'&&id.length<=128&&id===id.trim()&&npcIdPattern.test(id);}
export function validNpcAnimationRegenerate(value){
 const expanded=value?.schemaVersion===animationExpansionSchema;
 return exact(value,['schemaVersion','projectId','npcId','motionSelection',...(expanded?['portrait']:[])])&&
  (expanded?validAnimationPortraitPin(value.portrait):[animationRegenerateSchema,animationRegenerateLegacySchema].includes(value.schemaVersion))&&
  value.projectId==='binari'&&validNpcAnimationTarget(value.npcId)&&validMotionSelection(value.motionSelection);
}
export const isPoseSelectionV2=schema=>[selectionSchemaVersion,selectionReplaceSchemaVersion,animationRegenerateSchema].includes(schema);
export function npcAnimationRegenerateRequest(npcId,selected,_catalog,poseSelectionV2Enabled=false,portrait){
 const payload={schemaVersion:portrait?animationExpansionSchema:poseSelectionV2Enabled===true?animationRegenerateSchema:animationRegenerateLegacySchema,
  projectId:'binari',npcId,motionSelection:selected,...(portrait?{portrait}:{})};
 if(!validNpcAnimationRegenerate(payload))
  throw Error('모션 프리셋 요청 내용을 확인해 주세요.');
 return payload;
}
export function npcPublishedMotionLabel(posePreset,presetId,catalog=[]){
 return catalog.find(row=>row.posePreset===posePreset&&row.presetId===presetId)?.label??null;
}

const npcSlugPattern=/^[a-z0-9]+(?:[-._][a-z0-9]+)*$/u;
const oneStopId=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const legacyCharacterId=/^character\.([a-z0-9][a-z0-9._-]{1,79})$/u;
export const isNpcWorkflowReplaceSchema=schema=>schema===selectionReplaceSchemaVersion||
 schema===selectionLegacyReplaceSchemaVersion||schema==='ngs.npc-one-stop.replace.v1';

export function npcReplacementSlug(id){
 if(typeof id!=='string'||id!==id.trim()||!oneStopId.test(id))return null;
 const value=id.startsWith('npc.')?id.slice(4).toLowerCase():legacyCharacterId.exec(id)?.[1];
 return typeof value==='string'&&npcSlugPattern.test(value)?value:null;
}

export function validNpcWorkflowIdentity(character,schema){
 if(typeof character?.slug!=='string'||!npcSlugPattern.test(character.slug))return false;
 const id=character.npcId;
 if(!isNpcWorkflowReplaceSchema(schema))
  return typeof id==='string'&&id===id.trim()&&oneStopId.test(id)&&id==='npc.'+character.slug;
 return npcReplacementSlug(id)===character.slug&&(!id.startsWith('character.')||
  ['act1','act01'].includes(character.actId)&&typeof character.chapterId==='string'&&
  character.chapterId===character.chapterId.trim()&&/^(?:ch|chapter0)[1-5]$/u.test(character.chapterId));
}

export const npcBasicLegacySchema='ngs.npc-one-stop.basic.v1';
export const npcBasicSchema='ngs.npc-one-stop.basic.v2';
export const isNpcBasicSchema=schema=>schema===npcBasicSchema||schema===npcBasicLegacySchema;
export function validNpcBasicRequest(value){
 const hasExtra=value!=null&&Object.hasOwn(value,'combatRequirements');
 const legacy=value?.schemaVersion===npcBasicLegacySchema;
 const common=['schemaVersion','projectId','intent','character','sourceRefs',...(legacy?['includeCombat',...(hasExtra?['combatRequirements']:[])]:[])];
 if(!exact(value,common)||!isNpcBasicSchema(value.schemaVersion)||(legacy&&typeof value.includeCombat!=='boolean')||
    typeof value.character?.slug!=='string'||value.character.slug.length<2||value.character.slug.length>80||
    !['act1','act01'].includes(value.character?.actId)||!(/^(?:ch[1-5]|chapter0[1-5])$/u.test(value.character?.chapterId)))return false;
 const {includeCombat,combatRequirements,...body}=value;
 if(hasExtra&&(!includeCombat||typeof combatRequirements!=='string'||!combatRequirements.isWellFormed()||
    !combatRequirements.trim()||combatRequirements!==combatRequirements.trim()||[...combatRequirements].length>900||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(combatRequirements)))return false;
 return validNpcMotionSelectionRequest({...body,schemaVersion:selectionLegacySchemaVersion,motionSelection:[]});
}

export function validNpcMotionSelectionRequest(value){
 const id=v=>typeof v==='string'&&v===v.trim()&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(v);
 const text=(v,max)=>typeof v==='string'&&v.isWellFormed()&&v===v.trim()&&v.length>0&&[...v].length<=max&&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(v);
 const character=value?.character;
 return exact(value,['schemaVersion','projectId','intent','character','sourceRefs','motionSelection'])&&
  value.projectId==='binari'&&isSelectionSchema(value.schemaVersion)&&text(value.intent,3500)&&[...value.intent].length>=5&&
  exact(character,['npcId','name','slug','role','actId','chapterId'])&&id(character.npcId)&&id(character.slug)&&
  validNpcWorkflowIdentity(character,value.schemaVersion)&&
  text(character.name,60)&&text(character.role,300)&&id(character.actId)&&id(character.chapterId)&&
  Array.isArray(value.sourceRefs)&&value.sourceRefs.length>=1&&value.sourceRefs.length<=64&&value.sourceRefs.every(ref=>text(ref,300))&&
  (validMotionSelection(value.motionSelection)||(Array.isArray(value.motionSelection)&&value.motionSelection.length===0&&!isNpcWorkflowReplaceSchema(value.schemaVersion)));
}

export async function publishedMotionChoice(id,meta,label){
 if(!isMotionPresetId(id)||meta?.schemaVersion!=='ngs.motion-preset.v1'||meta.presetId!==id||!pose(meta.posePreset)||!Array.isArray(meta.directions)||
  meta.directions.length!==motionDirections.length)return null;
 const assets=new Map();
 for(const row of meta.directions){
  if(!row||!motionDirections.includes(row.direction)||assets.has(row.direction)||!sha(row.sha256)||row.assetId!==row.sha256+'.mp4'||
   !Number.isSafeInteger(row.bytes)||row.bytes<=12||!Number.isSafeInteger(row.frameCount)||row.frameCount<=1||
   !Number.isFinite(row.fps)||row.fps<=0||row.fps>120||row.cycleCount!==1)return null;
  assets.set(row.direction,row.sha256);
 }
 const payload=['ngs.motion-assets.v1',id,meta.posePreset,motionDirections.map(d=>[d,assets.get(d)])];
 const raw=new TextEncoder().encode(JSON.stringify(payload));
 return {presetId:id,posePreset:meta.posePreset,assetSetSha256:await sha256Hex(raw),label};
}

const quickIds=Object.freeze({
 noncombat:Object.freeze(['walk-flat','run-flat']),
 combat:Object.freeze(['walk-flat','run-flat','sword-attack-flat']),
});
export function quickMotionSelection(kind,rows){
 const want=Object.hasOwn(quickIds,kind)?quickIds[kind]:null;
 if(!want)return null;
 const picked=want.map((id,i)=>rows.find(row=>row.presetId===id&&row.posePreset===(i===2?'combat':'idle')));
 return picked.some(row=>!row)?null:picked.map(motionSelectionOf);
}

export const portraitRegenerateType='npc.portrait.regenerate';
export const portraitRegenerateSchema='ngs.npc-portrait.regenerate.v1';
export const npcPortraitEditScopes=Object.freeze(['reference-and-directions','directions']);
export function validNpcPortraitRegeneration(value){
 return exact(value,['schemaVersion','projectId','npcId','posePreset','scope','intent'])&&
  value.schemaVersion===portraitRegenerateSchema&&value.projectId==='binari'&&validNpcAnimationTarget(value.npcId)&&
  ['idle','combat'].includes(value.posePreset)&&npcPortraitEditScopes.includes(value.scope)&&
  typeof value.intent==='string'&&value.intent.isWellFormed()&&value.intent===value.intent.trim()&&[...value.intent].length<=3500&&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value.intent);
}

export function validNpcWorkflowRequest(v){
 if(v?.projectId!=='binari')return false;
 if(isNpcBasicSchema(v.schemaVersion))return validNpcBasicRequest(v);
 if(isSelectionSchema(v.schemaVersion))return validNpcMotionSelectionRequest(v);
 const fields=['schemaVersion','projectId','character','intent','sourceRefs','includeCombat'];
 if(v.includeCombat===true)fields.push('combatMotionPresets');
 const c=v.character,text=(x,n)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=n,
  ids=(x,n)=>typeof x==='string'&&x.length<=n&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(x);
 return ['ngs.npc-one-stop.v1','ngs.npc-one-stop.replace.v1'].includes(v.schemaVersion)&&exact(v,fields)&&
   exact(c,['npcId','name','slug','role','actId','chapterId'])&&ids(c.npcId,128)&&ids(c.slug,128)&&validNpcWorkflowIdentity(c,v.schemaVersion)&&
   text(c.name,120)&&text(c.role,600)&&ids(c.actId,128)&&ids(c.chapterId,128)&&text(v.intent,7000)&&
   Array.isArray(v.sourceRefs)&&v.sourceRefs.length>=1&&v.sourceRefs.length<=64&&v.sourceRefs.every(x=>text(x,600))&&
   (v.includeCombat===false||v.includeCombat===true&&Array.isArray(v.combatMotionPresets)&&
    v.combatMotionPresets.length>=1&&v.combatMotionPresets.length<=16&&v.combatMotionPresets.every(x=>ids(x,128)));
}

export const animationGenerateType='npc.animation.generate-named';
export const animationGenerateSchema='ngs.npc-animation.generate.v3';
const previousAnimationGenerateSchema='ngs.npc-animation.generate.v2';
const legacyAnimationGenerateSchema='ngs.npc-animation.generate.v1';
const validAnimationName=name=>typeof name==='string'&&name.length>0&&name.length<=100&&name===name.trim().normalize('NFC')&&
 !/[\x00-\x1f\x7f-\x9f\u2028\u2029\\/\uD800-\uDFFF]/u.test(name);
export function validNpcAnimationGenerate(value){
 if(!exact(value,['schemaVersion','projectId','npcId','motionSelection','portrait','animationNames'])||
  ![animationGenerateSchema,previousAnimationGenerateSchema,legacyAnimationGenerateSchema].includes(value.schemaVersion)||value.projectId!=='binari'||!validNpcAnimationTarget(value.npcId)||
  !validMotionSelection(value.motionSelection)||!validAnimationPortraitPin(value.portrait))return false;
 const names=value.animationNames;
 if(value.schemaVersion!==legacyAnimationGenerateSchema&&(value.motionSelection.length!==1||typeof names?.[0]?.name!=='string'||names[0].name.length>90))return false;
 return Array.isArray(names)&&names.length===value.motionSelection.length&&names.every((row,i)=>
  exact(row,['presetId','name'])&&row.presetId===value.motionSelection[i].presetId&&validAnimationName(row.name))&&
  new Set(names.map(row=>row.name.toLowerCase())).size===names.length;
}
export function npcAnimationNamedRequest(npcId,selected,portrait,namesByPreset){
 const payload={schemaVersion:animationGenerateSchema,projectId:'binari',npcId,motionSelection:selected,portrait,
  animationNames:selected.map(({presetId})=>({presetId,name:(namesByPreset.get(presetId)??'').trim().normalize('NFC')}))};
 if(!validNpcAnimationGenerate(payload))throw Error('모션 하나를 선택하고 애니메이션 이름을 입력해 주세요.');
 return payload;
}

export const npcAnimationUpscaleType='npc.animation.upscale';
export const npcAnimationDownscaleType='npc.animation.downscale';
export const npcAnimationScaleSchema='ngs.npc-animation-scale.v1';
export const npcAnimationScaleTypes=Object.freeze([npcAnimationUpscaleType,npcAnimationDownscaleType]);
export function validNpcAnimationScale(type,value){
 return npcAnimationScaleTypes.includes(type)&&exact(value,['schemaVersion','projectId','npcId','animationId','expected','pixelPostprocess'])&&
  value.schemaVersion===npcAnimationScaleSchema&&value.projectId==='binari'&&validNpcAnimationTarget(value.npcId)&&
  typeof value.animationId==='string'&&/^animation\.[a-f0-9]{64}$/u.test(value.animationId)&&
  exact(value.expected,['officialRequestId','sha256'])&&typeof value.expected.officialRequestId==='string'&&
  /^request\.official\.[a-f0-9]{64}$/u.test(value.expected.officialRequestId)&&sha(value.expected.sha256)&&
  typeof value.pixelPostprocess==='boolean'&&(type===npcAnimationDownscaleType||value.pixelPostprocess===false);
}
export function makeNpcAnimationScale(type,npcId,animationId,expected,pixelPostprocess=false){
 const payload={schemaVersion:npcAnimationScaleSchema,projectId:'binari',npcId,animationId,expected,pixelPostprocess};
 if(!validNpcAnimationScale(type,payload))throw Error('NGS_NPC_ANIMATION_SCALE_PAYLOAD_INVALID');
 return payload;
}
