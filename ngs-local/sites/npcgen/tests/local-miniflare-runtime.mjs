/** Actual Workerd with a disposable persistent D1/R2 namespace; no production ports. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtempSync,realpathSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startLocalMiniflareNgs} from '../build/local-miniflare-app.mjs';
import {openLocalMiniflareReplica} from '../build/local-miniflare-runtime.mjs';
import {loopbackJsonMCP} from '../build/folder-mcp-loopback.mjs';
import {createLoopbackFileUpload} from '../build/file-sync-raw-client.mjs';
import {pushProjectFiles,withStoryFolderSync} from '../build/pds-mcp-file-sync.mjs';

const dependency=process.env.NGS_MINIFLARE_TEST_PACKAGE_JSON;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const chunk=1024*1024;
const body=bytes=>{let offset=0;return {body:new ReadableStream({pull(c){
 if(offset===bytes.length){c.close();return;}
 const next=Math.min(bytes.length,offset+chunk);c.enqueue(bytes.subarray(offset,next));offset=next;
}})};};

test('real Miniflare keeps data/progress across restart while exact Local auth, official queue and raw upload handlers stay intact',
 {skip:!dependency,timeout:40_000},async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'ngs-local-miniflare-fixture-')));
 const env={NGS_FILE_SYNC_MODE:'push',NGS_FILE_SYNC_PROJECTS:'binari',
  NGS_LOCAL_MINIFLARE_ROOT:root,NGS_REQUEST_QUEUE_DB:join(root,'queue.sqlite')};
 const requests=[];
 const Base=createRequire(dependency)('miniflare').Miniflare;
 const load=async()=>class {
  constructor(opts){this.workerd=new Base(opts);}
  dispatchFetch(url,init){
   if(new URL(url).pathname==='/call'&&typeof init.body==='string')requests.push(JSON.parse(init.body).op);
   return this.workerd.dispatchFetch(url,init);
  }
  getD1Database(...args){return this.workerd.getD1Database(...args);}
  dispose(){return this.workerd.dispose();}
 };
 const start=()=>startLocalMiniflareNgs({env,fixture:true,load,browserPort:0,receiverPort:0});
 let running=await start();
 t.after(async()=>{await running.close();rmSync(root,{recursive:true,force:true});});
 function addresses(){
  const origin='http://127.0.0.1:'+running.ports.web,endpoint='http://127.0.0.1:'+running.ports.mcp+'/mcp';
  return {origin,ngs:loopbackJsonMCP(endpoint),upload:createLoopbackFileUpload(endpoint)};
 }
 let {origin,ngs,upload}=addresses();
 const portrait=Buffer.from([137,80,78,71,13,10,26,10,1]);
 const data=new Map([
  ['project.json',Buffer.from('{"name":"Fixture Miniflare","projectId":"binari"}')],
  ['npcs/meta/content.json',Buffer.from('{"characterOrder":["fixture"]}')],
  ['npcs/fixture/metadata.json',Buffer.from(JSON.stringify({id:'fixture',name:'Fixture Actor',kind:'npc',
   portraitSets:{representative:{portraitAssetId:sha(portrait)+'.png'}}}))],
  ['npcs/fixture/assets/portraits/representative/portrait.png',portrait],
  ['test/control.bin',Buffer.alloc(19_200_000,11)],
 ]);
 const by=new Map(),scope='binari';
 for(const [path,bytes] of data){
  const folder=path.includes('/')?path.split('/')[0]:'';
  if(!by.has(folder))by.set(folder,[]);
  by.get(folder).push({path,sha256:sha(bytes),size:bytes.length});
 }
 const pds={compare:async(_scope,files)=>({scope,groups:files.length?[]:[...by].map(([folder,files])=>({folder,files})),deleted:[]}),
  file:(_scope,path)=>body(data.get(path))};
 const session=async()=>{
  const res=await fetch(origin+'/__npcgen_session');assert.equal(res.status,200);
  return {Cookie:res.headers.get('Set-Cookie').split(';')[0]};
 };
 assert.equal((await fetch(origin+'/api/project-folders')).status,401);
 const initialCheck=await fetch(origin+'/api/project-folders',{headers:await session()});
 assert.deepEqual((await initialCheck.json()).projects,[]);
 assert.deepEqual(await ngs('ngs_request_queue_list',{}),{requests:[]});
 const queueInode=statSync(env.NGS_REQUEST_QUEUE_DB).ino;
 assert.deepEqual(await pushProjectFiles({scope,pds,ngs,upload}),{ok:true,written:5,failed:0});
 const cookie=await session();
 assert.equal((await (await fetch(origin+'/api/project-folders',{headers:cookie})).json()).projects[0].name,'Fixture Miniflare');
 const route='/api/npc-workspace?projectId=binari&npcId=fixture';
 const beforeCold=requests.length;
 let detail=await (await fetch(origin+route,{headers:cookie})).json();
 assert.equal(detail.npc.id,'fixture');
 assert.ok(requests.slice(beforeCold).includes('get'));
 assert.ok(requests.slice(beforeCold).includes('cache-store'));
 const beforeDenied=requests.length;
 assert.equal((await fetch(origin+route)).status,401);
 assert.equal(requests.length,beforeDenied);
 const otherCookie=await session();assert.notDeepEqual(otherCookie,cookie);
 const beforeWarm=requests.length;
 assert.deepEqual(await(await fetch(origin+route,{headers:otherCookie})).json(),detail);
 assert.ok(requests.slice(beforeWarm).includes('cache-read'));
 assert.ok(!requests.slice(beforeWarm).includes('get'));
 const portraitRoute=detail.portraits[0].url;
 for(const headers of [cookie,otherCookie]){
  const start=requests.length;
  const opened=await fetch(origin+portraitRoute,{headers});
  assert.equal(opened.status,200);
  assert.match(opened.headers.get('cache-control'),/no-store/);
  assert.deepEqual(Buffer.from(await opened.arrayBuffer()),portrait);
  assert.equal(requests.slice(start).filter(op=>op==='verified-png').length,1);
 }
 const rangeStart=requests.length;
 const ranged=await fetch(origin+portraitRoute,{headers:{...cookie,Range:'bytes=0-4'}});
 assert.equal(ranged.status,200);
 assert.deepEqual(Buffer.from(await ranged.arrayBuffer()),portrait);
 assert.ok(!requests.slice(rangeStart).includes('verified-png'));
 assert.deepEqual(await(await fetch(origin+'/api/ngs-sync-progress?projectId=binari',{headers:cookie})).json(),
  {state:'completed',fileName:null,percent:100,completed:5,total:5,failed:0});
 const changed='npcs/fixture/metadata.json',updated=Buffer.from('{"id":"fixture","name":"Changed Fixture","kind":"npc"}');
 data.set(changed,updated);
 const delta={...pds,compare:async()=>({scope,deleted:[],groups:[{folder:'npcs',files:[{path:changed,sha256:sha(updated),size:updated.length}]}]})};
 const stale={...delta,file:()=>({body:new ReadableStream({pull(c){c.error(Error('FOLDER_SOURCE_CHANGED'));}})})};
 await assert.rejects(pushProjectFiles({scope,pds:stale,ngs,upload}),/FOLDER_SOURCE_CHANGED/);
 assert.deepEqual(await(await fetch(origin+'/api/ngs-sync-progress?projectId=binari',{headers:cookie})).json(),
  {state:'recovering',fileName:null,percent:null,completed:0,total:1,failed:0});
 assert.equal((await (await fetch(origin+route,{headers:cookie})).json()).npc.name,'Fixture Actor');
 const beforeCommit=requests.length;
 assert.deepEqual(await pushProjectFiles({scope,pds:delta,ngs,upload}),{ok:true,written:1,failed:0});
 assert.ok(!requests.slice(beforeCommit).includes('cache-store'),'invalidate without rebuilding during publish');
 const beforeRebuild=requests.length;
 detail=await(await fetch(origin+route,{headers:cookie})).json();
 assert.equal(detail.npc.name,'Changed Fixture');
 assert.ok(requests.slice(beforeRebuild).includes('get')&&requests.slice(beforeRebuild).includes('cache-store'));
 await running.close();running=await start();({origin,ngs,upload}=addresses());
 assert.equal((await fetch(origin+route)).status,401);
 const beforeRestartRead=requests.length;
 assert.deepEqual(await(await fetch(origin+route,{headers:await session()})).json(),detail);
 assert.ok(!requests.slice(beforeRestartRead).includes('get'),'warm snapshot persisted in Miniflare R2 across restart');
 assert.equal(statSync(env.NGS_REQUEST_QUEUE_DB).ino,queueInode);
 const read=await ngs('ngs_file_sync_begin',{scope});
 assert.deepEqual(read.files,[...data].map(([path,b])=>({path,sha256:sha(b)})).sort((a,b)=>a.path<b.path?-1:1));
 await ngs('ngs_file_sync_abort',{syncId:read.syncId});
 assert.deepEqual(await pushProjectFiles({scope,pds,ngs,upload}),{ok:true,written:0,failed:0});
 await running.close();
 const direct=await openLocalMiniflareReplica({persistRoot:root,fixture:true,load});
 try{
  const file=await direct.replica.get('test/control.bin',{range:{offset:5*chunk,length:10}});
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),Buffer.alloc(10,11));
  assert.equal(typeof await direct.replica.npcCache.version(),'number');
 }finally{await direct.close();}
});

test('native NGS keeps the last verified background catalog across an incomplete Workerd replica sync',
 {skip:!dependency,timeout:40_000},async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'ngs-local-bg-versions-')));
 const env={NGS_FILE_SYNC_MODE:'push',NGS_FILE_SYNC_PROJECTS:'binari',
  NGS_LOCAL_MINIFLARE_ROOT:root,NGS_REQUEST_QUEUE_DB:join(root,'queue.sqlite')};
 const load=async()=>createRequire(dependency)('miniflare').Miniflare;
 const running=await startLocalMiniflareNgs({env,fixture:true,load,browserPort:0,receiverPort:0});
 t.after(async()=>{await running.close();rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+running.ports.web,endpoint='http://127.0.0.1:'+running.ports.mcp+'/mcp';
 const ngs=loopbackJsonMCP(endpoint,{decodeToolError(name,reply){return Error(name+":"+JSON.stringify(reply.structuredContent));}}),upload=createLoopbackFileUpload(endpoint);
 const dir='cinematics/background-archive',catalogPath=dir+'/meta/content.json';
 const fixture=(id,value)=>{
  const bytes=Buffer.alloc(70,value),asset=sha(bytes);
  const row=Buffer.from(JSON.stringify({schemaVersion:'ngs.background-source-result.v1',projectId:'binari',
   officialRequestId:'request.official.'+asset,title:id,sha256:asset,bytes:bytes.length,width:1536,height:1024}));
  return {asset,bytes,row,prefix:dir+'/'+asset+'/source'};
 };
 const a=fixture('old',1),b=fixture('new',2);
 const manifest=(...rows)=>Buffer.from(JSON.stringify({schemaVersion:'ngs.background-folder-catalog.v1',
  itemIds:rows.map(x=>x.asset),entries:Object.fromEntries(rows.map(x=>[x.asset,{sha256:sha(x.row)}]))}));
 async function send(folder,files){
  const {syncId}=await ngs('ngs_file_sync_begin',{scope:'binari',folder});
  await ngs('ngs_file_sync_plan',{syncId,totalFiles:files.length});
  for(const [path,data] of files)await upload({syncId,path,sha256:sha(data),size:data.length},()=>body(data).body);
  await ngs('ngs_file_sync_finish',{syncId});
 }
 await send(dir+'/'+a.asset,[[a.prefix+'.json',a.row],[a.prefix+'.png',a.bytes]]);
 await send(dir+'/meta',[[catalogPath,manifest(a)]]);
 await send(dir+'/meta',[[catalogPath,manifest(a,b)]]);
 const headers={Cookie:(await fetch(origin+'/__npcgen_session')).headers.get('Set-Cookie').split(';')[0]};
 const listurl=origin+'/api/background-workspace?projectId=binari';
 const read=async()=>{
  const response=await fetch(listurl,{headers});assert.equal(response.status,200);
  return response.json();
 };
 const partial=await read();assert.deepEqual(partial.backgrounds.map(x=>x.title),['old']);assert.equal(partial.syncPending,true);
 await send(dir+'/'+b.asset,[[b.prefix+'.json',b.row],[b.prefix+'.png',b.bytes]]);
 const complete=await read();assert.deepEqual(complete.backgrounds.map(x=>x.title).sort(),['new','old']);
 assert.equal(complete.syncPending,undefined);
 const image=await fetch(listurl+'&image='+b.asset,{headers});
 assert.equal(image.status,200);assert.deepEqual(Buffer.from(await image.arrayBuffer()),b.bytes);
});

test('indexed scene folder uses native begin, pinned upload and one unchanged digest check',
 {skip:!dependency,timeout:40_000},async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'ngs-index-scene-')));
 const running=await startLocalMiniflareNgs({env:{NGS_FILE_SYNC_MODE:'push',NGS_FILE_SYNC_PROJECTS:'binari',
  NGS_LOCAL_MINIFLARE_ROOT:root,NGS_REQUEST_QUEUE_DB:join(root,'queue.sqlite')},fixture:true,
  load:async()=>createRequire(dependency)('miniflare').Miniflare,browserPort:0,receiverPort:0});
 t.after(async()=>{await running.close();rmSync(root,{recursive:true,force:true});});
 const endpoint='http://127.0.0.1:'+running.ports.mcp+'/mcp';
 const ngs=loopbackJsonMCP(endpoint,{decodeToolError(name,reply){return Error(name+":"+JSON.stringify(reply.structuredContent));}}),upload=createLoopbackFileUpload(endpoint);
 const scope='binari',folder='scenes',name='e'.repeat(64),path=folder+'/'+name+'/source.png';
 const art=Buffer.from('representative payload for one immutable media file');
 const row={path,sha256:sha(art),size:art.length};
 const leaf=sha(JSON.stringify([[path,row.sha256]])),digest=sha(JSON.stringify([[name,leaf]]));
 const lease='a'.repeat(64),actions=[];
 const pds={
  async categorySnapshot(project,category,args){
   assert.equal(project,scope);assert.equal(category,folder);actions.push(args.action);
   if(args.action==='begin')return args.sha256===digest?{sha256:digest}:{sha256:digest,lease,folders:[{name,sha256:leaf}]};
   assert.equal(args.lease,lease);
   if(args.action==='files')return {folder:name,sha256:leaf,files:[row]};
   return {ok:true};
  },
  compare:async()=>assert.fail('unchanged or added file needs no generic inventory'),
  file:(_scope,file,hash)=>{assert.equal(file,path);assert.equal(hash,row.sha256);return body(art);},
 };
 const push=withStoryFolderSync(pushProjectFiles);
 assert.equal((await push({scope,folder,pds,ngs,upload})).written,1);
 assert.deepEqual(await ngs('ngs_category_sync_v1_index',{scope,category:folder}),{scope,sha256:digest});
 actions.splice(0);
 assert.equal((await push({scope,folder,pds,ngs,upload})).written,0);
 assert.deepEqual(actions,['begin']);
});
