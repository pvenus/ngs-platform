/** Portable project workspace DTOs. The selected store is injected by the frontend. */
import {activeConceptReplacementIds,officialConceptId} from './concept-reference-roles.mjs';
import {publishedDocumentMetadata} from './project-document-metadata.mjs';
import {validConceptGroupId} from './local-concept-category-contract.mjs';
import {motionCatalogSchema,publishedMotionChoice} from './npc-motion-selection.mjs';
import {validWorkspacePath,workspaceItemId as itemId,workspaceItemIds,readReplicaObject,hashReplicaBytes,conceptUsesItemMetadata,conceptItemMetadata,replicaUnavailable as unavailable} from './workspace-read-storage.mjs';

const error=(code,status)=>Object.assign(Error(code),{status});
const invalid=()=>error('PROJECT_WORKSPACE_INPUT_INVALID',400);
const missing=()=>error('PROJECT_WORKSPACE_ITEM_NOT_FOUND',404);
export const workspaceTabs=Object.freeze(['concept','npcs','motion-presets']);
const tabs=new Set(workspaceTabs);
export const workspaceMediaLimit=8*1024*1024;
const mediaLimit=workspaceMediaLimit;
const label=(value,fallback)=>typeof value==='string'&&value.trim()?value.trim().slice(0,160):fallback;
const select=(v,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));
const pngHead=new Uint8Array([137,80,78,71,13,10,26,10]);

function ordered(ids,order){
 const distinct=new Set(ids);
 return [...(Array.isArray(order)?order.filter(id=>distinct.delete(id)):[]),...distinct];
}
function conceptHierarchy(index){
 const hierarchy=index?.document?.hierarchy;
 if(hierarchy?.schemaVersion!=='npc-concept-groups.v1'||!Array.isArray(hierarchy.groups)||!hierarchy.groups.length||
    hierarchy.groups.length>100||!Array.isArray(index.sectionIds)||index.sectionIds.some(id=>!itemId(id))||
    new Set(index.sectionIds).size!==index.sectionIds.length)return null;
 const seen=new Set(),categories=new Set(index.sectionIds),active=new Map();
 const archive=hierarchy.archivedCategoryIds??[];
 if(!Array.isArray(archive)||archive.some(id=>!categories.has(id))||new Set(archive).size!==archive.length)return null;
 const archived=new Set(archive),groups=[];
 for(const group of hierarchy.groups){
  if(!group||!validConceptGroupId(group.id)||seen.has(group.id)||typeof group.title!=='string'||
     !group.title.trim()||[...group.title].length>100||!Array.isArray(group.categoryIds))return null;
  seen.add(group.id);groups.push({id:group.id,title:group.title});
  for(const id of group.categoryIds){
   if(!categories.has(id)||active.has(id)||archived.has(id))return null;
   active.set(id,group.id);
  }
 }
 if(active.size+archived.size!==categories.size)return null;
 return {groups,active,archived};
}
async function conceptMarkdownIndex(project,index){
 if(conceptUsesItemMetadata(index)){
  const ids=index.sectionIds;
  const result=new Map();
  if(ids.length>4096)throw unavailable();
  for(let i=0;i<ids.length;i+=12)for(const [id,row] of await Promise.all(ids.slice(i,i+12).map(async id=>
   [id,await readReplicaObject(project,'concept/'+id+'/metadata.json',64*1024)]))){
   if(row===null)throw unavailable();
   result.set(id,{...conceptItemMetadata(row,id),priority:ids.indexOf(id)+1});
  }
  return result;
 }

 const value=index?._markdownSections;
 if(value===undefined)return new Map();
 if(!value||typeof value!=='object'||Array.isArray(value)||!Array.isArray(index.sectionIds))throw unavailable();
 const ids=new Set(index.sectionIds),result=new Map();
 for(const [id,row] of Object.entries(value)){
  if(!itemId(id)||!ids.has(id)||!row||typeof row!=='object'||Array.isArray(row)||
     Object.keys(row).sort().join(',')!=='mode,priority,sha256,title'||
     !['structured','authored'].includes(row.mode)||!Number.isSafeInteger(row.priority)||
     typeof row.sha256!=='string'||!/^[a-f0-9]{64}$/.test(row.sha256)||
     typeof row.title!=='string'||!row.title.trim())throw unavailable();
  result.set(id,row);
 }
 return result;
}
function structuredDisplay(source){
 let fence=0;
 return source.split('\n').filter(line=>{
  if(fence){
   const end=/^ {0,3}(`{3,})\s*$/.exec(line);
   if(end&&end[1].length>=fence)fence=0;
   return true;
  }
  const begin=/^ {0,3}(`{3,})[^`]*$/.exec(line);
  if(begin)fence=begin[1].length;
  // These metadata markers belong to the migration format, not the displayed planning text.
  return !/^<!-- ngs\/(category|field):\{.*\} -->$/.test(line);
 }).join('\n');
}
function motionVariant(meta,id){
 const v=meta.variant;
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='kind,sourcePresetHash,sourcePresetId'||
    v.kind!=='2d'||typeof v.sourcePresetId!=='string'||v.sourcePresetId.trim()!==v.sourcePresetId||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(v.sourcePresetId)||v.sourcePresetId.toLowerCase()===id.toLowerCase()||
    typeof v.sourcePresetHash!=='string'||v.sourcePresetHash.length!==64||!/^[a-f0-9]{64}$/u.test(v.sourcePresetHash))return null;
 return {kind:'2d',sourcePresetId:v.sourcePresetId,sourcePresetHash:v.sourcePresetHash};
}
const motionIndexPath='motion-presets/meta/content.json';
const motionLegacyFolder='motion-presets/presets';
const motionMetadataLimit=16*1024;
const sha256=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
async function motionSource(project){
 const index=project?await readReplicaObject(project,motionIndexPath):null;
 if(!index)return {canonical:false,ids:project?await workspaceItemIds(project,motionLegacyFolder,false):[]};
 const {presetIds,entries}=index;
 if(index.schemaVersion!=='ngs.motion-preset-catalog.v1'||!Array.isArray(presetIds)||presetIds.length>4096||
    presetIds.some(id=>!itemId(id)||/^(meta|presets|assets)$/iu.test(id))||
    new Set(presetIds.map(id=>id.toLowerCase())).size!==presetIds.length||
    !entries||typeof entries!=='object'||Array.isArray(entries)||Object.keys(entries).length!==presetIds.length)
  throw unavailable();
 for(const id of presetIds){
  const entry=Object.hasOwn(entries,id)?entries[id]:null;
  if(!entry||typeof entry!=='object'||!sha256(entry.sha256)||typeof entry.label!=='string'||!entry.label.trim()||
     !Array.isArray(entry.assetIds)||entry.assetIds.length<1||entry.assetIds.length>8||
     new Set(entry.assetIds).size!==entry.assetIds.length||entry.assetIds.some(key=>!isHashMedia(key,'.mp4')))
   throw unavailable();
 }
 return {canonical:true,ids:presetIds,entries};
}
const motionItemFolder=id=>'motion-presets/'+id;
const motionMetaPath=(source,id)=>source.canonical?motionItemFolder(id)+'/metadata.json':motionLegacyFolder+'/'+id+'.json';
async function readMotionMeta(project,source,id){
 const path=motionMetaPath(source,id);
 if(!source.canonical)return readReplicaObject(project,path,motionMetadataLimit);
 const bytes=await project.readBytes(path,motionMetadataLimit);
 // Sync publishes the index after the constituent folders. If a local reader
 // sees an old index during an item update, do not mix revisions or use legacy.
 if(!(bytes instanceof Uint8Array)||bytes.length>motionMetadataLimit||
    await hashReplicaBytes(bytes)!==source.entries[id].sha256)throw unavailable();
 let value;
 try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw unavailable();}
 if(!value||typeof value!=='object'||Array.isArray(value)||value.presetId!==id||
    value.label!==source.entries[id].label||!Array.isArray(value.directions)||value.directions.length!==8||
    new Set(value.directions.map(row=>row?.direction)).size!==8||
    value.directions.some(row=>!motionDirectionKeys.includes(row?.direction)||!isHashMedia(row?.assetId,'.mp4')||
     row.sha256!==row.assetId.slice(0,64)||!source.entries[id].assetIds.includes(row.assetId))||
    new Set(value.directions.map(row=>row.assetId)).size!==source.entries[id].assetIds.length)
  throw unavailable();
 return value;
}
async function findItems(root,tab,conceptIndex,conceptState,markdownIndex){
 const motion=tab==='motion-presets'?await motionSource(root):null;
 const parent=tab==='concept'?'concept':tab==='npcs'?'npcs':'motion-presets';
 const index=tab==='concept'?conceptIndex:tab==='npcs'?await readReplicaObject(root,'npcs/meta/content.json'):null;
 // Only the published canonical Concept index defines visible categories.
 // A removed category's directory can still exist until scoped sync catches up.
 const ids=tab==='concept'?(index?.sectionIds??[]).filter(id=>!conceptState?.archived.has(id)):
  motion?motion.ids:ordered(await workspaceItemIds(root,parent,true),index?.characterOrder);
 const rows=[];
 for(const id of ids){
  if(id==='assets')continue;
  const path=motion?motionMetaPath(motion,id):parent+'/'+id+'/metadata.json',markdown=tab==='concept'?markdownIndex.get(id):null;
  const meta=motion?await readMotionMeta(root,motion,id):markdown?{id,title:markdown.title,priority:markdown.priority}:await readReplicaObject(root,path);
  const identity=tab==='motion-presets'?meta?.presetId:meta?.id;
  if(identity!==id)continue;
  // A malformed marker is not valid publication metadata, and must never
  // be downgraded into an original eligible for NPC production or conversion.
  const variant=tab==='motion-presets'&&Object.hasOwn(meta,'variant')?motionVariant(meta,id):undefined;
  if(variant===null)continue;
  const item={id,label:label(tab==='concept'?meta.title:tab==='npcs'?meta.name:meta.label,id),scope:!motion||motion.canonical?'binari/'+parent+'/'+id:null};
  if(tab==='concept'&&conceptState?.active.has(id)){
   item.groupId=conceptState.active.get(id);
   if(typeof meta.title==='string'&&meta.title.trim()&&[...meta.title.trim()].length<=120)item.title=meta.title.trim();
  }
  rows.push({item,path,meta,markdown,variant,scopedMotion:motion?.canonical,folder:parent+'/'+id});
 }
 if(motion?.canonical){
  const protectedIds=new Set(rows.flatMap(row=>row.variant?[row.variant.sourcePresetId.toLowerCase()]:[]));
  for(const {item} of rows){
   if(!protectedIds.has(item.id.toLowerCase()))item.deleteExpected={presetSha256:motion.entries[item.id].sha256};
  }
 }
 return rows;
}
async function readFlatConceptItems(project,ids){
 const rows=[];
 for(let i=0;i<ids.length;i+=12){
  const items=await Promise.all(ids.slice(i,i+12).map(async id=>{
   const folder='concept/'+id;
   const meta=await readReplicaObject(project,folder+'/metadata.json',64*1024);
   if(meta===null)return null; // The body may arrive first; it is not a catalog entry.
   const entry=publishedDocumentMetadata(meta,'concept',id);
   return {item:{id,label:label(entry.title,id),title:entry.title,updatedAt:entry.updatedAt,scope:'binari/'+folder},
    folder,flatConcept:true,meta:entry};
  }));
  rows.push(...items.filter(Boolean));
 }
 return rows.sort((a,b)=>b.item.updatedAt-a.item.updatedAt||(a.item.id<b.item.id?-1:a.item.id>b.item.id?1:0));
}
const conceptKeys=['id','title','description','priority','summary','fieldIds'];
const fieldKeys=['id','label','title','priority','status','summary','value'];
export const npcKeys=Object.freeze(['id','name','role','kind','chapters','status','summary','publicFace','actualTruth','arc',
 'behavior','belief','desire','fear','relationships','traits','values','voice','numericProfile','openQuestions']);
const planKeys=['id','name','content'];
const motionDirectionKeys=['n','ne','e','se','s','sw','w','nw'];
const metaRow=(path,label,body)=>({path,label,kind:'json',body});
function isHashMedia(path,extension){return typeof path==='string'&&path.length===64+extension.length&&
 /^[a-f0-9]{64}$/.test(path.slice(0,64))&&path.endsWith(extension);}
async function publishedMedia(project,path){
 const result=await project.head(path);
 return !!result&&Number.isSafeInteger(result.size)&&result.size>=0&&result.size<=mediaLimit;
}
async function motionDirectionRows(root,{meta,item,scopedMotion}){
 const entries=Array.isArray(meta.directions)?meta.directions.slice(0,8):[];
 return Promise.all(motionDirectionKeys.map(async direction=>{
  const matches=entries.filter(row=>row?.direction===direction);
  const d=matches.length===1?matches[0]:null;
  const path=d&&isHashMedia(d.assetId,'.mp4')&&d.sha256===d.assetId.slice(0,64)?(scopedMotion?motionItemFolder(item.id)+'/directions/'+direction+'.mp4':'motion-presets/assets/'+d.assetId):null;
  return {direction,path:path&&await publishedMedia(root,path)?path:null,sha:d?.sha256};
 }));
}
async function visibleFiles(root,tab,{item,path,meta,markdown,folder,flatConcept}){
 if(flatConcept){
  const documentPath=folder+'/content.md',bytes=await root.readBytes(documentPath,1024*1024);
  if(bytes===null)return [];
  if(!(bytes instanceof Uint8Array)||bytes.length>1024*1024||await hashReplicaBytes(bytes)!==meta.markdownSha256)throw unavailable();
  let source;
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw unavailable();}
  return [{path:documentPath,label:'카테고리 본문',kind:'markdown',body:{markdown:structuredDisplay(source)}}];
 }
 const sub=folder+(tab==='concept'?'/fields':'/planning');
 const rows=[metaRow(path,item.label,select(meta,tab==='concept'?conceptKeys:npcKeys))];
 if(markdown){
  const documentPath=folder+'/content.md',bytes=await root.readBytes(documentPath,1024*1024);
  if(!bytes||await hashReplicaBytes(bytes)!==markdown.sha256)throw unavailable();
  let source;
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw unavailable();}
  return [{path:documentPath,label:'카테고리 본문',kind:'markdown',
   body:{markdown:markdown.mode==='structured'?structuredDisplay(source):source}}];
 }
 for(const id of ordered(await workspaceItemIds(root,sub,false),tab==='concept'?meta.fieldIds:meta.planningCategoryOrder)){
  const file=sub+'/'+id+'.json',doc=await readReplicaObject(root,file);
  if(doc?.id===id)rows.push(metaRow(file,label(doc.label??doc.name??doc.title,id),select(doc,tab==='concept'?fieldKeys:planKeys)));
 }
 if(tab==='npcs'&&isHashMedia(meta.activePortraitId,'.png')&&Array.isArray(meta.portraits)&&
    meta.portraits.some(p=>p?.assetId===meta.activePortraitId)){
  for(const prefix of [folder+'/assets/']){
   const file=prefix+meta.activePortraitId;
   if(await publishedMedia(root,file)){
    rows.push({path:file,label:'대표 포트레이트',kind:'image',sha:meta.activePortraitId.slice(0,64)});
    break;
   }
  }
 }
 return rows;
}
async function motionSelectionCatalog(project){
 const source=await motionSource(project),ids=source.ids;
 const seen=new Map();
 for(const id of ids)seen.set(id.toLowerCase(),(seen.get(id.toLowerCase())??0)+1);
 const out=Array(ids.length);let cursor=0,unreadable=0;
 async function scan(){
  while(cursor<ids.length){
   const index=cursor++,id=ids[index];
   if(seen.get(id.toLowerCase())!==1)continue;
   try{
    const meta=await readMotionMeta(project,source,id);
    if(!meta||Object.hasOwn(meta,'variant')&&!motionVariant(meta,id))continue;
    out[index]=await publishedMotionChoice(id,meta,label(meta.label,id));
   }catch{unreadable++;}
  }
 }
 await Promise.all(Array.from({length:Math.min(4,ids.length)},scan));
 if(unreadable&&(source.canonical||unreadable===ids.length))throw unavailable();
 return {schemaVersion:motionCatalogSchema,presets:out.filter(Boolean)};
}
export async function workspaceRead({openProject,query,authorize,conceptTargets}){
 const projectId=query.get('projectId'),tab=query.get('tab'),id=query.get('item'),file=query.get('file'),view=query.get('view');
 const keys=[...query.keys()];
 if(keys.length!==new Set(keys).size||keys.some(k=>!['projectId','tab','item','file','view'].includes(k))
    ||!projectId||!tabs.has(tab)||view!==null&&(view!=='selection'||tab!=='motion-presets'||id!==null||file!==null)||id!==null&&!itemId(id)||file!==null&&(!id||!validWorkspacePath(file)))throw invalid();
 await authorize(projectId);
 if(projectId!=='binari')throw missing();
 const project=await openProject(projectId);
 if(view==='selection')return {json:await motionSelectionCatalog(project)};
 const conceptFolders=project&&tab==='concept'?await workspaceItemIds(project,'concept',true):null;
 const replacements=conceptFolders===null?new Set():activeConceptReplacementIds(conceptTargets);
 const activated=replacements.size>0;
 const conceptIndex=!activated&&conceptFolders?.includes('meta')?await readReplicaObject(project,'concept/meta/content.json'):null;
 const flatConcept=conceptFolders!==null&&conceptIndex===null;
 const flatIds=activated?conceptFolders.filter(officialConceptId):conceptFolders;
 if(activated&&[...replacements].some(replacement=>!flatIds.includes(replacement)))throw unavailable();
 if(conceptIndex&&(!Array.isArray(conceptIndex.sectionIds)||conceptIndex.sectionIds.some(id=>!itemId(id))||
    new Set(conceptIndex.sectionIds).size!==conceptIndex.sectionIds.length))throw unavailable();
 const conceptState=conceptHierarchy(conceptIndex);
 if(conceptIndex?.document?.hierarchy!==undefined&&!conceptState)throw unavailable();
 const markdownIndex=await conceptMarkdownIndex(project,conceptIndex);
 const items=project?(flatConcept?await readFlatConceptItems(project,flatIds):await findItems(project,tab,conceptIndex,conceptState,markdownIndex)):[];
 const common={projectId,tab,scope:projectId+'/'+tab,items:items.map(row=>row.item)};
 if(tab==='concept'&&!flatConcept)common.groups=conceptState?.groups??[];
 if(id===null)return {json:common};
 const selection=items.find(row=>row.item.id===id);
 if(!selection)throw missing();
 const directions=tab==='motion-presets'?await motionDirectionRows(project,selection):null;
 const files=directions?directions.flatMap(({direction,path,sha})=>path?
  [{path,label:direction.toUpperCase(),kind:'video',sha}]:[]):await visibleFiles(project,tab,selection);
 if(file===null)return {json:{...common,item:selection.item,
  ...(directions?{motionPreset:{presetId:selection.item.id,label:selection.item.label,
   posePreset:['idle','combat'].includes(selection.meta.posePreset)?selection.meta.posePreset:null,directions:directions.map(({direction,path})=>({direction,path})),
   ...(selection.variant?{variant:selection.variant}:{})}}:{}),
  files:files.map(({path,label,kind})=>({path,label,kind}))}};
 const row=files.find(r=>r.path===file);
 if(!row)throw missing();
 if(row.kind==='json'||row.kind==='markdown')return {json:row.body};
 const bytes=await project.readBytes(row.path,mediaLimit);
 if(!bytes)throw missing();
 if(await hashReplicaBytes(bytes)!==row.sha)throw unavailable();
 if(row.kind==='image'&&(bytes.length<8||!pngHead.every((v,i)=>bytes[i]===v))
    ||row.kind==='video'&&new TextDecoder().decode(bytes.subarray(4,8))!=='ftyp')throw unavailable();
 return {bytes,mime:row.kind==='image'?'image/png':'video/mp4'};
}
