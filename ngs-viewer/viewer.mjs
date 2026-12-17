import {authoringPacketBytes,sceneSaveCommand} from '../ngs-local/sites/npcgen/build/scene-save-transport.mjs';
import {categorySyncPolicy,documentSyncCategories} from '../ngs-local/sites/npcgen/build/story-sync-index.mjs';
import {prepareStoryMemory} from './lib/story-sync.mjs';
import {motionPresetGenerateType,motionRequestMaxBytes,validMotionPresetGenerate} from '../ngs-local/sites/npcgen/build/motion-preset-generate.mjs';
import {servePuzzleCore,puzzleCoreCsp} from '../ngs-local/sites/npcgen/build/puzzle-core-release.mjs';
import {openViewerReplica} from './lib/replica.mjs';
/** Team-side NGS workspace. No server-side Space session, OPS or write gateway. */
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {resolve,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {recommendationBodyLimit,recommendationRoute,relayDesignRecommendation} from '../ngs-local/sites/npcgen/build/design-recommendation-relay.mjs';
import {assertLoopbackRequest} from '../ngs-local/sites/npcgen/build/loopback-auth.mjs';
import {viewerAssets} from './lib/assets.mjs';
import {localProjection,viewerReadRoute} from './lib/projections.mjs';
import {openMirror} from './lib/mirror.mjs';
import {createViewerSyncQueue,viewerDocumentFolders} from './lib/sync.mjs';

import {backgroundViewerSync} from './lib/background.mjs';
import {codexViewerRemote} from './lib/native-mcp.mjs';
import {codexViewerClient} from './lib/codex-transport.mjs';

import {forwardViewerRequest} from './lib/request-forward.mjs';

export const viewerPort=5281;
export const validViewerPort=port=>Number.isInteger(port)&&port>=1024&&port<=65535;
export const binariSpace='https://vinus-npcgen.park-venus0518.chatgpt.site';
const oneMiB=1024*1024;
const backgroundRoute='/api/background-layers',backgroundManifest='background-layers/meta/content.json';
const fault=(code,status)=>Object.assign(Error(code),{status});
const sourceHeaders={'Cache-Control':'private, no-store','X-Frame-Options':'DENY',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'self'; "+puzzleCoreCsp+" img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none';"};
async function body(req,max=16*oneMiB){
 const header=req.headers['content-length'];
 if(req.headers['transfer-encoding']||typeof header!=='string'||!/^\d{1,9}$/u.test(header)||Number(header)>max)
  throw fault('VIEWER_BODY_INVALID',400);
 const chunks=[];let len=0;
 for await(const part of req){len+=part.length;if(len>max)throw fault('VIEWER_BODY_INVALID',400);chunks.push(part);}
 if(len!==Number(header))throw fault('VIEWER_BODY_INVALID',400);
 return Buffer.concat(chunks);
}
async function jsonBody(req,max,validate){
 if(req.headers['content-type']!=='application/json')throw fault('VIEWER_BODY_INVALID',400);
 try{
  const raw=await body(req,max),value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  validate?.(value,raw.length);return value;
 }catch(e){
  throw e?.status?e:fault('VIEWER_BODY_INVALID',400);
 }
}
const comparator=key=>value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value)&&timingSafeEqual(Buffer.from(value),Buffer.from(key));
export function viewerSpaceOrigin(value){
 let u;
 try{u=new URL(value);}catch{throw Error('VIEWER_SPACE_ORIGIN_INVALID');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||
    u.origin!==binariSpace)
  throw Error('VIEWER_SPACE_ORIGIN_INVALID');
 return u.origin;
}
async function send(res,response,method){
 res.statusCode=response.status;
 for(const name of ['content-type','content-length','content-range','accept-ranges']){
  const v=response.headers.get(name);if(v!==null)res.setHeader(name,v);
 }
 if(method==='HEAD'||!response.body)return res.end();
 await pipeline(Readable.fromWeb(response.body),res);
}

export async function createViewer({root,space=binariSpace,mirror=null,codexClient=null,releaseCommit=null,storage=null,browserCategoryGapMs=30_000}={}){
 if(typeof root!=='string'||!isAbsolute(root)||resolve(root)!==root)throw Error('VIEWER_P2_ABSOLUTE_REQUIRED');
 const origin=viewerSpaceOrigin(space);
 const assets=viewerAssets(), guardKey=randomBytes(32).toString('hex'), validKey=comparator(guardKey);
 const receiver=storage??mirror??await openMirror(root);
 const replica=storage?.replica;
 const snapshots=storage?.snapshots;
 let snapshot=await snapshots?.read(origin)??null, backgroundLayers=null, documents=null;
 // A cold Viewer renders the verified saved projection immediately; only
 // sync waits for the yielded in-memory Story index to become complete.
 for(const category of documentSyncCategories)if(snapshot?.resources.includes(categorySyncPolicy(category).resource))void prepareStoryMemory(snapshot,{category}).catch(()=>{});
 const backgroundFingerprints=new WeakMap();
 const backgroundCatalogSha=value=>value?.files.find(row=>row.path===backgroundManifest)?.sha256;
 const backgroundSha=value=>{
  if(!value)return undefined;
  if(backgroundFingerprints.has(value))return backgroundFingerprints.get(value);
  const rows=value.files.filter(row=>row.path===backgroundManifest||
   row.path.startsWith('background-layers/')&&row.path.endsWith('/source.json'));
  const sha=rows.some(row=>row.path===backgroundManifest)?createHash('sha256').update(JSON.stringify(
   rows.map(row=>row.path+':'+row.sha256).sort())).digest('hex'):undefined;
  backgroundFingerprints.set(value,sha);return sha;
 };
 const documentSha=files=>{
  const rows=files.filter(row=>viewerDocumentFolders.includes(row.path.split('/')[0])).map(row=>row.path+':'+row.sha256).sort();
  return rows.length?createHash('sha256').update(JSON.stringify(rows)).digest('hex'):null;
 };
 let baseDocumentSha=snapshot?documentSha(snapshot.files):null;
 const catalogStatus=()=>{
  const current=backgroundLayers??snapshot,sha=backgroundCatalogSha(current),listing=backgroundSha(current),docs=documents?documents.sha:baseDocumentSha;
  return {...(sha?{backgroundCatalogSha:sha,backgroundListingSha:listing}:{}),...(docs?{documentCatalogSha:docs}:{})};
 };
 const clearSnapshot=()=>{snapshot=null;backgroundLayers=null;documents=null;baseDocumentSha=null;snapshots?.clear();};
 const commitSnapshot=value=>{
  if(!value){clearSnapshot();return;}
  // A temporary save error should not discard the complete in-memory projection.
  try{snapshots?.save(origin,value);}catch{/* Cold start falls back to Space. */}
  snapshot=value;documents=null;baseDocumentSha=documentSha(value.files);
  if(!value.resources.includes('cinematics')||backgroundSha(value)===backgroundSha(backgroundLayers))backgroundLayers=null;
 };
 // A legacy store can already have a fully usable local project even though
 // the first launch of this Viewer has no origin/permission sidecar yet.
 // Never infer authority from the disk: adopt only after Space authorizes
 // the fixed project and resource set. Revoke it through the usual handlers.
 const recoverGranted=async (grant,signal)=>{
  if(snapshot||!snapshots?.recoverGranted)return;
  try{
   const recovered=await snapshots.recoverGranted(grant,signal);
   if(recovered&&!signal?.aborted&&!snapshot)commitSnapshot(recovered);
  }catch{/* The regular folder sync can still reconstruct the projection. */}
 };
 const onManifest=manifest=>{
  if(snapshot?.resources.some(r=>!manifest.resources.includes(r)))clearSnapshot();
  if(!manifest.resources.includes('cinematics')){backgroundLayers=null;documents=null;}
 };
 const onBackgroundLayers=async (candidate,signal)=>{
  if(!snapshot||!candidate.resources.includes('cinematics')||!candidate.files.some(row=>row.path===backgroundManifest))return;
  // Validate the catalog shape before replacing the projection. The list
  // itself only emits items matching their pinned source hash.
  try{
   const url=new URL(backgroundRoute+'?projectId=binari','http://127.0.0.1');
   await (await localProjection({root,snapshot:candidate,url,method:'GET',replica})).json();
   if(!signal?.aborted&&snapshot)backgroundLayers=candidate;
  }catch{
   // Keep serving the old complete scope even if the unrelated full scan later finishes.
   if(!signal?.aborted&&snapshot&&backgroundSha(snapshot))backgroundLayers??=snapshot;
  }
 };
 const onDocuments=(candidate,signal)=>{
  if(signal?.aborted||!snapshot?.resources.includes('cinematics')||!candidate.resources.includes('cinematics'))return;
  const rows=[...snapshot.files.filter(row=>!candidate.folders.includes(row.path.split('/')[0])),...candidate.files];
  documents={...candidate,sha:documentSha(rows)};
 };
 const getSnapshot=()=>snapshot;
 const onStoryFolder=(candidate,signal)=>{
  const policy=documentSyncCategories.map(categorySyncPolicy).find(policy=>candidate[policy.stateKey]);
  if(!policy||signal?.aborted||!snapshot?.resources.includes(policy.resource))return;
  const {stateKey}=policy;
  // Publish the finished story folder without exposing partial sibling writes.
  const files=[...snapshot.files.filter(r=>!policy.folderFor(r.path)),...candidate.files];
  commitSnapshot({...snapshot,files,[stateKey]:candidate[stateKey]});
 };
 const sync=codexClient?null:createViewerSyncQueue(receiver,{replica,getSnapshot,onStoryFolder,onAuthorizedIndex:recoverGranted,categoryGapMs:browserCategoryGapMs,
  onFinish:value=>commitSnapshot(replica?value.snapshot:receiver.snapshot()),onAccessLost:clearSnapshot,onManifest,onBackgroundLayers,onDocuments});
 const browser=Boolean(sync&&replica);
 let state={state:'waiting'}, updating=false, submissions=0, lease=null, pauseId=null, pauseConfirmed=false;
 const releasePause=()=>{clearTimeout(lease);updating=false;pauseId=null;pauseConfirmed=false;(background??sync)?.resume();};
 const armPauseLease=()=>{clearTimeout(lease);lease=setTimeout(releasePause,120_000);lease.unref();};
 const background=codexClient&&backgroundViewerSync({mirror:receiver,replica,getSnapshot,onStoryFolder,remote:codexViewerRemote({origin,client:codexClient}),
  onSnapshot:commitSnapshot,onAuthorizedIndex:recoverGranted,onManifest,onBackgroundLayers,onDocuments,onState:v=>{state=v;}});

 const server=createServer(async(req,res)=>{
  for(const [k,v] of Object.entries(sourceHeaders))res.setHeader(k,v);
  const json=(status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(value));};
  try{
   const port=server.address()?.port;
   assertLoopbackRequest(req,port,req.method==='POST');
   if(!req.url?.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\'))throw fault('NOT_FOUND',404);
   const url=new URL(req.url,'http://127.0.0.1:'+port);
   const path=url.pathname,method=req.method;
   if(path.startsWith('/api/design-recommendation/')){
    const route=recommendationRoute(path,method,url.search);
    if(!route)throw fault('NOT_FOUND',404);
    if(!validKey(req.headers['x-ngs-viewer-key'])||!snapshot)throw fault('VIEWER_WRITE_DENIED',403);
    const answer=await relayDesignRecommendation(route,method==='POST'?await jsonBody(req,recommendationBodyLimit):undefined);
    return json(answer.status,answer.data);
   }
   if(path.startsWith('/puzzle-core/')){
    const asset=!url.search&&await servePuzzleCore(path,method);
    if(!asset)throw fault('NOT_FOUND',404);
    res.setHeader('Cache-Control',asset.headers.get('Cache-Control'));
    return await send(res,asset,method);
   }
   if(path==='/__viewer/config'&&method==='GET'&&!url.search)
    return json(200,{spaceOrigin:origin,guardKey,committed:snapshot!==null,...catalogStatus(),port,...(replica?{storage:'miniflare-r2'}:{}),...(background?{backend:'codex'}:browser?{backend:'browser'}:{}),...(releaseCommit?{releaseCommit}:{})});
   if((background||browser)&&path==='/__viewer/status'&&method==='GET'&&!url.search)
    return json(200,{...(background?state:sync.status()),committed:snapshot!==null,...catalogStatus()});
   // Offline session describes the previously verified local projection only.
   // It is not sent to Space and cannot authorize any request or live read.
   if(browser&&path==='/__viewer/local-session'&&method==='GET'&&!url.search){
    if(!snapshot)throw fault('VIEWER_SYNC_REQUIRED',503);
    return json(200,{backend:'space',state:'authenticated',readOnly:false,queueEnabled:true,
     workspaceReady:true,requestWritable:false,
     ...(snapshot.resources.includes('cinematics')?{mapReadEnabled:true}:{}),
     ...(snapshot.resources.includes('assembly')?{assemblyReadEnabled:true}:{}),
     csrfToken:'0'.repeat(64),contextId:'space.'+'0'.repeat(64)});
   }
   if(background&&path==='/__npcgen_session'&&method==='GET'&&!url.search){
    if(!snapshot)throw fault('VIEWER_SYNC_REQUIRED',503);
    // Prefer the current response shape; older deployed Space accepts only {}.
    let r;
    for(const workspaceProtocol of [6,5,4,3,2]){
     try{r=(await codexClient.tool('ngs_viewer_request_session',{workspaceProtocol}))?.structuredContent;}catch{}
     if(r&&r.status!==400)break;
    }
    if(!r||r.status===400)r=(await codexClient.tool('ngs_viewer_request_session',{}))?.structuredContent;
    if(r?.status!==200||r.data?.state!=='authenticated'||r.data?.backend!=='space')
     throw fault('VIEWER_CODEX_CONNECTION_REQUIRED',503);
    return json(200,{...r.data,csrfToken:'0'.repeat(64),contextId:'space.'+'0'.repeat(64)});
   }
   if(background&&path==='/api/requests'){
    if(method==='GET'){
     if(url.search&&[...url.searchParams.keys()].join(',')!=='queueId')throw fault('VIEWER_REQUEST_INVALID',400);
     const r=(await codexClient.tool('ngs_viewer_request_status',url.search?{queueId:url.searchParams.get('queueId')}:{}))?.structuredContent;
     if(r?.status!==200)throw fault('VIEWER_CODEX_CONNECTION_REQUIRED',503);
     return json(200,r.data);
    }
    if(method!=='POST'||url.search)throw fault('METHOD_NOT_ALLOWED',405);
    if(req.headers['x-npcgen-csrf']!=='0'.repeat(64)||req.headers['x-npcgen-frontend-context']!=='space.'+'0'.repeat(64))
     throw fault('VIEWER_WRITE_DENIED',403);
    const command=await jsonBody(req,Math.max(motionRequestMaxBytes,authoringPacketBytes),(value,bytes)=>{
     if(value?.requestType===motionPresetGenerateType){
      if(!validMotionPresetGenerate(value.payload))throw fault('NGS_MOTION_PRESET_GENERATE_PAYLOAD_INVALID',400);
     }else if(!sceneSaveCommand(value)&&bytes>64*1024)throw fault('VIEWER_REQUEST_INVALID',413);
    });
    if(updating)throw fault('VIEWER_UPDATE_IN_PROGRESS',409);
    submissions++;
    try{
     const result=await forwardViewerRequest(command,async payload=>{
      const reply=(await codexClient.tool('ngs_viewer_request_submit',{command:payload}))?.structuredContent;
      return {status:reply?.status,receipt:reply?.data};
     });
     return json(result.status,result.body);
    }finally{submissions--;}
   }
   if(path.startsWith('/__viewer/')&&method==='POST'){
    if(!validKey(req.headers['x-ngs-viewer-key']))throw fault('VIEWER_WRITE_DENIED',403);
    if(background||browser){
     const syncGate=background??sync;
     if(path==='/__viewer/update/pause'&&!url.search){
      const body=await jsonBody(req),id=body?.pauseId;
      const boundary=typeof id==='string'&&/^[a-f0-9]{32}$/u.test(id)&&Object.keys(body).length===1;
      if(!boundary&&(body===null||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length))
       throw fault('VIEWER_SYNC_INVALID',400);
      if(updating){
       if(!boundary||pauseId!==id)throw fault('VIEWER_UPDATE_BUSY',409);
      }else{
       if(submissions||!syncGate.pause({atFolderBoundary:boundary}))throw fault('VIEWER_UPDATE_BUSY',409);
       updating=true;pauseId=boundary?id:null;armPauseLease();
      }
      if(!syncGate.isPaused())return json(202,{paused:false,pending:true});
      if(!pauseConfirmed){pauseConfirmed=true;armPauseLease();}
      return json(200,{paused:true});
     }
     if(path==='/__viewer/update/resume'&&!url.search){
      const body=await jsonBody(req);
      if(pauseId!==null&&body?.pauseId!==pauseId)throw fault('VIEWER_UPDATE_BUSY',409);
      releasePause();return json(200,{paused:false});
     }
     if(updating)throw fault('VIEWER_UPDATE_IN_PROGRESS',409);
     if(background){
      if(path==='/__viewer/sync/now'&&!url.search){await jsonBody(req);void background.start();return json(202,{ok:true});}
      throw fault('NOT_FOUND',404);
     }
    }
    if(path==='/__viewer/sync/start'&&!url.search){
     const v=await jsonBody(req);
     if(!v||Object.keys(v).length!==0)throw fault('VIEWER_SYNC_INVALID',400);
     return json(202,sync.start());
    }
    if(path==='/__viewer/sync/poll'&&!url.search){
     const v=await jsonBody(req);
     if(!v||Object.keys(v).join(',')!=='id'||typeof v.id!=='string')throw fault('VIEWER_SYNC_INVALID',400);
     return json(200,{...sync.poll(v.id),committed:snapshot!==null,...catalogStatus()});
    }
    if(path==='/__viewer/sync/reply'){
     const q=url.searchParams,status=Number(req.headers['x-ngs-viewer-upstream-status']);
     if([...q.keys()].sort().join(',')!=='id,job'||!Number.isInteger(status)||status<200||status>599||
        req.headers['content-type']!=='application/octet-stream')throw fault('VIEWER_SYNC_INVALID',400);
     const bytes=await body(req);
     return json(200,sync.respond(q.get('id'),q.get('job'),{status,bytes,
      fileSize:req.headers['x-ngs-file-size'],fileSha256:req.headers['x-ngs-file-sha256'],fileOffset:req.headers['x-ngs-file-offset']}));
    }
    if(path==='/__viewer/disconnect'&&!url.search){await jsonBody(req);await sync.close();clearSnapshot();return json(200,{ok:true});}
    if(browser&&path==='/__viewer/sync/detach'&&!url.search){await jsonBody(req);await sync.close();return json(200,{ok:true});}
    throw fault('NOT_FOUND',404);
   }
   if(viewerReadRoute(path)){
    if(!['GET','HEAD'].includes(method))throw fault('METHOD_NOT_ALLOWED',405);
    if(!snapshot)throw fault('VIEWER_SYNC_REQUIRED',503);
    return await send(res,await localProjection({root,snapshot:path===backgroundRoute?(backgroundLayers??snapshot):snapshot,documents:path===backgroundRoute?null:documents,url,method,range:req.headers.range,openProject:receiver.openProject,replica}),method);
   }
   // Open saved flow links in the Viewer shell, which owns the approved Space bridge.
   if(path==='/content-flow-page.html'&&assets.has(path)&&['GET','HEAD'].includes(method)){
    const params=new URLSearchParams({projectId:url.searchParams.get('projectId')??'binari',catalogArea:'content-flow'});
    const item=url.searchParams.get('item');if(item)params.set('item',item);
    res.writeHead(302,{Location:'/?'+params});return res.end();
   }
   const asset=assets.get(path);
   if(!asset)throw fault('NOT_FOUND',404);
   if(!['GET','HEAD'].includes(method))throw fault('METHOD_NOT_ALLOWED',405);
   if(url.search&&path!=='/')throw fault('NOT_FOUND',404);
   res.setHeader('Content-Type',asset.type);res.end(method==='HEAD'?undefined:asset.body);
  }catch(e){
   if(res.headersSent){res.destroy();return;}
   const status=[400,401,403,404,405,409,413,416,423,429,502,503].includes(e?.status)?e.status:503;
   return json(status,{error:/^[A-Z0-9_]+$/u.test(e?.message??'')?e.message:'VIEWER_LOCAL_UNAVAILABLE'});
  }
 });
 if(background)server.on('listening',()=>void background.start());
 server.on('close',()=>{clearTimeout(lease);codexClient?.close();void (async()=>{await (background??sync)?.close();await receiver.close?.();})();});
 return server;
}

export function viewerOptions(args){
 if(args.length%2!==0||args.length<2||args.length>14)throw Error('VIEWER_ARGUMENTS');
 const pairs=new Map();
 for(let i=0;i<args.length;i+=2){
  if(pairs.has(args[i])||!['--p2','--port','--space','--codex-bin','--codex-mcp','--codex-socket','--codex-mode'].includes(args[i]))throw Error('VIEWER_ARGUMENTS');
  pairs.set(args[i],args[i+1]);
 }
 const root=pairs.get('--p2'),raw=pairs.get('--port')??String(viewerPort),port=Number(raw);
 if(typeof root!=='string'||!isAbsolute(root)||resolve(root)!==root||
    !/^[1-9][0-9]{3,4}$/u.test(raw)||!validViewerPort(port))throw Error('VIEWER_ARGUMENTS');
 const binary=pairs.get('--codex-bin'),server=pairs.get('--codex-mcp'),socket=pairs.get('--codex-socket'),mode=pairs.get('--codex-mode');
 if((binary||server||socket||mode)&&(!binary||!isAbsolute(binary)||!server||
    !/^[a-z0-9_.-]{1,160}$/iu.test(server)||socket&&!isAbsolute(socket)||mode&&!['stdio','proxy'].includes(mode)||mode==='stdio'&&socket))throw Error('VIEWER_CODEX_CONFIGURATION');
 return {root,port,space:viewerSpaceOrigin(pairs.get('--space')??binariSpace),
  ...(binary?{codex:{binary,server,...(socket?{socket}:{}),...(mode?{mode}:{})}}:{})};
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
 try{
  const {root,port,space,codex}=viewerOptions(process.argv.slice(2));
  const binary=codex?.binary??process.env.NGS_VIEWER_CODEX_BIN, mcp=codex?.server??process.env.NGS_VIEWER_CODEX_MCP_NAME;
  if(Boolean(binary)!==Boolean(mcp))throw Error('VIEWER_CODEX_CONFIGURATION');
  const codexClient=binary?codexViewerClient({binary,server:mcp,socket:codex?.socket??process.env.NGS_VIEWER_CODEX_SOCKET,mode:codex?.mode??process.env.NGS_VIEWER_CODEX_MODE}):null;
  let releaseCommit;
  try{const v=readFileSync(new URL('./runtime-commit.txt',import.meta.url),'utf8').trim();
   if(/^[0-9a-f]{40}$/u.test(v))releaseCommit=v;
  }catch{}
  const storage=await openViewerReplica(root,{create:true});
  const server=await createViewer({root,space,codexClient,releaseCommit,storage});
  server.on('error',error=>{console.error(error?.code==='EADDRINUSE'?'That Viewer port is already in use.':'Viewer startup failed.');process.exitCode=1;});
  const stop=()=>server.close();
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  server.listen(port,'127.0.0.1',()=>console.log('NGS Viewer: http://127.0.0.1:'+port));
 }catch(e){console.error(e?.message==='VIEWER_ARGUMENTS'?'Usage: npm start -- --p2 /absolute/local/P2 --port 5281 --space https://…chatgpt.site':e?.message??'Viewer startup failed.');process.exitCode=1;}
}
