import {actorOfficialId,actorRevision} from './actor-contract.mjs';
export const storyTypes=['story.generate','story.update','story.revise','story.derive','character.design','prop.document'];
export const storySchemas=['ngs.story-generate.v1','ngs.story-update.v1','ngs.story-revise.v1','ngs.story-derive','ngs.character-design','ngs.prop-document'];
export const storyRecordSchema='ngs.story-metadata.v1';
export const storyPath='/api/story-workspace',storyRoot='stories';
export const emptyStoryBindings=()=>({actors:[],cinematics:[],tts:[]});
export const storyBeatKinds=Object.freeze({dialogue:'대사',direction:'지문',cinematic:'시네마틱 연출'});
const ex=(r,keys)=>r!==null&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
const text=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&v===v.trim()&&v.isWellFormed()&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v);
const slug=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,63}$/u.test(v);
export const storyAssetId=actorOfficialId;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const size=(v,n)=>new TextEncoder().encode(JSON.stringify(v)).length<=n;
const castRoleId=slug;
export const storyNpcId=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(v);
export function validStoryCast(v){
 if(!Array.isArray(v)||v.length>16)return false;
 const ids=new Set();
 return v.every(r=>ex(r,['id','label','description','npcId'])&&castRoleId(r.id)&&!ids.has(r.id)&&
  Boolean(ids.add(r.id))&&text(r.label,100)&&text(r.description,300)&&(r.npcId===null||storyNpcId(r.npcId)));
}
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
const characterLink=r=>ex(r,['id','kind'])&&['character-overview','character-plan'].includes(r.kind)&&actorOfficialId(r.id);
const characterLinks=v=>Array.isArray(v)&&v.length<=16&&new Set(v.map(r=>r?.id)).size===v.length&&v.every(characterLink);

const propIds=v=>Array.isArray(v)&&v.length<=128&&new Set(v).size===v.length&&v.every(id=>typeof id==='string'&&id.length>=2&&id.length<=80&&id===id.trim()&&/^[a-z0-9]+(?:[-._][a-z0-9]+)*$/u.test(id));
export const storyBackgroundId=id=>typeof id==='string'&&id.length===82&&/^background\.layers\.[a-f0-9]{64}$/u.test(id);
const backgroundIds=v=>Array.isArray(v)&&v.length<=128&&new Set(v).size===v.length&&v.every(storyBackgroundId);

const propDocumentIds=v=>Array.isArray(v)&&v.length<=128&&v.every(actorOfficialId)&&new Set(v).size===v.length;
export function validStoryRequest(v,type){
 if(type===storyTypes[5]){
  const mode=v?.action;
  return ['generate','regenerate','link-images'].includes(mode)&&ex(v,['schemaVersion','projectId','action','title','intent','source',...(mode==='link-images'?['imagePropIds']:[])])&&
   v.schemaVersion===storySchemas[5]&&v.projectId==='binari'&&text(v.title,100)&&text(v.intent,4000)&&
   (mode==='generate'?v.source===null:designPin(v.source))&&(mode!=='link-images'||propIds(v.imagePropIds));
 }
 if(v&&Object.hasOwn(v,'propDocumentReferences')){
  return type===storyTypes[1]&&ex(v,['schemaVersion','projectId','storyId','expectedRevision','expectedOfficialRequestId','propDocumentReferences'])&&
   v.schemaVersion===storySchemas[1]&&v.projectId==='binari'&&actorOfficialId(v.storyId)&&actorOfficialId(v.expectedOfficialRequestId)&&
   Number.isSafeInteger(v.expectedRevision)&&v.expectedRevision>=1&&v.expectedRevision<Number.MAX_SAFE_INTEGER&&propDocumentIds(v.propDocumentReferences);
 }
 if(v&&Object.hasOwn(v,'propReferences')){
  return type===storyTypes[1]&&ex(v,['schemaVersion','projectId','storyId','expectedRevision','expectedOfficialRequestId','propReferences'])&&
   v.schemaVersion===storySchemas[1]&&v.projectId==='binari'&&(actorOfficialId)(v.storyId)&&(actorOfficialId)(v.expectedOfficialRequestId)&&
   Number.isSafeInteger(v.expectedRevision)&&v.expectedRevision>=1&&v.expectedRevision<Number.MAX_SAFE_INTEGER&&propIds(v.propReferences);
 }
 if(v&&Object.hasOwn(v,'backgroundReferences')){
  return type===storyTypes[1]&&ex(v,['schemaVersion','projectId','storyId','expectedRevision','expectedOfficialRequestId','backgroundReferences'])&&
   v.schemaVersion===storySchemas[1]&&v.projectId==='binari'&&(actorOfficialId)(v.storyId)&&(actorOfficialId)(v.expectedOfficialRequestId)&&
   Number.isSafeInteger(v.expectedRevision)&&v.expectedRevision>=1&&v.expectedRevision<Number.MAX_SAFE_INTEGER&&backgroundIds(v.backgroundReferences);
 }
 if(type===storyTypes[4])return characterRequest(v);
 if(v&&Object.hasOwn(v,'storyReferences')){
  const ids=v.storyReferences;
  return type===storyTypes[1]&&ex(v,['schemaVersion','projectId','storyId','expectedRevision','expectedOfficialRequestId','storyReferences'])&&
   v.schemaVersion===storySchemas[1]&&v.projectId==='binari'&&actorOfficialId(v.storyId)&&actorOfficialId(v.expectedOfficialRequestId)&&
   Number.isSafeInteger(v.expectedRevision)&&v.expectedRevision>=1&&v.expectedRevision<Number.MAX_SAFE_INTEGER&&
   Array.isArray(ids)&&ids.length<=16&&new Set(ids).size===ids.length&&ids.every(id=>actorOfficialId(id)&&id!==v.storyId);
 }
 if(v&&Object.hasOwn(v,'characterReferences')){
  const {characterReferences}=v;
  return type===storyTypes[1]&&ex(v,['schemaVersion','projectId','storyId','expectedRevision','expectedOfficialRequestId','characterReferences'])&&
   v.schemaVersion===storySchemas[1]&&v.projectId==='binari'&&actorOfficialId(v.storyId)&&actorOfficialId(v.expectedOfficialRequestId)&&
   actorRevision(v.expectedRevision)&&v.expectedRevision<Number.MAX_SAFE_INTEGER&&characterLinks(characterReferences)&&characterReferences.every(r=>r.id!==v.storyId);
 }
 if(v&&Object.hasOwn(v,'references')){
  const {references,...rest}=v;
  return type!==storyTypes[1]&&(validStoryReferences(references)||type===storyTypes[2]&&Array.isArray(references)&&!references.length)&&references.every(x=>x.id!==rest.storyId&&(![storyTypes[0],storyTypes[2]].includes(type)||!['chapter','dialogue'].includes(x.kind))&&!rest.design)&&
   size(v,44*1024)&&validStoryRequest(rest,type);
 }
 if(type===storyTypes[3])return derivedStory(v)&&size(v,44*1024);
 if(!v||v.projectId!=='binari'||!size(v,44*1024))return false;
 const i=storyTypes.indexOf(type),base=['schemaVersion','projectId'],pin=['storyId','expectedRevision','expectedOfficialRequestId'];
 if(i<0||v.schemaVersion!==storySchemas[i])return false;
 if(i===0){const has=Object.hasOwn(v,'cast');return ex(v,[...base,'title','intent',...(has?['cast']:[])])&&text(v.title,100)&&text(v.intent,4000)&&(!has||validStoryCast(v.cast));}
 if(!actorOfficialId(v.storyId)||!actorRevision(v.expectedRevision)||!actorOfficialId(v.expectedOfficialRequestId))return false;
 return i===1?ex(v,[...base,...pin,'script','bindings'])&&validStoryScript(v.script)&&validStoryBindings(v.bindings,v.script):
  ex(v,[...base,...pin,'instructions','cast',...(Object.hasOwn(v,'title')?['title']:[])])&&
  (!Object.hasOwn(v,'title')||text(v.title,100))&&text(v.instructions,4000)&&validStoryCast(v.cast);
}
export const storyMarkdownLimit=40*1024;
export function validStoryMarkdown(value){
 return typeof value==='string'&&Boolean(value.trim())&&value.isWellFormed()&&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)&&new TextEncoder().encode(value).length<=storyMarkdownLimit;
}
export function validStoryMarkdownMetadata(r,stored=false){
 const key=stored?'markdownSha256':'markdown';
 return ex(r,['schemaVersion','projectId','storyId','officialRequestId','revision','title','intent',key,
   ...(r&&Object.hasOwn(r,'propDocument')?['propDocument']:[]),...(r&&Object.hasOwn(r,'propDocumentReferences')?['propDocumentReferences']:[]),...(r&&Object.hasOwn(r,'backgroundReferences')?['backgroundReferences']:[]),...(r&&Object.hasOwn(r,'propReferences')?['propReferences']:[]),...(r&&Object.hasOwn(r,'references')?['references']:[]),...(r&&Object.hasOwn(r,'character')?['character']:[]),...(r&&Object.hasOwn(r,'design')?['design']:[])])&&
   r.schemaVersion===storyRecordSchema&&r.projectId==='binari'&&actorOfficialId(r.storyId)&&actorOfficialId(r.officialRequestId)&&
   actorRevision(r.revision)&&(r.revision!==1||r.storyId===r.officialRequestId)&&text(r.title,100)&&text(r.intent,4000)&&
   (!Object.hasOwn(r,'backgroundReferences')||!r.character&&!r.design&&backgroundIds(r.backgroundReferences))&&
   (!Object.hasOwn(r,'propDocument')||ex(r.propDocument,['imagePropIds'])&&propIds(r.propDocument.imagePropIds)&&!['character','design','references','propReferences','backgroundReferences','propDocumentReferences'].some(k=>Object.hasOwn(r,k)))&&
   (!Object.hasOwn(r,'propDocumentReferences')||!r.character&&!r.design&&!r.propDocument&&propDocumentIds(r.propDocumentReferences))&&
   (!Object.hasOwn(r,'propReferences')||!r.character&&!r.design&&propIds(r.propReferences))&&
   (!Object.hasOwn(r,'references')||!Object.hasOwn(r,'character')&&validStoredStoryReferences(r.references)&&r.references.every(x=>x.id!==r.storyId))&&
   (!Object.hasOwn(r,'character')||validCharacterRecord(r.character))&&
   (!Object.hasOwn(r,'design')||validStoryDesign(r.design)&&r.design.story.id!==r.storyId&&!r.character&&!r.references)&&
   (stored?hash(r[key]):validStoryMarkdown(r[key]));
}
export function validStoryRecord(r){
 if(r&&Object.hasOwn(r,'markdown'))return validStoryMarkdownMetadata(r)&&(r.design?.kind!=='dialogue'||validDialogueMarkdown(r.markdown));
 return ex(r,['schemaVersion','projectId','storyId','officialRequestId','revision','title','intent','script','bindings',...(r&&Object.hasOwn(r,'cast')?['cast']:[]),...(r&&Object.hasOwn(r,'design')?['design']:[]),...(r&&Object.hasOwn(r,'references')?['references']:[]),...(r&&Object.hasOwn(r,'character')?['character']:[])])&&r.schemaVersion===storyRecordSchema&&r.projectId==='binari'&&actorOfficialId(r.storyId)&&actorOfficialId(r.officialRequestId)&&actorRevision(r.revision)&&(r.revision!==1||r.storyId===r.officialRequestId)&&(!Object.hasOwn(r,'design')||validStoryDesign(r.design)&&r.design.story.id!==r.storyId)&&(!Object.hasOwn(r,'references')||(r.design||r.character?validStoryReferences(r.references):validStoredStoryReferences(r.references))&&r.references.every(x=>x.id!==r.storyId))&&(!Object.hasOwn(r,'character')||!r.design&&validCharacterRecord(r.character))&&text(r.title,100)&&text(r.intent,4000)&&validStoryScript(r.script)&&validStoryBindings(r.bindings,r.script)&&(!Object.hasOwn(r,'cast')||validStoryCast(r.cast)&&r.cast.every(x=>r.script.roles.some(role=>role.id===x.id)));
}

const designId=actorOfficialId;
const designPin=p=>ex(p,['id','revision','officialRequestId'])&&designId(p.id)&&designId(p.officialRequestId)&&Number.isSafeInteger(p.revision)&&p.revision>=1;
export function validStoryDesign(v){
 return ex(v,['kind','story','chapter'])&&designPin(v.story)&&
 (v.kind==='chapter'?v.chapter===null:v.kind==='dialogue'&&designPin(v.chapter)&&v.chapter.id!==v.story.id);
}
const derivedStory=v=>v?.design?.kind==='chapter'?
 ex(v,['schemaVersion','projectId','title','intent','design',...(Object.hasOwn(v,'storyId')?['storyId','expectedRevision','expectedOfficialRequestId']:[])])&&
 v.schemaVersion===storySchemas[3]&&v.projectId==='binari'&&text(v.title,100)&&text(v.intent,4000)&&validStoryDesign(v.design)&&
 (!Object.hasOwn(v,'storyId')||v.storyId!==v.design.story.id&&designPin({id:v.storyId,revision:v.expectedRevision,officialRequestId:v.expectedOfficialRequestId})&&v.expectedRevision<Number.MAX_SAFE_INTEGER):
 ex(v,['schemaVersion','projectId','title','intent','design'])&&v.schemaVersion===storySchemas[3]&&
 v.projectId==='binari'&&text(v.title,100)&&text(v.intent,4000)&&validStoryDesign(v.design);

export const validStoryReferences=refs=>Array.isArray(refs)&&refs.length>=1&&refs.length<=16&&
 new Set(refs.map(r=>r?.id)).size===refs.length&&refs.every(r=>ex(r,['id','revision','officialRequestId','kind'])&&
  ['story','chapter','dialogue','character-overview','character-plan'].includes(r.kind)&&designPin({id:r.id,revision:r.revision,officialRequestId:r.officialRequestId}));

const validStoredStoryReferences=refs=>Array.isArray(refs)&&refs.length>=1&&refs.length<=16&&
 new Set(refs.map(r=>r?.id)).size===refs.length&&refs.every(r=>characterLink(r)||ex(r,['id','kind'])&&r.kind==='story'&&actorOfficialId(r.id)||validStoryReferences([r]));

export const characterRoot='character-plans',propDocumentRoot='prop-documents',propDocumentView='prop-documents';
export const validCharacterRecord=v=>ex(v,['kind','category','base','sourceNpcId',...(v&&Object.hasOwn(v,'imageNpcIds')?['imageNpcIds']:[])])&&
 (!Object.hasOwn(v,'imageNpcIds')||v.kind==='overview'&&validCharacterImageLinks(v.imageNpcIds)&&v.imageNpcIds.length>0)&&
 (v.sourceNpcId===null||storyNpcId(v.sourceNpcId))&&
 (v.kind==='overview'?v.category===null&&v.base===null:v.kind==='plan'&&(v.category===null||text(v.category,100))&&designPin(v.base));
const validCharacterImageLinks=ids=>Array.isArray(ids)&&ids.every(storyNpcId)&&new Set(ids).size===ids.length&&JSON.stringify(ids).length<=32*1024;
function characterRequest(v){
 const mode=v?.action;
 return ex(v,['schemaVersion','projectId','action','title','intent','source','sourceNpcId',...(mode==='regenerate-plan'?['parentId']:mode==='link-npc'?['imageNpcIds']:[])])&&
 v.schemaVersion===storySchemas[4]&&v.projectId==='binari'&&text(v.title,100)&&text(v.intent,4000)&&
 (v.sourceNpcId===null||storyNpcId(v.sourceNpcId))&&
 (mode==='generate'?v.source===null:mode==='link-npc'?designPin(v.source)&&v.sourceNpcId===null&&validCharacterImageLinks(v.imageNpcIds):mode==='regenerate'?designPin(v.source):
  ['plan','regenerate-plan'].includes(mode)&&designPin(v.source)&&v.sourceNpcId===null&&
  (mode==='plan'||designId(v.parentId)&&v.parentId!==v.source.id));
}

export const validDialogueMarkdown=value=>typeof value==='string'&&value.trim().length>0&&
 value.trim().split(/\r?\n/u).filter(line=>line.trim()).every(line=>
  /^- \*\*(?=\S)[^*|\[\]<>\r\n]{1,60}\*\* \[감정: (?=\S)[^*|\[\]<>\r\n]{1,80}\]: \S[^\r\n]*$/u.test(line));
