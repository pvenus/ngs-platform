import {assemblyRoot} from './assembly-contract.mjs';
import {sceneAssemblyId,sceneAssemblySchema} from './file-update-envelope.mjs';
import {mapFields,officialId} from './map-contract.mjs';
import {hashReplicaBytes,readReplicaObject,replicaUnavailable,validWorkspacePath} from './workspace-read-storage.mjs';

export const assemblyPlaybackPath='/api/assembly-playback';
const schemaVersion='ngs.unity-assembly-preload.v1';
const manifestMax=2*1024*1024, objectMax=32*1024*1024, packageMax=4*1024*1024*1024, fileMax=8192;
const sha=v=>typeof v==='string'&&v.length===64&&/^[a-f0-9]{64}$/u.test(v);
const error=(message,status)=>Object.assign(Error(message),{status});
const missing=()=>error('ASSEMBLY_PLAYBACK_NOT_FOUND',404);
const commonFiles=new Set(['assembly-package.json','scene-runtime.json','dialogue-runtime.json','actors-runtime.json']);
function formalRelativePath(path){
 if(typeof path!=='string'||path.length>240||!validWorkspacePath(path))return false;
 if(commonFiles.has(path))return true;
 const parts=path.split('/');
 return ['Actor','Map','Media','Memory'].includes(parts[0])&&parts.length>=2&&parts.length<=6&&
  parts.every(p=>/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/u.test(p))&&/\.(?:json|png|wav)$/u.test(parts.at(-1));
}
function verifiedManifest(value){
 if(!mapFields(value,['schemaVersion','files'])||value.schemaVersion!==schemaVersion||
    !Array.isArray(value.files)||value.files.length<1||value.files.length>fileMax)throw replicaUnavailable();
 const sizes=new Map(),paths=new Set();let total=0;
 for(const row of value.files){
  if(!mapFields(row,['path','sha256','bytes'])||!formalRelativePath(row.path)||!sha(row.sha256)||
     !Number.isSafeInteger(row.bytes)||row.bytes<1||row.bytes>objectMax)throw replicaUnavailable();
  const normalized=row.path.toLowerCase(),previous=sizes.get(row.sha256);
  if(paths.has(normalized)||previous!==undefined&&previous!==row.bytes||(total+=row.bytes)>packageMax)
   throw replicaUnavailable();
  paths.add(normalized);sizes.set(row.sha256,row.bytes);
 }
 // A filename may also be a directory on a separate branch of a hostile
 // manifest. Do not ask a Unity client to materialize ambiguous paths.
 for(const path of paths){
  const names=path.split('/');
  while(names.length>1){names.pop();if(paths.has(names.join('/')))throw replicaUnavailable();}
 }
 if(!paths.has('assembly-package.json'))throw replicaUnavailable();
 return sizes;
}

export async function assemblyPlaybackRead({query,openProject,authorize}){
 const projectId=query.get('projectId'),id=query.get('item'),revision=query.get('revision'),asset=query.get('asset');
 const keys=[...query.keys()];
 if(projectId!=='binari'||!sceneAssemblyId(id)||keys.length!==new Set(keys).size||
    keys.some(k=>!['projectId','item','revision','asset'].includes(k))||
    (revision===null)!==(asset===null)||
    (revision!==null&&(!/^[1-9][0-9]{0,15}$/u.test(revision)||!Number.isSafeInteger(Number(revision))||!sha(asset))))
  throw error('ASSEMBLY_PLAYBACK_QUERY_INVALID',400);
 await authorize(projectId,'assembly');
 const project=await openProject(projectId);
 if(!project)throw replicaUnavailable();
 const root=assemblyRoot+'/'+id;
 const head=await readReplicaObject(project,root+'/metadata.json',4096);
 if(head===null)throw missing();
 if(head.schemaVersion!==sceneAssemblySchema||head.id!==id||head.projectId!==projectId||
    !Number.isSafeInteger(head.revision)||head.revision<1||!officialId(head.officialRequestId))throw replicaUnavailable();
 if(!sha(head.files?.['playback.json'])||revision!==null&&Number(revision)!==head.revision)throw missing();
 const runtime=root+'/data/'+head.revision+'/runtime';
 const seal=await readReplicaObject(project,runtime+'/manifest.json',manifestMax);
 if(seal===null)throw missing();
 if(!mapFields(seal,['assemblyId','revision','officialRequestId','manifest'])||seal.assemblyId!==head.id||
    seal.revision!==head.revision||seal.officialRequestId!==head.officialRequestId)throw replicaUnavailable();
 const sizes=verifiedManifest(seal.manifest);
 if(asset===null)return {json:seal};
 const size=sizes.get(asset);
 if(!size)throw missing();
 const bytes=await project.readBytes(runtime+'/objects/'+asset,size);
 if(bytes===null)throw missing();
 if(!(bytes instanceof Uint8Array)||bytes.length!==size||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
 return {bytes,mime:'application/octet-stream'};
}
