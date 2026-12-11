import {actorOfficialId} from './actor-contract.mjs';
import {storyRoot,validStoryRecord} from './story-contract.mjs';
import {readReplicaObject,replicaUnavailable,hashReplicaBytes} from './workspace-read-storage.mjs';
const error=(message,status)=>Object.assign(Error(message),{status});
export async function storyWorkspaceRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),item=query.get('item'),keys=[...query.keys()];
 if(projectId!=='binari'||keys.length!==new Set(keys).size||keys.some(k=>!['projectId','item'].includes(k))||item!==null&&!actorOfficialId(item))throw error('STORY_QUERY_INVALID',400);
 await authorize(projectId,'cinematics');
 const project=await openProject(projectId);
 if(!project)throw replicaUnavailable();
 async function latest(id,pinned=false){
  const path=storyRoot+'/'+id+'/metadata.json';
  const bytes=pinned?await project.readBytes(path,64*1024):null;
  let story;
  if(pinned){
   if(bytes===null)return null;
   if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>64*1024)throw replicaUnavailable();
   try{story=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw replicaUnavailable();}
  }else story=await readReplicaObject(project,path,64*1024);
  if(story===null)return null;
  if(!validStoryRecord(story)||story.storyId!==id)throw replicaUnavailable();
  return pinned?{story,sha256:await hashReplicaBytes(bytes)}:story;
 }
 if(item!==null){
  const pinned=await latest(item,true);if(!pinned)throw error('STORY_NOT_FOUND',404);
  return {json:pinned};
 }
 const dirs=await project.listChildren(storyRoot);
 if(!Array.isArray(dirs)||dirs.length>4096)throw replicaUnavailable();
 const ids=dirs.filter(x=>x.kind==='directory'&&actorOfficialId(x.name)).map(x=>x.name),stories=[];
 for(let i=0;i<ids.length;i+=12)stories.push(...(await Promise.all(ids.slice(i,i+12).map(id=>latest(id)))).filter(Boolean));
 const sorted=stories.sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.storyId.localeCompare(b.storyId));
 const variants=sorted.filter(row=>row.design);
 return {json:{stories:sorted.filter(row=>!row.design),...(variants.length?{variants}:{})}};
}
