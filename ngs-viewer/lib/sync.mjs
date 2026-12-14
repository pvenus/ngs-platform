import {categorySyncPolicy,documentSyncCategories,indexedAssetCategories,documentSyncCategoryFor,conceptSyncFolder,conceptFolderFor} from '../../ngs-local/sites/npcgen/build/story-sync-index.mjs';
import {refreshStoryFolders,expectedStoryRows} from './story-sync.mjs';
/** Reverse the existing NGS MCP transfer roles: Space reads; P2 receives. */
import {randomUUID} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {setTimeout as pause} from 'node:timers/promises';
import {createFolderMcpClient,nestedCatalogScope,scopeContains as inFolder,orderSyncScopes,catalogSyncScopes,directCatalogRoot} from '../../ngs-local/sites/npcgen/build/folder-mcp-client.mjs';
import {pushProjectFiles,shareFileTransferSlot} from '../../ngs-local/sites/npcgen/build/mcp-file-sync-engine.mjs';
import {replicaPathResource,validateMirrorManifest,mirrorChunkBytes} from './mirror.mjs';

export const viewerFolderPaused=Symbol('viewerFolderPaused');
const scope='binari', oneMiB=mirrorChunkBytes;
const backgroundCatalog='background-layers';
const backgroundFolder=folder=>folder.startsWith(backgroundCatalog+'/');
const folderName=value=>typeof value==='string'&&(value==='projectMeta'||/^[a-z][a-z0-9-]{0,63}$/u.test(value)||nestedCatalogScope(value));
const knownResources=new Set(['project','concept','npcs','motion-presets','props','cinematics','assembly','audio','ui']);
const productionGrants=Object.freeze({titles:'ui','ui-assets':'ui',scenes:'cinematics','background-layers':'cinematics',assemblies:'assembly',maps:'cinematics',actors:'cinematics',bgm:'audio',effect:'audio',tts:'audio'});
const readable=(resources,folder)=>(Object.hasOwn(productionGrants,folder.split('/')[0])?resources.includes(productionGrants[folder.split('/')[0]]):ordinaryReadable(resources,folder));
const ordinaryReadable=(resources,folder)=>['character-plans','stories','prop-documents'].includes(folder)&&resources.includes('cinematics')||['projectMeta','info'].includes(folder)&&resources.includes('project')||(folder==='cinematics'||folder==='cinematics/assemblies'||folder.startsWith('cinematics/assemblies/'))&&resources.includes('assembly')||
 resources.includes(folder.split('/')[0])&&!['project','assembly','cinematics/assemblies'].includes(folder)&&!folder.startsWith('cinematics/assemblies/');
const manifestPath=(folder,canonical)=>folder===undefined?'/api/viewer/manifest':'/api/viewer/manifest?'+new URLSearchParams({layout:'folder',folder,...(canonical?{projectMeta:'1'}:{})});
const decode=r=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(r.bytes));
export const viewerDownloadFileLimit=10;
export const viewerFolderLimit=3;
export const viewerDocumentFolders=Object.freeze(['stories','character-plans','prop-documents']);
const discoveryTransient=status=>status===408||status===429||status>=500&&status<=599;
// Keep broad scopes, catalog indexes, and cleanup scopes as ordered barriers.
function* folderBatches(folders){
 let batch=[];
 for(const folder of folders){
  const barrier=!folder||folder==='info'||folder==='projectMeta'||/(?:^|\/)(?:meta|@root)$/u.test(folder);
  if(batch.length&&(barrier||batch.some(f=>f.startsWith(folder+'/')||folder.startsWith(f+'/')))){
   yield batch;batch=[];
  }
  if(barrier)yield [folder];else batch.push(folder);
 }
 if(batch.length)yield batch;
}
const ownsScope=(folder,path,expected,category,indexedAssets=false)=>{
 if(expected!==undefined)return categorySyncPolicy(category).folderFor(path)===folder;
 const owner=documentSyncCategoryFor(path);
 return !owner||!indexedAssets&&(indexedAssetCategories.includes(owner)||
  owner==='stories'&&/(?:^|\/)directions\//u.test(path));
};
const documentTaskRoot=folder=>folder.endsWith('/@indexed')?folder.slice(0,-9):null;
const categoryFor=folder=>['','info','projectMeta'].includes(folder)?'projectMeta':folder.startsWith('scenes/')?'cinematics':folder.split('/')[0];
const publicSyncError=error=>/^(?:VIEWER_SPACE_(?:HTTP_[45][0-9]{2}|READ_TIMEOUT|LINK_REQUIRED)|VIEWER_MCP_SYNC_(?:INVALID|FOLDER_PARTIAL)|NGS_FILE_SYNC_FILE_ACK_UNRESOLVED|PDS_NGS_FILE_SYNC_TOMBSTONE_CHANGED)$/u.test(error?.message??'')?error.message:'VIEWER_SPACE_SYNC_FAILED';
const checkResponse=r=>{if(!r)return require(false);if(r.status!==200){if(Number.isInteger(r.status)&&r.status>=400&&r.status<=599)throw Error('VIEWER_SPACE_HTTP_'+r.status);require(false);}};
const retryableCategoryIndex=error=>/^(?:VIEWER_SPACE_HTTP_5[0-9]{2}|VIEWER_SPACE_READ_TIMEOUT|VIEWER_STORY_INDEX_REQUIRED)$/u.test(error?.message??'');
const invalid=()=>Error('VIEWER_MCP_SYNC_INVALID');
const require=value=>{if(!value)throw invalid();};
const match=(item,meta)=>item.path===meta.path&&item.sha256===meta.sha256&&item.size===meta.size;

function viewerPullSource(remote,sourceParallelism,{folder,resources,canonicalHeaders,onManifest,canonical,indexedAssets,expectedStory,syncCategory='stories',chunkSlot=shareFileTransferSlot(sourceParallelism)}={}){
 const rows=new Map();
 let manifest,comparisonCount=0;
 const pds=createFolderMcpClient({call:async(name,args)=>{
  if(name==='npc_project_folders_list')return {projects:[scope]};
  require(args.scope===scope);
  if(name==='npc_folders_compare'){
   require(args.folder===folder);
   const path=expectedStory===undefined?manifestPath(folder,canonical):
    '/api/viewer/'+categorySyncPolicy(syncCategory).route+'/v1/files?'+new URLSearchParams({folder,storyDigest:expectedStory??'-'});
   const r=await remote(path);checkResponse(r);
   const source=validateMirrorManifest(decode(r));
   if(expectedStory===undefined)source.files=source.files.filter(row=>ownsScope(folder,row.path,expectedStory,syncCategory,indexedAssets));
   if(expectedStory!==undefined)expectedStoryRows(folder,source.files,expectedStory,syncCategory);
   require(Array.isArray(source.resources)&&source.resources.includes('project'));
   if(folder!==undefined){
    if(source.resources.length!==resources.length||!resources.every(r=>source.resources.includes(r))){
     onManifest({resources:source.resources});
     throw Error('VIEWER_FOLDER_GRANTS_CHANGED');
    }
    require(source.files.every(row=>inFolder(row.path,folder)));
    if(folder==='')source.files=source.files.filter(row=>canonicalHeaders?.get(row.path)!==row.sha256);
   }
   const allowed=new Set(source.resources), inventory=new Map(source.files.map(item=>[item.path,item]));
   if(comparisonCount++===0){
    manifest=source;
    for(const item of source.files)rows.set(item.path,item);
   }
   const supplied=new Map(args.files.map(row=>[row.path,row.sha256]));
   const groups=new Map();
   for(const item of source.files){
    if(supplied.get(item.path)===item.sha256)continue;
    const dir=folder??(item.path.includes('/')?item.path.split('/')[0]:'');
    if(!groups.has(dir))groups.set(dir,[]);
    groups.get(dir).push(item);
   }
   const deleted=args.includeDeleted===true?args.files.filter(row=>
    !inventory.has(row.path)&&ownsScope(folder,row.path,expectedStory,syncCategory,indexedAssets)&&allowed.has(replicaPathResource(row.path))):[];
   return {scope,groups:[...groups].map(([folder,files])=>({folder,files})),deleted};
  }
  require(name==='npc_folder_file_chunk');
  const row=rows.get(args.path),offset=args.offset;
  require(row?.sha256===args.sha256&&Number.isSafeInteger(offset)&&offset>=0&&offset<=row.size);
  return chunkSlot(async()=>{
   const r=await remote('/api/viewer/file?'+new URLSearchParams({path:row.path,sha256:row.sha256,offset,...(canonical?{projectMeta:'1'}:{})}));
   const len=Math.min(oneMiB,row.size-offset);
   checkResponse(r);
   require(r.fileSize===String(row.size)&&r.fileSha256===row.sha256&&r.fileOffset===String(offset)&&r.bytes.length===len);
   return {scope,path:row.path,sha256:row.sha256,offset,size:row.size,base64:Buffer.from(r.bytes).toString('base64'),
    nextOffset:offset+len===row.size?null:offset+len};
  });
 }});
 return {pds,rows,get manifest(){return manifest;}};
}

/** Cheap story-only pass; caller serializes it against regular synchronization. */
export async function pullStoriesOnly({replica,remote,signal,getSnapshot,onStoryFolder,category='stories'}){
 const policy=categorySyncPolicy(category);
 const baseline=getSnapshot?.();
 if(!baseline?.resources.includes(policy.resource)||!baseline[policy.stateKey]?.token)return null;
 const result=await refreshStoryFolders({baseline,remote,signal,category,checkpoint:()=>replica.checkpoint(),
  pull:(folder,{expected,signal})=>pullObjectSlice({replica,remote,signal,folder,resources:baseline.resources,canonical:true,expectedStory:expected,syncCategory:category}),
  onFolder:onStoryFolder});
 if(result&&(result[policy.stateKey].token?.cursor!==baseline[policy.stateKey].token.cursor||result.written||result.removed||result.failed))await onStoryFolder?.(result,signal);
 return result;
}

export async function pullSpaceToObject(options){
 if(!options.folderMode)return pullObjectSlice(options);
 const {replica,remote,signal,onManifest=()=>{},onAuthorizedIndex=()=>{},onBackgroundLayers=()=>{},onDocuments=()=>{},onProgress=()=>{},sleep=pause,shouldPause=()=>false,betweenCategories=async()=>{}}=options;
 const boundary=()=>{signal?.throwIfAborted();if(shouldPause())throw viewerFolderPaused;};
 boundary();
 const endpoint='/api/viewer/manifest?layout=folder-list';
 let response,catalogScopes=false,canonical=false,actorScopes=false;
 for(const candidate of ['projectMeta=1&catalogScopes=3&actorScopes=1','projectMeta=1&catalogScopes=3','projectMeta=1&catalogScopes=2','projectMeta=1&catalogScopes=1','projectMeta=1&motionPresetScopes=1','projectMeta=1','catalogScopes=3','catalogScopes=2','catalogScopes=1','motionPresetScopes=1','']){
  let retries=0;
  for(;;){
   boundary();
   let failure;
   try{
    response=await remote(endpoint+(candidate?'&'+candidate:''),{signal});
    if(discoveryTransient(response?.status))failure=Error('VIEWER_SPACE_HTTP_'+response.status);
   }catch(error){
    signal?.throwIfAborted();
    if(error?.message==='VIEWER_SPACE_READ_TIMEOUT')failure=error;
    else{
     if(!candidate||error?.message!=='VIEWER_CODEX_CONNECTION_REQUIRED')throw error;
     response=undefined;
    }
   }
   if(!failure)break;
   boundary();
   onProgress({phase:'discovering',retries:++retries,error:publicSyncError(failure)});
   await sleep(5000,undefined,{signal,unref:true});
  }
  // Only the read-only discovery probe may fall back for an old transport.
  if(candidate&&(!response||[400,404].includes(response.status)))continue;
  if(candidate.includes('actorScopes=1')&&response.status===403){
   try{if(decode(response).error==='VIEWER_RELAY_ROUTE_DENIED')continue;}catch{}
  }
  actorScopes=candidate.includes('actorScopes=1');
  canonical=candidate.includes('projectMeta=1');
  catalogScopes=candidate.includes('catalogScopes=3')?3:candidate.includes('catalogScopes=2')?2:candidate.includes('catalogScopes=1');
  break;
 }
 boundary();
 const old=()=>{if(options.requireFolderMode)throw Error('VIEWER_SPACE_FOLDER_SYNC_REQUIRED');return pullObjectSlice(options);};
 if(!response||[400,404].includes(response.status))return old();
 checkResponse(response);
 const index=decode(response);
 if(Array.isArray(index.files)&&!Object.hasOwn(index,'folders'))return old();
 require(index&&Object.keys(index).sort().join(',')==='folders,projectId,resources'&&index.projectId===scope&&
  Array.isArray(index.resources)&&index.resources.includes('project')&&index.resources.length<=knownResources.size&&
  new Set(index.resources).size===index.resources.length&&index.resources.every(r=>knownResources.has(r))&&
  Array.isArray(index.folders)&&index.folders.length<=32768&&new Set(index.folders).size===index.folders.length&&
  index.folders.every(folder=>folderName(folder)&&readable(index.resources,folder)));
 const {resources}=index;
 onManifest({resources});
 await onAuthorizedIndex({projectId:index.projectId,resources},signal);
 boundary();
 const motion=index.folders.includes('motion-presets/meta');
 const owned=await replica.call('ngs_file_sync_folders',{scope,catalogScopes:catalogScopes===3?3:2,...(actorScopes?{actorScopes:true}:{})});
 require(owned?.scope===scope&&(!motion||owned.catalogScopes>=2)&&Array.isArray(owned.folders)&&owned.folders.every(folderName));
 let ordered=orderSyncScopes(catalogSyncScopes(index.folders,owned.folders.filter(folder=>readable(resources,folder)),
  {motionPresetScopes:motion,catalogScopes}));
 const saved=options.getSnapshot?.();
 let conceptProbe,conceptProbePath,conceptIndexed=false;
 if(resources.includes('concept')&&options.getSnapshot&&(saved?.conceptSync||ordered.some(f=>categoryFor(f)==='concept'))){
  const q=new URLSearchParams(),token=saved?.conceptSync?.token;
  if(token){q.set('since',token.cursor);q.set('digest',token.sha256);}
  conceptProbePath='/api/viewer/concept-sync/v1/index'+(q.size?'?'+q:'');
  try{conceptProbe=await remote(conceptProbePath,{signal});}
  catch(error){
   signal?.throwIfAborted();
   if(error?.message==='VIEWER_SPACE_READ_TIMEOUT')conceptProbe={status:503};
   else if(error?.message!=='VIEWER_RELAY_ROUTE_DENIED')throw error;
  }
  if([401,403].includes(conceptProbe?.status))checkResponse(conceptProbe);
  conceptIndexed=Boolean(saved?.conceptSync)||Boolean(conceptProbe&&![400,404].includes(conceptProbe.status));
  if(conceptIndexed){
   const first=ordered.findIndex(f=>categoryFor(f)==='concept');
   ordered=ordered.filter(f=>!conceptSyncFolder(f));
   ordered.splice(first<0?ordered.length:first,0,'concept/@indexed');
  }
 }
 if(!conceptIndexed)ordered=ordered.filter(folder=>!conceptSyncFolder(folder));
 for(const root of ['stories','character-plans','prop-documents']){
  if(!resources.includes('cinematics')||(!ordered.includes(root)&&!saved?.[categorySyncPolicy(root).stateKey]))continue;
  if(root==='stories')ordered.push('stories/@indexed'); // directions are still an ordinary pass
  else ordered=ordered.filter(folder=>folder!==root).concat(root+'/@indexed');
 }
 const indexedCandidates=options.getSnapshot?indexedAssetCategories.filter(root=>
  resources.includes(categorySyncPolicy(root).resource)&&
  (index.folders.includes(root)||saved?.[categorySyncPolicy(root).stateKey])):[];
 const assetProbeCategory=indexedCandidates[0];
 let assetProbePath,assetProbe;
 if(assetProbeCategory){
  const policy=categorySyncPolicy(assetProbeCategory),token=saved?.[policy.stateKey]?.token;
  const q=token?'?'+new URLSearchParams({since:token.cursor,digest:token.sha256}):'';
  assetProbePath='/api/viewer/'+policy.route+'/v1/index'+q;
  try{assetProbe=await remote(assetProbePath,{signal});}
  catch(error){
   signal?.throwIfAborted();
   if(error?.message==='VIEWER_SPACE_READ_TIMEOUT')assetProbe={status:503};
   else if(error?.message!=='VIEWER_RELAY_ROUTE_DENIED')throw error;
  }
  if([401,403].includes(assetProbe?.status))checkResponse(assetProbe);
 }
 const indexedAssets=Boolean(assetProbe&&![400,404].includes(assetProbe.status))||
  indexedCandidates.some(root=>saved?.[categorySyncPolicy(root).stateKey]);
 if(indexedAssets){
  const picked=new Set(indexedCandidates);
  ordered=ordered.filter(f=>(f==='cinematics/@root'||!picked.has(f.split('/')[0]))&&f!=='stories');
  ordered.push(...indexedCandidates.map(root=>root+'/@indexed'));
 }
 const categoryRemote=(path,options)=>path===conceptProbePath?(conceptProbe??{status:404}):
  path===assetProbePath?(assetProbe??{status:404}):remote(path,options);

 // Keep each root contiguous while preserving the scoped items-before-index
 // order. Project header aliases remain last; canonical headers precede them.
 const categories=new Map();
 for(const folder of ordered){
  const category=categoryFor(folder);
  if(!categories.has(category))categories.set(category,[]);
  categories.get(category).push(folder);
 }
 const headers=categories.get('projectMeta')??[];
 categories.delete('projectMeta');
 const ordinary=[...[...categories.values()].flat(),...headers,''];
 // A verified canonical background catalog is independent of the other
 // cinematics and should not wait behind a project-wide mirror scan.
 const priority=catalogScopes===3&&index.folders.includes(backgroundCatalog+'/meta')?ordinary.filter(f=>backgroundFolder(f)||f===backgroundCatalog+'/@indexed'):[];
 const documents=ordinary.filter(f=>viewerDocumentFolders.includes(documentTaskRoot(f)??f));
 const rest=ordinary.filter(f=>!documents.includes(f)&&!(priority.length&&backgroundFolder(f)));
 const folders=[...documents,...priority,...rest];
 const files=[],canonicalHeaders=new Map();
 const documentStates={};let storyFailures=0;
 const folderSlot=shareFileTransferSlot(viewerFolderLimit);
 const fileSlot=shareFileTransferSlot(options.parallelism??viewerDownloadFileLimit);
 const chunkSlot=shareFileTransferSlot(options.sourceParallelism??options.parallelism??viewerDownloadFileLimit);
 let changed=0,removed=0,previousCategory,completedFolders=0;
 const pullFolder=async(folder,groupSignal)=>{
  const category=categoryFor(folder);
  const report=(phase,detail={})=>onProgress({folder,category,completedFolders,totalFolders:folders.length,phase,...detail});
  if(documentTaskRoot(folder)){
   const syncRoot=documentTaskRoot(folder),policy=categorySyncPolicy(syncRoot);
   const baseline=options.getSnapshot?.();
   const storyResult=await refreshStoryFolders({
    baseline,remote:categoryRemote,category:syncRoot,signal:groupSignal,checkpoint:()=>replica.checkpoint(),
    pull:(child,{expected,signal})=>folderSlot(()=>pullObjectSlice({...options,signal,folder:child,resources,canonicalHeaders,canonical,fileSlot,chunkSlot,expectedStory:expected,syncCategory:syncRoot,
     onTransferProgress:detail=>onProgress({folder:child,category,completedFolders,totalFolders:folders.length,phase:'transferring',...detail})})),
    onFolder:indexedAssetCategories.includes(syncRoot)?undefined:options.onStoryFolder,
   }).catch(error=>{
    signal?.throwIfAborted();
    if(!retryableCategoryIndex(error))throw error;
    report('retrying',{error:error.message});
    return {files:(baseline?.files??[]).filter(row=>Boolean(policy.folderFor(row.path))),
     [policy.stateKey]:baseline?.[policy.stateKey],failed:1,written:0,removed:0};
   });
   if(indexedAssetCategories.includes(syncRoot)&&storyResult[policy.stateKey])await options.onStoryFolder?.(storyResult,groupSignal);
   files.push(...storyResult.files);if(storyResult[policy.stateKey])documentStates[policy.stateKey]=storyResult[policy.stateKey];storyFailures+=storyResult.failed;
   changed+=storyResult.written;removed+=storyResult.removed;completedFolders++;
   return;
  }
  let retries=0,retryError;
  for(;;){
   boundary();groupSignal.throwIfAborted();
   try{
    await folderSlot(async()=>{
     groupSignal.throwIfAborted();
     boundary();
     report('comparing',{retries,error:retryError});
     const result=await pullObjectSlice({...options,folder,resources,canonicalHeaders,canonical,indexedAssets,signal:groupSignal,fileSlot,chunkSlot,
      onTransferProgress:detail=>report('transferring',{retries,error:retryError,...detail})});
     if(result.failed)throw Error(result.lastFileError??'VIEWER_MCP_SYNC_FOLDER_PARTIAL');
     changed+=result.changed;removed+=result.removed;
     if(folder==='projectMeta'||folder==='info')for(const row of result.snapshot.files){
      const name=row.path.slice(folder.length+1);
      if(!canonicalHeaders.has(name))canonicalHeaders.set(name,row.sha256);
     }
     files.push(...result.snapshot.files);
     completedFolders++;
    });
    return;
   }catch(error){
    groupSignal.throwIfAborted();
    if(error?.message==='VIEWER_FOLDER_GRANTS_CHANGED')throw error;
    boundary();
    retryError=publicSyncError(error);
    report('retrying',{retries:++retries,error:retryError});
    // Backoff is outside the slot, so a slow folder cannot block unrelated work.
    await sleep(5000,undefined,{signal:groupSignal,unref:true});
   }
  }
 };
 const pullGroup=async group=>{
  for(const batch of folderBatches(group)){
   boundary();
   const control=new AbortController(),groupSignal=signal?AbortSignal.any([signal,control.signal]):control.signal;
   const results=await Promise.allSettled(batch.map(folder=>pullFolder(folder,groupSignal).catch(error=>{
    if(error!==viewerFolderPaused&&!control.signal.aborted)control.abort(error);
    throw error;
   })));
   if(results.some(result=>result.status==='rejected'))throw control.signal.aborted?control.signal.reason:viewerFolderPaused;
  }
 };
 const checkpoint=async rows=>({projectId:scope,resources,files:rows,version:await replica.checkpoint(),...documentStates});
 if(documents.length){
  await pullGroup(documents);
  boundary();await onDocuments({...await checkpoint([...files]),folders:[...new Set(documents.map(f=>documentTaskRoot(f)??f))]},signal);boundary();
 }
 if(priority.length){
  const start=files.length;
  await pullGroup(priority);
  boundary();await onBackgroundLayers(await checkpoint(files.slice(start)),signal);boundary();
  previousCategory='cinematics';
 }
 for(let i=0;i<rest.length;){
  const folder=rest[i],category=categoryFor(folder);
  let end=i+1;while(end<rest.length&&categoryFor(rest[end])===category)end++;
  boundary();
  if(previousCategory!==undefined&&category!==previousCategory){
   onProgress({folder,category,completedFolders,totalFolders:folders.length,phase:'category-wait'});
   await betweenCategories();
  }
  await pullGroup(rest.slice(i,end));
  previousCategory=category;i=end;
 }
 onProgress({phase:'finalizing',completedFolders,totalFolders:folders.length});
 return {ok:!storyFailures,written:changed,failed:storyFailures,files:files.length,removed,changed,syncMode:'folders',completedFolders:folders.length,
  snapshot:{projectId:scope,resources,files:[...new Map(files.map(row=>[row.path,row])).values()],version:await replica.checkpoint(),...documentStates}};
}
async function pullObjectSlice({replica,remote,signal,parallelism=viewerDownloadFileLimit,sourceParallelism=parallelism,onFileError=()=>{},onManifest=()=>{},folder,resources,canonicalHeaders,canonical,indexedAssets,expectedStory,syncCategory='stories',onTransferProgress=()=>{},fileSlot=shareFileTransferSlot(parallelism),chunkSlot}){
 const source=viewerPullSource(remote,sourceParallelism,{folder,resources,canonicalHeaders,onManifest,canonical,chunkSlot,indexedAssets,expectedStory,syncCategory});
 let failed=0,removed=0,totalFiles=0,completedFiles=0,lastFileError;
 const reportFiles=()=>onTransferProgress({totalFiles,completedFiles,failedFiles:failed});
 const ngs=async(name,args)=>{
  if(name==='ngs_file_sync_plan'){onManifest(source.manifest);totalFiles=args.totalFiles;reportFiles();}
  if(name==='ngs_file_sync_file_failed'){failed++;reportFiles();}
  // Never remove an old path in a pass with an unpublished replacement.
  if(name==='ngs_file_sync_remove'){
   if(failed)return {removed:false};
   require(!source.rows.has(args.path));
  }
  const result=await replica.call(name,args);
  if(name==='ngs_file_sync_begin')return {...result,files:result.files.filter(row=>ownsScope(folder,row.path,expectedStory,syncCategory,indexedAssets))};
  if(name==='ngs_file_sync_remove'&&result.removed)removed++;
  return result;
 };
 const upload=async(args,body)=>{
  const result=await replica.receiveWholeFile(args,body());
  if(result?.ok===true&&Object.keys(result).length===1){completedFiles++;reportFiles();}
  return result;
 };
 const result=await pushProjectFiles({scope,folder,pds:source.pds,ngs,upload,signal,fileSlot,parallelism,onFileError:(scope,row,reason,attempts)=>{lastFileError=publicSyncError(reason);onFileError(scope,row,reason,attempts);}});
 if(result.failed)return {...result,lastFileError,files:source.manifest.files.length,removed:0,changed:result.written,snapshot:null};
 const rows=folder===undefined?await replica.list():await replica.list(folder,{rootOnly:folder===''||directCatalogRoot(folder)});
 const inventory=new Map(rows.map(row=>[row.path,row.sha256]));
 require(source.manifest.files.every(row=>inventory.get(row.path)===row.sha256));
 const allowed=new Set(source.manifest.resources);
 require([...inventory.keys()].every(path=>!ownsScope(folder,path,expectedStory,syncCategory)||!allowed.has(replicaPathResource(path))||source.rows.has(path)));
 return {...result,files:source.manifest.files.length,removed,changed:result.written,
  snapshot:{...source.manifest,version:await replica.checkpoint()}};
}

export async function pullSpaceToP2({mirror,remote,signal,parallelism=viewerDownloadFileLimit,sourceParallelism=parallelism,onFileError=()=>{}}){
 const failed=new Set(),removed=new Set(),plannedFiles=new Map();
 const transferSlot=shareFileTransferSlot(parallelism);
 const syncId='ngs.sync.'+randomUUID();
 const source=viewerPullSource(remote,sourceParallelism);
 const {pds,rows}=source;
 let active,last;
 const ngs=async(name,args)=>{
  if(name==='ngs_file_sync_begin'){
   require(args.scope===scope);
   return {scope,syncId,inventoryAt:Date.now(),files:mirror.inventory()};
  }
  require(args.syncId===syncId);
  if(name==='ngs_file_sync_abort'){
   if(active){mirror.abort(active);active=null;}
   return {ok:true};
  }
  if(name==='ngs_file_sync_plan'){
   require(!active&&source.manifest);
   const minted=mirror.begin(source.manifest);active=minted.syncId;
   require(minted.files.length===args.totalFiles);
   for(const item of minted.files)plannedFiles.set(item.path,item);
   return {ok:true};
  }
  require(active);
  if(name==='ngs_file_sync_file_reset'){
   require(plannedFiles.has(args.path));mirror.reset(active,args.path);return {ok:true};
  }
  if(name==='ngs_file_sync_file_failed'){
   require(plannedFiles.has(args.path));failed.add(args.path);return {ok:true};
  }
  if(name==='ngs_file_sync_remove'){
   require(!rows.has(args.path));removed.add(args.path);return {removed:true};
  }
  if(name==='ngs_file_sync_finish'){
   last=mirror.finish(active,{failed,confirmed:removed});active=null;return {ok:true,written:last.changed};
  }
  throw invalid();
 };
 const upload=async(args,bodyFactory)=>{
  require(active&&args.syncId===syncId&&plannedFiles.has(args.path)&&match(args,plannedFiles.get(args.path)));
  let offset=0;
  const stream=bodyFactory(),reader=stream.getReader();
  try{
   for(;;){
    signal?.throwIfAborted();
    const {value,done}=await reader.read();
    if(done)break;
    for(let i=0;i<value.byteLength;i+=oneMiB){
     const part=value.subarray(i,i+oneMiB), reply=mirror.append(active,args.path,offset,part);
     require(reply.offset===offset+part.byteLength);
     offset=reply.offset;
    }
   }
   require(offset===args.size);
   return {ok:true};
  }catch(error){
   // This local call has no reply-lost boundary. No P2 file publishes until
   // finish; file_reset can always discard exact uncommitted scratch.
   throw Object.assign(error,{definite:true});
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 };
 const result=await pushProjectFiles({scope,pds,ngs,upload,signal,fileSlot:transferSlot,parallelism,onFileError,spoolRoot:mirror.privateSpoolRoot?.()});
 return {...last,failed:result.failed};
}

const queueError=()=>Object.assign(Error('VIEWER_SYNC_SESSION_INVALID'),{status:409});
export function createViewerSyncQueue(mirror,{replica,getSnapshot,onStoryFolder,onFinish=()=>{},onAccessLost=()=>{},onManifest=()=>{},onAuthorizedIndex=()=>{},onBackgroundLayers=()=>{},onDocuments=()=>{},categoryGapMs=30_000}={}){
 let pass,paused=false,gap;
 const isRunning=()=>pass?.state==='running';
 const pauseQueue=({atFolderBoundary=false}={})=>{
  if(isRunning()&&(!atFolderBoundary||!replica))return false;
  paused=true;gap?.abort();return true;
 };
 const resume=()=>{paused=false;};
 const status=()=>({state:pass?.state??'waiting',...(pass?.error?{error:pass.error}:{}),...(isRunning()&&pass.progress?{progress:pass.progress}:{})});
 function lookup(id){
  if(!pass||pass.id!==id)throw queueError();
  return pass;
 }
 function start(){
  if(paused||isRunning()&&!replica)throw Object.assign(Error('VIEWER_SYNC_BUSY'),{status:409});
  if(isRunning())return {id:pass.id}; // same loopback viewer tab can reload and resume polling
  const run={id:randomUUID(),state:'running',progress:{phase:'discovering'},jobs:new Map(),control:new AbortController(),lastPoll:Date.now()};
  pass=run;
  const stop=()=>run.control.abort(Error('VIEWER_SYNC_TIMED_OUT'));
  const cap=replica?null:setTimeout(stop,60*60_000);cap?.unref();
  const linkWatch=replica?setInterval(()=>{
   if(Date.now()-run.lastPoll>60_000)run.control.abort(Error('VIEWER_SPACE_LINK_REQUIRED'));
  },5000):null;
  linkWatch?.unref();
  const remote=path=>new Promise((resolve,reject)=>{
   if(run.control.signal.aborted){reject(run.control.signal.reason);return;}
   const id=randomUUID();
   const drop=error=>{
    run.jobs.delete(id);clearTimeout(deadline);run.control.signal.removeEventListener('abort',aborted);
    if(error)reject(error);
   };
   const aborted=()=>drop(run.control.signal.reason);
   let deadline;
   run.control.signal.addEventListener('abort',aborted,{once:true});
   run.jobs.set(id,{id,path,taken:false,dispatch(){
    // Browser may be between polls. Only a dispatched read has a reply deadline.
    deadline=setTimeout(()=>drop(Error('VIEWER_SPACE_READ_TIMEOUT')),32_000);deadline.unref();
   },reply(dto){
    drop();
    if(dto.status===401||dto.status===403){
     onAccessLost();run.control.abort(Error('VIEWER_SPACE_ACCESS_LOST'));reject(run.control.signal.reason);return;
    }
    resolve(dto);
   }});
  });
  const signal=run.control.signal;
  const betweenCategories=async()=>{
   if(paused||!categoryGapMs)return;
   const idle=new AbortController();gap=idle;
   try{await pause(categoryGapMs,undefined,{signal:AbortSignal.any([idle.signal,signal])});}
   catch(error){if(!idle.signal.aborted||signal.aborted)throw error;}
   finally{gap=null;}
  };
  const job=replica?pullSpaceToObject({replica,remote,signal,folderMode:true,requireFolderMode:true,
   getSnapshot,onStoryFolder,parallelism:8,sourceParallelism:2,shouldPause:()=>paused,betweenCategories,onManifest,onAuthorizedIndex,onBackgroundLayers,onDocuments,onProgress:progress=>{run.progress=progress;}}):
   pullSpaceToP2({mirror,remote,signal,parallelism:20,sourceParallelism:2});
  run.settled=job.then(value=>{
   onFinish(value);const {snapshot,...result}=value;
   run.result=result;run.state='completed';
  },e=>{
   if(e===viewerFolderPaused){run.state='paused';return;}
   run.error=/^[A-Z0-9_]+$/u.test(e?.message??'')?e.message:'VIEWER_SPACE_SYNC_FAILED';run.state='failed';
  }).finally(()=>{clearTimeout(cap);clearInterval(linkWatch);});
  return {id:run.id};
 }
 function poll(id){
  const run=lookup(id),jobs=[];run.lastPoll=Date.now();
  for(const item of run.jobs.values())if(!item.taken){
   item.taken=true;item.dispatch();jobs.push({id:item.id,path:item.path});
  }
  return {state:run.state,jobs,...(run.state==='running'?{progress:run.progress}:{}),...(run.result?{result:run.result}:{}),...(run.error?{error:run.error}:{})};
 }
 function respond(id,job,dto){
  const run=lookup(id),current=run.jobs.get(job);
  if(!current?.taken)throw queueError();
  current.reply(dto);return {ok:true};
 }
 async function close(){
  const run=pass;
  run?.control.abort(Error('VIEWER_SYNC_CLOSED'));
  await run?.settled;
 }
 return {start,poll,respond,close,status,pause:pauseQueue,isPaused:()=>paused&&!isRunning(),resume};
}
