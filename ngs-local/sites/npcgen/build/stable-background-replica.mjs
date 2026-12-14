import {withBackgroundArchiveReadFallback} from './workspace-read-registry.mjs';
import {backgroundWorkspaceRead} from './background-workspace.mjs';
import {openObjectWorkspaceProject} from './object-workspace-read-storage.mjs';

const projectId='binari', boundary='cinematics/background-archive/meta/content.json';
const listQuery=new URLSearchParams({projectId});
const transient=error=>error?.status===503||error?.status===409;

// Reads still use the strict shared background projection. A version is
// complete only if every catalog entry and its pinned object can be read.
export function stableBackgroundReplicaRead(replica){
 if(!replica||['checkpoint','atVersion','backgroundCatalogVersions'].some(k=>typeof replica[k]!=='function'))return undefined;
 let lastGood=null;const pending=new Map();
 const open=(version,id)=>withBackgroundArchiveReadFallback(openObjectWorkspaceProject(replica.atVersion(version),id));
 function list(version){
  if(!pending.has(version)){
   const task=backgroundWorkspaceRead({query:listQuery,authorize:()=>{},openProject:id=>open(version,id)});
   pending.set(version,task);const cleanup=()=>pending.delete(version);void task.then(cleanup,cleanup);
  }
  return pending.get(version);
 }
 async function previous(latest){
  const revisions=await replica.backgroundCatalogVersions(latest);
  const candidates=new Set();
  if(lastGood!==null)candidates.add(lastGood);
  for(const version of revisions){candidates.add(version);if(version>0)candidates.add(version-1);}
  for(const version of [...candidates].filter(v=>v>=0&&v<latest).sort((a,b)=>b-a)){
   try{
    // A pre-catalog empty scan must not masquerade as a saved list.
    if(!await open(version,projectId).head(boundary))continue;
    const result=await list(version);
    if(lastGood===null||version>lastGood)lastGood=version;
    return {version,result};
   }catch(error){if(!transient(error))throw error;}
  }
  return null;
 }
 return async options=>{
  const {query,authorize}=options;
  if(query.get('projectId')!==projectId||new Set(query.keys()).size!==[...query.keys()].length||
    [...query.keys()].some(k=>!['projectId','image','groups'].includes(k)))return backgroundWorkspaceRead(options);
  await authorize(projectId);
  const version=await replica.checkpoint();
  const media=query.has('image')||query.has('groups');
  const read=at=>backgroundWorkspaceRead({...options,authorize:()=>{},openProject:id=>open(at,id)});
  try{
   if(media)return await read(version);
   const result=await list(version);
   if(lastGood===null||version>lastGood)lastGood=version;
   return result;
  }catch(error){
   if(!transient(error)&&!(media&&error?.status===404))throw error;
   if(media){
    // A deletion from a complete current catalog must stay deleted.
    try{await list(version);throw error;}
    catch(latestError){if(latestError===error||!transient(latestError))throw latestError;}
   }
   const prior=await previous(version);
   if(!prior)throw error;
   return media?read(prior.version):{json:{...prior.result.json,syncPending:true}};
  }
 };
}
