import {authoringPacketBytes} from './scene-save-transport.mjs';
import {assemblyRoot,validAssemblyState} from './assembly-contract.mjs';
import {officialId} from './map-contract.mjs';
import {readVersionedFolderCatalog,readVersionedFolderHead} from './map-workspace.mjs';
import {sceneAssemblyId,sceneAssemblySchema,validSceneAssemblyGraph,validSceneAssemblyLayout} from './file-update-envelope.mjs';
import {hashReplicaBytes,readReplicaObject,replicaUnavailable} from './workspace-read-storage.mjs';
const error=(message,status)=>Object.assign(Error(message),{status});
export async function assemblyWorkspaceRead({query,openProject,authorize}){
 if(query.get('view')==='scene-graph')return readSceneAssembly({query,openProject,authorize});
 const projectId=query.get('projectId'),item=query.get('item'),keys=[...query.keys()];
 if(projectId!=='binari'||keys.length!==new Set(keys).size||keys.some(k=>!['projectId','item'].includes(k))||item!==null&&!officialId(item))throw error('ASSEMBLY_QUERY_INVALID',400);
 await authorize(projectId);const p=await openProject(projectId);if(!p)throw replicaUnavailable();
 const catalog=await readVersionedFolderCatalog(p,assemblyRoot,'ngs.assembly-folder-catalog.v1');
 async function latest(id){
  const base=assemblyRoot+'/'+id;
  const head=catalog&&Object.hasOwn(catalog.entries,id)?catalog.entries[id]:null;
  if(catalog&&!head)return null;
  const revisions=head?[head.revision]:(await p.listChildren(base)).filter(f=>f.kind==='file'&&/^[1-9]\d{0,15}\.json$/.test(f.name))
   .map(f=>Number(f.name.slice(0,-5))).filter(Number.isSafeInteger).sort((a,b)=>b-a);
  for(const rev of revisions){
   const row=await readVersionedFolderHead(p,base+'/'+rev+'.json',64*1024,head?.sha256);
   if(row===null)continue;
   if(!validAssemblyState(row)||row.assemblyId!==id||row.revision!==rev)throw replicaUnavailable();
   return row;
  }
  return null;
 }
 if(item!==null){const assembly=await latest(item);if(!assembly)throw error('ASSEMBLY_NOT_FOUND',404);return {json:{assembly}};}
 const ids=catalog?catalog.itemIds:(await p.listChildren(assemblyRoot)).filter(x=>x.kind==='directory'&&officialId(x.name)).map(x=>x.name);
 if(ids.length>4096)throw replicaUnavailable();
 const assemblies=[];
 for(let i=0;i<ids.length;i+=12)assemblies.push(...(await Promise.all(ids.slice(i,i+12).map(latest))).filter(Boolean)
  .map(({assemblyId,title,revision,updatedAt,map,officialRequestId})=>({assemblyId,title,revision,updatedAt,officialRequestId,mapId:map.mapId})));
 return {json:{assemblies:assemblies.sort((a,b)=>b.updatedAt-a.updatedAt||a.assemblyId.localeCompare(b.assemblyId))}};
}

// The editor does not load, migrate, or delete published legacy puzzle assemblies.
async function readSceneAssembly({query,openProject,authorize}){
 const projectId=query.get('projectId'),item=query.get('item'),keys=[...query.keys()];
 if(projectId!=='binari'||keys.length!==new Set(keys).size||keys.some(k=>!['projectId','item','view'].includes(k))||
   item!==null&&!sceneAssemblyId(item))throw error('ASSEMBLY_QUERY_INVALID',400);
 await authorize(projectId);
 const project=await openProject(projectId);if(!project)throw replicaUnavailable();
 const read=async id=>{
  const root=assemblyRoot+'/'+id;
  const meta=await readReplicaObject(project,root+'/metadata.json',4096);
  if(meta===null)return null;
  if(meta.id!==id||meta.projectId!==projectId||meta.schemaVersion!==sceneAssemblySchema||!Number.isSafeInteger(meta.revision)||meta.revision<1||
     !officialId(meta.officialRequestId)||!Number.isSafeInteger(meta.updatedAt)||typeof meta.title!=='string')throw replicaUnavailable();
  if(item===null)return {id,title:meta.title,revision:meta.revision,updatedAt:meta.updatedAt};
  const names=['scene-states.json','references.json'];
  if(Object.hasOwn(meta.files??{},'dialogue-bindings.json'))names.push('dialogue-bindings.json');
  if(Object.hasOwn(meta.files??{},'actor-bindings.json'))names.push('actor-bindings.json');
  if(Object.hasOwn(meta.files??{},'map-bindings.json'))names.push('map-bindings.json');
  if(Object.hasOwn(meta.files??{},'map-objects.json'))names.push('map-objects.json');
  if(Object.hasOwn(meta.files??{},'cinematic-bindings.json'))names.push('cinematic-bindings.json');
  if(Object.hasOwn(meta.files??{},'playback.json'))names.push('playback.json');
  if(Object.hasOwn(meta.files??{},'puzzle-scenes.json'))names.push('puzzle-scenes.json');
  const values=await Promise.all(names.map(async name=>{
   const bytes=await project.readBytes(root+'/data/'+meta.revision+'/'+name,authoringPacketBytes);
   if(!bytes||await hashReplicaBytes(bytes)!==meta.files?.[name])throw replicaUnavailable();
   try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw replicaUnavailable();}
  }));
  const parts=Object.fromEntries(names.map((name,i)=>[name,values[i]]));
  const dialogue=parts['dialogue-bindings.json'],actors=parts['actor-bindings.json'],maps=parts['map-bindings.json'];
  if(names.includes('dialogue-bindings.json')&&(!Array.isArray(dialogue?.dialogueBindings)||Object.keys(dialogue).some(k=>!['storyId','dialogueBindings'].includes(k))))throw replicaUnavailable();
  if(names.includes('actor-bindings.json')&&(!Array.isArray(actors?.actorBindings)||Object.keys(actors).some(k=>!['actorBindings','playerActorId','playerActorFrames','defaultPlayerActorFrameId','worldActorFrames'].includes(k))))throw replicaUnavailable();
  if(names.includes('map-bindings.json')&&(!Array.isArray(maps?.mapBindings)||Object.keys(maps).some(k=>!['maps','mapBindings','mapArrivals','mapWarps'].includes(k))))throw replicaUnavailable();
  const objects=parts['map-objects.json'];
  if(names.includes('map-objects.json')&&(!objects?.mapObjects||Object.keys(objects).length!==1))throw replicaUnavailable();
  const cinematics=parts['cinematic-bindings.json'];
  if(names.includes('cinematic-bindings.json')&&(!Array.isArray(cinematics?.cinematicBindings)||Object.keys(cinematics).length!==1))throw replicaUnavailable();
  const puzzleScenes=parts['puzzle-scenes.json'];
  if(names.some(name=>name!=='puzzle-scenes.json'&&['puzzleScenes','puzzleMounts'].some(k=>Object.hasOwn(parts[name]??{},k)))||
     names.includes('puzzle-scenes.json')&&(!Array.isArray(puzzleScenes?.puzzleScenes)||Object.keys(puzzleScenes).some(k=>!['puzzleScenes','puzzleMounts'].includes(k))||
       (Object.hasOwn(puzzleScenes,'puzzleMounts')&&!Array.isArray(puzzleScenes.puzzleMounts))))throw replicaUnavailable();
  const content={title:meta.title,...values[0],...values[1],...(dialogue??{}),...(actors??{}),...(maps??{}),...(objects??{}),...(cinematics??{}),...(puzzleScenes??{}),...(names.includes('playback.json')?{playback:parts['playback.json']}:{})};
  if(!validSceneAssemblyGraph(content)&&!validSceneAssemblyLayout(content))throw replicaUnavailable();
  return {...meta,content};
 };
 if(item!==null){const assembly=await read(item);if(!assembly)throw error('ASSEMBLY_NOT_FOUND',404);return {json:{assembly}};}
 const ids=(await project.listChildren(assemblyRoot)).filter(x=>x.kind==='directory'&&sceneAssemblyId(x.name)).map(x=>x.name);
 if(ids.length>4096)throw replicaUnavailable();
 const assemblies=[];
 for(let i=0;i<ids.length;i+=12)assemblies.push(...(await Promise.all(ids.slice(i,i+12).map(read))).filter(Boolean));
 return {json:{assemblies:assemblies.sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id))}};
}
