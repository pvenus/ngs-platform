import {propSlug} from './prop-workspace-contract.mjs';

// Authoring intent only: master concept and image source are resolved by the owned workflow.
export const npcImageDesignType='npc.design.generate';
export const npcImageDesignSchema='ngs.npc-design-generate';
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const npcDesignHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const npcId=v=>typeof v==='string'&&/^(?:npc|character)[.][A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u.test(v);
export const npcDesignVariantId=v=>typeof v==='string'&&/^(?:cutout|variant)-[a-f0-9]{64}$/u.test(v);
const validText=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.isWellFormed()&&
 new TextEncoder().encode(v).length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(v);
export const npcPortraitNameLimit=100;
export const validNpcPortraitName=v=>validText(v,npcPortraitNameLimit*4)&&[...v].length<=npcPortraitNameLimit&&
 !/[\r\n\t\u2028\u2029]/u.test(v);
export const npcDesignPortraitId=v=>typeof v==='string'&&/^(?:named-portrait\/[a-z0-9][a-z0-9_-]{0,47}|portrait\/(?:representative|idle|combat)\/portrait)$/u.test(v);
export const validNpcDesignPin=(v,kind='variant')=>exact(v,['id','sha256'])&&(kind==='representative'?typeof v.id==='string'&&/^named-portrait\/design-[a-f0-9]{40}$/u.test(v.id):npcDesignVariantId(v.id)||kind==='portrait'&&npcDesignPortraitId(v.id))&&npcDesignHash(v.sha256);
// The form supplies character facts. The image worker reads the published art direction.
export const npcOriginalIdentityFields=Object.freeze([
 Object.freeze({id:'name',label:'이름',max:100,placeholder:'예: 명선'}),
 Object.freeze({id:'identity',label:'역할과 연령대',max:180,placeholder:'예: 가문의 굿을 맡는 노년 무당'}),
 Object.freeze({id:'appearance',label:'외형과 식별 특징',max:300,placeholder:'예: 은백색 쪽머리, 단단한 눈매, 손목 방울'}),
 Object.freeze({id:'costume',label:'대표 의상과 소재',max:300,placeholder:'예: 남색 무명 겉옷, 미색 삼베 치마'}),
 Object.freeze({id:'palette',label:'퍼스널 컬러와 적용 부위',max:220,placeholder:'예: 먹남색(겉옷), 미색(치마), 놋빛(방울)'}),
]);
export const npcOriginalNotesLimit=500;
export function composeNpcOriginalIntent(values,notes=''){
 const lines=npcOriginalIdentityFields.map(({id,label,max})=>{
  const value=typeof values?.[id]==='string'?values[id].trim():'';
  if(!validText(value,max*4)||[...value].length>max||/[\r\n\t\u2028\u2029]/u.test(value))throw Error('NPC_ORIGINAL_IDENTITY_REQUIRED');
  return label+': '+value;
 });
 const extra=typeof notes==='string'?notes.trim():'';
 if(extra&&(!validText(extra,npcOriginalNotesLimit*4)||[...extra].length>npcOriginalNotesLimit))throw Error('NPC_ORIGINAL_NOTES_INVALID');
 const intent=[...lines,'퍼스널 컬러는 지정된 부위에만 적용하며 전체 조명이나 배경을 물들이지 않는다.',
  '추가 요청은 포즈·표정·상황·구도에만 반영하고, 화풍과 렌더링은 게시된 마스터 컨셉을 따른다.',
  ...(extra?['추가 요청:',extra]:[])].join('\n');
 if(!validText(intent,6000)||[...intent].length>2000)throw Error('NPC_ORIGINAL_INTENT_TOO_LONG');
 return intent;
}
export const validNpcPropReference=v=>exact(v,['propId','revision','sha256','imageSha256'])&&propSlug(v.propId)&&
 Number.isSafeInteger(v.revision)&&v.revision>0&&npcDesignHash(v.sha256)&&npcDesignHash(v.imageSha256);
export function validNpcImageDesign(v){
 if(!v||!['original','variant','portrait','representative'].includes(v.kind)||v.schemaVersion!==npcImageDesignSchema||
  v.projectId!=='binari'||!validText(v.intent,6000)||[...v.intent].length>2000)return false;
 const keys=['schemaVersion','projectId','kind','intent'];
 if(v.kind==='original')return exact(v,keys);
 keys.push('npcId','source');
 if(Object.hasOwn(v,'name')){
  if(v.kind!=='portrait'||!validNpcPortraitName(v.name))return false;
  keys.push('name');
 }
 if(Object.hasOwn(v,'propReference')){
  if(v.kind!=='variant'||!validNpcPropReference(v.propReference))return false;
  keys.push('propReference');
 }
 return exact(v,keys)&&npcId(v.npcId)&&validNpcDesignPin(v.source,v.kind);
}
export function validNpcDesignRows(value,owner){
 if(!value||value.npcId!==owner||!value.original||value.original.id!=='original'||
  !npcDesignHash(value.original.sha256)||!validText(value.original.name,480)||!Array.isArray(value.variants)||!value.variants.length)return false;
 const archived=new Map(),history=value.archivedSources;
 if(Object.hasOwn(value,'archivedSources')){
  if(!history||typeof history!=='object'||Array.isArray(history)||!Object.keys(history).length)return false;
  for(const [id,hash] of Object.entries(history)){
   if(!id.startsWith('variant-')||!npcDesignVariantId(id)||!npcDesignHash(hash))return false;
   archived.set(id,hash);
  }
 }
 const used=new Set(),byId=new Map(),prior=new Map([['original',value.original.sha256]]);
 for(const v of value.variants){
  if(!v||!npcDesignVariantId(v.id)||!npcDesignHash(v.sha256)||!validText(v.name,480)||byId.has(v.id)||archived.has(v.id))return false;
  // A fixed cutout is traceable to this owner's immutable original.
  const first=byId.size===0;
  if(first?v.locked!==true||!v.id.startsWith('cutout-')||v.source?.id!=='original':v.locked===true||!v.id.startsWith('variant-')||!npcDesignVariantId(v.source?.id))return false;
  if(!exact(v.source,['id','sha256'])||!npcDesignHash(v.source.sha256)||
   (prior.get(v.source.id)??archived.get(v.source.id))!==v.source.sha256)return false;
  if(archived.has(v.source.id))used.add(v.source.id);
  byId.set(v.id,v);prior.set(v.id,v.sha256);
 }
 return used.size===archived.size;
}
