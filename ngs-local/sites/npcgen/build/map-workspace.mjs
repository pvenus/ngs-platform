import {officialId,mapRoot,validMapState,validMapLayout,mapFields} from './map-contract.mjs';
import {readReplicaObject,replicaUnavailable,hashReplicaBytes} from './workspace-read-storage.mjs';
export const mapPath='/api/map-workspace';
const error=(message,status)=>Object.assign(Error(message),{status});
const componentNames=['start','portals','collisions'];
const groupFields=['schemaVersion','projectId','mapId','revision','updatedAt','officialRequestId','title','regions','parts'];
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const maxMapMetadataBytes=65536;
export async function readVersionedFolderCatalog(project,root,schemaVersion){
 const row=await readReplicaObject(project,root+'/meta/content.json');
 if(row===null)return null;
 const {itemIds,entries}=row;
 if(row.schemaVersion!==schemaVersion||!Array.isArray(itemIds)||itemIds.length>4096||
    !entries||typeof entries!=='object'||Array.isArray(entries)||Object.keys(entries).length!==itemIds.length||
    new Set(itemIds).size!==itemIds.length||!itemIds.every(id=>officialId(id)&&Object.hasOwn(entries,id)&&
      Number.isSafeInteger(entries[id]?.revision)&&entries[id].revision>=1&&hash(entries[id].sha256)))throw replicaUnavailable();
 return row;
}
export async function readVersionedFolderHead(project,path,limit,expected){
 if(!expected)return readReplicaObject(project,path,limit);
 const bytes=await project.readBytes(path,limit);
 if(!(bytes instanceof Uint8Array)||bytes.length>limit||await hashReplicaBytes(bytes)!==expected)throw replicaUnavailable();
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw replicaUnavailable();}
}
async function readMapRevision(project,base,id,rev,expected){
 const prefix=base+'/'+rev;
 const stored=await readVersionedFolderHead(project,prefix+'.json',maxMapMetadataBytes,expected);
 if(stored===null)return null;
 if(!stored||stored.mapId!==id||stored.revision!==rev)throw replicaUnavailable();
 if(stored.schemaVersion==='ngs.map-layout-group.v1'){
  if(!hash(stored.layoutSha256)||!mapFields(stored,['schemaVersion','projectId','mapId','revision','officialRequestId','updatedAt','layoutSha256']))throw replicaUnavailable();
  const layout=await project.readBytes(base+'/map-start/'+rev+'.layout.json',maxMapMetadataBytes);
  if(layout===null){if(expected)throw replicaUnavailable();return null;}
  if(!(layout instanceof Uint8Array)||layout.length>maxMapMetadataBytes||await hashReplicaBytes(layout)!==stored.layoutSha256)throw replicaUnavailable();
  let graph;try{graph=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(layout));}catch{throw replicaUnavailable();}
  const {projectId,mapId,revision,updatedAt,officialRequestId}=stored;
  const row={schemaVersion:'ngs.map-metadata.v1',projectId,mapId,revision,updatedAt,officialRequestId,graph};
  if(!validMapState(row))throw replicaUnavailable();
  return row;
 }
 if(stored.schemaVersion!=='ngs.map-group.v1'){
  if(!validMapState(stored))throw replicaUnavailable();
  return stored;
 }
 const names=stored.parts&&Object.hasOwn(stored.parts,'decorations')?[...componentNames,'decorations']:componentNames;
 if(!mapFields(stored,groupFields)||!mapFields(stored.parts,names)||!names.every(key=>hash(stored.parts[key])))
  throw replicaUnavailable();
 const parts=await Promise.all(names.map(async key=>{
  const bytes=await project.readBytes(base+'/map-start/'+rev+'.'+key+'.json',maxMapMetadataBytes);
  if(bytes===null)return null;
  if(!(bytes instanceof Uint8Array)||bytes.length>maxMapMetadataBytes||await hashReplicaBytes(bytes)!==stored.parts[key])throw replicaUnavailable();
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch{throw replicaUnavailable();}
 }));
 // Sync might copy the group manifest before a referenced part. Keep the
 // preceding complete revision visible without mixing any version's parts.
 if(parts.some(part=>part===null)){if(expected)throw replicaUnavailable();return null;}
 const [start,portals,collisions,decorations]=parts;
 if(!(mapFields(start,['startRegionId'])||mapFields(start,['startRegionId','startPoint']))||!mapFields(portals,['connections'])||
    !(mapFields(collisions,['colliders'])||mapFields(collisions,[]))||
    (names.length===4&&!mapFields(decorations,['decorations'])))throw replicaUnavailable();
 const {projectId,mapId,revision,updatedAt,officialRequestId,title,regions}=stored;
 const composite={schemaVersion:'ngs.map-metadata.v1',projectId,mapId,revision,updatedAt,officialRequestId,
  graph:{title,regions,...start,...portals,...collisions,...decorations}};
 if(!validMapState(composite))throw replicaUnavailable();
 return composite;
}
export async function mapWorkspaceRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),item=query.get('item'),version=query.get('revision'),keys=[...query.keys()];
 if(projectId!=='binari'||keys.length!==new Set(keys).size||keys.some(k=>!['projectId','item','revision'].includes(k))||
    item!==null&&!officialId(item)||version!==null&&(!item||!/^[1-9]\d{0,15}$/.test(version)||!Number.isSafeInteger(Number(version))))throw error('MAP_QUERY_INVALID',400);
 await authorize(projectId);
 const p=await openProject(projectId);
 if(!p)throw replicaUnavailable();
 const catalog=await readVersionedFolderCatalog(p,mapRoot,'ngs.map-folder-catalog.v1');
 async function latest(id){
  if(catalog){
   if(!Object.hasOwn(catalog.entries,id))return null;
   const {revision,sha256}=catalog.entries[id];
   return readMapRevision(p,mapRoot+'/'+id,id,revision,sha256);
  }
  const base=mapRoot+'/'+id, files=await p.listChildren(base);
  const revisions=files.filter(f=>f.kind==='file'&&/^[1-9]\d{0,15}\.json$/.test(f.name))
   .map(f=>Number(f.name.slice(0,-5))).filter(Number.isSafeInteger).sort((a,b)=>b-a);
  for(const revision of revisions){
   const row=await readMapRevision(p,base,id,revision);
   if(row)return row;
  }
  return null;
 }
 if(item!==null){
  const head=catalog&&Object.hasOwn(catalog.entries,item)?catalog.entries[item]:null;
  const requested=version===null?null:Number(version);
  if(head&&requested!==null&&requested!==head.revision)throw error('MAP_REVISION_STALE',409);
  const map=version===null?await latest(item):catalog&&!head?null:
   await readMapRevision(p,mapRoot+'/'+item,item,requested,head?.revision===requested?head.sha256:undefined);
  if(!map)throw error('MAP_NOT_FOUND',404);
  return {json:{map}};
 }
 const listing=catalog?catalog.itemIds.map(name=>({kind:'directory',name})):await p.listChildren(mapRoot);
 if(listing.length>4096)throw replicaUnavailable();
 const maps=[];
 for(let i=0;i<listing.length;i+=12)maps.push(...(await Promise.all(listing.slice(i,i+12).filter(x=>x.kind==='directory'&&officialId(x.name))
  .map(x=>latest(x.name)))).filter(Boolean).map(({mapId,revision,updatedAt,officialRequestId,graph})=>({mapId,revision,updatedAt,officialRequestId,title:graph.title,...(validMapLayout(graph)?{layoutMode:graph.mode}:{})})));
 return {json:{maps:maps.sort((a,b)=>b.updatedAt-a.updatedAt||a.mapId.localeCompare(b.mapId))}};
}
