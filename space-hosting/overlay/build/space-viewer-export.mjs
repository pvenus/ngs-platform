import {categoryForViewerRoute,documentSyncCategories,categorySyncPolicy,storySyncFolder,storyIndexQuery,validStoryFilePin} from './story-sync-index.mjs';
/** Read-only exports of committed replica objects to an authenticated team viewer. */
const projectId='binari';
const routes=new Set(['/viewer/bridge','/viewer/bridge.js','/api/viewer/manifest','/api/viewer/file','/api/viewer/story-sync/v1/index','/api/viewer/story-sync/v1/files','/api/viewer/concept-sync/v1/index','/api/viewer/concept-sync/v1/files']);
for(const category of documentSyncCategories){
 const policy=categorySyncPolicy(category);
 for(const verb of ['files','index'])routes.add('/api/viewer/'+policy.route+'/v1/'+verb);
}
const sizeMax=5*1024**4;
const chunkLimit=1024*1024;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const privateHeaders={
 'cache-control':'private, no-store','x-content-type-options':'nosniff',
 'cross-origin-resource-policy':'same-origin','referrer-policy':'no-referrer'
};
const htmlHeaders={...privateHeaders,'content-type':'text/html; charset=utf-8','cross-origin-opener-policy':'unsafe-none',
 'content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
const need=(valid,status=400,error='VIEWER_INVALID_REQUEST')=>{if(!valid)throw Object.assign(Error(error),{status});};
const problem=(status,error,extra={})=>Response.json({error},{status,headers:{...privateHeaders,...extra}});
const scopes=['project','concept','npcs','motion-presets','props','cinematics','assembly','audio','ui'];
const encoder=new TextEncoder();
const headerPaths=['project.json','icon.png'];
const cinematicDirectScope='cinematics/@root';
const backgroundDirectScope='cinematics/background-archive/@root';
const directRoot=folder=>[cinematicDirectScope,backgroundDirectScope,'concept','npcs','ui-assets','maps','actors','assemblies','titles'].includes(folder);
const realScope=folder=>folder===cinematicDirectScope?'cinematics':folder===backgroundDirectScope?'cinematics/background-archive':folder;
const versionedScope=/^cinematics\/(?:maps|assemblies)\/(?:meta|request\.official\.[a-f0-9]{64})$/u;
const productionScope=/^(?:(?:maps|assemblies)\/(?:meta|request\.official\.[a-f0-9]{64})|(?:titles|actors)\/[A-Za-z0-9][A-Za-z0-9._-]{0,127})$/u;
const layerScope=/^background-layers(?:\/(?:meta|background\.layers\.[a-f0-9]{64}))?$/u;
const storyScope=/^stories\/(?:directions|request\.official\.[a-f0-9]{64}(?:\/(?:overview|(?:chapters|dialogues|directions)(?:\/request\.official\.[a-f0-9]{64})?))?)$/u;
const itemScope=/^(?:scenes\/[a-f0-9]{64}|(?:concept|npcs|motion-presets|props|ui-assets)\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}|cinematics\/scenes\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}|cinematics\/background-archive\/(?:[a-f0-9]{64}|meta|sequences|@root)|ui\/(?:assets|titles)(?:\/[A-Za-z0-9][A-Za-z0-9._-]{0,127})?|cinematics\/(?:actors|assemblies|background-archive|maps|stories|character-designs|meta|scene-index|sources|results|sequences|@root))$/u;
const motionIndex='motion-presets/meta/content.json';
const oldMotionMetadata=/^motion-presets\/presets\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})\.json$/u;
const oldMotionAsset=/^motion-presets\/assets\/([a-f0-9]{64})\.mp4$/u;
const motionMetadata=/^motion-presets\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})\/metadata\.json$/u;
const motionDirection=/^motion-presets\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}\/directions\/(?:n|ne|e|se|s|sw|w|nw)\.mp4$/u;
function legacyMotionProjection(files){
 // Only old bare/flat requests receive aliases. There are no extra R2 objects,
 // and the current sync protocol never reads another preset's subtree.
 if(!files.some(row=>row.path===motionIndex))return files;
 const rows=new Map(files.filter(row=>!row.path.startsWith('motion-presets/')).map(row=>[row.path,row]));
 for(const row of files){
  const found=motionMetadata.exec(row.path);
  let path;
  if(found)path='motion-presets/presets/'+found[1]+'.json';
  else if(motionDirection.test(row.path)&&hash(row.sha256))path='motion-presets/assets/'+row.sha256+'.mp4';
  else continue;
  rows.set(path,{...row,path});
 }
 return [...rows.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
const backgroundIndex='cinematics/background-archive/meta/content.json';
const oldBackgroundSource=/^cinematics\/background-archive\/([a-f0-9]{64})\.(png|json)$/u;
const scopedBackgroundSource=/^cinematics\/background-archive\/([a-f0-9]{64})\/source\.(png|json)$/u;
function legacyBackgroundProjection(files){
 if(!files.some(row=>row.path===backgroundIndex))return files;
 const rows=new Map(files.filter(row=>row.path!==backgroundIndex&&!oldBackgroundSource.test(row.path)&&
  !scopedBackgroundSource.test(row.path)).map(row=>[row.path,row]));
 for(const row of files){
  const match=scopedBackgroundSource.exec(row.path);
  if(match){const path='cinematics/background-archive/'+match[1]+'.'+match[2];rows.set(path,{...row,path});}
 }
 return [...rows.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
const scopedLayout=search=>{
 if(!search.size)return undefined; // v1 compatibility, including installed copies.
 const layout=search.get('layout');
 const canonical=search.get('projectMeta')==='1';
 const extra=canonical?1:0;
 if(layout==='folder-list'){
  if(search.size===3+extra&&search.get('catalogScopes')==='3'&&search.get('actorScopes')==='1')return {discover:true,catalogScopes:3,canonical,actorScopes:true};
  if(search.size===1+extra)return {discover:true,canonical};
  if(search.size===2+extra&&search.get('catalogScopes')==='3')return {discover:true,catalogScopes:3,canonical};
  if(search.size===2+extra&&search.get('catalogScopes')==='2')return {discover:true,catalogScopes:2,canonical};
  if(search.size===2+extra&&search.get('catalogScopes')==='1')return {discover:true,catalogScopes:true,canonical};
  if(search.size===2+extra&&search.get('motionPresetScopes')==='1')return {discover:true,motionPresetScopes:true,canonical};
 }
 const folder=search.get('folder');
 need(layout==='folder'&&search.size===2+extra&&folder!==null&&
  (folder===''||canonical&&folder==='projectMeta'||/^[a-z][a-z0-9-]{0,63}$/u.test(folder)||itemScope.test(folder)||versionedScope.test(folder)||productionScope.test(folder)||folder==='maps/start-map-workspace'||layerScope.test(folder)||storyScope.test(folder)||storySyncFolder(folder)));
 return {folder,canonical};
};
const audioScope=['bgm','effect','tts'];
const audioAlias=path=>path.startsWith('audio/')&&audioScope.includes(path.split('/')[1])?path.slice(6):null;
const productionGrants=Object.freeze({titles:'ui','ui-assets':'ui',scenes:'cinematics','background-layers':'cinematics',assemblies:'assembly',maps:'cinematics',actors:'cinematics',bgm:'audio',effect:'audio',tts:'audio'});
const canList=(resources,folder)=>(Object.hasOwn(productionGrants,folder.split('/')[0])?resources.includes(productionGrants[folder.split('/')[0]]):ordinaryReadable(resources,folder));
const ordinaryReadable=(resources,folder)=>(['character-plans','stories','prop-documents'].includes(folder)||storyScope.test(folder)||storySyncFolder(folder))&&resources.includes('cinematics')||['info','projectMeta'].includes(folder)&&resources.includes('project')||
 ((folder==='cinematics'||folder==='cinematics/assemblies'||folder.startsWith('cinematics/assemblies/'))&&resources.includes('assembly'))||
 resources.includes(folder.split('/')[0])&&!['project','assembly','cinematics/assemblies'].includes(folder)&&!folder.startsWith('cinematics/assemblies/');
const headerFolder=async replica=>await replica.head('projectMeta/project.json')?'projectMeta/':
 await replica.head('info/project.json')?'info/':'';

export function viewerResource(path){
 if(typeof path!=='string'||!path.isWellFormed()||encoder.encode(path).length>980)return null;
 if(/^prop-documents\/request\.official\.[a-f0-9]{64}\/overview\/(?:metadata\.json|overview\.md)$/u.test(path))return 'cinematics';
 if(/^character-plans\/request\.official\.[a-f0-9]{64}\/(?:overview\/(?:metadata\.json|overview\.md)|plans\/request\.official\.[a-f0-9]{64}\/(?:metadata\.json|plan\.md))$/u.test(path))return 'cinematics';
 if(/^stories\/(?:request\.official\.[a-f0-9]{64}\/(?:metadata\.json|story\.md)|directions\/request\.official\.[a-f0-9]{64}\/(?:metadata\.json|source\.png))$/u.test(path))return 'cinematics';
 if(/^stories\/request\.official\.[a-f0-9]{64}\/(?:overview\/(?:metadata\.json|story\.md)|chapters\/request\.official\.[a-f0-9]{64}\/(?:metadata\.json|chapter\.md)|dialogues\/request\.official\.[a-f0-9]{64}\/(?:metadata\.json|dialogue\.md)|directions\/request\.official\.[a-f0-9]{64}\/(?:metadata\.json|source\.png))$/u.test(path))return 'cinematics';
 if(/^(?:(?:projectMeta|info)\/)?(?:project\.json|icon\.png)$/u.test(path))return 'project';
 const parts=path.split('/');
 if(parts.length<2||parts.length>64||parts.some(part=>!part||part.startsWith('.')||encoder.encode(part).length>255||
  /[\\\u0000-\u001f\u007f]/u.test(part)))return null;
 const root=parts[0];
 if(audioScope.includes(root))return 'audio';
 if(Object.hasOwn(productionGrants,root))return productionGrants[root];
 return root==='cinematics'&&parts[1]==='assemblies'?'assembly':
  scopes.includes(root)&&root!=='project'&&root!=='assembly'?root:null;
}
const sizeOK=size=>Number.isSafeInteger(size)&&size>=0&&size<=sizeMax;
const versionOK=(item,sha256)=>item?.customMetadata?.sha256===sha256&&sizeOK(item.size)&&
 typeof item.etag==='string'&&item.etag.length>0;
const actorOf=request=>{
 const userId=request.headers.get('oai-authenticated-user-id'),email=request.headers.get('oai-authenticated-user-email');
 return userId&&email&&userId.length<=200&&email.length<=320?{userId,email}:null;
};

function bridgePage(message,script=false){
 return '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NGS Viewer 연결</title>'+
 '<main><h1>NGS Viewer 연결</h1><p id="viewer-status">'+message+'</p>'+
 (script?'<button id="viewer-allow" type="button">이 로컬 Viewer 연결 허용</button>':'')+'</main>'+
 (script?'<script type="module" src="/viewer/bridge.js"></script>':'');
}
async function boundedBody(body,length){
 need(body&&typeof body.getReader==='function',503,'VIEWER_EXPORT_UNAVAILABLE');
 const bytes=new Uint8Array(length);const reader=body.getReader();let written=0;
 try{
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   need(value instanceof Uint8Array&&written+value.length<=length,503,'VIEWER_EXPORT_UNAVAILABLE');
   bytes.set(value,written);written+=value.length;
  }
  need(written===length,503,'VIEWER_EXPORT_UNAVAILABLE');
  return bytes;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

export async function spaceViewerResponse(request,{replica,authorizeParticipant,authorizeResource,bridgeScript}={}){
 const url=new URL(request.url),route=url.pathname;
 if(!routes.has(route))return null;
 try{
  const bridge=route.startsWith('/viewer/');
  need(request.method==='GET',405,'METHOD_NOT_ALLOWED');
  // Only navigation to the bridge HTML is cross-site; scripts and export API
  // requests must come from the same Space page. There are no CORS headers.
  const origin=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
  if(route!=='/viewer/bridge'){
   need((!origin||origin===url.origin)&&site!=='cross-site',403,'ORIGIN_FORBIDDEN');
  }else{
   need(!origin||origin===url.origin,403,'ORIGIN_FORBIDDEN');
   need(!request.headers.has('Sec-Fetch-Dest')||request.headers.get('Sec-Fetch-Dest')==='document',403,'ORIGIN_FORBIDDEN');
  }
  const user=actorOf(request);
  if(!user&&route==='/viewer/bridge')return new Response(bridgePage(
   '먼저 <a href="/" target="_blank" rel="noopener noreferrer">Space에서 로그인</a>한 뒤 로컬 Viewer에서 다시 연결하세요.'
  ),{status:401,headers:htmlHeaders});
  need(user,401,'SIGN_IN_REQUIRED');
  need(await authorizeParticipant?.(user)===true,403,'PROJECT_OR_RESOURCE_DENIED');
  const granted=async resource=>resource==='project'||resource==='audio'||
    await authorizeResource?.(user,projectId,resource==='motion-presets'?'npcs':resource==='ui'?'ui-assets':resource)===true;
  if(bridge){
   need(!url.search);
   if(route==='/viewer/bridge')return new Response(bridgePage('본인이 실행한 로컬 NGS Viewer에만 연결을 허용하세요. 접속한 Space 계정으로 팀 파일을 내려받고 정식 요청을 보낼 수 있게 됩니다.',true),{headers:htmlHeaders});
   need(typeof bridgeScript==='string',503,'VIEWER_EXPORT_UNAVAILABLE');
   return new Response(bridgeScript,{headers:{...privateHeaders,'content-type':'text/javascript; charset=utf-8'}});
  }
  need(replica,503,'VIEWER_EXPORT_UNAVAILABLE');
  const category=categoryForViewerRoute(route);
  const indexPolicy=categorySyncPolicy(category);
  const syncIndex=replica.documentSync?.[category]?.index??(category==='concept'?replica.conceptSyncIndex:category==='stories'?replica.storySyncIndex:null);
  const syncFiles=replica.documentSync?.[category]?.files??(category==='concept'?replica.conceptSyncFiles:category==='stories'?replica.storySyncFiles:null);
  if(indexPolicy&&route.endsWith('/files')){
    const q=url.searchParams,folder=q.get('folder'),pin=q.get('storyDigest');
    need(q.size===2&&indexPolicy.isFolder(folder)&&validStoryFilePin(pin));
    need(await granted(indexPolicy.resource),403,'PROJECT_OR_RESOURCE_DENIED');
    if(typeof syncFiles!=='function')return problem(404,'VIEWER_STORY_INDEX_UNAVAILABLE');
    const files=await syncFiles(folder,pin);
    if(!files)return problem(404,'VIEWER_STORY_INDEX_UNAVAILABLE');
    const resources=(await Promise.all(scopes.map(async r=>await granted(r)?r:null))).filter(Boolean);
    return Response.json({projectId,resources,files},{headers:privateHeaders});
   }
  if(indexPolicy&&route.endsWith('/index')){
    const base=storyIndexQuery(url.searchParams);
    need(base);
    need(await granted(indexPolicy.resource),403,'PROJECT_OR_RESOURCE_DENIED');
    if(typeof syncIndex!=='function')return problem(404,'VIEWER_STORY_INDEX_UNAVAILABLE');
    const index=await syncIndex(base);
    if(!index)return problem(404,'VIEWER_STORY_INDEX_UNAVAILABLE');
    return Response.json(index,{headers:privateHeaders});
   }
  if(route==='/api/viewer/manifest'){
   const layout=scopedLayout(url.searchParams);
   const resources=(await Promise.all(scopes.map(async r=>await granted(r)?r:null))).filter(Boolean);
   if(layout?.discover){
    const generic=layout.catalogScopes??false;
    const motion=(generic||layout.motionPresetScopes===true)&&resources.includes('motion-presets');
    const result=await replica.call('ngs_file_sync_folders',{scope:projectId,...(generic?{catalogScopes:generic}:motion?{motionPresetScopes:true}:{}),...(layout.actorScopes?{actorScopes:true}:{})});
    need(result?.scope===projectId&&Array.isArray(result.folders),503,'VIEWER_EXPORT_UNAVAILABLE');
    const list=layout.canonical?result.folders:result.folders.filter(f=>f!=='projectMeta');
    if(!layout.canonical&&result.folders.includes('projectMeta')&&!list.includes('info'))list.push('info');
    if(generic!==3&&list.some(folder=>audioScope.includes(folder))&&!list.includes('audio'))list.push('audio');
    const cinematic=generic&&resources.includes('cinematics')&&list.includes('cinematics/meta');
    const ui=generic&&(list.includes('ui/assets/meta')||list.includes('ui/titles/meta'));
    const bg=generic>=2&&cinematic&&list.includes('cinematics/background-archive/meta');
    const props=generic>=2&&list.includes('props/meta');
    const layers=generic===3&&resources.includes('cinematics')&&list.includes('background-layers/meta');
    const maps=generic===3&&list.includes('cinematics/maps/meta');
    const assemblies=generic===3&&list.includes('cinematics/assemblies/meta');
    const folders=list.filter(name=>canList(resources,name)&&(!Object.hasOwn(productionGrants,name.split('/')[0])||generic===3&&(name.split('/')[0]!=='actors'||layout.actorScopes===true))&&(generic===3||!audioScope.includes(name))&&(!['cinematics/actors','cinematics/character-designs'].includes(name)||layout.actorScopes===true)&&
     (!name.startsWith('motion-presets/')||motion&&list.includes('motion-presets/meta'))&&
     (!name.startsWith('cinematics/')||cinematic||layers&&layerScope.test(name)||generic===3&&['cinematics/actors','cinematics/character-designs'].includes(name)||(assemblies&&name.startsWith('cinematics/assemblies/')))&&(!name.startsWith('ui/')||ui)&&
     (!name.startsWith('cinematics/background-archive/')||bg)&&(!layerScope.test(name)||layers)&&(!name.startsWith('props/')||props)&&
     (!name.startsWith('cinematics/maps/')||maps)&&(!name.startsWith('cinematics/assemblies/')||assemblies));
    if(cinematic&&!folders.includes(cinematicDirectScope))folders.push(cinematicDirectScope);
    if(bg&&!folders.includes(backgroundDirectScope))folders.push(backgroundDirectScope);
    return Response.json({projectId,resources,folders},{headers:privateHeaders});
   }
   if(layout?.folder===''||layout?.folder==='info'&&!layout.canonical){
    // Old negotiated clients can still receive info/; flat and root-only
    // clients keep their original aliases. No additional R2 objects are made.
    const prefix=await headerFolder(replica);
    const output=layout.folder==='info'?'info/':'';
    const headers=prefix||!output?await Promise.all(headerPaths.map(async path=>{
     const item=await replica.head(prefix+path);
     return item?{path:output+path,sha256:item.customMetadata?.sha256,size:item.size}:null;
    })):[];
    return Response.json({projectId,resources,files:headers.filter(Boolean)},{headers:privateHeaders});
   }
   if(layout)need(canList(resources,layout.folder),403,'PROJECT_OR_RESOURCE_DENIED');
   const folder=layout?.folder, physical=realScope(folder), rootOnly=directRoot(folder);
   const inventory=layout?await replica.listWithSizes(folder,{rootOnly}):await replica.listWithSizes();
   // Older Viewers use nested audio aliases; physical canonical objects stay private to the same existing grant.
   if(folder==='audio'&&resources.includes('audio')){
    for(const audio of audioScope){
     const rows=await replica.listWithSizes(audio);
     const existing=new Set(inventory.map(item=>item.path));
     for(const row of rows){const path='audio/'+row.path;if(!existing.has(path))inventory.push({...row,path});}
    }
   }
   let files=inventory.filter(item=>resources.includes(viewerResource(item.path))&&
    (layout?item.path.startsWith(physical+'/')&&(!rootOnly||!item.path.slice(physical.length+1).includes('/')):!item.path.startsWith('info/')&&!item.path.startsWith('projectMeta/')));
   if(!layout){
    const keys=new Set(files.map(item=>item.path));
    files=files.flatMap(item=>audioScope.includes(item.path.split('/')[0])?(keys.has('audio/'+item.path)?[]:[{...item,path:'audio/'+item.path}]):[item]);
   }
   if(!layout||layout.folder==='motion-presets')files=legacyMotionProjection(files);
   if(!layout||layout.folder==='cinematics'||layout.folder==='cinematics/background-archive')files=legacyBackgroundProjection(files);
   if(!layout){
    // Older viewers only accept root metadata. Project new files onto their
    // old names without duplicating canonical objects or changing the grant.
    for(const path of headerPaths){
     const canonical=inventory.some(row=>row.path==='projectMeta/project.json')?'projectMeta/':
      inventory.some(row=>row.path==='info/project.json')?'info/':'';
     if(!canonical)continue;
     files=files.filter(row=>row.path!==path);
     const item=inventory.find(row=>row.path===canonical+path);
     if(item)files.push({...item,path});
    }
   }
   return Response.json({projectId,resources,files},{headers:privateHeaders});
  }
  const q=url.searchParams;
  const canonical=q.get('projectMeta')==='1';
  need([...q.keys()].sort().join(',')===(canonical?'offset,path,projectMeta,sha256':'offset,path,sha256'));
  const path=q.get('path'),sha256=q.get('sha256'),rawOffset=q.get('offset'),resource=viewerResource(path);
  need(resource&&hash(sha256)&&/^(?:0|[1-9][0-9]{0,15})$/u.test(rawOffset));
  need(await granted(resource),403,'PROJECT_OR_RESOURCE_DENIED');
  const offset=Number(rawOffset);
  need(sizeOK(offset));
  let physicalPath=path,info;
  const legacyName=!canonical&&path.startsWith('info/')?path.slice(5):path;
  if(headerPaths.includes(legacyName)){
   physicalPath=(await headerFolder(replica))+legacyName;
  }
  if(resource==='motion-presets'){
   const metadata=oldMotionMetadata.exec(path),asset=oldMotionAsset.exec(path);
   if((metadata||asset)&&await replica.head(motionIndex)){
    if(metadata)physicalPath='motion-presets/'+metadata[1]+'/metadata.json';
    else{
     need(asset[1]===sha256,409,'VIEWER_FILE_VERSION_CHANGED');
     const rows=await replica.listWithSizes('motion-presets');
     const row=rows.find(value=>motionDirection.test(value.path)&&value.sha256===sha256);
     need(row,404,'VIEWER_FILE_NOT_FOUND');
     physicalPath=row.path;
    }
   }
  }
  if(resource==='cinematics'){
   const background=oldBackgroundSource.exec(path);
   if(background&&await replica.head(backgroundIndex))
    physicalPath='cinematics/background-archive/'+background[1]+'/source.'+background[2];
  }
   const alias=audioAlias(path);
   if(alias&&(!await replica.head(physicalPath))&&await replica.head(alias))physicalPath=alias;
  info??=await replica.head(physicalPath);
  need(info,404,'VIEWER_FILE_NOT_FOUND');
  need(versionOK(info,sha256),409,'VIEWER_FILE_VERSION_CHANGED');
  need(info.size===0?offset===0:offset<info.size,416,'VIEWER_FILE_RANGE_INVALID');
  const length=Math.min(chunkLimit,info.size-offset);
  let bytes=null;
  if(length){
   const item=await replica.get(physicalPath,{onlyIf:{etagMatches:info.etag},range:{offset,length}});
   if(!versionOK(item,sha256)||item.etag!==info.etag||item.size!==info.size){
    await item?.body?.cancel().catch(()=>{});
    need(false,409,'VIEWER_FILE_VERSION_CHANGED');
   }
   bytes=await boundedBody(item.body,length);
  }
  return new Response(bytes,{headers:{...privateHeaders,'Content-Type':'application/octet-stream','Content-Length':String(length),
   'Content-Security-Policy':"sandbox; default-src 'none'",'x-ngs-file-size':String(info.size),
   'x-ngs-file-sha256':sha256,'x-ngs-file-offset':String(offset)}});
 }catch(e){
  const status=[400,401,403,404,405,409,416].includes(e?.status)?e.status:503;
  return problem(status,status===503?'VIEWER_EXPORT_UNAVAILABLE':e.message,status===405?{Allow:'GET'}:{});
 }
}
