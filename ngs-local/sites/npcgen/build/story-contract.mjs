import {actorOfficialId,actorRevision} from './actor-contract.mjs';
export const storyTypes=['story.generate','story.update'];
export const storySchemas=['ngs.story-generate.v1','ngs.story-update.v1'];
export const storyRecordSchema='ngs.story-metadata.v1';
export const storyPath='/api/story-workspace',storyRoot='cinematics/stories';
export const emptyStoryBindings=()=>({actors:[],cinematics:[],tts:[]});
export const storyBeatKinds=Object.freeze({dialogue:'대사',direction:'지문',cinematic:'시네마틱 연출'});
const ex=(r,keys)=>r!==null&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
const text=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&v===v.trim()&&v.isWellFormed()&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v);
const slug=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,63}$/u.test(v);
export const storyAssetId=actorOfficialId;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const size=(v,n)=>new TextEncoder().encode(JSON.stringify(v)).length<=n;
export function validStoryScript(s){
 if(!ex(s,['roles','beats'])||!Array.isArray(s.roles)||s.roles.length>32||!Array.isArray(s.beats)||s.beats.length<1||s.beats.length>128)return false;
 const roles=new Set(),beats=new Set();
 return s.roles.every(r=>{if(!ex(r,['id','label','description'])||!slug(r.id)||roles.has(r.id)||!text(r.label,100)||!text(r.description,1000))return false;roles.add(r.id);return true;})
 &&s.beats.every(b=>{
  if(!ex(b,['id','kind','roleId','text','direction'])||!slug(b.id)||beats.has(b.id)||!Object.hasOwn(storyBeatKinds,b.kind)||!text(b.direction,1000))return false;
  beats.add(b.id);
  return b.kind==='dialogue'?roles.has(b.roleId)&&text(b.text,4000):b.roleId===null&&b.text==='';
 })&&size(s,40*1024);
}
export function validStoryBindings(v,s){
 if(!ex(v,['actors','cinematics','tts']))return false;
 return [
  [v.actors,'roleId',s.roles.map(r=>r.id),['actorId'],b=>actorOfficialId(b.actorId)],
  [v.cinematics,'beatId',s.beats.filter(r=>r.kind==='cinematic').map(r=>r.id),['cinematicId'],b=>storyAssetId(b.cinematicId)],
  [v.tts,'beatId',s.beats.filter(r=>r.kind==='dialogue').map(r=>r.id),['voiceId','sha256'],b=>storyAssetId(b.voiceId)&&hash(b.sha256)],
 ].every(([rows,key,ids,fields,check])=>{
  if(!Array.isArray(rows)||rows.length>ids.length)return false;
  const allowed=new Set(ids),seen=new Set();
  return rows.every(row=>{if(!ex(row,[key,...fields])||!allowed.has(row[key])||seen.has(row[key])||!check(row))return false;seen.add(row[key]);return true;});
 });
}
export function validStoryRequest(v,type){
 if(!v||v.projectId!=='binari')return false;
 if(type===storyTypes[0])return ex(v,['schemaVersion','projectId','title','intent'])&&v.schemaVersion===storySchemas[0]&&text(v.title,100)&&text(v.intent,4000)&&size(v,44*1024);
 return type===storyTypes[1]&&ex(v,['schemaVersion','projectId','storyId','expectedRevision','expectedOfficialRequestId','script','bindings'])&&v.schemaVersion===storySchemas[1]&&actorOfficialId(v.storyId)&&actorRevision(v.expectedRevision)&&actorOfficialId(v.expectedOfficialRequestId)&&validStoryScript(v.script)&&validStoryBindings(v.bindings,v.script)&&size(v,44*1024);
}
export function validStoryRecord(r){
 return ex(r,['schemaVersion','projectId','storyId','officialRequestId','revision','title','intent','script','bindings'])&&r.schemaVersion===storyRecordSchema&&r.projectId==='binari'&&actorOfficialId(r.storyId)&&actorOfficialId(r.officialRequestId)&&actorRevision(r.revision)&&(r.revision!==1||r.storyId===r.officialRequestId)&&text(r.title,100)&&text(r.intent,4000)&&validStoryScript(r.script)&&validStoryBindings(r.bindings,r.script);
}
