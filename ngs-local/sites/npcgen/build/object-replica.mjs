/** Shared object replica: temporary data becomes visible only through the version CAS. */
import {createHash} from 'node:crypto';
import {documentReplicaPolicy} from './replica-whole-file-wire.mjs';
const {documentSyncCategories,categorySyncPolicy,storyManifestDigest,validStoryCursor,validStoryDigest,validStoryFilePin}=documentReplicaPolicy;
import {audioIndexPath,audioSummaryLimit,createAudioResultIndex,readAudioIndexBytes} from './audio-result-index.mjs';
import {wholeFileObjectMaximum,nestedCatalogScope,directCatalogRoot,scopeContains,scopeStoragePath,cinematicDirectScope,backgroundDirectScope} from './replica-whole-file-wire.mjs';
const storyMemoryByDb=new WeakMap();
const project='binari',defaultNamespace='ngs-replica/v1/binari/';
const passes='ngs_replica_pass_v2',receives='ngs_replica_receive_v2',entries='ngs_replica_version_v2',resets='ngs_replica_reset_v2';
const progressRows='ngs_replica_progress_v1',progressResults='ngs_replica_progress_item_v1';
const inactivity=60*60_000,maxPaths=32768,maxInventoryBytes=16*1024*1024;
export const objectReplicaChunkSize=1024*1024;
const chunkSize=objectReplicaChunkSize,minPart=5*chunkSize,maxParts=10000,wholeTransfer='whole';
// Shared wire tolerates the full supported R2 object range, not a product size cap.
const receiverCategoryMemory=new WeakMap();
const conceptCopyPath=/^concept\/request\.official\.[a-f0-9]{64}\/(?:metadata\.json|content\.md)$/u;
const conceptCopyFolder=/^concept\/request\.official\.[a-f0-9]{64}$/u;
const syncOwns=(category,path)=>Boolean(categorySyncPolicy(category)?.folderFor(path));
const receiverCompare=(a,b)=>{
 const x=encoder.encode(a),y=encoder.encode(b);
 for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];
 return x.length-y.length;
};
const nativeObjectMaximum=5*1024**4-5*1024**3;
const npcPngCacheLimit=4*1024*1024,npcPngCacheAge=600;
const pngMagic=[137,80,78,71,13,10,26,10];
const partSize=size=>Math.max(minPart,Math.ceil(size/(maxParts*chunkSize))*chunkSize);
const encoder=new TextEncoder(),hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/u.test(v);
const safeInt=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const uuidOK=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(v);
const syncOK=v=>typeof v==='string'&&v.startsWith('ngs.sync.')&&uuidOK(v.slice(9));
const exact=(v,...keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const need=(value,status=400,code='NGS_FILE_SYNC_INVALID')=>{if(!value)throw Object.assign(Error(code),{status});};
const stale=()=>need(false,409,'NGS_FILE_SYNC_REPLICA_CHANGED');
const content=()=>need(false,409,'NGS_FILE_SYNC_CONTENT_MISMATCH');
const badOffset=()=>need(false,409,'NGS_FILE_SYNC_OFFSET_INVALID');
const unavailable=()=>need(false,503,'NGS_FILE_SYNC_UNAVAILABLE');
const string={type:'string'},integer={type:'integer',minimum:0,maximum:nativeObjectMaximum};
const tool=(name,description,properties)=>({name,description,inputSchema:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}});
const begin='ngs_file_sync_begin',foldersTool='ngs_file_sync_folders',chunk='ngs_file_sync_file_chunk',reset='ngs_file_sync_file_reset',
 remove='ngs_file_sync_remove',finish='ngs_file_sync_finish',abort='ngs_file_sync_abort';
const categoryIndexTool='ngs_category_sync_v1_index',categoryBeginTool='ngs_category_sync_v1_begin',categoryCommitTool='ngs_category_sync_v1_commit';
export const objectReplicaSyncTools=Object.freeze([
 {...tool(begin,'Open a Binari replica sync pass and read its scoped digest inventory.',{scope:{const:project},folder:string}),
  inputSchema:{type:'object',additionalProperties:false,required:['scope'],properties:{scope:{const:project},folder:string}}},
 {...tool(foldersTool,'List top-level Binari replica folders without reading their files.',{scope:{const:project},motionPresetScopes:{const:true},catalogScopes:{oneOf:[{const:true},{const:2},{const:3}]},projectMeta:{const:true},actorScopes:{const:true}}),
  inputSchema:{type:'object',additionalProperties:false,required:['scope'],properties:{scope:{const:project},motionPresetScopes:{const:true},catalogScopes:{oneOf:[{const:true},{const:2},{const:3}]},projectMeta:{const:true},actorScopes:{const:true}}}},
 {...tool(categoryIndexTool,'Read a v1 category digest or its folder digest index.',{scope:{const:project},category:{enum:documentSyncCategories},folders:{const:true}}),
  inputSchema:{type:'object',additionalProperties:false,required:['scope','category'],properties:{scope:{const:project},category:{enum:documentSyncCategories},folders:{const:true}}}},
 tool(categoryBeginTool,'Open a v1 transfer for exactly one indexed folder.',{scope:{const:project},category:{enum:documentSyncCategories},folder:string}),
 tool(categoryCommitTool,'Verify the committed folder inventory, then close this v1 category transfer.',{
  scope:{const:project},category:{enum:documentSyncCategories},folder:string,syncId:string,sha256:{type:['string','null']}}),
 tool(chunk,'Write one bounded piece to a private, per-file replica transfer.',{syncId:string,path:string,sha256:string,size:integer,offset:integer,dataBase64:string}),
 tool('ngs_file_sync_plan','Set the changed-file count once for the active serial pass.',{syncId:string,totalFiles:{type:'integer',minimum:0,maximum:maxPaths}}),
 tool('ngs_file_sync_file_failed','Record one exhausted and unpublished file once.',{syncId:string,path:string}),
 tool(reset,'Discard one incomplete file transfer. Its live replica is not altered.',{syncId:string,path:string}),
 tool(remove,'Hide one digest-matched replica file without deleting its earlier bytes.',{syncId:string,path:string,sha256:string}),
 tool(finish,'Close a replica sync pass; report files committed by it.',{syncId:string}),
 {...tool(abort,'Cancel unfinished replica transfers without altering live files.',{syncId:string}),
  inputSchema:{type:'object',additionalProperties:false,required:['syncId'],properties:{syncId:string,reason:{const:'source-changed'}}}},
]);
const names=new Set(objectReplicaSyncTools.map(t=>t.name));
const decoded=b64=>{
 need(typeof b64==='string'&&b64.length<=4*Math.ceil(chunkSize/3)&&/^[A-Za-z0-9+/]*={0,2}$/u.test(b64));
 let data;try{data=atob(b64);}catch{need(false);}
 need(btoa(data)===b64);
 return Uint8Array.from(data,c=>c.charCodeAt(0));
};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const noOverwrite=()=>new Headers({'If-None-Match':'*'});
function verifiedMeta(o){
 if(o&&!(hash(o.customMetadata?.sha256)&&typeof o.etag==='string'&&safeInt(o.size,0,nativeObjectMaximum)))unavailable();
 return o;
}
const projectInfoName=path=>/^(?:(?:projectMeta|info)\/)?(project\.json|icon\.png)$/u.exec(path)?.[1]??null;
const headerBound=path=>projectInfoName(path)==='project.json'?64*1024:nativeObjectMaximum;
function headerCheck(path,first){
 if(projectInfoName(path)==='icon.png'&&![137,80,78,71,13,10,26,10].every((v,i)=>first[i]===v))content();
 if(projectInfoName(path)==='project.json'){
  let value;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(first));}catch{content();}
  if(!value||typeof value!=='object'||Array.isArray(value))content();
 }
}

/**
 * One private, Binari-scoped replica. db is the D1/SQLite statement port;
 * bucket is the R2/S3 object port. Adapters supply a known-length stream
 * for native multipart, never a whole-file buffering step.
 */
export function createObjectReplica({db,bucket,now=Date.now,uuid=()=>crypto.randomUUID(),
 fixedLengthStream=()=>new TransformStream(),
 writePart=(upload,part,body)=>upload.uploadPart(part,body),
 writeWhole=(bucket,key,body,size,options)=>bucket.put(key,body,options),namespace=defaultNamespace,cacheOrigin,readVersion=null}={}){
 if(typeof namespace!=='string'||!/^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/){1,8}$/u.test(namespace))unavailable();
 if(readVersion!==null&&!safeInt(readVersion,0,Number.MAX_SAFE_INTEGER))unavailable();
 const audioIndex=createAudioResultIndex(db);
 const legacy=namespace+'files/',stage=namespace+'v2/stage/',versions=namespace+'v2/objects/';
 const pathOK=p=>typeof p==='string'&&p.isWellFormed()&&encoder.encode(legacy+p).length<=1024&&p.split('/').length<=64&&
  p.split('/').every(c=>c.length&&encoder.encode(c).length<=255&&!c.startsWith('.')&&!/[\\\x00-\x1f\x7f]/u.test(c));
 const stageKey=(attempt,offset)=>stage+attempt+'/'+offset;
 const objectKey=attempt=>versions+attempt;
 const validObjectKey=key=>typeof key==='string'&&key.startsWith(versions)&&uuidOK(key.slice(versions.length));
 const ready=()=>need(db&&bucket,503,'NGS_FILE_SYNC_UNAVAILABLE');
 const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
 const first=(sql,...args)=>stmt(sql,...args).first();
 const all=async(sql,...args)=>(await stmt(sql,...args).all()).results;
 const run=async(sql,...args)=>(await stmt(sql,...args).run()).meta.changes;
 const current=async path=>{
  const row=await first(`SELECT * FROM ${entries} WHERE path=? AND version<=? ORDER BY version DESC LIMIT 1`,path,readVersion??Number.MAX_SAFE_INTEGER);
  if(row?.object_key&&!validObjectKey(row.object_key))unavailable();
  return row;
 };
 const generation=(id,path)=>first(`SELECT generation FROM ${resets} WHERE sync_id=? AND path=?`,id,path);
 const transfer=(id,path)=>first(`SELECT * FROM ${receives} WHERE sync_id=? AND path=?`,id,path);
 const makeId=()=>{const id=uuid();if(!uuidOK(id))unavailable();return id;};
 const loadSession=async id=>{
  const row=await first(`SELECT * FROM ${passes} WHERE sync_id=? AND expiry>?`,id,now());
  need(row,409,'NGS_FILE_SYNC_INVALID_SESSION');return row;
 };
 function expectedObject(o,v){
  if(!o||v&&(o.customMetadata?.sha256!==v.sha256||o.size!==v.size)){
   if(v)unavailable();
   return null;
  }
  return verifiedMeta(o);
 }
 async function resolve(path){
  ready();need(pathOK(path));
  const version=await current(path);
  if(version)return {version,ref:version.object_key};
  return {version:null,ref:legacy+path};
 }
 async function head(path){
  const {version,ref}=await resolve(path);if(!ref)return null;
  const item=expectedObject(await bucket.head(ref),version);
  return item?.customMetadata?.removed==='1'?null:item;
 }
 async function get(path,options){
  const {version,ref}=await resolve(path);if(!ref)return null;
  const item=expectedObject(await bucket.get(ref,options),version);
  if(item?.customMetadata?.removed==='1'){void item.body?.cancel().catch(()=>{});return null;}
  if(item&&!item.body)stale();
  return item;
 }

 // Private cache: only a route-authorized, published and hash-pinned PNG.
 // Cache API eviction or failure is a miss; it never replaces origin proof.
 async function readVerifiedPng(path,sha256,max){
  if(typeof cacheOrigin!=='string'||!globalThis.caches?.open)return undefined;
  ready();need(pathOK(path)&&/^npcs\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}\/(?:assets\/.+\.png|animation-items\/animation\.[a-f0-9]{64}\/assets\/raw\/(?:n|ne|e|se|s|sw|w|nw)\/raw-(?:0|[1-9][0-9]{0,2})\.png)$/u.test(path)&&
   hash(sha256)&&safeInt(max,1,8*1024*1024));
  const committed=await current(path);
  if(!committed)return undefined; // Unversioned legacy files follow the usual read.
  if(!committed.object_key)return null;
  if(committed.sha256!==sha256)throw Object.assign(Error('NPC_WORKSPACE_MEDIA_CHANGED'),{status:409});
  const pinned=expectedObject(await bucket.head(committed.object_key),committed);
  const valid=body=>body.byteLength===pinned.size&&pngMagic.every((v,i)=>body[i]===v)&&digest(body)===sha256;
  const unchanged=async()=>{
   const latest=await current(path);
   if(latest?.version!==committed.version||latest?.object_key!==committed.object_key||latest?.sha256!==sha256)
    throw Object.assign(Error('NPC_WORKSPACE_MEDIA_CHANGED'),{status:409});
  };
  if(!pinned||pinned.size>max)unavailable();
  let cache,key,bytes;
  if(pinned.size<=npcPngCacheLimit){
   try{
    // No auth or browser request headers enter this cache key or value.
    const identity=digest(encoder.encode(JSON.stringify([namespace,sha256,pinned.etag])));
    key=new Request(new URL('/.ngs-private-cache/v1/png/'+identity,cacheOrigin));
    cache=await globalThis.caches.open('ngs-private-npc-png-v1');
    const hit=await cache.match(key);
    if(hit){
     if(hit.status===200&&hit.headers.get('Content-Length')===String(pinned.size)&&
        hit.headers.get('Content-Type')==='image/png'){
      const value=new Uint8Array(await hit.arrayBuffer());
      if(valid(value))bytes=value;
     }else void hit.body?.cancel().catch(()=>{});
    }
   }catch{/* Optional cache; read current origin below. */}
  }
  if(bytes){await unchanged();return bytes;}
  const object=expectedObject(await bucket.get(committed.object_key,{onlyIf:{etagMatches:pinned.etag}}),committed);
  if(object?.etag!==pinned.etag||typeof object?.arrayBuffer!=='function')unavailable();
  bytes=new Uint8Array(await object.arrayBuffer());
  if(!valid(bytes))unavailable();
  await unchanged();
  if(cache&&key){
   try{await cache.put(key,new Response(bytes,{headers:{'Content-Type':'image/png',
    'Content-Length':String(bytes.byteLength),'Cache-Control':'public, max-age='+npcPngCacheAge}}));}
   catch{/* Browser authorized bytes do not depend on cache storage. */}
  }
  return bytes;
 }
 async function list(scope='',includeSize=false,rootOnly=false){
  ready();
  rootOnly||=scope===cinematicDirectScope||scope===backgroundDirectScope;
  if(scope!==''&&(!pathOK(scope)||rootOnly&&!directCatalogRoot(scope)))need(false);
  const physical=scopeStoragePath(scope);
  const subtree=physical?physical+'/':'',high=physical?physical+'0':'';
  let cursor;
  const files=new Map();
  do{
   const page=await bucket.list({prefix:legacy+subtree,limit:1000,include:['customMetadata'],cursor,...(rootOnly?{delimiter:'/'}:{})});
   for(const item of page.objects){
    const path=item.key.slice(legacy.length);
    if(!item.key.startsWith(legacy+subtree)||!pathOK(path))unavailable();
    if(rootOnly&&!scopeContains(path,scope))continue;
    verifiedMeta(item);
    if(item.customMetadata.removed!=='1')files.set(path,{sha256:item.customMetadata.sha256,size:item.size});
   }
   if(!page.truncated)break;
   if(!page.cursor||cursor===page.cursor)unavailable();cursor=page.cursor;
  }while(true);
  // Apply historical deletes as overrides. The legacy direct-file pass
  // skips whole subtrees with indexed seeks instead of scanning the project.
  const published=rootOnly?
   (await Promise.all((physical?await shallowPaths(physical+'/',physical+'0'):await shallowPaths())
    .filter(path=>scopeContains(path,scope)).map(current))).filter(Boolean):
   await all(`SELECT v.path,v.sha256,v.object_key,v.size FROM ${entries} v
    JOIN (SELECT path,MAX(version) AS newest FROM ${entries} WHERE version<=? ${scope?'AND path>=? AND path<?':''} GROUP BY path) x
     ON v.path=x.path AND v.version=x.newest`,readVersion??Number.MAX_SAFE_INTEGER,...(scope?[subtree,high]:[]));
  for(const row of published){
   if(!pathOK(row.path)||!row.path.startsWith(subtree)||!hash(row.sha256))unavailable();
   if(row.object_key){
    if(includeSize&&!safeInt(row.size,0,nativeObjectMaximum))unavailable();
    files.set(row.path,{sha256:row.sha256,size:row.size});
   }else files.delete(row.path);
  }
  let bytes=2;
  return [...files].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([path,{sha256,size}])=>{
   const item=includeSize?{path,sha256,size}:{path,sha256};bytes+=encoder.encode(JSON.stringify(item)).length+1;
   if(bytes>maxInventoryBytes)unavailable();return item;
  });
 }

 // Shared response cache, never used by file-sync writes or its inventories.
 // Keys are fixed slots and not replica files; stored generation must match.
 const npcCacheRoot=namespace+'v2/npc-read-cache-v1/';
 const npcCacheLimit=8*1024*1024;
 // Some S3-compatible stores drop empty user metadata headers. A stable
 // non-empty roster scope works for both object providers.
 const npcCacheRosterScope='roster';
 const npcCacheKey=npcId=>{
  if(npcId===null)return npcCacheRoot+'roster';
  need(typeof npcId==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(npcId));
  return npcCacheRoot+'detail/'+digest(encoder.encode(npcId)).slice(0,2);
 };
 const npcCache=Object.freeze({
  async version(){
   ready();
   // The path/version index bounds this to committed NPC records, including
   // deletions, never other projects, audio, staged uploads or pending writes.
   const row=await first(`SELECT MAX(version) AS version FROM ${entries} WHERE path>=? AND path<?`,'npcs/','npcs0');
   return safeInt(row?.version,1,Number.MAX_SAFE_INTEGER)?row.version:null;
  },
  async read(npcId,version){
   ready();
   const row=await bucket.get(npcCacheKey(npcId));
   if(!row)return null;
   const meta=row.customMetadata;
   if(meta?.generation!==String(version)||meta?.scope!==(npcId??npcCacheRosterScope)||!hash(meta?.sha256)||
      !safeInt(row.size,2,npcCacheLimit)||typeof row.arrayBuffer!=='function'){
    void row.body?.cancel().catch(()=>{});
    return null;
   }
   const bytes=new Uint8Array(await row.arrayBuffer());
   if(bytes.length!==row.size||digest(bytes)!==meta.sha256)return null;
   return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  },
  async store(npcId,version,value){
   ready();
   const bytes=encoder.encode(JSON.stringify(value));
   if(!safeInt(bytes.byteLength,2,npcCacheLimit))return;
   const sha256=digest(bytes);
   // Published state can change while JSON was projected. Old cache objects
   // are never eligible, even if an older writer finishes its put after this.
   if(await npcCache.version()!==version)return;
   await bucket.put(npcCacheKey(npcId),bytes,{sha256,customMetadata:{sha256,generation:String(version),scope:npcId??npcCacheRosterScope}});
  },
 });
 async function activePrior(path,session){
  const version=await current(path),prior=version?.version??0;
  if(prior>session.baseline)stale();
  if(version)return {prior,sha256:version.object_key?version.sha256:null,size:version.size,version};
  const item=verifiedMeta(await bucket.head(legacy+path));
  return {prior,sha256:item?.customMetadata.removed==='1'?null:item?.customMetadata.sha256,size:item?.size,version};
 }
 async function collectExpired(){
  const expired=await all(`SELECT sync_id FROM ${passes} WHERE expiry<=? ORDER BY expiry LIMIT 2`,now());
  for(const {sync_id} of expired){
   const fenced=await run(`DELETE FROM ${passes} WHERE sync_id=? AND expiry<=?`,sync_id,now());
   if(fenced){await settleProgress(sync_id,false);await clearPassTransfers(sync_id);}
  }
 }
 async function shallowPaths(prefix='',high=''){
  // The representative for a folder can be any indexed path in it, including
  // an old tombstone. Skip to the first path outside that folder each time.
  const rows=await all(`SELECT path FROM (WITH RECURSIVE roots(path) AS (
    SELECT (SELECT min(path) FROM ${entries} WHERE path>=? AND (?='' OR path<?))
    UNION ALL
    SELECT (SELECT min(v.path) FROM ${entries} v WHERE (?='' OR v.path<?) AND v.path>=
     CASE WHEN instr(substr(roots.path,?+1),'/')>0 THEN substr(roots.path,1,?+instr(substr(roots.path,?+1),'/')-1)||'0'
      ELSE roots.path||char(0) END) FROM roots WHERE roots.path IS NOT NULL
    LIMIT ${maxPaths+2}
   ) SELECT path FROM roots WHERE path IS NOT NULL)`,prefix,high,high,high,high,prefix.length,prefix.length,prefix.length);
  if(rows.length>maxPaths||rows.some(({path})=>!pathOK(path)))unavailable();
  return rows.map(({path})=>path);
 }
 async function topFolders(args){
  const motion=args?.motionPresetScopes===true&&exact(args,'scope','motionPresetScopes');
  const actorScopes=args?.actorScopes===true&&args?.catalogScopes===3&&
   (exact(args,'scope','catalogScopes','actorScopes')||args.projectMeta===true&&exact(args,'scope','catalogScopes','actorScopes','projectMeta'));
  const canonical=args?.projectMeta===true&&(exact(args,'scope','catalogScopes','projectMeta')||actorScopes)&&[2,3].includes(args.catalogScopes);
  const catalog=canonical||actorScopes?args.catalogScopes:[true,2,3].includes(args?.catalogScopes)&&exact(args,'scope','catalogScopes')?args.catalogScopes:false;
  need((motion||catalog||exact(args,'scope'))&&args.scope===project,403,'NGS_FILE_SYNC_SCOPE_DENIED');
  const names=new Set();
  async function collect(prefix,intermediate=false){
  // Only directory prefixes are needed from original R2 entries, never object hashes.
  let cursor;
  do{
   const page=await bucket.list({prefix:legacy+prefix,delimiter:'/',limit:1000,cursor});
   for(const full of page.delimitedPrefixes??[]){
    if(typeof full!=='string'||!full.startsWith(legacy+prefix)||!full.endsWith('/'))unavailable();
    const name=full.slice(legacy.length,-1);
    if(!pathOK(name)||(!prefix&&name.includes('/'))||(prefix&&!intermediate&&!nestedCatalogScope(name)))unavailable();
    if(!intermediate||nestedCatalogScope(name))names.add(name);
   }
   if(!page.truncated)break;
   if(!page.cursor||page.cursor===cursor)unavailable();cursor=page.cursor;
  }while(true);
  for(const path of await shallowPaths(prefix,prefix?prefix.slice(0,-1)+'0':'')){
   const slash=path.indexOf('/',prefix.length);
   if(slash>=0&&(!intermediate||nestedCatalogScope(path.slice(0,slash))))names.add(path.slice(0,slash));
  }
  }
  await collect('');
  for(const domain of ['concept','npcs'])if(names.has(domain))await collect(domain+'/');
  if((motion||catalog)&&names.has('motion-presets'))await collect('motion-presets/');
  if(catalog&&names.has('scenes'))await collect('scenes/',true);
  if(catalog&&names.has('cinematics')){
   await collect('cinematics/',true);
   await collect('cinematics/scenes/',true);
  }
  if(catalog===3)for(const domain of ['cinematics/maps','cinematics/assemblies','maps','assemblies','titles','ui-assets',...(actorScopes?['actors']:[])])if(names.has(domain))await collect(domain+'/',true);
  if(catalog>=2&&names.has('props'))await collect('props/',true);
  if(catalog>=2&&names.has('cinematics/background-archive'))await collect('cinematics/background-archive/',true);
  if(catalog===3)for(const root of ['background-layers','cinematics/assembly-props'])if(names.has(root))await collect(root+'/',true);
  if(catalog&&names.has('ui')){
   await collect('ui/',true);
   if(names.has('ui/assets'))await collect('ui/assets/',true);
   if(names.has('ui/titles'))await collect('ui/titles/',true);
  }
  return {scope:project,folders:[...names].filter(name=>actorScopes||!['actors','cinematics/actors','cinematics/character-designs'].includes(name)).sort(),...(actorScopes?{actorScopes:true}:{}),...(motion?{motionPresetScopes:true}:catalog?{catalogScopes:catalog}:{}),...(canonical?{projectMeta:true}:{})};
 }
 const receiverMark=category=>first(`SELECT COALESCE(MAX(v.version),0) AS v,
  MIN(CASE WHEN p.sync_id IS NOT NULL THEN v.version END) AS active
  FROM ${entries} v LEFT JOIN ${passes} p ON p.sync_id=v.sync_id AND p.expiry>?
  WHERE v.path>=? AND v.path<?`,now(),category+'/',category+'0');
 const receiverFolderFor=(category,path)=>{
  const rest=path.slice(category.length+1),separator=rest.indexOf('/');
  return separator<0?'':rest.slice(0,separator);
 };
 const fromRows=rows=>{
  const sorted=[...rows].sort((a,b)=>receiverCompare(a.path,b.path));
  return {files:Object.freeze(sorted),sha256:digest(encoder.encode(JSON.stringify(sorted.map(row=>[row.path,row.sha256]))))};
 };
 function receiverState(){
  let spaces=receiverCategoryMemory.get(db);
  if(!spaces){spaces=new Map();receiverCategoryMemory.set(db,spaces);}
  return spaces;
 }
 async function receiverCategoryInventory(category){
  const key=namespace+category;
  const mark=await receiverMark(category);
  need(mark.active===null,409,'NGS_FILE_SYNC_BUSY');
  const state=receiverState(),v=Number(mark.v),old=state.get(key);
  if(old?.version===v)return old;
  const folders=new Map();
  if(!old||old.version>v){
   const grouped=new Map();
   for(const row of await list(category)){
    if(!syncOwns(category,row.path))continue;
    const folder=receiverFolderFor(category,row.path);
    if(!grouped.has(folder))grouped.set(folder,[]);
    grouped.get(folder).push(row);
   }
   for(const [folder,rows] of grouped)folders.set(folder,fromRows(rows));
  }else{
   for(const entry of old.folders)folders.set(...entry);
   const changed=await all(`SELECT DISTINCT path FROM ${entries} WHERE version>? AND version<=? AND path>=? AND path<? LIMIT ?`,
    old.version,v,category+'/',category+'0',maxPaths+1);
   if(changed.length>maxPaths){state.delete(key);return receiverCategoryInventory(category);}
   for(const folder of new Set(changed.filter(({path})=>syncOwns(category,path)).map(({path})=>receiverFolderFor(category,path)))){
    const rows=folder?await list(category+'/'+folder):(await list(category)).filter(row=>receiverFolderFor(category,row.path)==='');
    const owned=rows.filter(row=>syncOwns(category,row.path));
    if(owned.length)folders.set(folder,fromRows(owned));
    else folders.delete(folder);
   }
  }
  const after=await receiverMark(category);
  need(Number(after.v)===v&&after.active===null,409,'NGS_FILE_SYNC_BUSY');
  const ordered=new Map([...folders].sort(([a],[b])=>receiverCompare(a,b)));
  const current={version:v,folders:ordered,sha256:digest(encoder.encode(JSON.stringify([...ordered].map(([name,folder])=>[name,folder.sha256]))))};
  if((state.get(key)?.version??0)<=v)state.set(key,current);
  return current;
 }
 async function start(args,category){
  need((exact(args,'scope')||exact(args,'scope','folder'))&&args.scope===project&&
   (args.folder===undefined||args.folder===''||pathOK(args.folder)),403,'NGS_FILE_SYNC_SCOPE_DENIED');
  const syncId='ngs.sync.'+makeId(),inventoryAt=now();
  await run(`INSERT INTO ${passes}(sync_id,baseline,expiry) VALUES(?,(SELECT COALESCE(MAX(version),0) FROM ${entries}),?)`,syncId,inventoryAt+inactivity);
  try{
   await collectExpired();
   let files;
   if(category){
    // A single top-level story child; use the validated in-memory snapshot
    // if the replica did not advance after that inventory was built.
    const snapshot=receiverState().get(namespace+category);
    const mark=await receiverMark(category);
    if(snapshot?.version===Number(mark.v)&&mark.active===null)
     files=snapshot.folders.get(args.folder.slice(category.length+1))?.files??[];
   }
   files??=await list(args.folder??'',false,args.folder===''||directCatalogRoot(args.folder));
   if(category)files=files.filter(row=>syncOwns(category,row.path));
   if(args.folder===undefined||['audio','bgm'].includes(args.folder))await audioIndex.backfill(files,head,get);
   return {syncId,scope:project,inventoryAt,files};
  }
  catch(e){await run(`DELETE FROM ${passes} WHERE sync_id=?`,syncId);throw e;}
 }
 async function createTransfer(session,path,sha256,size,epoch,whole=false){
  const {prior,sha256:previous,size:previousSize}=await activePrior(path,session);
  const same=previous===sha256&&size===previousSize,attempt=makeId();
  const multipart=!whole&&!same&&size>chunkSize?await bucket.createMultipartUpload(objectKey(attempt),{customMetadata:{sha256}}):null;
  let changed;
  try{
   changed=await run(`INSERT INTO ${receives}(sync_id,path,attempt,sha256,size,prior,generation,upload_id,received,parts,last_sha,same)
    SELECT ?,?,?,?,?,?,?,?,0,?,NULL,? WHERE EXISTS(SELECT 1 FROM ${passes} WHERE sync_id=? AND expiry>?)
    AND COALESCE((SELECT generation FROM ${resets} WHERE sync_id=? AND path=?),0)=?
    ON CONFLICT(sync_id,path) DO NOTHING`,session.sync_id,path,attempt,sha256,size,prior,epoch,multipart?.uploadId??null,whole?wholeTransfer:'[]',same?1:0,
    session.sync_id,now(),session.sync_id,path,epoch);
  }finally{if(!changed&&multipart)await multipart.abort().catch(()=>{});}
  if(whole&&!changed)stale();
  const row=await transfer(session.sync_id,path);if(!row||whole&&row.attempt!==attempt)stale();return row;
 }
 async function putStage(f,offset,data,sha256){
  const key=stageKey(f.attempt,offset);
  const o=await bucket.put(key,data,{sha256,onlyIf:noOverwrite(),customMetadata:{sha256}});
  if(!o){
   const old=await bucket.head(key);
   if(old?.customMetadata?.sha256!==sha256||old.size!==data.byteLength)content();
  }
 }
 async function uploadPart(f,start,end,partNumber){
  const fixed=fixedLengthStream(end-start);
  let offset=start;
  const source=new ReadableStream({async pull(controller){
   try{
    if(offset===end){controller.close();return;}
    const item=await bucket.get(stageKey(f.attempt,offset));
    const length=Math.min(chunkSize,end-offset);
    if(!item?.body||item.size!==length)throw Error('NGS_FILE_SYNC_INCOMPLETE');
    const data=new Uint8Array(await item.arrayBuffer());
    if(data.byteLength!==length)throw Error('NGS_FILE_SYNC_INCOMPLETE');
    controller.enqueue(data);offset+=length;
   }catch(e){controller.error(e);}
  }});
  const multipart=bucket.resumeMultipartUpload(objectKey(f.attempt),f.upload_id);
  const [part]=await Promise.all([writePart(multipart,partNumber,fixed.readable,end-start),source.pipeTo(fixed.writable)]);
  return part;
 }
 async function stageCleanup(f){
  if(!f?.upload_id)return;
  let cursor;
  do{
   const batch=await bucket.list({prefix:stage+f.attempt+'/',limit:1000,cursor});
   if(batch.objects.length)await bucket.delete(batch.objects.map(o=>o.key));
   if(!batch.truncated)return;
   if(!batch.cursor||batch.cursor===cursor)unavailable();cursor=batch.cursor;
  }while(true);
 }
 async function releaseTemp(f){
  if(!f||f.same)return;
  if(f.upload_id)await bucket.resumeMultipartUpload(objectKey(f.attempt),f.upload_id).abort().catch(()=>{});
  await stageCleanup(f).catch(()=>{});
  // Never delete a candidate selected by the durable pointer, even after an uncertain response.
  const published=await first(`SELECT 1 AS visible FROM ${entries} WHERE object_key=? LIMIT 1`,objectKey(f.attempt));
  if(!published)await bucket.delete(objectKey(f.attempt));
 }
 async function verifyLarge(f,parts){
  const key=objectKey(f.attempt),multipart=bucket.resumeMultipartUpload(key,f.upload_id);
  let item=await bucket.head(key);
  if(!item){
   try{item=await multipart.complete(parts);}catch(e){item=await bucket.head(key);if(!item)throw e;}
  }
  if(item.size!==f.size||item.customMetadata?.sha256!==f.sha256)content();
  const body=await bucket.get(key,{onlyIf:{etagMatches:item.etag}});
  if(!body?.body)content();
  const hasher=createHash('sha256');let length=0;
  const signature=projectInfoName(f.path)==='icon.png'?new Uint8Array(Math.min(8,f.size)):null;
  for await(const bytes of body.body){
   if(signature&&length<signature.length)signature.set(bytes.subarray(0,signature.length-length),length);
   length+=bytes.length;if(length>f.size)content();hasher.update(bytes);
  }
  if(length!==f.size||hasher.digest('hex')!==f.sha256)content();
  if(signature)headerCheck(f.path,signature);
 }
 const progressCapacity=`(NOT EXISTS(SELECT 1 FROM ${progressRows} WHERE sync_id=?)
   OR EXISTS(SELECT 1 FROM ${progressRows} WHERE sync_id=? AND state='syncing' AND completed+failed<total)
   OR EXISTS(SELECT 1 FROM ${progressResults} WHERE sync_id=? AND path=? AND state='completed'))`;
 const persistDone=(f,id,guard,...bindings)=>stmt(`INSERT INTO ${progressResults}(sync_id,path,state)
  SELECT ?,?,'completed' WHERE EXISTS(SELECT 1 FROM ${progressRows} WHERE sync_id=? AND state='syncing')
  AND (${guard}) ON CONFLICT(sync_id,path) DO NOTHING`,id,f.path,id,...bindings);
 async function publish(f,session,metadataBytes){
  const id=session.sync_id,capacity=[id,id,id,f.path];
  if(!f.same){
   const key=objectKey(f.attempt);
   const audioPath=audioIndexPath(f.path);
   const audioSummary=audioPath?.[2]==='metadata.json'?readAudioIndexBytes(metadataBytes,audioPath[1],f.sha256):null;
   const [appended]=await db.batch([
    stmt(`INSERT INTO ${entries}(path,sha256,object_key,size,sync_id,last_sha)
     SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ${passes} WHERE sync_id=? AND expiry>?)
     AND EXISTS(SELECT 1 FROM ${receives} WHERE sync_id=? AND path=? AND attempt=? AND received=size)
     AND COALESCE((SELECT MAX(version) FROM ${entries} WHERE path=?),0)=?
     AND ${progressCapacity} AND NOT EXISTS(SELECT 1 FROM ${progressResults} WHERE sync_id=? AND path=? AND state='failed')`,
     f.path,f.sha256,key,f.size,id,f.last_sha,id,now(),id,f.path,f.attempt,f.path,f.prior,...capacity,id,f.path),
    persistDone(f,id,`EXISTS(SELECT 1 FROM ${entries} WHERE object_key=?)`,key),
    ...audioIndex.publish(f.path,audioSummary,key),
   ]);
   if(!appended.meta.changes){
    const live=await current(f.path);
    if(live?.object_key!==key)stale();
   }
   await run(`DELETE FROM ${receives} WHERE sync_id=? AND path=? AND attempt=?`,id,f.path,f.attempt);
  }else{
   const live=await current(f.path);
   if((live?.version??0)!==f.prior)stale();
   await db.batch([persistDone(f,id,`EXISTS(SELECT 1 FROM ${passes} WHERE sync_id=? AND expiry>?)
    AND EXISTS(SELECT 1 FROM ${receives} WHERE sync_id=? AND path=? AND attempt=? AND received=size)
    AND COALESCE((SELECT MAX(version) FROM ${entries} WHERE path=?),0)=? AND ${progressCapacity}`,
    id,now(),id,f.path,f.attempt,f.path,f.prior,...capacity)]);
   const tracked=await first(`SELECT state FROM ${progressRows} WHERE sync_id=?`,id);
   if(tracked&&(await first(`SELECT state FROM ${progressResults} WHERE sync_id=? AND path=?`,id,f.path))?.state!=='completed')stale();
  }
  return {nextOffset:null};
 }
 async function send(args,session){
  need(exact(args,'syncId','path','sha256','size','offset','dataBase64')&&pathOK(args.path)&&hash(args.sha256)&&
   safeInt(args.size,0,headerBound(args.path))&&safeInt(args.offset,0,args.size)&&args.offset%chunkSize===0);
  const {path,sha256,size,offset}=args,data=decoded(args.dataBase64),chunkHash=digest(data);
  need(data.byteLength===Math.min(chunkSize,size-offset)&&(size===0||offset<size));
  const next=offset+data.byteLength,final=next===size;
  const epoch=(await generation(session.sync_id,path))?.generation??0;
  let f=await transfer(session.sync_id,path);
  if(!f){
   if(final){
    const live=await current(path);
    if(live?.object_key&&live.sync_id===session.sync_id&&live.sha256===sha256&&live.size===size&&live.last_sha===chunkHash)
     return {nextOffset:null};
   }
   if(offset!==0)badOffset();f=await createTransfer(session,path,sha256,size,epoch);
  }
  if(f.parts===wholeTransfer||f.generation!==epoch||f.sha256!==sha256||f.size!==size)badOffset();
  if(f.received!==offset){
   if(f.received!==next||f.last_sha!==chunkHash)badOffset();
   if(!final)return {nextOffset:next};
   const live=await current(path);
   if(!f.same&&live?.object_key===objectKey(f.attempt))return {nextOffset:null};
  }else{
   let parts=JSON.parse(f.parts);
   if(!f.same){
    if(!f.upload_id){
     if(chunkHash!==sha256)content();
     headerCheck(path,data);
     const key=objectKey(f.attempt),item=await bucket.put(key,data,{sha256,onlyIf:noOverwrite(),customMetadata:{sha256}});
     if(!item&&(await bucket.head(key))?.customMetadata?.sha256!==sha256)content();
    }else{
     await putStage(f,offset,data,chunkHash);
     const width=partSize(size);
     if(final||next%width===0){
      const first=Math.floor(offset/width)*width;
      const part=await uploadPart(f,first,next,Math.floor(offset/width)+1);
      parts=[...parts,part];
     }
    }
   }
   const changed=await run(`UPDATE ${receives} SET received=?,parts=?,last_sha=?
    WHERE sync_id=? AND path=? AND attempt=? AND received=?`,
    next,JSON.stringify(parts),chunkHash,session.sync_id,path,f.attempt,offset);
   const nextRow=await transfer(session.sync_id,path);
   if(!nextRow||nextRow.attempt!==f.attempt||nextRow.received!==next||nextRow.last_sha!==chunkHash){
    const live=final&&!f.same&&await current(path);
    if(live?.object_key===objectKey(f.attempt))return {nextOffset:null};
    stale();
   }
   f=nextRow;
   if(changed&&f.upload_id&&(final||next%partSize(size)===0)){
    const width=partSize(size),first=Math.floor(offset/width)*width;
    const keys=Array.from({length:Math.ceil((next-first)/chunkSize)},(_,i)=>stageKey(f.attempt,first+i*chunkSize));
    // R2 delete accepts at most 1000 keys. These are private uploaded chunks only.
    for(let i=0;i<keys.length;i+=1000)await bucket.delete(keys.slice(i,i+1000)).catch(()=>{});
   }
  }
  if(!final)return {nextOffset:next};
  if(f.upload_id)await verifyLarge(f,JSON.parse(f.parts));
  return await publish(f,session,offset===0?data:null);
 }
 async function receiveWholeFile(args,body){
  ready();need(readVersion===null);
  need(exact(args,'syncId','path','sha256','size')&&syncOK(args.syncId)&&pathOK(args.path)&&hash(args.sha256)&&
    safeInt(args.size,0,Number.MAX_SAFE_INTEGER));
  const {syncId:id,path,sha256,size}=args;
  need(size<=wholeFileObjectMaximum&&size<=headerBound(path),413,'NGS_FILE_SYNC_BODY_TOO_LARGE');
  need(body instanceof ReadableStream);
  const session=await loadSession(id);
  const selected=await first(`SELECT total,state FROM ${progressRows} WHERE sync_id=?`,id);
  if(!selected||selected.state!=='syncing'||selected.total<1)stale();
  await run(`UPDATE ${passes} SET expiry=? WHERE sync_id=? AND expiry>?`,now()+inactivity,id,now());
  const existing=await current(path);
  const replay=existing?.object_key&&existing.sync_id===id&&existing.sha256===sha256&&existing.size===size;
  let transferRow;
  if(!replay){
   const epoch=(await generation(id,path))?.generation??0;
   if(await transfer(id,path))badOffset();
   transferRow=await createTransfer(session,path,sha256,size,epoch,true);
  }
  // Stream verified input into at most one private provider PUT. The live
  // pointer and completed counter stay untouched until the whole body checks.
  const needsPut=!!transferRow&&!transferRow.same;
  const fixed=needsPut&&size>0?fixedLengthStream(size):null;
  const reader=body.getReader();
  const digest=createHash('sha256');
  const audioMetadata=audioIndexPath(path)?.[2]==='metadata.json';
  const header=new Uint8Array(projectInfoName(path)==='project.json'||audioMetadata&&size<=audioSummaryLimit?size:projectInfoName(path)==='icon.png'?Math.min(8,size):0);
  let seen=0,checked=now(),checkpoint=0,validationError;
  async function progressBytes(){
   if(!transferRow||seen>=size||seen-checkpoint<chunkSize||now()-checked<1000)return;
   const updated=await run(`UPDATE ${receives} SET received=? WHERE sync_id=? AND path=? AND attempt=?`,
    seen,id,path,transferRow.attempt);
   if(!updated)stale();
   checked=now();checkpoint=seen;
  }
  const observed=new ReadableStream({async pull(controller){
   try{
    const {done,value}=await reader.read();
    if(done){
     if(seen!==size||digest.digest('hex')!==sha256)content();
     headerCheck(path,header);controller.close();return;
    }
    if(!(value instanceof Uint8Array)||value.byteLength>size-seen)content();
    if(seen<header.length)header.set(value.subarray(0,header.length-seen),seen);
    seen+=value.byteLength;digest.update(value);
    await progressBytes();
    controller.enqueue(value);
   }catch(e){validationError=e;controller.error(e);}
  },cancel:reason=>reader.cancel(reason)});
  const aborter=new AbortController();
  try{
   const flow=observed.pipeTo(fixed?.writable??new WritableStream(),{signal:aborter.signal});
   let saved;
   if(needsPut&&size>0){
    [saved]=await Promise.all([Promise.resolve().then(()=>writeWhole(bucket,objectKey(transferRow.attempt),fixed.readable,size,
     {sha256,onlyIf:noOverwrite(),customMetadata:{sha256}})),flow]);
   }else{
    await flow;
    if(needsPut)saved=await bucket.put(objectKey(transferRow.attempt),new Uint8Array(),
     {sha256,onlyIf:noOverwrite(),customMetadata:{sha256}});
   }
   if(replay)return {ok:true};
   if(needsPut){
    if(!saved)stale();
    if(saved.size!==size||saved.customMetadata?.sha256!==sha256)content();
   }
   if(!await run(`UPDATE ${receives} SET received=?,last_sha=? WHERE sync_id=? AND path=? AND attempt=? AND parts=?`,
      size,sha256,id,path,transferRow.attempt,wholeTransfer))stale();
   await publish({...transferRow,last_sha:sha256},session,audioMetadata&&size<=audioSummaryLimit?header:null);
   return {ok:true};
  }catch(e){
   aborter.abort();
   // A reset/failed/abort or pass expiry fences the temporary attempt; on
   // an uncertain transport outcome never delete a possibly published object.
   throw validationError??e;
  }finally{
   void reader.cancel().catch(()=>{});
   // Release only after the asynchronous producer has surrendered pending reads.
   try{reader.releaseLock();}catch{}
  }
 }
 async function resetFile(args,session){
  need(exact(args,'syncId','path')&&pathOK(args.path));
  const id=session.sync_id,path=args.path;
  // This short SQL transaction also fences requests that observed the old
  // generation but have not yet installed their temporary transfer row.
  const [old]=await db.batch([
   stmt(`SELECT * FROM ${receives} WHERE sync_id=? AND path=?`,id,path),
   stmt(`INSERT INTO ${resets}(sync_id,path,generation) VALUES(?,?,1) ON CONFLICT(sync_id,path)
    DO UPDATE SET generation=generation+1`,id,path),
   stmt(`DELETE FROM ${receives} WHERE sync_id=? AND path=?`,id,path),
  ]);
  await releaseTemp(old.results[0]).catch(()=>{});
  return {ok:true};
 }
 async function removeFile(args,session){
  need(exact(args,'syncId','path','sha256')&&pathOK(args.path)&&hash(args.sha256));
  const existing=await current(args.path);
  if(existing?.sync_id===session.sync_id&&!existing.object_key&&existing.sha256===args.sha256)return {removed:false};
  const {prior,sha256,size}=await activePrior(args.path,session);
  if(sha256!==args.sha256)stale();
  const [changed]=await db.batch([stmt(`INSERT INTO ${entries}(path,sha256,object_key,size,sync_id)
   SELECT ?,?,NULL,?,? WHERE EXISTS(SELECT 1 FROM ${passes} WHERE sync_id=? AND expiry>?)
   AND COALESCE((SELECT MAX(version) FROM ${entries} WHERE path=?),0)=?`,
   args.path,sha256,size,session.sync_id,session.sync_id,now(),args.path,prior),
   ...audioIndex.remove(args.path,sha256,session.sync_id)]);
  if(!changed.meta.changes)stale();
  return {removed:true};
 }
 async function planProgress(args,session){
  need(exact(args,'syncId','totalFiles')&&safeInt(args.totalFiles,0,maxPaths));
  const id=session.sync_id;
  const discard=`SELECT sync_id FROM ${progressRows} WHERE state<>'syncing' AND sync_id NOT IN
   (SELECT sync_id FROM ${progressRows} WHERE total>0 ORDER BY rowid DESC LIMIT 4)`;
  const [,,inserted]=await db.batch([
   stmt(`DELETE FROM ${progressResults} WHERE sync_id IN (${discard})`),
   stmt(`DELETE FROM ${progressRows} WHERE sync_id IN (${discard})`),
   stmt(`INSERT INTO ${progressRows}(sync_id,total) SELECT ?,? WHERE
    EXISTS(SELECT 1 FROM ${passes} WHERE sync_id=? AND expiry>?) ON CONFLICT(sync_id) DO NOTHING`,id,args.totalFiles,id,now()),
  ]);
  if(!inserted.meta.changes&&(await first(`SELECT total FROM ${progressRows} WHERE sync_id=?`,id))?.total!==args.totalFiles)stale();
  return {ok:true};
 }
 async function recordFailed(args,session){
  need(exact(args,'syncId','path')&&pathOK(args.path));
  const id=session.sync_id,path=args.path;
  const marked=await run(`INSERT INTO ${progressResults}(sync_id,path,state)
   SELECT ?,?,'failed' WHERE EXISTS(SELECT 1 FROM ${passes} WHERE sync_id=? AND expiry>?)
   AND EXISTS(SELECT 1 FROM ${progressRows} WHERE sync_id=? AND state='syncing' AND completed+failed<total)
   AND NOT EXISTS(SELECT 1 FROM ${entries} WHERE sync_id=? AND path=? AND object_key IS NOT NULL)
   ON CONFLICT(sync_id,path) DO NOTHING`,id,path,id,now(),id,id,path);
  if(!marked&&(await first(`SELECT state FROM ${progressResults} WHERE sync_id=? AND path=?`,id,path))?.state!=='failed')stale();
  return {ok:true};
 }
 function finalizeProgressStatement(id,finished){
  return stmt(`UPDATE ${progressRows} SET state=CASE WHEN ?=1 AND completed=total AND failed=0
   THEN 'completed' WHEN completed>0 THEN 'partial' ELSE 'failed' END WHERE sync_id=? AND state='syncing'`,finished?1:0,id);
 }
 const settleProgress=(id,finished)=>finalizeProgressStatement(id,finished).run();
 async function progress(){
  ready();
  const row=await first(`SELECT p.sync_id,p.state,p.total,p.completed,p.failed,s.expiry FROM ${progressRows} p
   LEFT JOIN ${passes} s ON p.sync_id=s.sync_id WHERE p.total>0 ORDER BY p.rowid DESC LIMIT 1`);
  if(!row)return {state:'idle',fileName:null,percent:null,completed:0,total:0,failed:0};
  let {state,total,completed,failed}=row,fileName=null,percent=null;
  if(state==='syncing'&&!(row.expiry>now()))state=completed>0?'partial':'failed';
  if(state==='syncing'){
   const pending=await first(`SELECT r.path,r.size,r.received FROM ${receives} r WHERE r.sync_id=?
    AND NOT EXISTS(SELECT 1 FROM ${progressResults} x WHERE x.sync_id=r.sync_id AND x.path=r.path)
    ORDER BY r.rowid DESC LIMIT 1`,row.sync_id);
   if(pending){
    fileName=pending.path.split('/').at(-1).replace(/[\p{Cc}\p{Cf}]/gu,'')||null;
    percent=pending.size>0?Math.min(99,Math.floor(100*pending.received/pending.size)):0;
   }
  }else if(state==='completed')percent=100;
  else if(state!=='recovering')failed=Math.max(failed,total-completed);
  return {state,fileName,percent,completed,total,failed};
 }
 async function clearPassTransfers(id){
  const pending=await all(`SELECT * FROM ${receives} WHERE sync_id=?`,id);
  await run(`DELETE FROM ${receives} WHERE sync_id=?`,id);
  await run(`DELETE FROM ${resets} WHERE sync_id=?`,id);
  for(const f of pending)await releaseTemp(f).catch(()=>{});
 }
 async function close(name,id,recovering=false){
  // End the pass before cleanup; other passes and readers remain available.
  const result=recovering?stmt(`UPDATE ${progressRows} SET state=CASE WHEN failed=0 THEN 'recovering'
   WHEN completed>0 THEN 'partial' ELSE 'failed' END WHERE sync_id=? AND state='syncing'`,id):finalizeProgressStatement(id,name===finish);
  await db.batch([result,stmt(`DELETE FROM ${passes} WHERE sync_id=?`,id)]);
  await clearPassTransfers(id);
  if(name===abort)return {ok:true};
  const answer=await first(`SELECT COUNT(*) AS written FROM ${entries} WHERE sync_id=? AND object_key IS NOT NULL`,id);
  return {ok:true,written:answer.written};
 }
 function categoryLeaf(folder,category){
  return categorySyncPolicy(category)?.isFolder(folder)&&pathOK(folder);
 }
 async function categorySyncCall(name,args){
  const category=args?.category;
  need(documentSyncCategories.includes(category),403,'NGS_FILE_SYNC_SCOPE_DENIED');
  if(name===categoryIndexTool){
   need((exact(args,'scope','category')||exact(args,'scope','category','folders')&&args.folders===true)&&args.scope===project,403,'NGS_FILE_SYNC_SCOPE_DENIED');
   const index=await receiverCategoryInventory(category);
   return {scope:project,sha256:index.sha256,...(args.folders?{
    folders:[...index.folders].map(([name,folder])=>({name,sha256:folder.sha256})),
   }:{})};
  }
  if(name===categoryBeginTool){
   need(exact(args,'scope','category','folder')&&args.scope===project&&categoryLeaf(args.folder,category),403,'NGS_FILE_SYNC_SCOPE_DENIED');
   return start({scope:args.scope,folder:args.folder},category);
  }
  need(exact(args,'scope','category','folder','syncId','sha256')&&args.scope===project&&categoryLeaf(args.folder,category)&&syncOK(args.syncId)&&
   (args.sha256===null||hash(args.sha256)),403,'NGS_FILE_SYNC_SCOPE_DENIED');
  await loadSession(args.syncId);
  const prefix=args.folder+'/';
  const escaped=await first(`SELECT path FROM ${entries} WHERE sync_id=? AND (path<? OR path>=?) LIMIT 1`,
   args.syncId,prefix,args.folder+'0');
  need(!escaped,409,'NGS_FILE_SYNC_REPLICA_CHANGED');
  const rows=(await list(args.folder)).filter(row=>syncOwns(category,row.path));
  need((rows.length?fromRows(rows).sha256:null)===args.sha256,409,'NGS_FILE_SYNC_REPLICA_CHANGED');
  return close(finish,args.syncId);
 }
 async function call(name,args){
  ready();need(readVersion===null);need(names.has(name),404,'NGS_FILE_SYNC_TOOL_UNKNOWN');
  if([categoryIndexTool,categoryBeginTool,categoryCommitTool].includes(name))return categorySyncCall(name,args);
  if(name===begin)return await start(args);
  if(name===foldersTool)return await topFolders(args);
  need(syncOK(args?.syncId));
  const session=await loadSession(args.syncId);
  await run(`UPDATE ${passes} SET expiry=? WHERE sync_id=? AND expiry>?`,now()+inactivity,args.syncId,now());
  if(name===chunk)return await send(args,session);
  if(name==='ngs_file_sync_plan')return await planProgress(args,session);
  if(name==='ngs_file_sync_file_failed')return await recordFailed(args,session);
  if(name===reset)return await resetFile(args,session);
  if(name===remove)return await removeFile(args,session);
  const recovering=name===abort&&exact(args,'reason','syncId')&&args.reason==='source-changed';
  need(recovering||exact(args,'syncId'));
  return await close(name,args.syncId,recovering);
 }
 const checkpoint=async()=>Number((await first(`SELECT COALESCE(MAX(version),0) AS v FROM ${entries}`)).v);
 // Private synchronization index. Its recorded hashes always describe file
 // versions, not the authored metadata JSON. No file bodies are scanned here.
 const categoryIndex=(category,indexName)=>{
 const policy=categorySyncPolicy(category);
 const storyIndexKey=namespace+'v2/sync-index/'+indexName+'.json';
 const storyFilesKey=folder=>namespace+'v2/sync-index/'+indexName+'/'+folder+'/files.json';
 // Share only plain data across requests, never a D1/R2 promise or response.
 // Storage bindings isolate separate replicas; a cold worker loads R2 instead.
 let storyMemory;
 if(readVersion===null&&db&&bucket){
  let byBucket=storyMemoryByDb.get(db);
  if(!byBucket)storyMemoryByDb.set(db,byBucket=new WeakMap());
  let byNamespace=byBucket.get(bucket);
  if(!byNamespace)byBucket.set(bucket,byNamespace=new Map());
  storyMemory=byNamespace.get(namespace+category);
  if(!storyMemory)byNamespace.set(namespace+category,storyMemory={index:null,files:new Map()});
 }
 const remember=(folder,sha256,rows)=>{
  if(!storyMemory)return;
  const memo=storyMemory.files;
  memo.delete(folder);
  memo.set(folder,{sha256,rows:Object.freeze(rows.map(row=>Object.freeze({...row})))});
  if(memo.size>maxPaths)memo.delete(memo.keys().next().value);
 };
 const storyDigest=rows=>storyManifestDigest(value=>createHash('sha256').update(value).digest('hex'),rows);
 const range=category==='concept'?['concept/request.official.','concept/request.official/']:[category+'/',category+'0'];
 const storyRowsAfter=async (after,through)=>(await all(
  `SELECT DISTINCT path FROM ${entries} WHERE path>=? AND path<? AND version>? AND version<=?`,
  ...range,after,through)).map(r=>r.path);
 let storyIndexPending;
 async function loadStoryIndex(){
  const obj=await bucket.get(storyIndexKey);
  if(!obj||obj.size>maxInventoryBytes)return null;
  try{
   const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await obj.arrayBuffer()));
   if(!validStoryCursor(p.cursor)||!validStoryCursor(p.floor)||Number(p.floor)>Number(p.cursor)||
      !validStoryDigest(p.sha256)||!p.folders||Object.entries(p.folders).some(([path,digest])=>!policy.isFolder(path)||!validStoryDigest(digest)))return null;
   return p;
  }catch{return null;}
 }
 async function buildStoryIndex(){
  const newest=await first(`SELECT COALESCE(MAX(v.version),0) AS v, MIN(CASE WHEN p.sync_id IS NOT NULL THEN v.version END) AS active
   FROM ${entries} v LEFT JOIN ${passes} p ON p.sync_id=v.sync_id AND p.expiry>? WHERE v.path>=? AND v.path<?`,now(),...range);
  // Never index objects from a Space upload that has not finished.
  const cursor=Number(newest.active===null?newest.v:newest.active-1);
  const memo=storyMemory?.index;
  // D1 still certifies freshness. A hot unchanged poll needs no R2 reads.
  if(memo&&Number(memo.cursor)===cursor)return memo;
  const previous=await loadStoryIndex();
  if(previous&&storyMemory&&Number(previous.cursor)>=Number(storyMemory.index?.cursor??0))storyMemory.index=previous;
  if(Number.isSafeInteger(newest.active)&&previous&&Number(previous.cursor)<=cursor)return previous;
  if(previous&&Number(previous.cursor)===cursor)return previous;
  const folders=new Map();
  const pinned=createObjectReplica({db,bucket,now,namespace,readVersion:cursor});
  const update=async(folder,rows)=>{
   if(!policy.validRows(folder,rows))unavailable();
   if(!rows.length){folders.delete(folder);return;}
   const sha256=storyDigest(rows);
   if(folders.get(folder)===sha256)return;
   // Private sidecar in the folder's sync namespace. Never part of its own
   // digest or of the ordinary content inventory. Write leaves before root.
   const written=await bucket.put(storyFilesKey(folder),encoder.encode(JSON.stringify({path:folder,sha256,files:rows})));
   if(!written)unavailable();
   remember(folder,sha256,rows);
   folders.set(folder,sha256);
  };
  // Initial discovery only. Later rebuilds touch solely the folders mentioned
  // in the committed change rows, even when unrelated project categories move.
  let floor=String(cursor);
  const changed=previous&&Number(previous.cursor)<cursor?
   new Set((await storyRowsAfter(Number(previous.cursor),cursor)).map(policy.folderFor).filter(Boolean)):null;
  if(changed&&!changed.has(null)){
   for(const item of Object.entries(previous.folders))folders.set(...item);
   floor=previous.floor;
   for(const folder of changed)await update(folder,(await pinned.listWithSizes(folder)).filter(row=>policy.folderFor(row.path)===folder));
  }else{
   const grouped=new Map();
   for(const row of await pinned.listWithSizes(category)){
    const folder=policy.folderFor(row.path);
    if(!folder)continue;
    if(!grouped.has(folder))grouped.set(folder,[]);
    grouped.get(folder).push(row);
   }
   if(category==='concept'&&!previous&&!grouped.size)return null;
   for(const [folder,rows] of grouped)await update(folder,rows);
  }
  const sorted=[...folders].sort(([a],[b])=>a<b?-1:a>b?1:0);
  const sha256=storyDigest(sorted.map(([path,sha256])=>({path,sha256})));
  const index={cursor:String(cursor),floor,sha256,folders:Object.fromEntries(sorted)};
  const data=encoder.encode(JSON.stringify(index));
  if(data.length>maxInventoryBytes)unavailable();
  const record=await bucket.put(storyIndexKey,data);
  if(!record)unavailable();
  if(storyMemory&&Number(index.cursor)>=Number(storyMemory.index?.cursor??0)){
   storyMemory.index=index;
   for(const [path,data] of storyMemory.files)if(index.folders[path]!==data.sha256)storyMemory.files.delete(path);
  }
  return index;
 }
 const currentStoryIndex=()=>storyIndexPending??=buildStoryIndex().finally(()=>{storyIndexPending=undefined;});
 async function storySyncFiles(folder,pin){
  ready();need(readVersion===null&&policy.isFolder(folder)&&validStoryFilePin(pin));
  const index=await currentStoryIndex();
  if(!index)return null;
  if(pin==='-'){
   need(!Object.hasOwn(index.folders,folder),409,'VIEWER_STORY_FOLDER_CHANGED');
   return [];
  }
  need(index.folders[folder]===pin,409,'VIEWER_STORY_FOLDER_CHANGED');
  const memo=storyMemory?.files.get(folder);
  if(memo?.sha256===pin)return memo.rows;
  const obj=await bucket.get(storyFilesKey(folder));
  if(!obj||obj.size>maxInventoryBytes)unavailable();
  let saved;
  try{saved=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await obj.arrayBuffer()));}
  catch{unavailable();}
  need(exact(saved,'path','sha256','files')&&saved.path===folder&&saved.sha256===pin&&
   Array.isArray(saved.files)&&saved.files.every(row=>exact(row,'path','sha256','size')&&validStoryDigest(row.sha256)&&safeInt(row.size,0,nativeObjectMaximum)&&policy.folderFor(row.path)===folder)&&
   policy.validRows(folder,saved.files)&&storyDigest(saved.files)===pin,409,'VIEWER_STORY_FOLDER_CHANGED');
  remember(folder,pin,saved.files);
  return saved.files;
 }
 async function storySyncIndex(base={}){
  ready();need(readVersion===null);
  const index=await currentStoryIndex();
  if(!index)return null;
  const token={cursor:index.cursor,sha256:index.sha256};
  if(base.sha256===token.sha256)return {...token,reset:false,folders:[]};
  const usable=validStoryCursor(base.cursor)&&Number(base.cursor)>=Number(index.floor)&&Number(base.cursor)<Number(index.cursor);
  if(usable){
   const changed=new Set((await storyRowsAfter(Number(base.cursor),Number(index.cursor))).map(policy.folderFor).filter(Boolean));
   if(!changed.has(null))return {...token,reset:false,folders:[...changed].sort().map(path=>({path,sha256:index.folders[path]??null}))};
  }
  return {...token,reset:true,folders:Object.entries(index.folders).map(([path,sha256])=>({path,sha256}))};
 }
 return {index:storySyncIndex,files:storySyncFiles};
 };
 const documentSync=Object.fromEntries(documentSyncCategories.map(category=>[category,categoryIndex(category,'documents-v1-'+category)]));
 const storyIndex=documentSync.stories,conceptIndex=documentSync.concept;
 const storySyncIndex=storyIndex.index,storySyncFiles=storyIndex.files;
 const conceptSyncIndex=conceptIndex.index,conceptSyncFiles=conceptIndex.files;
 // The public background list can choose an older, complete catalog during
 // a non-atomic sync. These versions are server-selected, never query inputs.
 const backgroundCatalogVersions=async through=>(await all(
  `SELECT version FROM ${entries} WHERE path=? AND version<=? ORDER BY version DESC LIMIT 4`,
  'cinematics/background-archive/meta/content.json',through)).map(row=>Number(row.version));
 const atVersion=version=>{
  need(safeInt(version,0,Number.MAX_SAFE_INTEGER));
  const reader=createObjectReplica({db,bucket,now,namespace,readVersion:version});
  return {list:reader.list,listWithSizes:reader.listWithSizes,head:reader.head,get:reader.get};
 };
 return {checkpoint,documentSync,storySyncIndex,storySyncFiles,conceptSyncIndex,conceptSyncFiles,backgroundCatalogVersions,atVersion,call,list:(scope,opts)=>list(scope,false,opts?.rootOnly===true),listWithSizes:(scope,opts)=>list(scope,true,opts?.rootOnly===true),head,get,progress,receiveWholeFile,npcCache,readVerifiedPng,audioIndex:audioIndex.read};
}
