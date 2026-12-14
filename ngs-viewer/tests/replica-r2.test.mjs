import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,realpath,rm,readdir,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {openViewerReplica} from '../lib/replica.mjs';
import {pullSpaceToObject} from '../lib/sync.mjs';
import {localProjection} from '../lib/projections.mjs';
const require=createRequire(new URL('../../ngs-local/local-miniflare/package.json',import.meta.url));
const installed=(()=>{try{return Boolean(require.resolve('miniflare'));}catch{return false;}})();
const digest=value=>createHash('sha256').update(value).digest('hex');
test('fresh Viewer uses real Miniflare and protects old paths if a move downloads incompletely',{skip:!installed},async t=>{
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-r2-'));
 const root=join(sandbox,'replica');
 const handle=await openViewerReplica(root,{create:true});
 t.after(async()=>{try{await handle.close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 const {replica}=handle;
 assert.deepEqual(await replica.list(),[]);
 let version=new Map([['project.json',Buffer.from('{"title":"비나리"}')],['cinematics/sources/old.png',Buffer.from('old')]]);
 let fault;
 const remote=async path=>{
  if(path==='/api/viewer/manifest')return {status:200,bytes:Buffer.from(JSON.stringify({projectId:'binari',resources:['project','cinematics'],
   files:[...version].map(([path,data])=>({path,size:data.length,sha256:digest(data)}))}))};
  const url=new URL(path,'https://test.invalid'),key=url.searchParams.get('path'),data=version.get(key);
  if(key===fault)return {status:503};
  const start=Number(url.searchParams.get('offset'));
  return {status:200,bytes:data.subarray(start),fileSize:String(data.length),fileSha256:digest(data),fileOffset:String(start)};
 };
 const sync=()=>pullSpaceToObject({replica,remote,parallelism:1});
 const first=await sync();
 assert.equal(first.failed,0);
 assert.equal(first.files,2);
 assert.ok(first.snapshot.version>0);
 const project=await localProjection({root,snapshot:first.snapshot,url:new URL('http://127.0.0.1/api/project-folders'),method:'GET',replica});
 assert.equal((await project.json()).projects[0].name,'비나리');
 version.delete('cinematics/sources/old.png');fault='cinematics/scenes/folder/source.png';version.set(fault,Buffer.from('new'));
 const broken=await sync();
 assert.equal(broken.failed,1);
 assert.equal(broken.snapshot,null);
 assert.ok(await replica.head('cinematics/sources/old.png'));
 fault=null;
 const retry=await sync();
 assert.equal(retry.failed,0);
 assert.equal(retry.removed,1);
 assert.equal(await replica.atVersion(retry.snapshot.version).head('cinematics/sources/old.png'),null);
 assert.ok(await replica.atVersion(first.snapshot.version).head('cinematics/sources/old.png'));
 assert.deepEqual((await readdir(root)).sort(),['miniflare-replica']);
});

test('mixed Space rollout keeps old Viewer alive and new Viewer migrates existing and fresh R2 stores without a full list',{skip:!installed},async t=>{
 const {spaceViewerResponse}=await import('../../space-hosting/overlay/build/space-viewer-export.mjs');
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-folder-r2-'));
 const [old,existing,fresh]=await Promise.all(['old','existing','fresh'].map(name=>openViewerReplica(join(sandbox,name),{create:true})));
 t.after(async()=>{try{await Promise.all([old,existing,fresh].map(x=>x.close()));}finally{await rm(sandbox,{recursive:true,force:true});}});
 const actor={'oai-authenticated-user-id':'team-editor','oai-authenticated-user-email':'team@sample.test'};
 const origin='https://binari.example.test',body=Buffer.from('{"title":"비나리"}');
 const icon=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,1]),Buffer.alloc(3*1024*1024,123)]);
 const version=new Map([['project.json',body],['icon.png',icon],['cinematics/scenes/here/data.txt',Buffer.from('data')]]);
 const head=key=>{const bytes=version.get(key);return bytes?{size:bytes.length,etag:digest(bytes),customMetadata:{sha256:digest(bytes)}}:null;};
 let full=0,seen=[],fault,retireAfterDiscovery=false;
 const source={
  call:(name,args)=>{
   assert.equal(name,'ngs_file_sync_folders');assert.equal(args.scope,'binari');assert.ok([2,3].includes(args.catalogScopes));
   const folders=[...new Set([...version.keys()].filter(p=>p.includes('/')).map(p=>p.split('/')[0]))];
   if(retireAfterDiscovery){
    retireAfterDiscovery=false;
    version.delete('project.json');version.delete('icon.png');
    version.set('info/project.json',body);version.set('info/icon.png',icon);
   }
   return {scope:'binari',folders};
  },
  listWithSizes:async folder=>{
   if(folder===undefined)full++;
   return [...version].filter(([path])=>!folder||path.startsWith(folder+'/')).map(([path,data])=>({path,size:data.length,sha256:digest(data)}));
  },
  head,get:async (path,{range:{offset,length}})=>{
   const bytes=version.get(path);
   return {...head(path),body:new Response(bytes.subarray(offset,offset+length)).body};
  }
 };
 const remote=async path=>{
  const u=new URL(path,origin);
  if(u.searchParams.get('layout')==='folder')seen.push(u.searchParams.get('folder'));
  if(u.searchParams.get('path')===fault)return {status:503};
  const response=await spaceViewerResponse(new Request(u,{headers:actor}),{replica:source,authorizeParticipant:async()=>true,authorizeResource:async(_,__,resource)=>resource==='cinematics'});
  return {status:response.status,bytes:Buffer.from(await response.arrayBuffer()),fileSize:response.headers.get('x-ngs-file-size'),
   fileSha256:response.headers.get('x-ngs-file-sha256'),fileOffset:response.headers.get('x-ngs-file-offset')};
 };
 const legacyRemote=async path=>{
  const out=await remote(path);
  if(path==='/api/viewer/manifest')assert.ok(JSON.parse(out.bytes).files.every(row=>!row.path.startsWith('info/')));
  return out;
 };
 const progress=[];
 const use=(replica,folderMode,api=remote)=>pullSpaceToObject({replica,remote:api,folderMode,parallelism:1,onProgress:item=>progress.push(item),
  sleep:async()=>{assert.equal(fault,'info/project.json');assert.ok(await replica.head('project.json'));fault=undefined;}});
 const project=async (replica,snapshot)=>(await (await localProjection({snapshot,url:new URL('http://127.0.0.1/api/project-folders'),method:'GET',replica})).json()).projects[0];
 const previous=await use(existing.replica,true);
 assert.equal((await project(existing.replica,previous.snapshot)).name,'비나리');
 assert.equal(full,0);
 // Canonical move precisely between folder discovery and the root pass.
 retireAfterDiscovery=true;
 const midway=await use(existing.replica,true);
 assert.equal((await project(existing.replica,midway.snapshot)).name,'비나리');
 assert.ok(await existing.replica.head('project.json'));
 assert.equal(await existing.replica.head('info/project.json'),null);
 // A failed new-header download retries the same folder and doesn't retire aliases prematurely.
 fault='info/project.json';seen=[];progress.length=0;
 const migrated=await use(existing.replica,true);
 assert.equal((await project(existing.replica,migrated.snapshot)).name,'비나리');
 assert.equal(await existing.replica.head('project.json'),null);
 assert.ok(await existing.replica.head('info/project.json'));
 assert.deepEqual(seen,['cinematics','info','info','','']);
 assert.ok(progress.some(x=>x.phase==='category-wait'&&x.folder==='info'&&x.completedFolders===1));
 assert.ok(progress.some(x=>x.phase==='retrying'&&x.folder==='info'&&x.retries===1&&x.error==='VIEWER_SPACE_HTTP_503'));
 assert.ok(progress.some(x=>x.phase==='transferring'&&x.folder==='info'&&x.totalFiles>0&&x.completedFiles===x.totalFiles));
 assert.deepEqual(progress.at(-1),{phase:'finalizing',completedFolders:3,totalFolders:3});
 const freshModern=await use(fresh.replica,true);
 assert.equal(freshModern.syncMode,'folders');
 assert.equal(freshModern.completedFolders,3);
 assert.equal((await project(fresh.replica,freshModern.snapshot)).name,'비나리');
 assert.equal(await fresh.replica.head('project.json'),null);
 assert.equal(full,0);
 const freshOld=await use(old.replica,false,legacyRemote);
 assert.ok(await old.replica.head('project.json'));
 assert.equal((await project(old.replica,freshOld.snapshot)).name,'비나리');
 assert.ok(full>0);
 // Canonical rollout to existing replicas, with stale physical info/ removed.
 version.delete('info/project.json');version.delete('info/icon.png');
 version.set('projectMeta/project.json',body);version.set('projectMeta/icon.png',icon);
 const established=await use(existing.replica,true);
 const row=await project(existing.replica,established.snapshot);
 assert.equal(row.name,'비나리');
 const iconRead=await localProjection({snapshot:established.snapshot,url:new URL(row.iconUrl,'http://127.0.0.1'),method:'GET',replica:existing.replica});
 assert.equal(iconRead.status,200);
 assert.deepEqual(Buffer.from(await iconRead.arrayBuffer()),icon);
 assert.ok(await existing.replica.head('projectMeta/project.json'));
 assert.equal(await existing.replica.head('info/project.json'),null);
 assert.equal(await existing.replica.head('project.json'),null);
 const flat=await use(old.replica,false,legacyRemote);
 assert.equal((await project(old.replica,flat.snapshot)).name,'비나리');
 assert.ok(await old.replica.head('project.json'));
 assert.equal(await old.replica.head('projectMeta/project.json'),null);
});

test('master concept item scopes list independently and publish their catalog last',{skip:!installed},async t=>{
 const {orderSyncScopes,scopeContains}=await import('../../ngs-local/sites/npcgen/build/folder-mcp-client.mjs');
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-concept-r2-'));
 const {replica,close}=await openViewerReplica(join(sandbox,'replica'),{create:true});
 t.after(async()=>{try{await close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 const current=new Map([['concept/metadata.json',Buffer.from('{}')],['concept/sections/world/content.md',Buffer.from('Old')],
  ['concept/character/content.md',Buffer.from('Character')],['concept/meta/content.json',Buffer.from('{}')],
  ['concept/world/content.md',Buffer.from('World')]]);
 const folders=()=>[...new Set([...current.keys()].map(path=>path.split('/').slice(0,path.split('/').length===2?1:2).join('/')))];
 let scopeCalls=[];
 const remote=async path=>{
  const u=new URL(path,'https://fixtures.invalid');
  const layout=u.searchParams.get('layout'),folder=u.searchParams.get('folder');
  if(layout==='folder-list')return {status:200,bytes:Buffer.from(JSON.stringify({projectId:'binari',resources:['project','concept'],folders:folders()}))};
  if(layout==='folder'){
   scopeCalls.push(folder);
   const files=[...current].filter(([p])=>scopeContains(p,folder)).map(([path,data])=>({path,sha256:digest(data),size:data.length}));
   return {status:200,bytes:Buffer.from(JSON.stringify({projectId:'binari',resources:['project','concept'],files}))};
  }
  const key=u.searchParams.get('path'),data=current.get(key),offset=Number(u.searchParams.get('offset'));
  return {status:200,bytes:data.subarray(offset),fileSize:String(data.length),fileSha256:digest(data),fileOffset:String(offset)};
 };
 const sync=()=>pullSpaceToObject({replica,remote,parallelism:1,folderMode:true,sleep:()=>{throw Error('failed folder')}});
 await sync();
 assert.deepEqual((await replica.call('ngs_file_sync_folders',{scope:'binari'})).folders,
   ['concept','concept/character','concept/meta','concept/sections','concept/world']);
 assert.ok(scopeCalls.lastIndexOf('concept/world')<scopeCalls.indexOf('concept/meta'));
 scopeCalls=[];
 current.delete('concept/metadata.json');current.delete('concept/sections/world/content.md');
 const wire=value=>Buffer.from(JSON.stringify(value));
 const marker=(id,title)=>wire({id,title,mode:'authored',sha256:digest(current.get('concept/'+id+'/content.md')),
   revision:123,savedAt:'fixture',lastRequestId:null});
 current.set('concept/world/metadata.json',marker('world','World soundtrack'));
 current.set('concept/character/metadata.json',marker('character','People'));
 current.set('concept/meta/content.json',wire({sectionIds:['world','character'],_sectionStorage:'item-metadata',
   _sectionOrderAuthoritative:true,document:{hierarchy:{schemaVersion:'npc-concept-groups.v1',
    groups:[{id:'group.sound',title:'Sound',categoryIds:['world']}],archivedCategoryIds:['character']}}}));
 const complete=await sync();
 assert.equal(complete.failed,0);assert.equal(complete.removed,2);
 assert.deepEqual((await replica.list('concept')).map(v=>v.path),[...current.keys()].sort());
 const sounds=await localProjection({snapshot:complete.snapshot,url:new URL('http://127.0.0.1/api/space/audio-concepts'),
  method:'GET',replica});
 assert.deepEqual(await sounds.json(),{concepts:[{id:'world',label:'World soundtrack'}]});
 assert.ok(scopeCalls.lastIndexOf('concept/world')<scopeCalls.indexOf('concept/meta'));
 const unchanged=await sync();
 assert.equal(unchanged.written,0);
 assert.deepEqual(orderSyncScopes(['cinematics','concept/world','concept/meta','concept','info']),
  ['cinematics','concept','concept/world','concept/meta','info']);
});

test('Viewer migrates motion folders individually, then retires only prior subtrees',{skip:!installed},async t=>{
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-motion-r2-'));
 const {replica,close}=await openViewerReplica(join(sandbox,'replica'),{create:true});
 t.after(async()=>{try{await close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 const resources=['project','motion-presets'];
 const legacy=new Map([['motion-presets/presets/walk.json',Buffer.from('document')],['motion-presets/assets/old.mp4',Buffer.from('clip')]]);
 const canonical=new Map([['motion-presets/walk/metadata.json',Buffer.from('document')],['motion-presets/walk/directions/n.mp4',Buffer.from('clip')],['motion-presets/meta/content.json',Buffer.from('index')]]);
 let current=legacy,scopes=[];
 const wrap=value=>({status:200,bytes:Buffer.from(JSON.stringify({projectId:'binari',resources,...value}))});
 const remote=async path=>{
  const u=new URL(path,'https://fixtures.invalid'),layout=u.searchParams.get('layout'),folder=u.searchParams.get('folder');
  if(layout==='folder-list'){
   if(current===legacy&&u.searchParams.has('motionPresetScopes'))return {status:400};
   const nested=current===canonical?['motion-presets/meta','motion-presets/walk']:[];
   return wrap({folders:['motion-presets',...nested]});
  }
  if(layout==='folder'){
   scopes.push(folder);
   return wrap({files:[...current].filter(([p])=>folder&&p.startsWith(folder+'/')).map(([path,data])=>({path,sha256:digest(data),size:data.length}))});
  }
  const data=current.get(u.searchParams.get('path')),offset=Number(u.searchParams.get('offset'));
  return {status:200,bytes:data.subarray(offset),fileSize:String(data.length),fileSha256:digest(data),fileOffset:String(offset)};
 };
 const sync=()=>pullSpaceToObject({replica,remote,parallelism:1,folderMode:true,sleep:()=>{throw Error('failed folder')}});
 await sync();
 assert.ok(scopes.includes('motion-presets'));scopes=[];
 current=canonical;
 const migrated=await sync();
 assert.equal(migrated.failed,0);assert.equal(migrated.removed,2);
 assert.ok(scopes.indexOf('motion-presets/walk')<scopes.indexOf('motion-presets/meta'));
 assert.ok(scopes.indexOf('motion-presets/meta')<scopes.indexOf('motion-presets/assets'));
 assert.ok(scopes.indexOf('motion-presets/meta')<scopes.indexOf('motion-presets/presets'));
 assert.ok(!scopes.includes('motion-presets'));
 assert.deepEqual((await replica.list('motion-presets')).map(r=>r.path),[...canonical.keys()].sort());
 current=legacy;scopes=[];await sync();
 assert.ok(!scopes.includes('motion-presets'));
 assert.deepEqual((await replica.list('motion-presets')).map(r=>r.path),[...canonical.keys()].sort());
});

test('Viewer publishes scene and two UI subgroup catalogs before legacy cinematic root cleanup',{skip:!installed},async t=>{
 const {scopeContains}=await import('../../ngs-local/sites/npcgen/build/folder-mcp-client.mjs');
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-layout-catalog-r2-'));
 const {replica,close}=await openViewerReplica(join(sandbox,'replica'),{create:true});
 t.after(async()=>{try{await close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 const resources=['project','cinematics','ui'];
 const legacy=new Map([
  ['cinematics/sources/old.png',Buffer.from('old')],
  ['cinematics/sequence-archive.json',Buffer.from('archive')],
  ['ui/assets/asset1/metadata.json',Buffer.from('asset')],
  ['ui/titles/title1/metadata.json',Buffer.from('title')],
 ]);
 const canonical=new Map([
  ['cinematics/scenes/scene1/source.png',Buffer.from('new')],
  ['cinematics/background-archive/sequences/background1/frame.png',Buffer.from('frame')],
  ['cinematics/meta/content.json',Buffer.from('cinematic index')],
  ...[...legacy].filter(([path])=>path.startsWith('ui/')),
  ['ui/assets/meta/content.json',Buffer.from('asset index')],
  ['ui/titles/meta/content.json',Buffer.from('title index')],
 ]);
 let current=legacy,seen=[];
 const wrap=value=>({status:200,bytes:Buffer.from(JSON.stringify({projectId:'binari',resources,...value}))});
 const remote=async path=>{
  const u=new URL(path,'https://fixtures.invalid'),layout=u.searchParams.get('layout'),folder=u.searchParams.get('folder');
  if(layout==='folder-list'){
   if(current===legacy&&u.searchParams.has('catalogScopes'))return {status:400};
   return wrap({folders:current===legacy?['cinematics','ui']:['cinematics','cinematics/@root',
    'cinematics/background-archive','cinematics/meta','cinematics/scenes/scene1','ui','ui/assets','ui/assets/asset1','ui/assets/meta','ui/titles','ui/titles/meta','ui/titles/title1']});
  }
  if(layout==='folder'){
   if(!seen.includes(folder))seen.push(folder);
   return wrap({files:[...current].filter(([p])=>scopeContains(p,folder)).map(([path,data])=>({path,sha256:digest(data),size:data.length}))});
  }
  const data=current.get(u.searchParams.get('path')),offset=Number(u.searchParams.get('offset'));
  return {status:200,bytes:data.subarray(offset),fileSize:String(data.length),fileSha256:digest(data),fileOffset:String(offset)};
 };
 const sync=()=>pullSpaceToObject({replica,remote,parallelism:1,folderMode:true,sleep:()=>{throw Error('failed folder')}});
 await sync();seen=[];current=canonical;
 const result=await sync();
 assert.equal(result.removed,2);
 // Sibling manifests may arrive in either order; catalog and cleanup still follow both.
 assert.deepEqual(seen.slice(0,2).sort(),['cinematics/background-archive','cinematics/scenes/scene1']);
 assert.deepEqual(seen.slice(2),['cinematics/meta','cinematics/sources','cinematics/@root',
  'ui/assets/asset1','ui/assets/meta','ui/titles/title1','ui/titles/meta','']);
 assert.deepEqual((await replica.list()).map(r=>r.path),[...canonical.keys()].sort());
});

test('R2 Viewer rests between top-level folders, then waits five minutes after an unchanged pass',{skip:!installed},async t=>{
 const {backgroundViewerSync}=await import('../lib/background.mjs');
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-sync-pace-'));
 const handle=await openViewerReplica(join(sandbox,'replica'),{create:true});
 const trace=[],timers=[],snapshots=[],resources=['project','concept','npcs'];
 const remote=async path=>{
  const q=new URL(path,'https://fixtures.invalid').searchParams,folder=q.get('folder');
  const common={projectId:'binari',resources};
  const manifest=q.get('layout')==='folder-list'?{...common,folders:['npcs/sample','concept/b','concept/a']}:{...common,files:[]};
  if(folder!==null)trace.push(folder);
  return {status:200,bytes:Buffer.from(JSON.stringify(manifest))};
 };
 const bg=backgroundViewerSync({replica:handle.replica,remote,onSnapshot:x=>snapshots.push(x),
  sleep:async ms=>trace.push(ms),schedule:(fn,ms)=>{const timer={fn,ms};timers.push(timer);return timer;},cancel:()=>{}});
 t.after(async()=>{try{await bg.close();await handle.close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 await bg.start();
 assert.deepEqual(trace.slice(0,2).sort(),['concept/a','concept/b']);
 assert.deepEqual(trace.slice(2),[30_000,'npcs/sample',30_000,'']);
 assert.equal(timers.length,1);assert.equal(timers[0].ms,300_000);
 assert.equal(snapshots.length,1);assert.deepEqual(snapshots[0].files,[]);
 trace.length=0;
 assert.equal(trace.length,0);
 await timers[0].fn();
 assert.deepEqual(trace.slice(0,2).sort(),['concept/a','concept/b']);
 assert.deepEqual(trace.slice(2),[30_000,'npcs/sample',30_000,'']);
 assert.equal(timers.at(-1).ms,300_000);
});

test('browser restores an R2 snapshot, upgrades existing caches before the folder pass, and respects explicit revocation',{skip:!installed},async t=>{
 const {createViewer,binariSpace}=await import('../viewer.mjs');
 const {checkedRelay,relayFetch}=await import('../../space-hosting/overlay/build/space-viewer-bridge.mjs');
 const {spaceViewerResponse}=await import('../../space-hosting/overlay/build/space-viewer-export.mjs');
 const disk=await mkdtemp(join(await realpath(tmpdir()),'viewer-browser-private-'));
 const root=join(disk,'replica');
 let storage,server,released,origin,conf;
 const startViewer=async()=>{
  storage=await openViewerReplica(root,{create:true});
  const opened=storage;
  let closed;
  released=new Promise(resolve=>{closed=resolve;});
  server=await createViewer({root,storage:{...opened,async close(){try{await opened.close();}finally{closed();}}},browserCategoryGapMs:0});
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  origin='http://127.0.0.1:'+server.address().port;
  conf=await (await local('/__viewer/config')).json();
 };
 const stopViewer=async()=>{const live=server;server=null;await new Promise(resolve=>live.close(resolve));await released;};
 const local=(path,init)=>fetch(origin+path,init);
 const p=(action,value,extra={})=>local('/__viewer/'+action,{method:'POST',headers:{Origin:origin,'x-ngs-viewer-key':conf.guardKey,
  'Content-Type':'application/json',...extra},body:value instanceof Uint8Array?value:JSON.stringify(value)});
 t.after(async()=>{try{if(server)await stopViewer();}finally{await rm(disk,{recursive:true,force:true});}});
 await startViewer();
 assert.equal(conf.backend,'browser');assert.equal(conf.committed,false);
 assert.equal((await local('/api/project-folders')).status,503);
 const source=new Map([['projectMeta/project.json',Buffer.from('{"title":"비나리"}')],['npcs/npc.a/metadata.json',Buffer.from('{"id":"npc.a"}')]]);
 const file=key=>{const b=source.get(key);return b?{size:b.length,etag:digest(b),customMetadata:{sha256:digest(b)}}:null;};
 const actor={'oai-authenticated-user-id':'team-fixture','oai-authenticated-user-email':'team@example.test'};
 const {scopeContains}=await import('../../ngs-local/sites/npcgen/build/folder-mcp-client.mjs');
 const uploaded=[];
 let granted=true,formalCount=0,seen=[],backgroundFolders=[];
 const request=async(url,init)=>{
  assert.equal(url.origin,binariSpace);
  assert.equal(init.credentials,'same-origin');
  const headers=new Headers(init.headers);for(const [k,v] of Object.entries(actor))headers.set(k,v);
  if(url.pathname==='/__npcgen_session')return Response.json({state:'authenticated',backend:'space',requestWritable:true,
   csrfToken:'fixture-site-csrf',contextId:'fixture-context'});
  if(url.pathname==='/api/requests'){
   formalCount++;assert.equal(init.headers.get('x-npcgen-csrf'),'fixture-site-csrf');uploaded.push(JSON.parse(init.body));
   return Response.json({queueId:'fixture',status:'queued'},{status:202});
  }
  return spaceViewerResponse(new Request(url,{headers,method:init.method}),{
   authorizeParticipant:async()=>granted,authorizeResource:async(_,__,r)=>r==='npcs'||r==='cinematics',
   replica:{head:async key=>file(key),get:async (key,{range:{offset,length}})=>({...file(key),body:new Response(source.get(key).subarray(offset,offset+length)).body}),
    call:async()=>({scope:'binari',folders:['projectMeta','npcs','npcs/npc.a',...backgroundFolders]}),
    listWithSizes:async folder=>{
     assert.notEqual(folder,undefined,'whole-project manifest was unexpectedly used');
     return [...source].filter(([path])=>scopeContains(path,folder)).map(([path,b])=>({path,size:b.length,sha256:digest(b)}));
    }}});
 };
 const run=async({beforeFirstFolder,beforeFolder}={})=>{
  const start=await p('sync/start',{});assert.equal(start.status,202);
  const {id}=await start.json();
  let checked=false;
  for(let i=0;i<200;i++){
   const result=await (await p('sync/poll',{id})).json();
   if(result.state!=='running')return result;
   for(const job of result.jobs){
    seen.push(job.path);
    if(beforeFirstFolder&&!checked&&new URL(job.path,binariSpace).searchParams.get('layout')==='folder'){
     checked=true;await beforeFirstFolder(result);
    }
    await beforeFolder?.(new URL(job.path,binariSpace).searchParams.get('folder'),result);
    const spec=checkedRelay({path:job.path,method:'GET'},binariSpace);
    assert.ok(spec,job.path);
    const reply=await relayFetch(spec,request), raw=new Uint8Array(await reply.arrayBuffer());
    const headers={'Content-Type':'application/octet-stream','x-ngs-viewer-upstream-status':String(reply.status)};
    for(const name of ['x-ngs-file-size','x-ngs-file-sha256','x-ngs-file-offset'])if(reply.headers.has(name))headers[name]=reply.headers.get(name);
    assert.equal((await p('sync/reply?'+new URLSearchParams({id,job:job.id}),raw,headers)).status,200);
   }
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  throw Error('browser relay never settled');
 };
 const initial=await run();assert.equal(initial.state,'completed',JSON.stringify(initial));
 assert.equal(initial.result.syncMode,'folders');assert.equal(initial.result.changed,2);
 assert.ok(seen.some(x=>x.includes('layout=folder-list'))&&seen.some(x=>x.includes('folder=npcs%2Fnpc.a')));
 assert.equal((await (await local('/api/project-folders')).json()).projects[0].name,'비나리');
 const sent={requestType:'fixture.create',idempotencyKey:'one',payload:{projectId:'binari'}};
 const write=checkedRelay({path:'/api/requests',method:'POST',headers:{'content-type':'application/json','x-npcgen-csrf':'0'.repeat(64),
  'x-npcgen-frontend-context':'space.'+'0'.repeat(64)},body:JSON.stringify(sent)},binariSpace);
 assert.equal((await relayFetch(write,request)).status,202);
 assert.equal(formalCount,1);assert.deepEqual(uploaded,[sent]);
 assert.equal((await p('sync/detach',{})).status,200);
 assert.equal((await local('/api/project-folders')).status,200);
 assert.equal((await (await local('/__viewer/local-session')).json()).requestWritable,false);
 assert.equal((await local('/api/requests',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,404);
 // Simulate an upgrade from the older Viewer: preserve only the on-disk
 // R2/D1 replica, since the legacy binary did not write a scope sidecar.
 await stopViewer();
 await unlink(join(root,'miniflare-replica','verified-snapshot.json'));
 await startViewer();
 assert.equal(conf.committed,false);
 assert.equal((await local('/api/project-folders')).status,503,'legacy disk does not authorize a private read by itself');
 let readBeforeFolder=false;
 const upgraded=await run({beforeFirstFolder:async progress=>{
  assert.equal(progress.state,'running');
  assert.equal(progress.committed,true);
  assert.equal(progress.progress.completedFolders,0);
  assert.equal((await (await local('/api/project-folders')).json()).projects[0].name,'비나리');
  assert.equal((await (await local('/__viewer/local-session')).json()).requestWritable,false);
  readBeforeFolder=true;
 }});
 assert.equal(readBeforeFolder,true);
 assert.equal(upgraded.state,'completed');
 const trafficBeforeRestart=seen.length;
 await stopViewer();await startViewer();
 assert.equal(conf.committed,true);
 assert.deepEqual(await (await local('/__viewer/status')).json(),{state:'waiting',committed:true});
 assert.equal((await (await local('/api/project-folders')).json()).projects[0].name,'비나리');
 assert.equal((await (await local('/__viewer/local-session')).json()).requestWritable,false);
 assert.equal((await local('/api/audio-workspace?projectId=binari&kind=tts')).status,200);
 const next=await p('sync/start',{});assert.equal(next.status,202);
 assert.equal((await local('/api/project-folders')).status,200,'reconnecting must not hide verified reads');
 assert.equal((await p('sync/detach',{})).status,200);
 assert.equal((await local('/api/project-folders')).status,200,'a closed browsing window must not hide verified reads');
 assert.equal(seen.length,trafficBeforeRestart,'cached project should open before any Space traffic');
 // A new layer set becomes visible with the entire scoped catalog verified,
 // while an unrelated folder is still waiting and the full snapshot is old.
 const backgroundUrl='/api/background-layers?projectId=binari';
 assert.deepEqual((await (await local(backgroundUrl)).json()).sets,[]);
 const base='background-layers',bundleId='background.layers.'+'a'.repeat(64),bundle=base+'/'+bundleId;
 backgroundFolders=['cinematics',base,bundle,base+'/meta'];
 const art=Buffer.alloc(80,12),layers=[{id:'far',role:'far',direction:'원경'},{id:'whole-ground',role:'middle',direction:'지면'},{id:'whole-props',role:'near',direction:'프랍'}];
 const set={id:bundleId,title:'Viewer 신규 숲길',scene:'검증용',revision:1,publishedAt:1,layers,assets:[
  {id:'original',role:'original'},...layers.map(({id,role})=>({id,role}))
 ].map(asset=>({...asset,bytes:art.length,sha256:digest(art)}))};
 const data=Buffer.from(JSON.stringify(set)),catalog=Buffer.from(JSON.stringify({
  schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[bundleId],entries:{[bundleId]:{sha256:digest(data)}}
 }));
 source.set(bundle+'/source.json',data);source.set(bundle+'/'+digest(art)+'.png',art);
 source.set(base+'/meta/content.json',catalog);
 source.set('projectMeta/project.json',Buffer.from('{"title":"전체 동기화 이후"}'));
 const ordered=[];
 const initialized=await run({beforeFolder:async (folder,step)=>{
  if(folder===null||ordered.includes(folder))return;
  ordered.push(folder);
  if(folder==='npcs/npc.a'){
   assert.equal(step.state,'running');
   assert.equal(step.backgroundCatalogSha,digest(catalog));
   assert.deepEqual((await (await local(backgroundUrl)).json()).sets,[set]);
   const image=await local(backgroundUrl+'&assetSha256='+digest(art));
   assert.deepEqual(Buffer.from(await image.arrayBuffer()),art);
   assert.equal((await (await local('/api/project-folders')).json()).projects[0].name,'비나리');
  }
 }});
 assert.equal(initialized.state,'completed');
 assert.deepEqual(ordered.slice(0,2),[bundle,base+'/meta']);
 assert.equal((await (await local('/api/project-folders')).json()).projects[0].name,'전체 동기화 이후');
 granted=false;
 const denied=await run();assert.equal(denied.error,'VIEWER_SPACE_ACCESS_LOST');
 assert.equal((await local('/api/project-folders')).status,503);
 assert.ok(await storage.replica.head('projectMeta/project.json'));
 await stopViewer();await startViewer();
 assert.equal(conf.committed,false);
 assert.equal((await local('/api/project-folders')).status,503);
 assert.ok(await storage.replica.head('projectMeta/project.json'));
});

test('parallel folder reads recover discovery, cap concurrency and release a retry slot without publishing an incomplete snapshot',{skip:!installed,timeout:15000},async t=>{
 const {storyManifestDigest}=await import('../../ngs-local/sites/npcgen/build/story-sync-index.mjs');
 const {scopeContains}=await import('../../ngs-local/sites/npcgen/build/folder-mcp-client.mjs');
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-parallel-r2-'));
 const {replica,close}=await openViewerReplica(join(sandbox,'replica'),{create:true});
 t.after(async()=>{try{await close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 const folders=['stories','character-plans','prop-documents','concept/a','concept/b','concept/c','concept/d','concept/meta'];
 const resources=['project','cinematics','concept'];
 const story='stories/request.official.'+'a'.repeat(64)+'/overview/story.md';
 const documentPath=folder=>folder==='stories'?story:folder+'/request.official.'+'b'.repeat(64)+'/overview/overview.md';
 const data=new Map(folders.map(f=>[folders.indexOf(f)<3?documentPath(f):f+'/sample.md',Buffer.from(f)]));
 const storyFolder=story.split('/').slice(0,2).join('/');
 data.set(storyFolder+'/overview/metadata.json',Buffer.from('{}'));
 const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
 const compared=new Set(),seen=new Map(),events=[],retryGate=deferred();
 const both=deferred();
 let discovery=0,active=0,maxActive=0,chunkActive=0,maxChunks=0,oldSha;
 const json=value=>({status:200,bytes:Buffer.from(JSON.stringify(value))});
 const manifest=(files)=>json({projectId:'binari',resources,files});
 const remote=async path=>{
  const u=new URL(path,'https://example.invalid'),q=u.searchParams,layout=q.get('layout'),folder=q.get('folder');
  if(layout==='folder-list'){
   if(++discovery===1)throw Error('VIEWER_SPACE_READ_TIMEOUT');
   if(discovery===2)return {status:429};
   return json({projectId:'binari',resources,folders});
  }
  const supported={
   'story-sync':'stories','character-sync':'character-plans','prop-document-sync':'prop-documents',
  };
  const kind=supported[u.pathname.split('/')[3]];
  if(kind){
   const candidate=documentPath(kind).split('/').slice(0,2).join('/');
   const rows=[...data].filter(([p])=>p.startsWith(candidate+'/')).map(([path,body])=>({path,sha256:digest(body),size:body.length}));
   if(u.pathname.endsWith('/index'))return json({cursor:'1',sha256:digest(kind),reset:true,folders:[{path:candidate,sha256:storyManifestDigest(digest,rows)}]});
   return manifest(rows);
  }
  if(u.pathname.endsWith('/concept-sync/v1/index'))return {status:404};
  if(layout==='folder'){
   active++;maxActive=Math.max(active,maxActive);
   try{
    seen.set(folder,(seen.get(folder)??0)+1);
    if(folder==='concept/a'&&seen.get(folder)===1)return {status:503};
    if(['concept/b','concept/c','concept/d'].includes(folder)&&seen.get(folder)===1){
     compared.add(folder);
     if(compared.size===3)both.resolve();
     await both.promise;
    }
    if(folder==='concept/meta')assert.ok(events.includes('retry-released'));
    if(folder?.startsWith('concept/'))assert.ok(events.includes('documents'));
    return manifest([...data].filter(([path])=>scopeContains(path,folder)).map(([path,body])=>({path,sha256:digest(body),size:body.length})));
   }finally{active--;}
  }
  const key=q.get('path'),body=data.get(key);
  chunkActive++;maxChunks=Math.max(maxChunks,chunkActive);
  try{
   await new Promise(r=>setImmediate(r));
   if(key==='concept/d/sample.md'&&seen.get('concept/d')===1){events.push('retry-released');retryGate.resolve();}
   return {status:200,bytes:body,fileOffset:'0',fileSize:String(body.length),fileSha256:digest(body)};
  }finally{chunkActive--;}
 };
 const progress=[];
 const result=await pullSpaceToObject({replica,remote,folderMode:true,parallelism:2,sourceParallelism:1,
  onProgress:item=>progress.push(item),
  sleep:async()=>{if(discovery>=3)await retryGate.promise;},
  onDocuments:async candidate=>{
   assert.deepEqual(new Set(candidate.folders),new Set(folders.slice(0,3)));
   assert.equal(candidate.files.length,4);
   oldSha=(await replica.atVersion(candidate.version).head(story)).customMetadata.sha256;
   events.push('documents');
  }});
 assert.equal(discovery,3);
 assert.deepEqual(progress.filter(p=>p.phase==='discovering').map(p=>p.error),['VIEWER_SPACE_READ_TIMEOUT','VIEWER_SPACE_HTTP_429']);
 assert.equal(maxActive,3);
 assert.equal(maxChunks,1);
 assert.ok(events.includes('retry-released'));
 assert.equal(result.snapshot.files.length,data.size);
 assert.equal(result.snapshot.files.find(r=>r.path===story).sha256,oldSha);
});

test('folder discovery never retries a denied read',{skip:!installed},async()=>{
 let calls=0;
 await assert.rejects(pullSpaceToObject({replica:{},folderMode:true,
  remote:async()=>{calls++;return {status:403,bytes:Buffer.from('{}')};},
  sleep:()=>assert.fail('an authorization denial is not a read retry')}),{message:'VIEWER_SPACE_HTTP_403'});
 assert.equal(calls,1);
});

test('Story folder delta does no root comparison and persists independent pins',{skip:!installed},async t=>{
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-story-delta-'));
 const handle=await openViewerReplica(join(sandbox,'replica'),{create:true});
 t.after(async()=>{try{await handle.close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 const {storyManifestDigest}=await import('../../ngs-local/sites/npcgen/build/story-sync-index.mjs');
 const {pullStoriesOnly}=await import('../lib/sync.mjs');
 const {replica,snapshots}=handle;
 const origin='https://binari.example.test',resources=['project','cinematics'];
 const A='stories/request.official.'+'a'.repeat(64),B='stories/request.official.'+'b'.repeat(64);
 const media=A+'/directions/request.official.'+'c'.repeat(64)+'/source.png';
 const inventory=new Map([['projectMeta/project.json',Buffer.from('{"title":"비나리"}')],[media,Buffer.from('unchanged image')]]);
 for(const folder of [A,B])for(const [name,body] of [['metadata.json','{}'],['story.md','# original']])
  inventory.set(folder+'/overview/'+name,Buffer.from(body));
 const rows=(folder,documents=false)=>[...inventory].filter(([p])=>p.startsWith(folder+'/')&&(!documents||p!==media)).map(([path,bytes])=>({path,sha256:digest(bytes),size:bytes.length}));
 const groups=folders=>folders.map(path=>({path,sha256:storyManifestDigest(digest,rows(path,true))}));
 let current='1',changed=[A,B],snapshot,requests=[];
 const remote=async path=>{
  requests.push(path);
  const q=new URL(path,origin).searchParams,json=body=>({status:200,bytes:Buffer.from(JSON.stringify(body))});
  if(q.get('layout')==='folder-list')return json({projectId:'binari',resources,folders:['stories','projectMeta']});
  if(new URL(path,origin).pathname.endsWith('/story-sync/v1/index'))return json({cursor:current,sha256:digest(current),reset:!q.has('since'),
   folders:groups(q.get('since')===current?[]:q.has('since')?changed:[A,B])});
  if(q.get('layout')==='folder'||new URL(path,origin).pathname.endsWith('/story-sync/v1/files'))return json({projectId:'binari',resources,files:rows(q.get('folder'),new URL(path,origin).pathname.endsWith('/story-sync/v1/files'))});
  const p=q.get('path'),bytes=inventory.get(p),offset=Number(q.get('offset'));
  return {status:200,bytes:bytes.subarray(offset),fileSize:String(bytes.length),fileSha256:digest(bytes),fileOffset:String(offset)};
 };
 const getSnapshot=()=>snapshot;
 const apply=async result=>{snapshot={...snapshot,files:[...snapshot.files.filter(r=>!r.path.startsWith('stories/')||r.path===media),...result.files],storySync:result.storySync};};
 const first=await pullSpaceToObject({folderMode:true,replica,remote,getSnapshot,onStoryFolder:()=>{}});
 snapshot=first.snapshot;assert.ok(snapshot.files.some(row=>row.path===media));assert.equal(snapshot.storySync.token.cursor,'1');
 snapshots.save(origin,snapshot);
 snapshot=await snapshots.read(origin);assert.equal(snapshot.storySync.token.cursor,'1');
 requests=[];
 await pullStoriesOnly({replica,remote,getSnapshot,onStoryFolder:apply});
 assert.equal(requests.length,1);assert.match(requests[0],/story-sync\/v1\/index/);
 inventory.set(B+'/overview/story.md',Buffer.from('# edited'));current='2';changed=[B];requests=[];
 await pullStoriesOnly({replica,remote,getSnapshot,onStoryFolder:apply});
 assert.equal(requests.some(path=>new URL(path,origin).searchParams.get('folder')==='stories'),false);
 const transfers=requests.filter(path=>path.startsWith('/api/viewer/file?')).map(path=>new URL(path,origin).searchParams.get('path'));
 assert.deepEqual(transfers,[B+'/overview/story.md']);
 assert.ok(requests.some(path=>new URL(path,origin).pathname.endsWith('/story-sync/v1/files')));
 assert.ok(snapshot.storySync.folders[B].version>snapshot.storySync.folders[A].version);
 assert.equal(snapshot.storySync.token.cursor,'2');
 // A metadata removal does not require touching its neighbouring Markdown.
 inventory.delete(B+'/overview/metadata.json');current='3';changed=[B];requests=[];
 const single=await pullStoriesOnly({replica,remote,getSnapshot,onStoryFolder:apply});
 assert.equal(single.failed,0);
 assert.equal(single.removed,1);
 assert.equal(requests.some(path=>path.startsWith('/api/viewer/file?')),false);
 assert.deepEqual(snapshot.files.filter(r=>r.path.startsWith(B+'/')).map(r=>r.path),[B+'/overview/story.md']);
 assert.equal(snapshot.storySync.token.cursor,'3');
 requests=[];
 for(const status of [404,503]){
  const withoutIndex=await pullSpaceToObject({folderMode:true,replica,getSnapshot,
   remote:async path=>new URL(path,origin).pathname.endsWith('/story-sync/v1/index')?{status}:remote(path)});
  assert.equal(withoutIndex.failed,1);
  assert.ok(withoutIndex.snapshot.files.some(row=>row.path===media));
  assert.ok((await replica.head(media)));
  assert.equal(withoutIndex.snapshot.storySync.token.cursor,'3');
  assert.equal(withoutIndex.snapshot.files.filter(r=>r.path.startsWith('stories/')).length,4);
  assert.ok(requests.some(path=>new URL(path,origin).searchParams.get('folder')==='projectMeta'));
  assert.equal(requests.some(path=>new URL(path,origin).searchParams.get('folder')==='stories'),true,'regular pass retains a distinct legacy Story media scan');
 }
});

test('Concept Viewer keeps legacy rows alongside v1 copies and persists independent new-ID pins',{skip:!installed,timeout:15000},async t=>{
 const {storyManifestDigest}=await import('../../ngs-local/sites/npcgen/build/story-sync-index.mjs');
 const home=await mkdtemp(join(await realpath(tmpdir()),'viewer-concept-index-r2-'));
 const {replica,snapshots,close}=await openViewerReplica(join(home,'replica'),{create:true});
 t.after(async()=>{try{await close();}finally{await rm(home,{recursive:true,force:true});}});
 const origin='https://binari.example.test',resources=['project','concept'];
 const legacy='concept/color',A='concept/request.official.'+'a'.repeat(64),B='concept/request.official.'+'b'.repeat(64),requests=[];
 const inventory=new Map([['projectMeta/project.json',Buffer.from('{"title":"비나리"}')],[legacy+'/content.md',Buffer.from('legacy')],['concept/meta/content.json',Buffer.from('{}')],[A+'/content.md',Buffer.from('first')],[B+'/content.md',Buffer.from('same')]]);
 const rows=folder=>[...inventory].filter(([p])=>p.startsWith(folder+'/')).map(([path,bytes])=>({path,sha256:digest(bytes),size:bytes.length}));
 const grouped=folders=>folders.map(path=>({path,sha256:storyManifestDigest(digest,rows(path))}));
 let enabled=false,snapshot,cursor='1';
 const remote=async path=>{
  const u=new URL(path,origin),q=u.searchParams;
  requests.push(u);
  const json=value=>({status:200,bytes:Buffer.from(JSON.stringify(value))});
  if(q.get('layout')==='folder-list')return json({projectId:'binari',resources,folders:[legacy,'concept/meta','projectMeta',...(enabled?[A,B]:[])]});
  if(u.pathname==='/api/viewer/concept-sync/v1/index'){
   if(!enabled)return {status:404};
   return json({cursor,sha256:digest(cursor),reset:!q.has('since'),folders:cursor==='3'?[{path:A,sha256:null}]:grouped(!q.has('since')?[A,B]:q.get('since')===cursor?[]:[A])});
  }
  if(u.pathname==='/api/viewer/concept-sync/v1/files'||q.get('layout')==='folder')
   return json({projectId:'binari',resources,files:q.get('folder')==='concept'?[]:rows(q.get('folder'))});
  const bytes=inventory.get(q.get('path'));assert.ok(bytes,path);
  const offset=Number(q.get('offset'));
  return {status:200,bytes:bytes.subarray(offset),fileSize:String(bytes.length),fileSha256:digest(bytes),fileOffset:String(offset)};
 };
 const sync=async()=>{
  const result=await pullSpaceToObject({folderMode:true,replica,remote,getSnapshot:()=>snapshot,sleep:()=>{throw Error('unexpected Concept retry: '+requests.at(-1));}});
  snapshot=result.snapshot;
  return result;
 };
 await sync();
 assert.equal(snapshot.conceptSync,undefined);
 assert.ok(requests.some(u=>u.searchParams.get('folder')===legacy));
 assert.ok(snapshot.files.some(r=>r.path===legacy+'/content.md'));
 assert.ok(!snapshot.files.some(r=>r.path===A+'/content.md'));
 enabled=true;requests.length=0;
 await sync();
 assert.equal(snapshot.conceptSync.token.cursor,'1');
 assert.ok(snapshot.files.some(r=>r.path===legacy+'/content.md'));
 assert.ok(snapshot.files.some(r=>r.path==='concept/meta/content.json'));
 assert.ok(snapshot.files.some(r=>r.path===A+'/content.md'));
 assert.ok(!requests.some(u=>u.searchParams.get('layout')==='folder'&&u.searchParams.get('folder')===A));
 cursor='2';inventory.set(A+'/content.md',Buffer.from('changed'));requests.length=0;
 await sync();
 assert.equal(snapshot.conceptSync.token.cursor,'2');
 assert.deepEqual(requests.filter(u=>u.pathname.endsWith('/concept-sync/v1/files')).map(u=>u.searchParams.get('folder')),[A]);
 assert.equal(snapshot.conceptSync.folders[B].version<snapshot.conceptSync.folders[A].version,true);
 snapshots.save(origin,snapshot);
 assert.equal((await snapshots.read(origin)).conceptSync.token.cursor,'2');
 assert.ok(await replica.head(legacy+'/content.md'));
 assert.ok(await replica.head('concept/meta/content.json'));
 cursor='3';inventory.delete(A+'/content.md');requests.length=0;
 await sync();
 assert.equal(snapshot.conceptSync.token.cursor,'3');
 assert.equal(await replica.head(A+'/content.md'),null);
 assert.ok(await replica.head(legacy+'/content.md'));
 assert.ok(await replica.head('concept/meta/content.json'));

});

test('Viewer imports all independent production paths through Space without requesting root contents',{skip:!installed},async t=>{
 const {spaceViewerResponse}=await import('../../space-hosting/overlay/build/space-viewer-export.mjs');
 const {scopeContains}=await import('../../ngs-local/sites/npcgen/build/folder-mcp-client.mjs');
 const sandbox=await mkdtemp(join(await realpath(tmpdir()),'viewer-production-catalog-r2-'));
 const {replica,close}=await openViewerReplica(join(sandbox,'replica'),{create:true});
 t.after(async()=>{try{await close();}finally{await rm(sandbox,{recursive:true,force:true});}});
 const id='request.official.'+'e'.repeat(64);
 const assets=new Map([
  ['projectMeta/project.json','{"title":"비나리"}'],
  ['maps/'+id+'/1.json','map revision'],
  ['maps/'+id+'/map-start/1.start.json','start pins'],
  ['maps/start-map-workspace/map-start/portals.json','workspace portals'],
  ['maps/meta/content.json','map catalog'],
  ['assemblies/'+id+'/1.json','assembly revision'],
  ['assemblies/meta/content.json','assembly catalog'],
  ['actors/'+id+'/metadata.json','actor record'],
  ['titles/'+id+'/metadata.json','title record'],
  ['titles/meta/content.json','title catalog']
 ].map(([key,text])=>[key,Buffer.from(text)]));
 const folders=['projectMeta','maps','maps/'+id,'maps/start-map-workspace','maps/meta','assemblies','assemblies/'+id,'assemblies/meta','actors','actors/'+id,'titles','titles/'+id,'titles/meta'];
 const head=key=>{const data=assets.get(key);return data?{size:data.length,etag:digest(data),customMetadata:{sha256:digest(data)}}:null;};
 const seen=[];
 const source={call:async name=>{assert.equal(name,'ngs_file_sync_folders');return {scope:'binari',folders};},
  listWithSizes:async folder=>{assert.notEqual(folder,undefined);seen.push(folder);return [...assets]
   .filter(([path])=>scopeContains(path,folder)).map(([path,data])=>({path,size:data.length,sha256:digest(data)}));},
  head,get:async (key,{range:{offset,length}})=>({...head(key),body:new Response(assets.get(key).subarray(offset,offset+length)).body})};
 const remote=async path=>{
  const response=await spaceViewerResponse(new Request(new URL(path,'https://production.example.test'),{headers:{
   'oai-authenticated-user-id':'viewer-fixture','oai-authenticated-user-email':'viewer@sample.test'}}),{
   replica:source,authorizeParticipant:async()=>true,authorizeResource:async(_,__,scope)=>['cinematics','assembly','ui-assets'].includes(scope)});
  return {status:response.status,bytes:Buffer.from(await response.arrayBuffer()),fileSize:response.headers.get('x-ngs-file-size'),
   fileSha256:response.headers.get('x-ngs-file-sha256'),fileOffset:response.headers.get('x-ngs-file-offset')};
 };
 const result=await pullSpaceToObject({replica,remote,parallelism:2,folderMode:true,sleep:()=>{throw Error('unexpected production folder failure');}});
 assert.equal(result.failed,0);
 assert.deepEqual((await replica.list()).map(x=>x.path).sort(),[...assets.keys()].sort());
 assert.ok(seen.includes('maps/start-map-workspace'));
 assert.ok(seen.indexOf('titles/'+id)<seen.indexOf('titles/meta'));
 assert.ok(seen.indexOf('assemblies/'+id)<seen.indexOf('assemblies/meta'));
 assert.ok(seen.indexOf('maps/'+id)<seen.indexOf('maps/meta'));
});
