// Authoring intent only: master concept and image source are resolved by the owned workflow.
export const npcImageDesignType='npc.design.generate';
export const npcImageDesignSchema='ngs.npc-design-generate';
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const npcDesignHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const npcId=v=>typeof v==='string'&&/^(?:npc|character)[.][A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u.test(v);
export const npcDesignVariantId=v=>typeof v==='string'&&/^(?:cutout|variant)-[a-f0-9]{64}$/u.test(v);
const validText=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.isWellFormed()&&
 new TextEncoder().encode(v).length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(v);
export const npcDesignPortraitId=v=>typeof v==='string'&&/^(?:named-portrait\/[a-z0-9][a-z0-9_-]{0,47}|portrait\/(?:representative|idle|combat)\/portrait)$/u.test(v);
export const validNpcDesignPin=(v,kind='variant')=>exact(v,['id','sha256'])&&(npcDesignVariantId(v.id)||kind==='portrait'&&npcDesignPortraitId(v.id))&&npcDesignHash(v.sha256);
export function validNpcImageDesign(v){
 if(!v||!['original','variant','portrait'].includes(v.kind)||v.schemaVersion!==npcImageDesignSchema||
  v.projectId!=='binari'||!validText(v.intent,6000)||[...v.intent].length>2000)return false;
 return v.kind==='original'?exact(v,['schemaVersion','projectId','kind','intent']):
  exact(v,['schemaVersion','projectId','kind','intent','npcId','source'])&&npcId(v.npcId)&&validNpcDesignPin(v.source,v.kind);
}
export function validNpcDesignRows(value,owner){
 if(!value||value.npcId!==owner||!value.original||value.original.id!=='original'||
  !npcDesignHash(value.original.sha256)||!validText(value.original.name,480)||!Array.isArray(value.variants)||!value.variants.length)return false;
 const byId=new Map(),prior=new Map([['original',value.original.sha256]]);
 for(const v of value.variants){
  if(!v||!npcDesignVariantId(v.id)||!npcDesignHash(v.sha256)||!validText(v.name,480)||byId.has(v.id))return false;
  // A fixed cutout is traceable to this owner's immutable original.
  const first=byId.size===0;
  if(first?v.locked!==true||!v.id.startsWith('cutout-')||v.source?.id!=='original':v.locked===true||!v.id.startsWith('variant-')||!npcDesignVariantId(v.source?.id))return false;
  if(!exact(v.source,['id','sha256'])||prior.get(v.source.id)!==v.source.sha256)return false;
  byId.set(v.id,v);prior.set(v.id,v.sha256);
 }
 return true;
}
