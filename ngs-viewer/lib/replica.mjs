import {combinedSnapshotFileLimit} from './mirror.mjs';
import {categorySyncPolicy,documentSyncCategories} from '../../ngs-local/sites/npcgen/build/story-sync-index.mjs';
import {readStorySync} from './story-sync.mjs';
/** Viewer owns an independent instance of the same R2/D1 replica as Local NGS. */
import {constants,mkdirSync,lstatSync,realpathSync,rmdirSync,readFileSync,unlinkSync,writeFileSync,openSync,closeSync,fstatSync,fsyncSync,renameSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {replicaPathResource,validateMirrorManifest} from './mirror.mjs';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {openViewerMiniflareReplica} from './viewer-miniflare-runtime.mjs';
import {verifyNtfsRoot} from './windows-storage.mjs';

const nativeWindows=process.platform==='win32';
const invalid=()=>Error('VIEWER_REPLICA_PRIVATE_DIRECTORY_REQUIRED');
const canonical=p=>nativeWindows?realpathSync.native(p).toLowerCase()===p.toLowerCase():realpathSync(p)===p;
function privateFolder(path,create){
 if(typeof path!=='string'||!isAbsolute(path)||resolve(path)!==path)throw invalid();
 if(nativeWindows){verifyNtfsRoot(path,{create});return;}
 if(create){
  if(!canonical(dirname(path)))throw invalid();
  try{mkdirSync(path,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 }
 const stat=lstatSync(path);
 if(stat.uid!==process.getuid()||!stat.isDirectory()||stat.isSymbolicLink()||!canonical(path)||(stat.mode&0o077))throw invalid();
}
function lock(path){
 const dir=join(path,'writer');const owner=join(dir,'owner');
 try{mkdirSync(dir,{mode:0o700});}catch(e){
  if(e.code!=='EEXIST')throw e;
  if(lstatSync(dir).isSymbolicLink()||!canonical(dir)||!lstatSync(owner).isFile())throw invalid();
  const pid=Number(readFileSync(owner,'utf8'));
  if(!Number.isSafeInteger(pid)||pid<1)throw invalid();
  try{process.kill(pid,0);throw invalid();}catch(error){if(error.code!=='ESRCH')throw error;}
  unlinkSync(owner);rmdirSync(dir);mkdirSync(dir,{mode:0o700});
 }
 writeFileSync(owner,String(process.pid),{flag:'wx',mode:0o600});
 return ()=>{unlinkSync(owner);rmdirSync(dir);};
}
// Store only a completed, permission-scoped commit, never current R2
// inventory. An interrupted sync can have partially published objects.
// Legacy recovery uses a freshly authenticated grant for fixed Binari Space
// and only the published version ledger before the new pull transfers files.
const snapshotSchema='ngs-viewer.verified-snapshot.v1', snapshotLimit=35*1024*1024;
function savedSnapshots(storage,replica){
 const path=join(storage,'verified-snapshot.json');
 const normalize=raw=>{
  const {version,projectId,resources,files}=raw??{};
  if(!Number.isSafeInteger(version)||version<1||!resources?.includes('project'))throw invalid();
  const pins={};
  for(const category of documentSyncCategories){
   const policy=categorySyncPolicy(category), value=raw[policy.stateKey];
   if(value!==undefined)pins[policy.stateKey]=readStorySync(value,category);
  }
  return {version,...validateMirrorManifest({projectId,resources,files},{combinedSnapshot:true}),...pins};
 };
 const clear=()=>{try{unlinkSync(path);}catch(e){if(e?.code!=='ENOENT')throw e;}};
 const projectHeader=/^(?:(?:projectMeta|info)\/)?project\.json$/u;
 async function hasProject(snapshot){
  const object=replica.atVersion(snapshot.version);
  for(const project of snapshot.files.filter(x=>projectHeader.test(x.path))){
   const head=await object.head(project.path);
   if(head?.customMetadata?.sha256===project.sha256&&head.size===project.size)return true;
  }
  return false;
 }
 return Object.freeze({
  async recoverGranted({projectId,resources},signal){
   const grants=new Set(resources);
   const version=await replica.checkpoint();
   if(!Number.isSafeInteger(version)||version<1)return null;
   const rows=await replica.committedInventory(version);
   if(!Array.isArray(rows)||rows.length>combinedSnapshotFileLimit)return null;
   signal?.throwIfAborted();
   const snapshot=normalize({projectId,resources,version,
    files:rows.filter(row=>grants.has(replicaPathResource(row.path)))});
   return await hasProject(snapshot)?snapshot:null;
  },
  async read(origin){
   try{
    const info=lstatSync(path);
    if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||!canonical(path)||info.size<2||info.size>snapshotLimit||
       (!nativeWindows&&(info.uid!==process.getuid()||info.mode&0o077)))return null;
    const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
    let value;
    try{
     const actual=fstatSync(fd);
     if(!actual.isFile()||actual.dev!==info.dev||actual.ino!==info.ino||actual.size!==info.size)return null;
     value=JSON.parse(readFileSync(fd,'utf8'));
    }finally{closeSync(fd);}
    if(value?.schema!==snapshotSchema||value.origin!==origin||!value.snapshot)return null;
    const snapshot=normalize(value.snapshot);
    const through=await replica.checkpoint();
    if(snapshot.version>through||documentSyncCategories.flatMap(category=>Object.values(snapshot[categorySyncPolicy(category).stateKey]?.folders??{})).some(folder=>folder.version>through))return null;
    return await hasProject(snapshot)?snapshot:null;
   }catch{return null;}
  },
  save(origin,value){
   const snapshot=normalize(value);
   const bytes=JSON.stringify({schema:snapshotSchema,origin,snapshot});
   if(Buffer.byteLength(bytes)>snapshotLimit)throw invalid();
   const temp=join(storage,'.verified-snapshot-'+randomUUID());
   const fd=openSync(temp,'wx',0o600);
   try{
    try{writeFileSync(fd,bytes);fsyncSync(fd);}
    finally{closeSync(fd);}
    renameSync(temp,path);
   }finally{
    try{unlinkSync(temp);}catch(e){if(e?.code!=='ENOENT')throw e;}
   }
  },
  clear,
 });
}
export async function openViewerReplica(root,{create=false,load}={}){
 privateFolder(root,create);
 const storage=join(root,'miniflare-replica');
 privateFolder(storage,true);
 const release=lock(storage);
 try{
  const object=await openViewerMiniflareReplica({persistRoot:storage,verifyRoot:path=>privateFolder(path,false),load});
  return {replica:object.replica,snapshots:savedSnapshots(storage,object.replica),close:async()=>{try{await object.close();}finally{release();}}};
 }catch(e){release();throw e;}
}
