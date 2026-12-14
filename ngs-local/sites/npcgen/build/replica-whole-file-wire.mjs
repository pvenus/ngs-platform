import {storySyncFolder} from './story-sync-index.mjs';
/** Transport-only, single binary write protocol for already-authorized replica callers. */
export const wholeFileSyncPath='/api/ngs-file-sync-file';
// Cloudflare R2's native single PUT maximum. An HTTP gateway can impose a lower
// bound and return 413; this route never silently splits a file.
export const wholeFileObjectMaximum=5*1024**3-5*1024**2;
const fault=(status,code)=>{throw Object.assign(Error(code),{status});};
const invalid=()=>fault(400,'NGS_FILE_SYNC_INVALID');
const toBase64url=value=>btoa(value).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
function decodedPath(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,1366}$/u.test(value))invalid();
 try{
  const binary=atob(value.replace(/-/g,'+').replace(/_/g,'/'));
  if(toBase64url(binary)!==value)invalid();
  return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(binary,ch=>ch.charCodeAt(0)));
 }catch{invalid();}
}
export function parseWholeFileHeaders(header){
 if(header('content-type')!=='application/octet-stream')fault(415,'NGS_FILE_SYNC_BINARY_REQUIRED');
 const len=header('content-length');
 if(typeof len!=='string'||! /^(?:0|[1-9][0-9]{0,15})$/u.test(len))invalid();
 const size=Number(len);
 if(!Number.isSafeInteger(size)||size>wholeFileObjectMaximum)fault(413,'NGS_FILE_SYNC_BODY_TOO_LARGE');
 const syncId=header('x-ngs-sync-id'),sha256=header('x-ngs-file-sha256'),path=decodedPath(header('x-ngs-file-path'));
 if(typeof syncId!=='string'||!/^ngs\.sync\.[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(syncId)||
    typeof sha256!=='string'||! /^[a-f0-9]{64}$/u.test(sha256))invalid();
 return {syncId,path,sha256,size};
}
const publicErrors=Object.freeze({
 NGS_FILE_SYNC_INVALID:400,NGS_FILE_SYNC_INVALID_SESSION:409,NGS_FILE_SYNC_REPLICA_CHANGED:409,
 NGS_FILE_SYNC_CONTENT_MISMATCH:409,NGS_FILE_SYNC_OFFSET_INVALID:409,NGS_FILE_SYNC_INCOMPLETE:409,
 NGS_FILE_SYNC_BODY_TOO_LARGE:413,NGS_FILE_SYNC_BINARY_REQUIRED:415,
});
export function wholeFileError(error){
 const code=error?.message,status=publicErrors[code];
 if(status===error?.status&&Number.isSafeInteger(status))return {status,error:code};
 if(error?.status===413||error?.$metadata?.httpStatusCode===413)return {status:413,error:'NGS_FILE_SYNC_BODY_TOO_LARGE'};
 return {status:503,error:'NGS_FILE_SYNC_UNAVAILABLE'};
}

// Shared scope validation keeps the HTTP transfer and replica ownership paths aligned.
export const cinematicDirectScope='cinematics/@root';
export const backgroundDirectScope='cinematics/background-archive/@root';
const item='[A-Za-z0-9][A-Za-z0-9._-]{0,127}';
const immediate=new RegExp('^(?:concept|npcs|motion-presets|props|ui-assets|titles|actors)/'+item+'$','u');
const scene=new RegExp('^(?:cinematics/scenes/'+item+'|scenes/[a-f0-9]{64})$','u');
const uiItem=new RegExp('^ui/(?:assets|titles)/'+item+'$','u');
const background=/^cinematics\/background-archive\/(?:[a-f0-9]{64}|meta|sequences|@root)$/u;
const versionedCinematic=/^cinematics\/(?:maps|assemblies)\/(?:meta|request\.official\.[a-f0-9]{64})$/u;
export const mapWorkspaceSyncFolder='maps/start-map-workspace';
const productionMapAssembly=/^(?:maps|assemblies)\/(?:meta|request\.official\.[a-f0-9]{64})$/u;
const backgroundLayers=/^background-layers\/(?:meta|background\.layers\.[a-f0-9]{64})$/u;
const propAssembly=/^cinematics\/assembly-props\/(?:meta|prop\.assembly\.[a-f0-9]{64})$/u;
export const mapStartScope='cinematics/map-start';
const cineFolders=['map-start','actors','assemblies','assembly-props','character-designs','background-archive','maps','meta','scene-index','sources','results','sequences','stories'];
export const nestedCatalogScope=v=>typeof v==='string'&&(documentReplicaPolicy.documentSyncCategories.some(category=>documentReplicaPolicy.categorySyncPolicy(category).isFolder(v))||immediate.test(v)||scene.test(v)||uiItem.test(v)||background.test(v)||backgroundLayers.test(v)||propAssembly.test(v)||versionedCinematic.test(v)||productionMapAssembly.test(v)||v===mapWorkspaceSyncFolder||
 /^ui\/(?:assets|titles)$/u.test(v)||v===cinematicDirectScope||cineFolders.some(id=>v==='cinematics/'+id));
export const directCatalogRoot=scope=>['concept','npcs','ui-assets','maps','actors','assemblies','titles',cinematicDirectScope,backgroundDirectScope].includes(scope);
export const scopeStoragePath=scope=>scope===cinematicDirectScope?'cinematics':scope===backgroundDirectScope?'cinematics/background-archive':scope;
export const scopeContains=(path,scope)=>scope===undefined||(scope===''?!path.includes('/'):
 directCatalogRoot(scope)?path.startsWith(scopeStoragePath(scope)+'/')&&!path.slice(scopeStoragePath(scope).length+1).includes('/'):path.startsWith(scope+'/'));

// BEGIN GENERATED DOCUMENT SYNC POLICY
export const documentReplicaPolicy=(()=>{
/** One independently publishable file group per Story ID. No body reads. */
const oid='request\\.official\\.[a-f0-9]{64}';
const hash=/^[a-f0-9]{64}$/u;
const id=new RegExp('^'+oid+'$','u');
const catalogItem=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const catalogRules=Object.freeze({"cinematics": "cinematics","titles": "ui", "assemblies": "assembly", "actors": "cinematics", "maps": "cinematics", "scenes": "cinematics", "background-layers": "cinematics", "ui-assets": "ui", "npcs": "npcs", "props": "props", "motion-presets": "motion-presets", "tts": "audio", "bgm": "audio", "effect": "audio"});
const indexedAssetCategories=Object.freeze(Object.keys(catalogRules));
const cinemaItems=new Set(['map-start','character-designs','assembly-props','background-archive','meta','scene-index','sources','results','sequences','stories']);
const catalogId=(category,item)=>category==='cinematics'?cinemaItems.has(item):category==='scenes'?hash.test(item):category==='maps'?item==='meta'||item==='start-map-workspace'||id.test(item):category==='background-layers'?item==='meta'||/^background[.]layers[.][a-f0-9]{64}$/u.test(item):catalogItem.test(item);
const branches=Object.freeze({
 stories:{overview:'story.md',chapters:'chapter.md',dialogues:'dialogue.md'},
 'character-plans':{overview:'overview.md',plans:'plan.md'},
 'prop-documents':{overview:'overview.md'},
});
const documentSyncCategories=Object.freeze(['stories','concept','character-plans','prop-documents',...indexedAssetCategories]);
const folderForCategory=(category,path)=>{
 if(typeof path!=='string')return null;
 const [root,item,branch,...tail]=path.split('/');
 if(root!==category)return null;
 if(Object.hasOwn(catalogRules,category))return catalogId(category,item)&&branch&&(category!=='background-layers'||!tail.length)&&[branch,...tail].every(v=>v&&!v.startsWith('.')&&!/[\\\u0000-\u001f\u007f]/u.test(v))?root+'/'+item:null;
 if(category==='stories'&&item==='directions')
  return id.test(branch)&&tail.length===1&&['metadata.json','source.png'].includes(tail[0])?root+'/'+item:null;
 if(!id.test(item))return null;
 if(category==='concept')return !tail.length&&['metadata.json','content.md'].includes(branch)?root+'/'+item:null;
 const branchFile=branches[category]?.[branch];
 if(category==='stories'&&branch==='directions')return id.test(tail[0])&&tail.length===2&&['metadata.json','source.png'].includes(tail[1])?root+'/'+item:null;
 if(!branchFile)return null;
 if(branch!=='overview'&&!id.test(tail.shift()))return null;
 return tail.length===1&&[branchFile,'metadata.json'].includes(tail[0])?root+'/'+item:null;
};
const isCategoryFolder=(category,value)=>typeof value==='string'&&
 value.startsWith(category+'/')&&((category==='stories'&&value===category+'/directions')||
  (Object.hasOwn(catalogRules,category)?catalogId(category,value.slice(category.length+1)):id.test(value.slice(category.length+1))));
const storySyncFolder=value=>isCategoryFolder('stories',value);
const storyFolderFor=path=>folderForCategory('stories',path);
function storyManifestDigest(hashString,rows){
 return hashString(JSON.stringify(rows.map(r=>[r.path,r.sha256]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)));
}
const validStoryCursor=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/u.test(x)&&Number.isSafeInteger(Number(x));
const validStoryDigest=x=>typeof x==='string'&&hash.test(x);
const validStorySyncToken=t=>t&&Object.keys(t).sort().join(',')==='cursor,sha256'&&validStoryCursor(t.cursor)&&validStoryDigest(t.sha256);
function storyIndexQuery(q){
 if(q.size===0)return {};
 if(q.size===2&&validStoryCursor(q.get('since'))&&validStoryDigest(q.get('digest')))
  return {cursor:q.get('since'),sha256:q.get('digest')};
 return null;
}
/** A manifest describes individual files, not required content pairs. */
function rowsValid(folder,rows,folderFor){
 if(!Array.isArray(rows))return false;
 const seen=new Set();
 for(const row of rows){
  if(!row||folderFor(row.path)!==folder||!validStoryDigest(row.sha256)||
     !Number.isSafeInteger(row.size)||row.size<0||seen.has(row.path))return false;
  seen.add(row.path);
 }
 return true;
}

const validStoryFilePin=value=>value==='-'||validStoryDigest(value);

const storyManifestRowsValid=(folder,rows)=>rowsValid(folder,rows,storyFolderFor);
const conceptSyncFolder=value=>isCategoryFolder('concept',value);
const conceptFolderFor=path=>folderForCategory('concept',path);
const conceptManifestRowsValid=(folder,rows)=>rowsValid(folder,rows,conceptFolderFor);
const aliases={
 stories:['story','storySync'],
 concept:['concept','conceptSync'],
 'character-plans':['character','characterSync'],
 'prop-documents':['prop-document','propDocumentSync'],
};
const policies=Object.fromEntries(documentSyncCategories.map(category=>{
 const [alias,stateKey]=aliases[category]??[category,'categorySync:'+category],toolAlias=alias.replaceAll('-','_');
 const folderFor=path=>folderForCategory(category,path);
 return [category,Object.freeze({
  root:category,resource:catalogRules[category]??(category==='concept'?'concept':'cinematics'),stateKey,route:alias+'-sync',
  indexTool:'ngs_viewer_'+toolAlias+'_index_v1',filesTool:'ngs_viewer_'+toolAlias+'_files_v1',
  isFolder:value=>isCategoryFolder(category,value),folderFor,validRows:(folder,rows)=>rowsValid(folder,rows,folderFor),
 })];
}));
const categorySyncPolicy=category=>Object.hasOwn(policies,category)?policies[category]:null;
const documentSyncCategoryFor=path=>{
 const category=typeof path==='string'?path.split('/')[0]:null;
 return categorySyncPolicy(category)?.folderFor(path)?category:null;
};
const categoryForViewerRoute=pathname=>documentSyncCategories.find(category=>{
 const prefix='/api/viewer/'+policies[category].route+'/v1/';
 return pathname===prefix+'index'||pathname===prefix+'files';
})??null;
return {documentSyncCategories,categorySyncPolicy,storyManifestDigest,validStoryCursor,validStoryDigest,validStoryFilePin};
})();
// END GENERATED DOCUMENT SYNC POLICY
