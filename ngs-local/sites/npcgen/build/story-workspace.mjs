import {actorOfficialId} from './actor-contract.mjs';
import {validCinematicSourceResult} from './cinematic-sequence-contract.mjs';
import {storyRoot,characterRoot,propDocumentRoot,propDocumentView,validStoryRecord,validStoryMarkdownMetadata,storyMarkdownLimit} from './story-contract.mjs';
import {readReplicaObject,replicaUnavailable,hashReplicaBytes} from './workspace-read-storage.mjs';
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
function readScriptMarkdown(source,metadata){
 const raw=Buffer.from(source);
 const prefix=Buffer.from('<!-- ngs:story-source -->\n# '+metadata.title+'\n\n');
 if(!raw.subarray(0,prefix.length).equals(prefix))throw replicaUnavailable();
 const roles=[],beats=[];let pos=prefix.length,seenBeat=false;
 while(pos<raw.length){
  const end=raw.indexOf(10,pos);
  if(end<0||end-pos>168)throw replicaUnavailable();
  const match=/^<!-- ngs:(role|direction|cinematic|dialogue) ([a-z][a-z0-9_-]{0,63}) (-|[a-z][a-z0-9_-]{0,63}) (0|[1-9][0-9]{0,4}) (0|[1-9][0-9]{0,4}) -->$/u.exec(utf8.decode(raw.subarray(pos,end)));
  if(!match)throw replicaUnavailable();
  const [,kind,id,role,...lengths]=match;
  pos=end+1;
  const [first,second]=lengths.map(n=>{
   const to=pos+Number(n);
   if(raw[to]!==10||raw[to+1]!==10)throw replicaUnavailable();
   const text=utf8.decode(raw.subarray(pos,to));pos=to+2;return text;
  });
  if(kind==='role'){
   if(seenBeat||role!=='-')throw replicaUnavailable();
   roles.push({id,label:first,description:second});
  }else{
   seenBeat=true;
   beats.push({id,kind,roleId:role==='-'?null:role,direction:first,text:second});
  }
 }
 return {roles,beats};
}
const error=(message,status)=>Object.assign(Error(message),{status});
export async function storyWorkspaceRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),item=query.get('item'),view=query.get('view'),keys=[...query.keys()];
 const isDirection=view==='directions',direction=query.get('direction'),sourceSha256=query.get('sourceSha256');
 const isSceneStoryRoster=view==='scene-story-roster',isSceneDialogueSources=view==='scene-dialogue-sources';
 const isCharacter=view==='characters',isProp=view===propDocumentView,root=isProp?propDocumentRoot:isCharacter?'cinematics/character-designs':storyRoot;
 if(projectId!=='binari'||keys.length!==new Set(keys).size||keys.some(k=>!['projectId','item','view',...(isDirection?['direction','sourceSha256']:[])].includes(k))||
   view!==null&&!isCharacter&&!isDirection&&!isProp&&!isSceneStoryRoster&&!isSceneDialogueSources||item!==null&&!actorOfficialId(item)||
   isSceneStoryRoster&&item!==null||isSceneDialogueSources&&item===null||
   isDirection&&direction!==null&&!actorOfficialId(direction)||
   sourceSha256!==null&&(!item||!direction||!(/^[a-f0-9]{64}$/u.test(sourceSha256))))throw error('STORY_QUERY_INVALID',400);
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
   const structured=Object.hasOwn(story,'bindings');
   if((structured?Object.hasOwn(story,'script')||Object.hasOwn(story,'markdown'):!validStoryMarkdownMetadata(story,true))||story.storyId!==id||Boolean(story.character)!==isCharacter||Boolean(story.propDocument)!==isProp)throw replicaUnavailable();
   const {markdownSha256,...metadata}=story;
   const filename=isProp?'overview.md':isCharacter?(story.character.kind==='plan'?'plan.md':'overview.md'):story.design?story.design.kind+'.md':'story.md';
   const source=await project.readBytes(path.replace(/metadata\.json$/u,filename),structured?80*1024:storyMarkdownLimit);
   if(!(source instanceof Uint8Array)||!source.length||await hashReplicaBytes(source)!==markdownSha256)throw replicaUnavailable();
   try{story={...metadata,...(structured?{script:readScriptMarkdown(source,metadata)}:{markdown:utf8.decode(source)})};}catch{throw replicaUnavailable();}
  }
  if(!validStoryRecord(story)||story.storyId!==id||Boolean(story.character)!==isCharacter||Boolean(story.propDocument)!==isProp||isProp&&!Object.hasOwn(story,'markdown'))throw replicaUnavailable();
  return pinned?{story,sha256:await hashReplicaBytes(bytes)}:story;
 }
 const ids=async path=>{
  const dirs=await project.listChildren(path);
  if(!Array.isArray(dirs)||dirs.length>4096)throw replicaUnavailable();
  return dirs.filter(x=>x.kind==='directory'&&actorOfficialId(x.name)).map(x=>x.name);
 };
 if(isSceneStoryRoster){
  const stories=[],parents=await ids(storyRoot);
  for(let i=0;i<parents.length;i+=12)await Promise.all(parents.slice(i,i+12).map(async id=>{
   const head=await readReplicaObject(project,storyRoot+'/'+id+'/overview/metadata.json',64*1024);
   if(head!==null&&head.storyId===id&&!head.design&&typeof head.title==='string'&&head.projectId===projectId)
    stories.push({storyId:id,title:head.title});
  }));
  return {json:{stories:stories.sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.storyId.localeCompare(b.storyId))}};
 }
 if(isSceneDialogueSources){
  const path=storyRoot+'/'+item;
  const story=await readReplicaObject(project,path+'/overview/metadata.json',64*1024);
  if(story===null||story.design||story.storyId!==item||typeof story.title!=='string')throw error('STORY_NOT_FOUND',404);
  const variants=[],chapters=[],seen=new Set();
  for(const [kind,rows] of [['chapter',chapters],['dialogue',variants]]){
   const folder=path+'/'+kind+'s',children=await ids(folder);
   for(let i=0;i<children.length;i+=12)await Promise.all(children.slice(i,i+12).map(async id=>{
    if(seen.has(id))return;
    seen.add(id);
    const meta=await readReplicaObject(project,folder+'/'+id+'/metadata.json',64*1024);
    if(!meta||meta.storyId!==id||meta.design?.kind!==kind||meta.design?.story?.id!==item)return;
    if(kind==='chapter'){
     if(typeof meta.title==='string')rows.push({storyId:id,title:meta.title});
    }else{
     const row=await latest(id,false,folder+'/'+id+'/metadata.json');
     if(row?.design?.kind===kind&&row.design.story.id===item)rows.push(row);
    }
   }));
  }
  const sort=(a,b)=>a.title.localeCompare(b.title,'ko')||a.storyId.localeCompare(b.storyId);
  const characters=[],characterIds=new Set(),refs=(story.references??[]).filter(r=>['character-overview','character-plan'].includes(r.kind)&&actorOfficialId(r.id));
  const overview=id=>readReplicaObject(project,characterRoot+'/'+id+'/overview/metadata.json',64*1024);
  let planOwners=null;
  for(const ref of refs){
   let id=ref.id;
   if(ref.kind==='character-plan'){
    planOwners??=await ids(characterRoot);
    id=null;
    for(const owner of planOwners){
     const head=await readReplicaObject(project,characterRoot+'/'+owner+'/plans/'+ref.id+'/metadata.json',64*1024);
     if(head?.storyId===ref.id&&head.character?.kind==='plan'&&head.character.base?.id===owner){id=owner;break;}
    }
   }
   if(!id||characterIds.has(id))continue;
   characterIds.add(id);
   const meta=await overview(id);
   if(meta?.storyId===id&&meta.character?.kind==='overview'&&typeof meta.title==='string')
    characters.push({storyId:id,title:meta.title,imageNpcIds:[...new Set((meta.character.imageNpcIds??[]).filter(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(x)))]});
  }
  const propDocuments=[];
  const propIds=[...new Set((story.propDocumentReferences??[]).filter(actorOfficialId))];
  for(let i=0;i<propIds.length;i+=8)await Promise.all(propIds.slice(i,i+8).map(async id=>{
   const head=await readReplicaObject(project,propDocumentRoot+'/'+id+'/overview/metadata.json',64*1024);
   if(head?.storyId===id&&head.propDocument&&typeof head.title==='string')
    propDocuments.push({storyId:id,title:head.title,imagePropIds:[...new Set((Array.isArray(head.propDocument.imagePropIds)?head.propDocument.imagePropIds:[]).filter(x=>typeof x==='string'&&x.length>=2&&x.length<=80&&/^[a-z0-9]+(?:[-._][a-z0-9]+)*$/u.test(x)))]});
  }));
  return {json:{stories:[{storyId:item,title:story.title},...chapters.sort(sort)],variants:variants.sort(sort),characters:characters.sort(sort),propDocuments:propDocuments.sort(sort)}};
 }
 if(isProp){
  const filename=id=>root+'/'+id+'/overview/metadata.json';
  if(item!==null){
   const match=await latest(item,true,filename(item));
   if(!match)throw error('STORY_NOT_FOUND',404);
   return {json:match};
  }
  const folders=await ids(root),rows=[];
  for(let i=0;i<folders.length;i+=12){
   for(const row of await Promise.all(folders.slice(i,i+12).map(id=>latest(id,false,filename(id)))))if(row)rows.push(row);
  }
  return {json:{rows:rows.sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.storyId.localeCompare(b.storyId))}};
 }
 if(isDirection){
  const folders=[storyRoot+'/directions'];
  if(item!==null)folders.push(storyRoot+'/'+item+'/directions');
  else for(const owner of await ids(storyRoot))folders.push(storyRoot+'/'+owner+'/directions');
  const records=new Map();
  for(const folder of folders){
   const keys=direction===null?await ids(folder):[direction];
   for(let i=0;i<keys.length;i+=12){
    for(const [id,shape] of await Promise.all(keys.slice(i,i+12).map(async id=>[id,await readReplicaObject(project,folder+'/'+id+'/metadata.json',8192)]))){
     if(!shape)continue;
     if(!validCinematicSourceResult(shape)||shape.officialRequestId!==id||!shape.storyDirection||
       folder!==storyRoot+'/directions'&&folder!==storyRoot+'/'+shape.storyOwnerId+'/directions')throw replicaUnavailable();
     if(item===null||shape.storyOwnerId===item)records.set(id,{shape,folder});
    }
   }
  }
  if(direction!==null){
   const selected=records.get(direction);if(!selected)throw error('STORY_NOT_FOUND',404);
   if(sourceSha256!==null&&sourceSha256!==selected.shape.sha256)throw error('STORY_DIRECTION_CHANGED',409);
   const bytes=await project.readBytes(selected.folder+'/'+direction+'/source.png',selected.shape.bytes);
   if(!bytes||bytes.length!==selected.shape.bytes||await hashReplicaBytes(bytes)!==selected.shape.sha256)throw replicaUnavailable();
   return {bytes,mime:'image/png'};
  }
  return {json:{directions:[...records.values()].map(x=>x.shape).sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.officialRequestId.localeCompare(b.officialRequestId))}};
 }
 if(isCharacter){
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
 const parents=await ids(root);
 const readChild=async (owner,kind,id,pinned=false)=>{
  const row=await latest(id,pinned,root+'/'+owner+'/'+kind+'s/'+id+'/metadata.json');
  const content=pinned?row?.story:row;
  if(content&&(content.design?.kind!==kind||content.design?.story.id!==owner))throw replicaUnavailable();
  return row;
 };
 if(item!==null){
  const overview=await latest(item,true,root+'/'+item+'/overview/metadata.json');
  if(overview){
   if(overview.story.design)throw replicaUnavailable();
   return {json:overview};
  }
  for(const owner of parents)for(const kind of ['chapter','dialogue']){
   const row=await readChild(owner,kind,item,true);if(row)return {json:row};
  }
  const legacy=await latest(item,true);if(!legacy)throw error('STORY_NOT_FOUND',404);
  return {json:legacy};
 }
 const byId=new Map();
 for(let i=0;i<parents.length;i+=12)for(const row of await Promise.all(parents.slice(i,i+12).map(id=>latest(id))))if(row)byId.set(row.storyId,row);
 for(let i=0;i<parents.length;i+=12)await Promise.all(parents.slice(i,i+12).map(async owner=>{
  const head=await latest(owner,false,root+'/'+owner+'/overview/metadata.json');
  if(head){if(head.design)throw replicaUnavailable();byId.set(owner,head);}
  for(const kind of ['chapter','dialogue']){
   const children=await ids(root+'/'+owner+'/'+kind+'s');
   for(let j=0;j<children.length;j+=12)for(const row of await Promise.all(children.slice(j,j+12).map(id=>readChild(owner,kind,id))))if(row)byId.set(row.storyId,row);
  }
 }));
 const stories=[...byId.values()];
 const sorted=stories.sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.storyId.localeCompare(b.storyId));
 const variants=sorted.filter(row=>row.design);
 return {json:{stories:sorted.filter(row=>!row.design),...(variants.length?{variants}:{})}};
}
