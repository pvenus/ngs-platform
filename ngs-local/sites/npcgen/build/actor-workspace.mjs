import {actorOfficialId,actorRoot,validActorRecord} from './actor-contract.mjs';
import {readReplicaObject,replicaUnavailable} from './workspace-read-storage.mjs';
const error=(message,status)=>Object.assign(Error(message),{status});
export async function actorWorkspaceRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),item=query.get('item'),keys=[...query.keys()];
 if(projectId!=='binari'||keys.length!==new Set(keys).size||keys.some(k=>!['projectId','item'].includes(k))||
    item!==null&&!actorOfficialId(item))throw error('ACTOR_QUERY_INVALID',400);
 await authorize(projectId,'cinematics');
 const project=await openProject(projectId);
 if(!project)throw replicaUnavailable();
 async function latest(id){
  const actor=await readReplicaObject(project,actorRoot+'/'+id+'/metadata.json',64*1024);
  if(actor===null)return null;
  if(!validActorRecord(actor)||actor.actorId!==id)throw replicaUnavailable();
  return actor;
 }
 if(item!==null){
  const actor=await latest(item);
  if(!actor)throw error('ACTOR_NOT_FOUND',404);
  return {json:{actor}};
 }
 const dirs=await project.listChildren(actorRoot);
 if(!Array.isArray(dirs)||dirs.length>4096)throw replicaUnavailable();
 const ids=dirs.filter(x=>x.kind==='directory'&&actorOfficialId(x.name)).map(x=>x.name);
 const actors=[];
 for(let i=0;i<ids.length;i+=12)actors.push(...(await Promise.all(ids.slice(i,i+12).map(latest))).filter(Boolean));
 return {json:{actors:actors.sort((a,b)=>a.settings.name.localeCompare(b.settings.name,'ko')||a.actorId.localeCompare(b.actorId))}};
}
