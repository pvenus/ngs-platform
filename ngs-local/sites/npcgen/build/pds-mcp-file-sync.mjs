import {documentSyncCategories,indexedAssetCategories,categorySyncPolicy} from './story-sync-index.mjs';
import {mapStartScope} from './replica-whole-file-wire.mjs';
/** Push canonical file changes via MCP only, without exposing a Filex path. */
import {startOpsHealthReport} from './local-ops-health-report.mjs';
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {createFolderMcpClient,nestedCatalogScope,orderSyncScopes,catalogSyncScopes} from './folder-mcp-client.mjs';
import {DEFAULT_PROJECT_FOLDER_MCP_URL,loopbackJsonMCP} from './folder-mcp-loopback.mjs';
import {createSpaceMachineMcp,createSpaceFileSyncUpload,spaceMachineConfiguration,fileTools} from './space-machine-mcp.mjs';
import {validFolderPath} from './local-recursive-folders.mjs';
import {createLoopbackFileUpload} from './file-sync-raw-client.mjs';

import {pushProjectFiles,pushSpaceProjectFiles,shareFileTransferSlot} from './mcp-file-sync-engine.mjs';
export {pushProjectFiles,pushObjectProjectFiles,pushSpaceProjectFiles,shareFileTransferSlot} from './mcp-file-sync-engine.mjs';
const maxEntries=32768,maxActiveFiles=20;
const project=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const invalid=()=>Error('PDS_NGS_FILE_SYNC_INVALID');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;

export function sharePdsChunkSlots(call){
 const slot=shareFileTransferSlot(2);
 return (name,...args)=>name==='npc_folder_file_chunk'?slot(()=>call(name,...args)):call(name,...args);
}

// Shared compare admission bounds load across Local and Space, independently
// from each destination's folder workers and the global transfer budget.
export function sharePdsCompareSlot(pds,limit=1){
 const slot=shareFileTransferSlot(limit);
 return {...pds,compare:(...args)=>slot(()=>pds.compare(...args))};
}

// Canonical PDS compares only direct files for these independently published
// item scopes. A hosted replica may still contain read-only nested version
// records from earlier publications. They are not hashes to compare or paths
// to remove, and need not be rewritten on the receiver.
const canonicalDirectItem=folder=>typeof folder==='string'&&nestedCatalogScope(folder)&&
 (folder.split('/').length===2&&folder.startsWith('background-layers/')||
  folder.split('/').length===3&&folder.startsWith('cinematics/assembly-props/'));
export function createCanonicalPdsSyncClient({call}){
 const pds=createFolderMcpClient({call});
 return {...pds,compare:async(scope,files,options={})=>{
  const folder=options.folder;
  if(!canonicalDirectItem(folder))return pds.compare(scope,files,options);
  const inside=path=>typeof path==='string'&&path.startsWith(folder+'/');
  const nested=path=>inside(path)&&path.slice(folder.length+1).includes('/');
  const result=await pds.compare(scope,files.filter(row=>!nested(row?.path)),options);
  const conform=row=>inside(row?.path)&&!nested(row.path);
  if(!Array.isArray(result?.groups)||result.groups.some(group=>!Array.isArray(group?.files)||group.files.some(row=>!conform(row)))||
     result.deleted!==undefined&&(!Array.isArray(result.deleted)||result.deleted.some(row=>!conform(row))))throw invalid();
  return result;
 }};
}
const storyTool='npc_category_sync_v1_snapshot';
const recoveringSource=error=>['FOLDER_SOURCE_CHANGED','STORIES_SNAPSHOT_SOURCE_CHANGED'].includes(error?.message);
function senderPds(pdsUrl,signal){
 const call=loopbackJsonMCP(pdsUrl,{
  clientName:'pds-canonical-reader',signal,decodeToolError(name,result){
   if(!['npc_folders_compare','npc_folder_file_chunk',storyTool].includes(name)||result?.content?.length!==1||result.content[0]?.type!=='text')return null;
   const text=result.content[0]?.text;
   if(typeof text!=='string'||text.length>100)return null;
   try{
    const value=JSON.parse(text);
    if(!exact(value,'error,status'))return null;
    if(name==='npc_folder_file_chunk'&&value.status===409&&value.error==='FOLDER_SOURCE_CHANGED')return Error(value.error);
    if(name===storyTool&&[409,503].includes(value.status)&&
     /^STORIES_SNAPSHOT_(?:NOT_READY|BUSY|LEASE_EXPIRED|SOURCE_CHANGED)$/.test(value.error))return Error(value.error);
    return value.error==='FOLDER_BUSY'&&value.status===503?Error('FOLDER_BUSY'):null;
   }catch{return null;}
  },
 });
 const release=loopbackJsonMCP(pdsUrl,{clientName:'pds-canonical-reader'});
 let advertised;
 return {...createCanonicalPdsSyncClient({call:sharePdsChunkSlots(call)}),
  async categorySnapshot(scope,category,params){
   if(params.action==='end')return release(storyTool,{scope,category,...params});
   if(advertised===undefined)advertised=(await call.listTools())?.tools?.some(t=>t.name===storyTool)===true;
   return advertised?call(storyTool,{scope,category,...params},{limit:64*1024*1024}):null;
  },
 };
}

const digestOk=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const folderDigest=rows=>createHash('sha256').update(JSON.stringify(rows.map(({path,sha256})=>[path,sha256])
 .sort((a,b)=>Buffer.compare(Buffer.from(a[0]),Buffer.from(b[0]))))).digest('hex');

// Category adapters select scope/transport only. Diffing, leases, transfer
// integrity and independent sibling progress are owned by one engine.
export function withCategoryFolderSync(push,{categories,renewEvery=30_000,parallelFolders=3,allowLegacy=false}){
 if(!(categories instanceof Map)||!Number.isInteger(parallelFolders)||parallelFolders<1||parallelFolders>4||
    !Number.isSafeInteger(renewEvery)||renewEvery<1)throw invalid();
 const profiles=new Map(categories);
 for(const [root,profile] of profiles)if(!validFolderPath(root)||typeof profile?.openSource!=='function'||
  ![profile.index,profile.begin,profile.commit].every(name=>typeof name==='string'&&name.length>0))throw invalid();
 const folderMap=rows=>{
  if(!Array.isArray(rows)||rows.length>maxEntries)throw invalid();
  const found=new Map();
  for(const row of rows){
   if(!exact(row,'name,sha256')||typeof row.name!=='string'||row.name!==''&&(!validFolderPath(row.name)||row.name.includes('/'))||
     !digestOk(row.sha256)||found.has(row.name))throw invalid();
   found.set(row.name,row.sha256);
  }
  return found;
 };
 return async options=>{
  const {scope,folder,pds}=options;
  const profile=profiles.get(folder);
  if(!profile)return push(options);
  const source=profile.openSource(pds,scope);
  if(!source){
   if(allowLegacy&&!indexedAssetCategories.includes(folder))return push(options);
   throw Error('PDS_CATEGORY_SNAPSHOT_REQUIRED');
  }
  if(allowLegacy&&!indexedAssetCategories.includes(folder)&&typeof options.ngs.listTools==='function'){
   const tools=await options.ngs.listTools();
   if(!tools?.tools?.some(tool=>tool.name===profile.index))return push(options);
  }
  const receiver=includeStoriesFolders=>options.ngs(profile.index,{scope,...profile.args,
   ...(includeStoriesFolders?{folders:true}:{})},{limit:16*1024*1024});
  let target;
  try{target=await receiver(false);}
  catch(error){
   if(allowLegacy&&!indexedAssetCategories.includes(folder)&&['NGS_FILE_SYNC_SCOPE_DENIED','NGS_FILE_SYNC_TOOL_UNKNOWN'].includes(error?.message))return push(options);
   throw error;
  }
  if(!exact(target,'scope,sha256')||target.scope!==scope||!digestOk(target.sha256))throw invalid();
  const snapshot=await source({action:'begin',sha256:target.sha256});
  if(snapshot===null){
   if(allowLegacy&&!indexedAssetCategories.includes(folder))return push(options);
   throw Error('PDS_CATEGORY_SNAPSHOT_REQUIRED');
  }
  if(exact(snapshot,'sha256')&&snapshot.sha256===target.sha256)return {ok:true,written:0,failed:0};
  if(!digestOk(snapshot?.lease))throw invalid();
  const {lease}=snapshot;
  const controller=new AbortController();
  const signal=options.signal?AbortSignal.any([controller.signal,options.signal]):controller.signal;
  let timer,inFlight;
  const renew=()=>inFlight??=(async()=>{
   try{
    const result=await source({action:'renew',lease});
    if(!exact(result,'ok')||result.ok!==true)throw invalid();
   }catch(error){controller.abort(error);throw error;}
  })().finally(()=>{inFlight=undefined;});
  try{
   if(!exact(snapshot,'folders,lease,sha256')||!digestOk(snapshot.sha256))throw invalid();
   const sourceFolders=folderMap(snapshot.folders);
   timer=setInterval(()=>void renew().catch(()=>{}),renewEvery).unref();
   const baseline=await receiver(true);
   if(!exact(baseline,'folders,scope,sha256')||baseline.scope!==scope||baseline.sha256!==target.sha256)throw Error('NGS_FILE_SYNC_REPLICA_CHANGED');
   const destination=folderMap(baseline.folders);
   // Direct files are historical anomalies and cannot use a child session.
   if(sourceFolders.has('')||destination.has('')){
    if(allowLegacy&&!indexedAssetCategories.includes(folder))return await push(options);
    throw Error('PDS_CATEGORY_DIRECT_FILES_UNSUPPORTED');
   }
   const pending=[...new Set([...sourceFolders.keys(),...destination.keys()])].filter(name=>sourceFolders.get(name)!==destination.get(name));
   let written=0,failed=0,firstError;
   async function transfer(names){
   let index=0;
   await Promise.all(Array.from({length:Math.min(parallelFolders,names.length)},async()=>{
    for(let n;(n=index++)<names.length;){
     if(signal.aborted)return;
     const name=names[n],leaf=folder+'/'+name,expected=sourceFolders.get(name);
     try{
      const list=expected===undefined?{folder:name,sha256:null,files:[]}:await source({action:'files',folder:name,lease});
      if(!exact(list,'files,folder,sha256')||list.folder!==name||list.sha256!==(expected??null)||!Array.isArray(list.files)||list.files.length>maxEntries||
         list.files.some(row=>(profile.owns&&!profile.owns(row.path))||!exact(row,'path,sha256,size')||!validFolderPath(row.path)||!row.path.startsWith(leaf+'/')||
          !digestOk(row.sha256)||!Number.isSafeInteger(row.size)||row.size<0)||expected!==undefined&&folderDigest(list.files)!==expected)
       throw invalid();
      let compared=false;
      const pinned={...pds,async compare(s,stored,opt){
       signal.throwIfAborted();
       if(s!==scope||opt?.folder!==leaf||opt.includeDeleted!==true)throw invalid();
       if(compared){
        const live=await pds.compare(s,stored,opt);
        if(!profile.owns)return live;
        return {...live,groups:live.groups.map(group=>({...group,files:group.files.filter(row=>profile.owns(row.path))})),deleted:live.deleted.filter(row=>profile.owns(row.path))};
       } // live, scoped confirmation of deletions
       compared=true;
       const old=new Map(stored.map(row=>[row.path,row.sha256])),files=[];
       for(const row of list.files){
        if(old.get(row.path)!==row.sha256)files.push(row);
        old.delete(row.path);
       }
       const deleted=[...old].map(([path,sha256])=>({path,sha256}));
       return {scope,groups:files.length?[{folder:leaf,files}]:[],deleted};
      }};
      const ngs=(tool,...args)=>{
       if(tool==='ngs_file_sync_abort')return options.ngs(tool,...args);
       signal.throwIfAborted();
       if(tool==='ngs_file_sync_begin')return options.ngs(profile.begin,{...args[0],...profile.args},args[1]);
       if(tool==='ngs_file_sync_finish')return renew().then(()=>{
        signal.throwIfAborted();
        return options.ngs(profile.commit,{...args[0],scope,...profile.args,folder:leaf,sha256:expected??null});
       });
       if(tool==='ngs_file_sync_remove')
        return renew().then(()=>{signal.throwIfAborted();return options.ngs(tool,...args);});
       return options.ngs(tool,...args);
      };
      const result=await push({...options,folder:leaf,pds:pinned,ngs,signal});
      written+=result.written;failed+=result.failed??0;
     }catch(error){
      firstError??=error;failed++;
     }
    }
   }));
   }
   await transfer(pending.filter(name=>name!=='meta'));
   // Background catalog readers only expose items matching each entry's hash.
   if(!failed||folder==='background-layers')await transfer(pending.filter(name=>name==='meta'));
   signal.throwIfAborted();
   if(recoveringSource(firstError)||failed&&!written&&firstError)throw firstError;
   if(!failed){
    const actual=await receiver(false);
    if(actual?.scope!==scope||actual.sha256!==snapshot.sha256)throw Error('NGS_FILE_SYNC_REPLICA_CHANGED');
   }
   return {ok:true,written,failed};
  }finally{
   clearInterval(timer);
   await inFlight?.catch(()=>{});
   await source({action:'end',lease});
  }
 };
}

const categoryProfile=category=>Object.freeze({
 openSource:(pds,scope)=>pds.categorySnapshot?args=>pds.categorySnapshot(scope,category,args):null,
 args:{category},owns:categorySyncPolicy(category).folderFor,
 index:'ngs_category_sync_v1_index',
 begin:'ngs_category_sync_v1_begin',
 commit:'ngs_category_sync_v1_commit',
});
export function withStoryFolderSync(push,options={}){
 const migrate=withCategoryFolderSync(push,{...options,categories:new Map(documentSyncCategories.map(category=>[category,categoryProfile(category)]))});
 return async opts=>{
  if(opts.folder!=='stories'||!options.legacyStoryComplement)return migrate(opts);
  const policy=categorySyncPolicy('stories'),pds=opts.pds;
  if(!pds.categorySnapshot)return migrate(opts);
  // Mixed root: old transfer owns directions and other non-document files.
  // Both manifests hide documents; only the new pass can report their absence.
  const docs=await migrate(opts);
  const legacy=await push({...opts,pds:{...pds,compare:(s,rows,options)=>pds.compare(s,rows,{...options,excludeStoryDocuments:true})},
   ngs:async(tool,...args)=>{
    const result=await opts.ngs(tool,...args);
    return tool==='ngs_file_sync_begin'?{...result,files:result.files.filter(row=>!policy.folderFor(row.path))}:result;
   }});
  return {...docs,written:legacy.written+docs.written,failed:(legacy.failed??0)+(docs.failed??0)};
 };
}

function folderNames(value,scope){
 if(value?.mapStartScopes===true&&value.catalogScopes===3){
  const {mapStartScopes,...plain}=value;return folderNames(plain,scope);
 }
 if(value?.propAssemblyScopes===true&&value.catalogScopes===3){
  const {propAssemblyScopes,...plain}=value;
  return folderNames(plain,scope);
 }
 if(!(value?.actorScopes===true&&value.catalogScopes===3&&(exact(value,'actorScopes,catalogScopes,folders,scope')||value.projectMeta===true&&exact(value,'actorScopes,catalogScopes,folders,projectMeta,scope'))||exact(value,'folders,scope')||exact(value,'folders,motionPresetScopes,scope')&&value.motionPresetScopes===true||exact(value,'catalogScopes,folders,scope')&&[true,2,3].includes(value.catalogScopes)||
  exact(value,'catalogScopes,folders,projectMeta,scope')&&[2,3].includes(value.catalogScopes)&&value.projectMeta===true)||value.scope!==scope||!Array.isArray(value.folders)||
  value.folders.length>maxEntries||new Set(value.folders).size!==value.folders.length||
  !value.folders.every(n=>typeof n==='string'&&n!==''&&(!n.includes('/')||nestedCatalogScope(n))&&validFolderPath(n)))throw invalid();
 return value.folders;
}
async function retryRemaining(job,{scope,folder,onError,sleep,signal}){
 while(!signal?.aborted){
  try{return await job();}
  catch(error){
   if(signal?.aborted)return;
   onError(scope,error,folder);
   try{await sleep(5000,undefined,{signal});}
   catch(e){if(signal?.aborted)return;throw e;}
  }
 }
}
// A coordinator belongs to one destination. Multiple background callers
// share this object and an in-flight folder joins rather than opening a
// second receive session. Separate non-overlapping folders run independently.
export function createFolderRefreshCoordinator({folderParallelism=3}={}){
 if(!Number.isInteger(folderParallelism)||folderParallelism<1||folderParallelism>4)throw invalid();
 const active=new Map(),queued=[];
 let count=0;
 const overlaps=(a,b)=>a===undefined||b===undefined||a===b||
  a&&b&&(a.startsWith(b+'/')||b.startsWith(a+'/'))&&!['concept','npcs'].includes(a)&&!['concept','npcs'].includes(b);
 const drain=()=>{
  for(let i=0;count<folderParallelism&&i<queued.length;){
   const job=queued[i];
   if([...active.values()].some(v=>v.running&&v.scope===job.scope&&overlaps(v.folder,job.folder))){i++;continue;}
   queued.splice(i,1);job.running=true;count++;
   Promise.resolve().then(job.task).then(job.resolve,job.reject).finally(()=>{
    count--;active.delete(job.key);drain();
   });
  }
 };
 return {
  run(scope,folder,task){
   const key=JSON.stringify([scope,folder]);const current=active.get(key);
   if(current)return current.promise;
   const job={scope,folder,key,task,running:false};
   job.promise=new Promise((resolve,reject)=>Object.assign(job,{resolve,reject}));
   active.set(key,job);queued.push(job);drain();
   return job.promise;
  }
 };
}

function relativeMatches(path,base){
 return path===base||path.startsWith(base+'/');
}
const layerCatalogFolder='background-layers/meta';
const layerCatalogPath=layerCatalogFolder+'/content.json';
const layerCatalogEntry=value=>value?.groups?.flatMap(row=>row.files).find(row=>row.path===layerCatalogPath);

const folderBase=base=>typeof base==='string'&&base!==''&&validFolderPath(base)&&base.split('/').length<=62;

// Entry point shared by folder-targeted jobs and the periodic walk. Omit base to
// sweep A-Z, or supply exactly one project-relative folder to limit the walk.
export async function syncFolderPass({scope,base,dependencies=[],pds,ngs,push=pushProjectFiles,signal,sleep=pause,onError=()=>{},onProgress,
 coordinator=createFolderRefreshCoordinator({folderParallelism:1}),retry=true,parallelFolders=false,backgroundLayerScopes=false,pinBackgroundCatalog=false,propAssemblyScopes=false,mapStartScopes=false,indexedAssetMode=false,...options}){
 if(base!==undefined&&!folderBase(base)||!Array.isArray(dependencies)||dependencies.some(d=>!folderBase(d)))throw invalid();
 const attempt=(job,folder)=>retry?retryRemaining(job,{scope,folder,onError,sleep,signal}):job();
 let projectMeta='not-in-plan';
 // Capture the catalog before discovering folders. If canonical publishing
 // advances it during a pass, preserve the last usable hosted catalog.
 const pinCatalog=base===undefined&&backgroundLayerScopes&&pinBackgroundCatalog;
 const pinnedCatalog=pinCatalog?await attempt(async()=>layerCatalogEntry(await pds.compare(scope,[],{folder:layerCatalogFolder}))?.sha256??null,layerCatalogFolder):null;
 const catalogPds={...pds,compare:async(...args)=>{
  const result=await pds.compare(...args),change=layerCatalogEntry(result);
  if((change&&change.sha256!==pinnedCatalog)||result.deleted?.some(row=>row.path===layerCatalogPath))
   throw Error('PDS_BACKGROUND_CATALOG_ADVANCED');
  return result;
 }};
 const discover=async()=>{
  const queryDestination=async()=>{
   try{return await ngs('ngs_file_sync_folders',{scope,catalogScopes:3,actorScopes:true});}
   catch{/* Previous receiver supports version 3 without Actors. */}
   try{return await ngs('ngs_file_sync_folders',{scope,catalogScopes:3});}
   catch{/* Previous receiver supports version 2. */}
   try{return await ngs('ngs_file_sync_folders',{scope,catalogScopes:2});}
   catch{/* Previous release accepted only the boolean option. */}
   try{return await ngs('ngs_file_sync_folders',{scope,catalogScopes:true});}
   catch{/* Try motion-only first if the receiver predates generic scope negotiation. */}
   try{return await ngs('ngs_file_sync_folders',{scope,motionPresetScopes:true});}
   catch{return ngs('ngs_file_sync_folders',{scope});}
  };
  const [source,initial]=await Promise.all([pds.folders(scope,{motionPresetScopes:true,catalogScopes:3,actorScopes:true,...(backgroundLayerScopes?{backgroundLayerScopes:true}:{}),...(propAssemblyScopes?{propAssemblyScopes:true}:{}),...(mapStartScopes?{mapStartScopes:true}:{})}),queryDestination()]);
  const sourceFolders=folderNames(source,scope);
  let destination=initial;
  if(sourceFolders.includes('projectMeta')){
   try{
    const candidate=await ngs('ngs_file_sync_folders',{scope,catalogScopes:initial.catalogScopes===3?3:2,projectMeta:true,...(initial.actorScopes===true?{actorScopes:true}:{})});
    if(candidate?.projectMeta===true){folderNames(candidate,scope);destination=candidate;}
   }catch{/* Freeze legacy headers until the receiver can read canonical ones. */}
  }
  const stagedHeader=sourceFolders.includes('projectMeta')&&destination.projectMeta!==true;
  projectMeta=stagedHeader?'legacy-held':sourceFolders.includes('projectMeta')?'acknowledged':'not-in-plan';
  const audioScopes=['bgm','effect','tts'];
  const stagedAudio=sourceFolders.some(path=>audioScopes.includes(path))&&destination.catalogScopes!==3;
  const actorScopes=['actors','cinematics/actors','cinematics/character-designs'],receiverFolders=folderNames(destination,scope);
  const actorsReady=destination.actorScopes===true&&source.actorScopes===true;
  const propRoot='cinematics/assembly-props';
  const propReady=propAssemblyScopes&&(source.propAssemblyScopes===true||sourceFolders.includes(propRoot+'/meta'));
  const startReady=mapStartScopes&&source.mapStartScopes===true&&destination.catalogScopes===3;
 const actorCompatible=path=>(!relativeMatches(path,mapStartScope)||startReady)&&(!actorScopes.some(root=>relativeMatches(path,root))||actorsReady)&&(!relativeMatches(path,propRoot)||propReady);
  const newConceptScope=path=>/^concept\/request\.official\.[a-f0-9]{64}(?:\/|$)/u.test(path);
  const conceptTouched=(base===undefined||base==='concept')&&[...sourceFolders,...receiverFolders].some(path=>relativeMatches(path,'concept'));
  const conceptReady=conceptTouched&&pds.categorySnapshot?await pds.categorySnapshot(scope,'concept',{action:'ready'}):null;
  if(conceptReady&&!['ready','legacy','not-ready'].includes(conceptReady.state))throw invalid();
  const conceptChoice=conceptReady?.state;
  const ordinary=path=>actorCompatible(path)&&(!conceptChoice||!newConceptScope(path));
  // The transition does not give the new index deletion authority over
  // older IDs or the old catalog. Their legacy scopes remain independent.
  const ordered=catalogSyncScopes(sourceFolders.filter(ordinary),receiverFolders.filter(ordinary),
   {motionPresetScopes:destination.motionPresetScopes===true,catalogScopes:destination.catalogScopes});
  const owned=new Set(indexedAssetMode?[...sourceFolders,...receiverFolders].map(path=>path.split('/')[0]).filter(root=>indexedAssetCategories.includes(root)):[]);
  const separate=ordered.filter(path=>path==='cinematics/@root'||!owned.has(path.split('/')[0]));
  const paths=orderSyncScopes([...separate,...owned,...(conceptChoice==='ready'?['concept']:[])])
   .filter(path=>(!stagedHeader||!['projectMeta','info'].includes(path))&&(!stagedAudio||!['audio',...audioScopes].includes(path)));
  // Registration of a missing project header is a dependency, not an ordinary catalog sweep.
  // Do it on the existing timer before large asset domains, still before retiring info.
  if(base===undefined&&destination.projectMeta===true&&!destination.folders.includes('projectMeta')){
   const i=paths.indexOf('projectMeta');
   if(i>0)paths.unshift(...paths.splice(i,1));
  }
  // Root-only contains the obsolete headers. Never prune it from an older
  // recipient before that recipient can see the canonical folder.
  if(base===undefined)return stagedHeader?paths:[...paths,''];
  if(stagedHeader&&['projectMeta','info'].includes(base)||stagedAudio&&['audio',...audioScopes].includes(base))return [];
  const matching=paths.filter(path=>relativeMatches(path,base));
  // A base below the shallow index can still be compared independently.
  return [...(matching.length?matching:[base]),...dependencies.filter(d=>!matching.includes(d))];
 };
 // Leaf jobs never need a global discovery pass, including on later categories.
 const indexBase=indexedAssetMode&&base!==undefined&&indexedAssetCategories.includes(base.split('/')[0])?base.split('/')[0]:null;
 const folders=indexBase?[...new Set([indexBase,...dependencies.map(d=>indexedAssetCategories.includes(d.split('/')[0])?d.split('/')[0]:d)])]:base!==undefined&&base.includes('/')?[base,...dependencies.filter(d=>d!==base)]:
  await attempt(discover);
 let written=0,completedFolders=0;
 const one=async folder=>{
  if(signal?.aborted)return;
  const report=await attempt(async()=>coordinator.run(scope,folder,async()=>{
   let result;
   try{result=await push({scope,folder,pds:pinCatalog&&folder===layerCatalogFolder?catalogPds:pds,ngs,signal,...options});}
   catch(error){
    if(recoveringSource(error)||pinCatalog&&folder===layerCatalogFolder&&error?.message==='PDS_BACKGROUND_CATALOG_ADVANCED'){
     onError(scope,error,folder);return {written:0,deferred:true};
    }
    throw error;
   }
   if(result.failed){
    written+=result.written;
    throw Error('PDS_NGS_FILE_SYNC_FOLDER_PARTIAL');
   }
   return result;
  }),folder);
  written+=report?.written??0;
  if(report&&!report.deferred)completedFolders++;
 };
 const totalFolders=folders?.length??0;
 let domain,through=0,domainInitial=0,timer;
 const nameOf=folder=>folder===''?'@root':folder.split('/')[0];
 const report=state=>{
  if(!onProgress||signal?.aborted)return;
  // Best-effort telemetry must not fail, postpone, or reorder sync.
  try{onProgress(scope,{domain,state,written,completedFolders,totalFolders,
   domainCompleted:completedFolders-domainInitial,domainTotal:through-domainInitial,projectMeta});}catch{}
 };
 try{
  for(let i=0;i<totalFolders;){
   const folder=folders[i],nextDomain=nameOf(folder);
   if(nextDomain!==domain){
    if(domain!==undefined)report('completed');
    domain=nextDomain;domainInitial=completedFolders;through=i;
    while(through<totalFolders&&nameOf(folders[through])===domain)through++;
    report('started');
    if(onProgress&&!timer)timer=setInterval(()=>report('running'),60_000).unref();
   }
   if(parallelFolders&&folder.includes('/')&&!folder.endsWith('/meta')){
    const prefix=folder.split('/')[0]+'/';
    const siblings=[];
    while(i<folders.length&&folders[i].startsWith(prefix)&&!folders[i].endsWith('/meta'))siblings.push(folders[i++]);
    // All sibling promises settle before metadata, even when one fails.
    const outcome=await Promise.allSettled(siblings.map(one));
    const failed=outcome.find(x=>x.status==='rejected');
    if(failed)throw failed.reason;
   }else{await one(folder);i++;}
  }
  if(domain!==undefined)report('completed');
 }finally{if(timer)clearInterval(timer);}
 return {ok:true,written,failed:0,completedFolders};
}

/** Repeat, using discovery only within the configured canonical project allowlist. */
export async function watchPdsMcpFileSync({
 projects,pdsUrl=DEFAULT_PROJECT_FOLDER_MCP_URL,ngsUrl,
 now=()=>performance.now(),sleep=pause,signal,fileSlot,parallelism=1,onResult=()=>{},onError=()=>{},onProgress,onFileError,push=pushProjectFiles,folderMode=false,
 coordinator=createFolderRefreshCoordinator({folderParallelism:1}),parallelFolders=false,backgroundLayerScopes=false,pinBackgroundCatalog=false,propAssemblyScopes=false,mapStartScopes=false,indexedAssetMode=false,
 pds=senderPds(pdsUrl,signal),
 ngs=loopbackJsonMCP(ngsUrl,{clientName:'pds-ngs-file-sender',signal,decodeToolError(name,res){
  if(name!=='ngs_category_sync_v1_index'||res?.structuredContent?.error!=='NGS_FILE_SYNC_SCOPE_DENIED'||
   res.structuredContent.status!==403)return null;
  return Error('NGS_FILE_SYNC_SCOPE_DENIED');
 }}),
 upload=ngsUrl?createLoopbackFileUpload(ngsUrl,{signal}):undefined,
}={}){
 if(!Array.isArray(projects)||!projects.length||projects.length>maxEntries||
  projects.some(item=>typeof item!=='string'||!project.test(item))||new Set(projects).size!==projects.length)throw invalid();
 let lastStarted=-Infinity;
 while(!signal?.aborted){
  for(let remaining;!signal?.aborted&&(remaining=60_000-(now()-lastStarted))>0;){
   try{await sleep(Math.ceil(remaining),undefined,{signal});}
   catch(error){if(signal?.aborted)return;throw error;}
  }
  if(signal?.aborted)return;
  lastStarted=now();
  try{
   const discover=async()=>{
    const result=await pds.discover();
    if(!exact(result,'projects')||!Array.isArray(result.projects)||result.projects.length>maxEntries||
     result.projects.some(item=>typeof item!=='string'||!project.test(item))||
     new Set(result.projects).size!==result.projects.length)throw invalid();
    const visible=new Set(result.projects);
    if(folderMode&&!projects.every(id=>visible.has(id)))throw Error('PDS_NGS_FILE_SYNC_PROJECT_UNAVAILABLE');
    return visible;
   };
   const discovered=folderMode?await retryRemaining(discover,{scope:null,onError,sleep,signal}):await discover();
   if(signal?.aborted)return;
   for(const scope of projects){
    if(signal?.aborted)return;
    if(!discovered.has(scope))continue;
    const opts={scope,pds,ngs,upload,signal,fileSlot,parallelism,onFileError};
    try{
     const result=folderMode?await syncFolderPass({...opts,push,sleep,onError,onProgress,coordinator,parallelFolders,backgroundLayerScopes,pinBackgroundCatalog,propAssemblyScopes,mapStartScopes,indexedAssetMode}):await push(opts);
     if(!signal?.aborted)onResult(scope,result);
    }
    catch(error){if(!signal?.aborted)onError(scope,error);}
   }
  }catch(error){if(!signal?.aborted)onError(null,error);}
 }
}

export function createSpaceFileSyncDestination(options){
 const call=createSpaceMachineMcp(options);
 return (name,args,settings)=>{
  if(!fileTools.includes(name))throw invalid();
  return call(name,args,settings);
 };
}
function publicError(error){
 return /^[A-Z][A-Z0-9_]{1,80}$/.test(error?.message??'')?error.message:'PDS_NGS_FILE_SYNC_UNAVAILABLE';
}
function reportFileLoop(destination){
 const hosted=destination==='space'?{destination}:{};
 return {
  onProgress:destination==='space'?(scope,progress)=>console.log(JSON.stringify({event:'pds_ngs_file_sync_domain',...hosted,scope,at:new Date().toISOString(),...progress})):undefined,
  onResult:(scope,{written,failed=0,completedFolders})=>console.log(JSON.stringify({event:failed?'pds_ngs_file_sync_partial':'pds_ngs_file_sync_complete',
   ...hosted,scope,written,...(completedFolders===undefined?{}:{mode:'folders',completedFolders}),...(failed?{failed}:{})})),
  onError:(scope,error,folder)=>console.error(JSON.stringify({event:'pds_ngs_file_sync_failed',...hosted,scope,...(folder===undefined?{}:{folder}),error:publicError(error)})),
  onFileError:(scope,row,error,attempts)=>console.error(JSON.stringify({event:'pds_ngs_file_item_failed',...hosted,scope,
   fileKey:createHash('sha256').update(row.path).digest('hex'),attempts,error:publicError(error)})),
 };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3||process.argv[2]!=='--watch')throw Error('Usage: pds-mcp-file-sync.mjs --watch');
 const {PDS_MCP_URL,NGS_FILE_SYNC_MCP_URL,NGS_FILE_SYNC_PROJECTS}=process.env;
 const controller=new AbortController(),health=startOpsHealthReport({serverName:'pds-mcp'});
 const signal=controller.signal;
 const fileSlot=shareFileTransferSlot(maxActiveFiles);
 const pds=sharePdsCompareSlot(senderPds(PDS_MCP_URL??DEFAULT_PROJECT_FOLDER_MCP_URL,signal),3);
 for(const action of ['SIGTERM','SIGINT'])process.once(action,()=>controller.abort());
 let space;
 if(process.env.NGS_SPACE_FILE_SYNC_ENABLED==='1'){
  try{
   const config={...spaceMachineConfiguration(),signal};
   const ngs=createSpaceFileSyncDestination(config),upload=createSpaceFileSyncUpload(config);
   space=watchPdsMcpFileSync({pdsUrl:PDS_MCP_URL,projects:['binari'],pds,ngs,upload,signal,fileSlot,parallelism:maxActiveFiles,push:withStoryFolderSync(pushSpaceProjectFiles,{legacyStoryComplement:false}),
    folderMode:true,backgroundLayerScopes:true,pinBackgroundCatalog:true,propAssemblyScopes:true,mapStartScopes:true,indexedAssetMode:true,parallelFolders:true,coordinator:createFolderRefreshCoordinator(),...reportFileLoop('space')}).catch(()=>reportFileLoop('space').onError(null));
  }catch{reportFileLoop('space').onError(null,Error('NGS_SPACE_MACHINE_CONFIGURATION_REQUIRED'));}
 }
 try{
  await watchPdsMcpFileSync({pdsUrl:PDS_MCP_URL,ngsUrl:NGS_FILE_SYNC_MCP_URL,projects:NGS_FILE_SYNC_PROJECTS?.split(','),
   pds,signal,fileSlot,parallelism:maxActiveFiles,push:withStoryFolderSync(pushProjectFiles,{allowLegacy:true,legacyStoryComplement:false}),folderMode:process.env.NGS_FILE_SYNC_FOLDER_MODE==='1',backgroundLayerScopes:true,propAssemblyScopes:true,mapStartScopes:true,indexedAssetMode:true,parallelFolders:true,coordinator:createFolderRefreshCoordinator(),...reportFileLoop('local')});
 }finally{controller.abort();await space;health.stop();}
}
