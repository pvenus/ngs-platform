import {titleGroup,officialTitleId,validTitlePublication} from './title-contract.mjs';
import {workspaceItemIds,replicaUnavailable} from './workspace-read-storage.mjs';
import {uiFolderCatalog,uiFolderMetadata} from './ui-workspace.mjs';
const fail=(message,status)=>Object.assign(Error(message),{status});
export async function titleWorkspaceRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),id=query.get('id');
 if(projectId!=='binari'||[...query.keys()].some(k=>!['projectId','id'].includes(k)||query.getAll(k).length!==1)||
    id!==null&&!officialTitleId(id))throw fail('TITLE_QUERY_INVALID',400);
 if(await authorize(projectId,'ui-assets')===false)throw fail('PROJECT_OR_RESOURCE_DENIED',403);
 const project=await openProject(projectId);
 if(!project)throw replicaUnavailable();
 const catalog=await uiFolderCatalog(project,'titles');
 async function read(target){
  if(catalog&&!Object.hasOwn(catalog.entries,target))return null;
  const row=await uiFolderMetadata(project,titleGroup+'/'+target+'/metadata.json',32*1024,catalog?.entries[target]);
  if(row!==null&&!validTitlePublication(row,target))throw replicaUnavailable();
  return row;
 }
 if(id!==null){
  const row=await read(id);
  if(!row)throw fail('TITLE_NOT_PUBLISHED',404);
  return {json:{title:row}};
 }
 const ids=catalog?catalog.itemIds:(await workspaceItemIds(project,titleGroup,true)).filter(officialTitleId);
 const titles=[];
 for(let i=0;i<ids.length;i+=8){
  const batch=await Promise.all(ids.slice(i,i+8).map(read));
  titles.push(...batch.filter(Boolean).map(({id,revision,content})=>({id,revision,displayName:content.displayName,...(catalog?{deleteExpected:{sha256:catalog.entries[id].sha256}}:{})})));
 }
 return {json:{titles:titles.sort((a,b)=>a.displayName.localeCompare(b.displayName,'ko')||a.id.localeCompare(b.id))}};
}
