import {npcSpriteId} from './npc-spritesheet-contract.mjs';
export const actorTypes=['actor.generate','actor.update'];
export const actorSchemas=['ngs.actor-generate.v1','ngs.actor-update.v1'];
export const actorPath='/api/actor-workspace';
export const actorRoot='cinematics/actors';
export const actorDirections=[['nw','북서'],['n','북'],['ne','북동'],['w','서'],['e','동'],['sw','남서'],['s','남'],['se','남동']];
export const actorVariants=['pixel','quarter'];
export const actorDefaultDurationMs=1000;
export const actorDefaultMovement=Object.freeze({walkSpeed:130,runSpeed:230});
const directions=new Set(actorDirections.map(([id])=>id));
const safeId=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/u;
const hash=/^[a-f0-9]{64}$/u;
const motionKey=/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u;
export const validActorInputId=id=>typeof id==='string'&&safeId.test(id);
const pathComponent=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const nativeLayers={'animation-sequences':'raw','animation-alpha':'alpha','animation-processed-directions':'pixel','animation-frames':'pixel'};
export function actorFrameFolderInfo(folderPath,npcId){
 if(typeof folderPath!=='string'||folderPath.length>700)return null;
 const p=folderPath.split('/');
 if(!p.every(x=>pathComponent.test(x))||p[0]!=='npcs'||p[1]!==npcId)return null;
 if(p.length===7&&p[2]==='spritesheets'&&npcSpriteId.test(p[3])&&directions.has(p[4])&&['quarter','pixel','source'].includes(p[5])&&p[6]==='frames')
  return {direction:p[4],layer:p[5]==='pixel'?'pixel':'raw'};
 if(p.length===7&&p[2]==='animation-items'&&/^animation\.[a-f0-9]{64}$/u.test(p[3])&&p[4]==='assets'&&p[5]==='raw'&&directions.has(p[6]))
  return {direction:p[6],layer:'raw'};
 if(p.length===7&&p[2]==='assets'&&Object.hasOwn(nativeLayers,p[3])&&
    ['idle','combat','representative'].includes(p[4])&&directions.has(p[6]))
  return {direction:p[6],layer:nativeLayers[p[3]]};
 return null;
}


const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const actorOfficialId=v=>typeof v==='string'&&/^request\.official\.[a-f0-9]{64}$/u.test(v);
export const actorRevision=v=>Number.isSafeInteger(v)&&v>0&&v<Number.MAX_SAFE_INTEGER;
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.isWellFormed()&&v.length>=1&&v.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(v);
export function validActorSettings(s){
 const hasMovement=s!==null&&typeof s==='object'&&Object.hasOwn(s,'movement');
 const hasScale=s!==null&&typeof s==='object'&&Object.hasOwn(s,'displayScalePercent');
 if(!exact(s,['name','npcId','tts','motions',...(hasMovement?['movement']:[]),...(hasScale?['displayScalePercent']:[])])||
    hasScale&&(!Number.isSafeInteger(s.displayScalePercent)||s.displayScalePercent<1||s.displayScalePercent>400)||
    hasMovement&&(!exact(s.movement,['walkSpeed','runSpeed'])||
      !Object.values(s.movement).every(n=>Number.isSafeInteger(n)&&n>=1&&n<=2000)||
      s.movement.runSpeed<s.movement.walkSpeed)||!text(s.name,100)||!validActorInputId(s.npcId)
    ||s.tts!==null&&(!exact(s.tts,['id','sha256'])||!validActorInputId(s.tts.id)||typeof s.tts.sha256!=='string'||!hash.test(s.tts.sha256))
    ||!Array.isArray(s.motions)||s.motions.length>24)return false;
 const seen=new Set();
 return s.motions.every(m=>{
  const slots=lane=>exact(lane,[...directions])&&Object.values(lane).every(p=>p===null||exact(p,['folderPath'])&&Boolean(actorFrameFolderInfo(p.folderPath,s.npcId)));
  const hasPercent=m!==null&&typeof m==='object'&&Object.hasOwn(m,'framePercent');
  const hasDuration=m!==null&&typeof m==='object'&&Object.hasOwn(m,'durationMs');
  const extra=[...(hasPercent?['framePercent']:[]),...(hasDuration?['durationMs']:[])];
  if(hasDuration&&(!Number.isSafeInteger(m.durationMs)||m.durationMs<100||m.durationMs>10000))return false;
  if(hasPercent&&(!Number.isSafeInteger(m.framePercent)||m.framePercent<0||m.framePercent>100))return false;
  if(!(exact(m,['key','slots',...extra])&&slots(m.slots)||exact(m,['key','variants',...extra])&&exact(m.variants,actorVariants)&&Object.values(m.variants).every(slots))||
   typeof m.key!=='string'||!motionKey.test(m.key)||seen.has(m.key.toLowerCase()))return false;
  seen.add(m.key.toLowerCase());return true;
 });
}
export function validActorRequest(p,type){
 const i=actorTypes.indexOf(type);
 if(i<0||p?.schemaVersion!==actorSchemas[i]||p.projectId!=='binari'||!validActorSettings(p.settings)||new TextEncoder().encode(JSON.stringify(p)).length>44*1024)return false;
 const fields=['schemaVersion','projectId','settings'];
 return i===0?exact(p,[...fields,'intent'])&&text(p.intent,4000):
  exact(p,[...fields,'actorId','expectedRevision','expectedOfficialRequestId','characterNotes'])&&
  actorOfficialId(p.actorId)&&actorRevision(p.expectedRevision)&&actorOfficialId(p.expectedOfficialRequestId)&&text(p.characterNotes,4000);
}
export function validActorRecord(r){
 return exact(r,['schemaVersion','projectId','actorId','officialRequestId','revision','settings','intent','characterNotes'])&&
  r.schemaVersion==='ngs.actor-metadata.v1'&&r.projectId==='binari'&&actorOfficialId(r.actorId)&&actorOfficialId(r.officialRequestId)&&
  actorRevision(r.revision)&&(r.revision!==1||r.actorId===r.officialRequestId)&&validActorSettings(r.settings)&&text(r.intent,4000)&&text(r.characterNotes,4000);
}
