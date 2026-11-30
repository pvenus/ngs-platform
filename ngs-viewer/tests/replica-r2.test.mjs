import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,realpath,rm,readdir} from 'node:fs/promises';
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
 const use=(replica,folderMode,api=remote)=>pullSpaceToObject({replica,remote:api,folderMode,parallelism:1,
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
 fault='info/project.json';seen=[];
 const migrated=await use(existing.replica,true);
 assert.equal((await project(existing.replica,migrated.snapshot)).name,'비나리');
 assert.equal(await existing.replica.head('project.json'),null);
 assert.ok(await existing.replica.head('info/project.json'));
 assert.deepEqual(seen,['cinematics','info','info','','']);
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
 const complete=await sync();
 assert.equal(complete.failed,0);assert.equal(complete.removed,2);
 assert.deepEqual((await replica.list('concept')).map(v=>v.path),[...current.keys()].sort());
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
  ['cinematics/backgrounds/sequences/background1/frame.png',Buffer.from('frame')],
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
    'cinematics/backgrounds','cinematics/meta','cinematics/scenes/scene1','ui','ui/assets','ui/assets/asset1','ui/assets/meta','ui/titles','ui/titles/meta','ui/titles/title1']});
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
 assert.deepEqual(seen,['cinematics/backgrounds','cinematics/scenes/scene1','cinematics/meta','cinematics/sources','cinematics/@root',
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
 assert.deepEqual(trace,['concept/a','concept/b',30_000,'npcs/sample',30_000,'']);
 assert.equal(timers.length,1);assert.equal(timers[0].ms,300_000);
 assert.equal(snapshots.length,1);assert.deepEqual(snapshots[0].files,[]);
 trace.length=0;
 assert.equal(trace.length,0);
 await timers[0].fn();
 assert.deepEqual(trace,['concept/a','concept/b',30_000,'npcs/sample',30_000,'']);
 assert.equal(timers.at(-1).ms,300_000);
});
