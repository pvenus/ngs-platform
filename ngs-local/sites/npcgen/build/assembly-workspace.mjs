import {assemblyRoot,validAssemblyState} from './assembly-contract.mjs';
import {officialId} from './map-contract.mjs';
import {readVersionedFolderCatalog,readVersionedFolderHead} from './map-workspace.mjs';
import {replicaUnavailable} from './workspace-read-storage.mjs';
const error=(message,status)=>Object.assign(Error(message),{status});
export async function assemblyWorkspaceRead({query,openProject,authorize}){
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
