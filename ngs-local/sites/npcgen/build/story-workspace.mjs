import {actorOfficialId} from './actor-contract.mjs';
import {validCinematicSourceResult} from './cinematic-sequence-contract.mjs';
import {storyRoot,characterRoot,validStoryRecord,validStoryMarkdownMetadata,storyMarkdownLimit} from './story-contract.mjs';
import {readReplicaObject,replicaUnavailable,hashReplicaBytes} from './workspace-read-storage.mjs';
const error=(message,status)=>Object.assign(Error(message),{status});
export async function storyWorkspaceRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),item=query.get('item'),view=query.get('view'),keys=[...query.keys()];
 const isDirection=view==='directions',direction=query.get('direction');
 const isCharacter=view==='characters',root=isCharacter?'cinematics/character-designs':storyRoot;
 if(projectId!=='binari'||keys.length!==new Set(keys).size||keys.some(k=>!['projectId','item','view',...(isDirection?['direction']:[])].includes(k))||
   view!==null&&!isCharacter&&!isDirection||item!==null&&!actorOfficialId(item)||
   isDirection&&direction!==null&&!actorOfficialId(direction))throw error('STORY_QUERY_INVALID',400);
 if(await authorize(projectId,'cinematics')===false)throw error('PROJECT_OR_RESOURCE_DENIED',403);
 const project=await openProject(projectId);
 if(!project)throw replicaUnavailable();
 async function latest(id,pinned=false,path=root+'/'+id+'/metadata.json'){
  const bytes=pinned?await project.readBytes(path,64*1024):null;
  let story;
  if(pinned){
   if(bytes===null)return null;
   if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>64*1024)throw replicaUnavailable();
   try{story=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw replicaUnavailable();}
  }else story=await readReplicaObject(project,path,64*1024);
  if(story===null)return null;
  if(Object.hasOwn(story,'markdownSha256')){
   if(!validStoryMarkdownMetadata(story,true)||story.storyId!==id||Boolean(story.character)!==isCharacter)throw replicaUnavailable();
   const {markdownSha256,...metadata}=story;
   const filename=isCharacter?(story.character.kind==='plan'?'plan.md':'overview.md'):'story.md';
   const source=await project.readBytes(path.replace(/metadata\.json$/u,filename),storyMarkdownLimit);
   if(!(source instanceof Uint8Array)||!source.length||await hashReplicaBytes(source)!==markdownSha256)throw replicaUnavailable();
   try{story={...metadata,markdown:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(source)};}catch{throw replicaUnavailable();}
  }
  if(!validStoryRecord(story)||story.storyId!==id||Boolean(story.character)!==isCharacter)throw replicaUnavailable();
  return pinned?{story,sha256:await hashReplicaBytes(bytes)}:story;
 }
 if(isDirection){
  const folder=storyRoot+'/directions';
  const record=async id=>{
   const shape=await readReplicaObject(project,folder+'/'+id+'/metadata.json',8192);
   if(!shape)return null;
   if(!validCinematicSourceResult(shape)||shape.officialRequestId!==id||!shape.storyDirection)throw replicaUnavailable();
   return item===null||shape.storyOwnerId===item?shape:null;
  };
  if(direction!==null){
   const selected=await record(direction);if(!selected)throw error('STORY_NOT_FOUND',404);
   const bytes=await project.readBytes(folder+'/'+direction+'/source.png',selected.bytes);
   if(!bytes||bytes.length!==selected.bytes||await hashReplicaBytes(bytes)!==selected.sha256)throw replicaUnavailable();
   return {bytes,mime:'image/png'};
  }
  const dirs=await project.listChildren(folder), directions=[];
  if(!Array.isArray(dirs)||dirs.length>4096)throw replicaUnavailable();
  const ids=dirs.filter(x=>x.kind==='directory'&&actorOfficialId(x.name)).map(x=>x.name);
  for(let i=0;i<ids.length;i+=12)directions.push(...(await Promise.all(ids.slice(i,i+12).map(record))).filter(Boolean));
  return {json:{directions:directions.sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.officialRequestId.localeCompare(b.officialRequestId))}};
 }
 if(isCharacter){
  const ids=async path=>{
   const dirs=await project.listChildren(path);
   if(!Array.isArray(dirs)||dirs.length>4096)throw replicaUnavailable();
   return dirs.filter(x=>x.kind==='directory'&&actorOfficialId(x.name)).map(x=>x.name);
  };
  const parents=await ids(characterRoot);
  if(item!==null){
   const head=await latest(item,true,characterRoot+'/'+item+'/overview/metadata.json');
   if(head)return {json:head};
   for(const parent of parents){
    if(parent===item)continue;
    const row=await latest(item,true,characterRoot+'/'+parent+'/plans/'+item+'/metadata.json');
    if(row){if(row.story.character.base?.id!==parent)throw replicaUnavailable();return {json:row};}
   }
   const legacy=await latest(item,true);
   if(!legacy)throw error('STORY_NOT_FOUND',404);
   return {json:legacy};
  }
  const byId=new Map(),legacy=await ids(root);
  for(let i=0;i<legacy.length;i+=12)for(const row of await Promise.all(legacy.slice(i,i+12).map(id=>latest(id))))if(row)byId.set(row.storyId,row);
  for(let i=0;i<parents.length;i+=12)await Promise.all(parents.slice(i,i+12).map(async parent=>{
   const folder=characterRoot+'/'+parent;
   const head=await latest(parent,false,folder+'/overview/metadata.json');
   if(head){
    if(head.character.kind!=='overview')throw replicaUnavailable();
    byId.set(parent,head);
   }
   const kids=await ids(folder+'/plans');
   for(let j=0;j<kids.length;j+=12)for(const plan of await Promise.all(kids.slice(j,j+12).map(id=>latest(id,false,folder+'/plans/'+id+'/metadata.json')))){
    if(!plan)continue;
    if(plan.character.kind!=='plan'||plan.character.base.id!==parent)throw replicaUnavailable();
    byId.set(plan.storyId,plan);
   }
  }));
  const sorted=[...byId.values()].sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.storyId.localeCompare(b.storyId));
  return {json:{characters:sorted.filter(row=>row.character.kind==='overview'),plans:sorted.filter(row=>row.character.kind==='plan')}};
 }
 if(item!==null){
  const pinned=await latest(item,true);if(!pinned)throw error('STORY_NOT_FOUND',404);
  return {json:pinned};
 }
 const dirs=await project.listChildren(root);
 if(!Array.isArray(dirs)||dirs.length>4096)throw replicaUnavailable();
 const ids=dirs.filter(x=>x.kind==='directory'&&actorOfficialId(x.name)).map(x=>x.name),stories=[];
 for(let i=0;i<ids.length;i+=12)stories.push(...(await Promise.all(ids.slice(i,i+12).map(id=>latest(id)))).filter(Boolean));
 const sorted=stories.sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.storyId.localeCompare(b.storyId));
 const variants=sorted.filter(row=>row.design);
 return {json:{stories:sorted.filter(row=>!row.design),...(variants.length?{variants}:{})}};
}
