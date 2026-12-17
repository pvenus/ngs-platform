import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {createFolderMcpClient,orderSyncScopes,catalogSyncScopes} from '../build/folder-mcp-client.mjs';
import {createLoopbackFileUpload} from '../build/file-sync-raw-client.mjs';
import {pushProjectFiles,pushSpaceProjectFiles,shareFileTransferSlot,sharePdsChunkSlots,sharePdsCompareSlot,watchPdsMcpFileSync,createFolderRefreshCoordinator,syncFolderPass,createCanonicalPdsSyncClient,withStoryFolderSync,withCategoryFolderSync} from '../build/pds-mcp-file-sync.mjs';

const id='ngs.sync.6f56d34f-62ca-42a7-a173-14700d922865',scope='binari',MiB=1024*1024;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const receipt=(scope,files=[])=>({syncId:id,scope,inventoryAt:1,files});
const row=(path,bytes)=>({path,sha256:sha(bytes),size:bytes.length});
const stagedBody=async f=>Buffer.from(await new Response(f()).arrayBuffer());
const stream=bytes=>{let offset=0;return {body:new ReadableStream({pull(c){
 if(offset===bytes.length){c.close();return;}
 c.enqueue(bytes.subarray(offset,offset+MiB));offset+=Math.min(MiB,bytes.length-offset);
}})};};
const fakePDS=(pairs,deleted=[])=>({
 compare:async(_scope,files)=>({scope,groups:files.length?[]:[{folder:'',files:pairs.map(([p,b])=>row(p,b))}],deleted}),
 file:(_scope,path)=>stream(pairs.find(([p])=>p===path)[1]),
});

test('real Local HTTP uses a single binary fixed-length request for 0, 19.2 MiB and 65 MiB files',async t=>{
 const sizes=[0,Math.round(19.2*MiB),65*MiB],paths=['empty','이름.bin','large'],pattern=Buffer.alloc(MiB,17);
 const sourceReads=[],requests=[],controls=[];
 const rows=sizes.map((size,i)=>{
  const hash=createHash('sha256');for(let at=0;at<size;at+=MiB)hash.update(pattern.subarray(0,Math.min(MiB,size-at)));
  return {path:paths[i],sha256:hash.digest('hex'),size};
 });
 const pds=createFolderMcpClient({call:async(name,args)=>{
  if(name==='npc_folders_compare')return {scope,groups:[{folder:'',files:rows}],deleted:[]};
  assert.equal(name,'npc_folder_file_chunk');const file=rows.find(r=>r.path===args.path);
  const bytes=pattern.subarray(0,Math.min(MiB,file.size-args.offset));
  const end=args.offset+bytes.length;sourceReads.push([args.path,args.offset]);
  return {...args,size:file.size,base64:bytes.toString('base64'),nextOffset:end===file.size?null:end};
 }});
 const server=createServer(async(req,res)=>{
  const hash=createHash('sha256');let length=0;
  for await(const chunk of req){length+=chunk.length;hash.update(chunk);}
  requests.push({method:req.method,url:req.url,id:req.headers['x-ngs-sync-id'],size:req.headers['content-length'],
   path:Buffer.from(req.headers['x-ngs-file-path'],'base64url').toString('utf8'),declared:req.headers['x-ngs-file-sha256'],
   calculated:hash.digest('hex'),length,type:req.headers['content-type'],transfer:req.headers['transfer-encoding']});
  res.writeHead(200,{'Content-Type':'application/json'}).end('{"ok":true}');
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const upload=createLoopbackFileUpload('http://127.0.0.1:'+server.address().port+'/mcp');
 const ngs=async(name,input)=>{controls.push([name,input]);if(name==='ngs_file_sync_begin')return receipt(scope);
  return name==='ngs_file_sync_finish'?{ok:true,written:3}:{ok:true};};
 assert.deepEqual(await pushProjectFiles({scope,pds,ngs,upload}),{ok:true,written:3,failed:0});
 assert.equal(sourceReads.length,86); // PDS read contract only: 1 + 20 + 65.
 assert.deepEqual(controls.map(x=>x[0]),['ngs_file_sync_begin','ngs_file_sync_plan','ngs_file_sync_finish']);
 assert.deepEqual(controls[1][1],{syncId:id,totalFiles:3});
 assert.deepEqual(requests,rows.map(r=>({method:'POST',url:'/api/ngs-file-sync-file',id,size:String(r.size),path:r.path,
  declared:r.sha256,calculated:r.sha256,length:r.size,type:'application/octet-stream',transfer:undefined})));
});

test('only verified data opens an upload; corrupt file is settled without network body, next file continues',async()=>{
 const bytes=Buffer.from('valid'),rows=[row('bad',bytes),row('next',bytes)],calls=[],uploads=[];
 const pds={compare:async()=>({scope,groups:[{folder:'',files:rows}],deleted:[]}),
  file:(_scope,path)=>stream(path==='bad'?Buffer.from('wrong'):bytes)};
 const ngs=async(name,args)=>{calls.push([name,args]);if(name==='ngs_file_sync_begin')return receipt(scope);
  return name==='ngs_file_sync_finish'?{ok:true,written:1}:{ok:true};};
 const upload=async(meta,f)=>{uploads.push(meta.path);assert.deepEqual(await stagedBody(f),bytes);return {ok:true};};
 assert.deepEqual(await pushProjectFiles({scope,pds,ngs,upload}),{ok:true,written:1,failed:1});
 assert.deepEqual(uploads,['next']);
 assert.deepEqual(calls.filter(x=>x[0].endsWith('file_failed')).map(x=>x[1]),[{syncId:id,path:'bad'}]);
});

test('one shared FIFO across Local and Space; no second file or duplicate part request while upload waits',async()=>{
 const fileSlot=shareFileTransferSlot(),bytes=Buffer.alloc(MiB+1,5),events=[];
 const first=Promise.withResolvers(),wait=Promise.withResolvers(),spacePlanned=Promise.withResolvers();
 const pds=fakePDS([['one',bytes],['two',bytes]]);
 const endpoint=label=>({
  ngs:async(name,args)=>{
   if(name==='ngs_file_sync_begin')return receipt(scope);
   if(name==='ngs_file_sync_plan'){assert.deepEqual(args,{syncId:id,totalFiles:2});if(label==='space')spacePlanned.resolve();return {ok:true};}
   assert.equal(name,'ngs_file_sync_finish');return {ok:true,written:2};
  },
  upload:async(meta,f)=>{
   events.push([label,meta.path]);
   if(label==='local'&&meta.path==='one'){first.resolve();await wait.promise;}
   assert.deepEqual(await stagedBody(f),bytes);
   return {ok:true};
  },
 });
 const local=pushProjectFiles({scope,pds,...endpoint('local'),fileSlot});
 await first.promise;
 const space=pushSpaceProjectFiles({scope,pds,...endpoint('space'),fileSlot});
 await spacePlanned.promise;await new Promise(setImmediate);
 assert.deepEqual(events,[['local','one']]);wait.resolve();
 assert.deepEqual(await Promise.all([local,space]),Array(2).fill({ok:true,written:2,failed:0}));
 assert.deepEqual(events,[['local','one'],['space','one'],['local','two'],['space','two']]);
});

test('whole-file exact retry; only definite failure settles, uncertain final aborts without tombstones',async()=>{
 const bytes=Buffer.alloc(MiB+1,8),stale={path:'old',sha256:sha('old')},calls=[];
 const pds={
  compare:async(_scope,files)=>({scope,groups:files===selection?[]:[{folder:'',files:[row('new',bytes)]}],deleted:[stale]}),
  file:()=>stream(bytes),
 };
 // Reconfirm receives the new array built by changes(), while the initial
 // fixture inventory is identified via begin below.
 const selection=[stale];
 for(const caseName of ['success-on-retry','definite','unknown']){
  calls.length=0;let uploads=0,compares=0;
  pds.compare=async()=>({scope,groups:compares++===0?[{folder:'',files:[row('new',bytes)]}]:[],deleted:[stale]});
  const ngs=async(name,args)=>{calls.push(name);if(name==='ngs_file_sync_begin')return receipt(scope,selection);
   if(name==='ngs_file_sync_finish')return {ok:true,written:Number(caseName==='success-on-retry')};
   if(name==='ngs_file_sync_remove')return {removed:true};
   assert.deepEqual(args,name==='ngs_file_sync_plan'?{syncId:id,totalFiles:1}:name.endsWith('abort')?{syncId:id}:{syncId:id,path:'new'});return {ok:true};};
  const upload=async(meta,f)=>{
   uploads++;assert.deepEqual(await stagedBody(f),bytes);assert.deepEqual(meta,{syncId:id,...row('new',bytes)});
   if(caseName==='success-on-retry'&&uploads===2)return {ok:true};
   const e=Error(caseName==='definite'?'NGS_FILE_SYNC_CONTENT_MISMATCH':'NGS_SPACE_FILE_UPLOAD_UNAVAILABLE');
   if(caseName==='definite')e.definite=true;throw e;
  };
  const run=pushSpaceProjectFiles({scope,pds,ngs,upload});
  if(caseName==='unknown')await assert.rejects(run,/NGS_FILE_SYNC_FILE_ACK_UNRESOLVED/);
  else assert.deepEqual(await run,{ok:true,written:Number(caseName==='success-on-retry'),failed:Number(caseName==='definite')});
  assert.equal(uploads,2);
  assert.equal(calls.filter(n=>n.endsWith('file_failed')).length,Number(caseName==='definite'));
  assert.equal(calls.includes('ngs_file_sync_remove'),caseName!=='unknown');
  assert.equal(calls.at(-1),caseName==='unknown'?'ngs_file_sync_abort':'ngs_file_sync_finish');
 }
});

test('watch intersects PDS discovery and retains one-minute cadence and independent compare gate',async()=>{
 const calls=[],controller=new AbortController();let clock=0,pass=0;
 const pds=sharePdsCompareSlot({
  discover:async()=>{pass++;calls.push(clock);return {projects:['binari','other']};},
  compare:async s=>({scope:s,groups:[],deleted:[]}),
 });
 const ngs=async(name,args)=>{
  if(name==='ngs_file_sync_begin'){assert.equal(args.scope,scope);return receipt(scope);}
  if(name==='ngs_file_sync_plan')return {ok:true};
  assert.equal(name,'ngs_file_sync_finish');return {ok:true,written:0};
 };
 await watchPdsMcpFileSync({pds,ngs,upload:()=>assert.fail(),projects:['binari','missing'],signal:controller.signal,
  now:()=>clock,sleep:async ms=>{clock+=ms},onResult:()=>{if(pass===2)controller.abort();}});
 assert.deepEqual(calls,[0,60_000]);
});

test('up to twenty actual whole binary POSTs across Local+Space, with fair queued admission and exact SHA',async t=>{
 assert.throws(()=>shareFileTransferSlot(21),/PDS_NGS_FILE_SYNC_INVALID/);
 const fileSlot=shareFileTransferSlot(20),launches=[],rows=[],opened=[],held=[];
 const reachedCap=Promise.withResolvers();
 const full=Buffer.alloc(16*1024,33),bytes=label=>Buffer.concat([Buffer.from(label),full]);
 for(const tag of ['l','s'])for(let i=0;i<24;i++)rows.push(tag+'-'+String(i).padStart(2,'0'));
 const scopes=tag=>rows.filter(p=>p.startsWith(tag)).map(path=>row(path,bytes(path)));
 let active=0,peak=0,sent=0,gate=true;
 const server=createServer(async(req,res)=>{
  const path=Buffer.from(req.headers['x-ngs-file-path'],'base64url').toString('utf8');
  assert.equal(req.method,'POST');assert.equal(req.url,'/api/ngs-file-sync-file');
  assert.equal(req.headers['transfer-encoding'],undefined);
  active++;peak=Math.max(peak,active);launches.push(path);
  const chunks=[];for await(const c of req)chunks.push(c);
  const got=Buffer.concat(chunks);assert.deepEqual(got,bytes(path));
  assert.equal(sha(got),req.headers['x-ngs-file-sha256']);
  if(gate){
   const hold=Promise.withResolvers();held.push(hold);
   if(held.length===20)reachedCap.resolve();
   await hold.promise;
  }
  active--;sent++;res.writeHead(200,{'Content-Type':'application/json'}).end('{"ok":true}');
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>{for(const h of held)h.resolve();return new Promise(ok=>server.close(ok));});
 const upload=createLoopbackFileUpload('http://127.0.0.1:'+server.address().port+'/mcp');
 const pds=tag=>({
  compare:async()=>({scope,groups:[{folder:'',files:scopes(tag)}],deleted:[]}),
  file(_scope,path){opened.push(path);return stream(bytes(path));},
 });
 const ngs=async name=>{
  if(name==='ngs_file_sync_begin')return receipt(scope);
  if(name==='ngs_file_sync_finish')return {ok:true,written:24};
  assert.equal(name,'ngs_file_sync_plan');return {ok:true};
 };
 const local=pushProjectFiles({scope,pds:pds('l'),ngs,upload,fileSlot,parallelism:20});
 await reachedCap.promise;
 const remote=pushSpaceProjectFiles({scope,pds:pds('s'),ngs,upload,fileSlot,parallelism:20});
 await new Promise(setImmediate);
 assert.equal(opened.length,20,'queued files do not spool until a shared slot is active');
 gate=false;
 for(const h of held)h.resolve();
 assert.deepEqual(await Promise.all([local,remote]),Array(2).fill({ok:true,written:24,failed:0}));
 assert.equal(peak,20);assert.equal(sent,48);assert.equal(new Set(launches).size,48);
 assert.ok(opened.slice(20,24).some(p=>p.startsWith('s')),'Space starts before Local finishes');
 for(const tag of ['l','s'])assert.deepEqual(opened.filter(p=>p.startsWith(tag)).sort(),scopes(tag).map(r=>r.path));
});

test('fatal ambiguous reply drains other in-flight paths before exactly one abort; no new tombstones',async()=>{
 const bytes=Buffer.from('verified'),stale={path:'old',sha256:sha('old')},calls=[],started=[];
 const otherActive=Promise.withResolvers(),hold=Promise.withResolvers(),unknownSecond=Promise.withResolvers();
 let fails=0;
 const data=Array.from({length:12},(_,i)=>['file'+i,bytes]);
 const pds={...fakePDS(data),compare:async()=>({scope,groups:[{folder:'',files:data.map(([p,b])=>row(p,b))}],deleted:[stale]})};
 const ngs=async(name,args)=>{
  calls.push(name);
  if(name==='ngs_file_sync_begin')return receipt(scope,[stale]);
  if(name==='ngs_file_sync_file_failed'||name==='ngs_file_sync_remove'||name==='ngs_file_sync_finish')assert.fail('unknown final cannot acknowledge');
  return {ok:true};
 };
 const upload=async(meta,f)=>{
  assert.deepEqual(await stagedBody(f),bytes);started.push(meta.path);
  if(meta.path==='file0'){
   await otherActive.promise;
   if(++fails===2)unknownSecond.resolve();
   throw Error('NGS_SPACE_FILE_UPLOAD_UNAVAILABLE');
  }
  if(started.filter(x=>x!=='file0').length===9)otherActive.resolve();
  await hold.promise;return {ok:true};
 };
 const check=assert.rejects(pushSpaceProjectFiles({scope,pds,ngs,upload,fileSlot:shareFileTransferSlot(10),parallelism:10}),/NGS_FILE_SYNC_FILE_ACK_UNRESOLVED/);
 await unknownSecond.promise;await new Promise(r=>setTimeout(r,25));
 assert.ok(!calls.includes('ngs_file_sync_abort'),'abort waits for the other nine writes');
 hold.resolve();await check;
 assert.equal(calls.filter(n=>n==='ngs_file_sync_abort').length,1);
 assert.equal(started.length,11);assert.equal(new Set(started).size,10);assert.equal(fails,2);
});

test('two PDS file-chunk RPC slots shared; compare is not queued on transfer slots',async()=>{
 const blocker=Promise.withResolvers(),allSlots=Promise.withResolvers(),started=[];
 let active=0,peak=0;
 const call=sharePdsChunkSlots(async(name,n)=>{
  if(name!=='npc_folder_file_chunk')return 'compare-ready';
  active++;peak=Math.max(active,peak);started.push(n);
  if(started.length===2)allSlots.resolve();
  await blocker.promise;active--;return n;
 });
 const settled=Promise.all(Array.from({length:20},(_,i)=>call('npc_folder_file_chunk',i)));
 await allSlots.promise;
 assert.deepEqual(started,[0,1]);
 assert.equal(await call('npc_folders_compare'),'compare-ready');
 blocker.resolve();
 assert.deepEqual(await settled,Array.from({length:20},(_,i)=>i));
 assert.equal(peak,2);
});

test('slot admission preserves each destination FIFO and rotates when both have pending work',async()=>{
 const slot=shareFileTransferSlot(2),events=[],one=Promise.withResolvers(),two=Promise.withResolvers();
 const head=slot(()=>one.promise,'local'),worker=slot(()=>two.promise,'local');
 const tail=[
  slot(()=>{events.push('l1');},'local'),slot(()=>{events.push('l2');},'local'),
  slot(()=>{events.push('s1');},'space'),slot(()=>{events.push('s2');},'space'),
 ];
 one.resolve();await Promise.all([head,...tail]);
 assert.deepEqual(events,['s1','l1','s2','l2']);
 two.resolve();await worker;
});


test('folder sweeps never overlap: retry within the same sweep, wait only for the remainder of the minute',async()=>{
 const controller=new AbortController();let clock=0,round=0,failed=false;
 const starts=[],paths=[],pauses=[];
 await watchPdsMcpFileSync({projects:[scope],folderMode:true,signal:controller.signal,now:()=>clock,
  pds:{discover:async()=>{starts.push(clock);round++;return {projects:[scope]};},folders:async()=>({scope,folders:['props','audio','info']})},
  ngs:async(name)=>{assert.equal(name,'ngs_file_sync_folders');return {scope,folders:['old-folder','audio']};},
  upload:async()=>assert.fail(),push:async({folder})=>{
   paths.push([round,folder]);
   if(round===1&&folder==='audio'&&!failed){failed=true;return {written:0,failed:1};}
   clock+=round===1&&folder==='props'?70_000:200;
   return {written:0,failed:0};
  },
  sleep:async ms=>{pauses.push(ms);clock+=ms;},
  onError:(s,e,folder)=>{assert.equal(s,scope);assert.equal(folder,'audio');assert.equal(e.message,'PDS_NGS_FILE_SYNC_FOLDER_PARTIAL');},
  onResult:()=>{if(round===3)controller.abort();}});
 assert.deepEqual(starts,[0,75_800,135_800]);
 assert.deepEqual(paths.filter(([round])=>round===1).map(([,folder])=>folder),['audio','audio','info','old-folder','props','']);
 assert.deepEqual(pauses,[5000,59000]);
});
test('folder compare and confirmation reject a sibling path even from a trusted response',async()=>{
 const a='a'.repeat(64),events=[];
 await assert.rejects(pushProjectFiles({scope,folder:'info',upload:()=>assert.fail('must not transfer sibling'),
  ngs:async(name,args)=>{
   events.push(name);
   if(name==='ngs_file_sync_begin'){assert.equal(args.folder,'info');return receipt(scope,[{path:'info/icon.png',sha256:a}]);}
   assert.equal(name,'ngs_file_sync_abort');return {ok:true};
  },
  pds:{compare:async(s,files,opts)=>{
   assert.equal(s,scope);assert.equal(opts.folder,'info');assert.equal(files[0].path,'info/icon.png');
   return {scope,groups:[],deleted:[{path:'audio/a.mp3',sha256:a}]};
  }}}),/PDS_NGS_FILE_SYNC_INVALID/);
 assert.deepEqual(events,['ngs_file_sync_begin','ngs_file_sync_abort']);
});

test('generic folder base is independent, overlapping calls coalesce, and sibling workers await meta',async()=>{
 const scope='binari',coordinator=createFolderRefreshCoordinator({folderParallelism:2});
 const calls=[],a=Promise.withResolvers(),b=Promise.withResolvers(),started=Promise.withResolvers();
 let discovered=0;
 const pds={async folders(){discovered++;return {scope,folders:['concept','concept/meta','concept/character','concept/expression','audio']};}},
  ngs=async()=>({scope,folders:['concept','concept/story']}),
  push=async({folder})=>{
   calls.push(folder);
   if(calls.includes('concept/character')&&calls.includes('concept/expression'))started.resolve();
   if(folder==='concept/character')await a.promise;
   if(folder==='concept/expression')await b.promise;
   return {written:1,failed:0};
  };
 const pass=syncFolderPass({scope,base:'concept',pds,ngs,push,coordinator,parallelFolders:true,retry:false});
 await started.promise;
 assert.deepEqual(calls,['concept','concept/character','concept/expression']);
 const joined=syncFolderPass({scope,base:'concept/character',pds,ngs,push,coordinator,retry:false});
 a.resolve();
 assert.equal((await joined).completedFolders,1);
 assert.equal(calls.filter(x=>x==='concept/character').length,1);
 assert.ok(!calls.includes('concept/meta'));
 b.resolve();
 assert.equal((await pass).completedFolders,5);
 assert.deepEqual(calls,['concept','concept/character','concept/expression','concept/story','concept/meta']);
 await syncFolderPass({scope,base:'props/tree/subcategory',pds,ngs,push,coordinator,retry:false});
 assert.equal(calls.at(-1),'props/tree/subcategory');
 assert.equal(discovered,1);
});

test('motion migration transfers item folders and catalog before precise legacy cleanup, and skips old receivers',async()=>{
 const legacy=['concept','motion-presets'];
 const canonical=['concept','motion-presets','motion-presets/walk','motion-presets/meta','motion-presets/run'];
 const replica=['concept','motion-presets','motion-presets/assets','motion-presets/presets'];
 let source=legacy,receiverUpgrade=true,targets=[];
 const pds={folders:async(s,options)=>{assert.equal(s,scope);assert.equal(options.motionPresetScopes,true);return {scope,folders:source};}};
 const ngs=async(name,args)=>{
  assert.equal(name,'ngs_file_sync_folders');
  if(args.catalogScopes||args.motionPresetScopes&&!receiverUpgrade)throw Error('old receiver');
  return {scope,folders:receiverUpgrade?replica:legacy,...(args.motionPresetScopes?{motionPresetScopes:true}:{})};
 };
 const once=()=>syncFolderPass({scope,pds,ngs,retry:false,push:async({folder})=>{targets.push(folder);return {written:0,failed:0};}});
 await once();assert.deepEqual(targets,['concept','motion-presets','']);
 source=canonical;targets=[];
 await once();assert.deepEqual(targets,['concept','motion-presets/run','motion-presets/walk','motion-presets/meta','motion-presets/assets','motion-presets/presets','']);
 receiverUpgrade=false;targets=[];
 await once();assert.deepEqual(targets,['concept','']);
});

test('negotiated cinematic and UI catalog scopes keep unrelated roots and precise ordered cleanup',async()=>{
 const {catalogSyncScopes,orderSyncScopes,scopeContains}=await import('../build/folder-mcp-client.mjs');
 const cinematic=['cinematics','cinematics/meta','cinematics/scenes/s1','cinematics/background-archive','cinematics/maps','cinematics/assemblies'];
 const ui=['ui','ui/assets','ui/assets/asset1','ui/assets/meta','ui/titles'];
 const legacy=['cinematics','cinematics/sources','cinematics/scene-index','cinematics/results','cinematics/sequences','ui','ui/assets','ui/titles'];
 const combined=orderSyncScopes(catalogSyncScopes([...cinematic,...ui],legacy,{catalogScopes:true}));
 assert.deepEqual(combined,['cinematics/assemblies','cinematics/background-archive','cinematics/maps','cinematics/scenes/s1','cinematics/meta',
  'cinematics/scene-index','cinematics/sources','cinematics/results','cinematics/sequences','cinematics/@root',
  'ui/assets/asset1','ui/assets/meta','ui/titles']);
 assert.deepEqual(catalogSyncScopes(['audio',...cinematic,...ui],legacy,{motionPresetScopes:true}),['audio']);
 assert.deepEqual(catalogSyncScopes(['cinematics','ui'],legacy,{catalogScopes:true}),['cinematics','ui']);
 assert.equal(scopeContains('cinematics/sequence-archive.json','cinematics/@root'),true);
 assert.equal(scopeContains('cinematics/scenes/s1/metadata.json','cinematics/@root'),false);
});

test('catalog v2 isolates background items and keeps v1 cinematic and prop replicas unchanged',async()=>{
 const {catalogSyncScopes,orderSyncScopes,scopeContains,nestedCatalogScope}=await import('../build/folder-mcp-client.mjs');
 const bg='cinematics/background-archive',id='a'.repeat(64);
 const source=['audio','cinematics','cinematics/meta',bg,bg+'/'+id,bg+'/sequences',bg+'/meta','props','props/lantern','props/meta'];
 const destination=['audio','cinematics','cinematics/meta',bg,'props'];
 assert.deepEqual(orderSyncScopes(catalogSyncScopes(source,destination,{catalogScopes:2})),
  ['audio',bg+'/'+id,bg+'/sequences',bg+'/meta',bg+'/@root','cinematics/meta','cinematics/@root','props/lantern','props/meta']);
 assert.deepEqual(orderSyncScopes(catalogSyncScopes(source,destination,{catalogScopes:true})),['audio','cinematics/meta','cinematics/@root']);
 assert.equal(nestedCatalogScope(bg+'/'+id),true);
 assert.equal(nestedCatalogScope(bg+'/unsafe-owner'),false);
 assert.equal(scopeContains(bg+'/'+id+'.json',bg+'/@root'),true);
 assert.equal(scopeContains(bg+'/'+id+'/source.json',bg+'/@root'),false);
});

test('projectMeta transitions on each explicitly configured project without pruning installed old receivers',async()=>{
 const projects=['binari','neighbor'];
 let supports=false;
 const seen=[],writes=[];
 for(const v of [false,true]){
  supports=v;
  const controller=new AbortController();
  await watchPdsMcpFileSync({projects,folderMode:true,signal:controller.signal,
   pds:{discover:async()=>({projects:[...projects,'unapproved']}),folders:async scope=>({scope,folders:['projectMeta','concept','props']})},
   ngs:async(name,args)=>{
    assert.equal(name,'ngs_file_sync_folders');
    assert.ok(projects.includes(args.scope));
    if(args.projectMeta&&!supports)throw Error('unrecognized option');
    return {scope:args.scope,folders:['info'],catalogScopes:2,...(args.projectMeta?{projectMeta:true}:{})};
   },
   push:async({scope,folder})=>{writes.push([v,scope,folder]);return {written:0,failed:0};},
   onError:(_scope,error)=>assert.fail(error),onResult:scope=>{seen.push([v,scope]);if(scope==='neighbor')controller.abort();}
  });
 }
 assert.deepEqual(seen,[...projects.map(p=>[false,p]),...projects.map(p=>[true,p])]);
 assert.deepEqual(writes,[
  ...projects.flatMap(p=>['concept','props'].map(f=>[false,p,f])),
  ...projects.flatMap(p=>['projectMeta','concept','info','props',''].map(f=>[true,p,f])),
 ]);
});

test('catalog v3 sends exact map and assembly folders before publishing their independent heads',async()=>{
 const {catalogSyncScopes,orderSyncScopes,scopeContains,nestedCatalogScope}=await import('../build/folder-mcp-client.mjs');
 const id='request.official.'+'b'.repeat(64), maps='cinematics/maps', assemblies='cinematics/assemblies';
 const canonical=['projectMeta','cinematics','cinematics/meta',maps,maps+'/meta',maps+'/'+id,assemblies,assemblies+'/meta',assemblies+'/'+id];
 const folders=orderSyncScopes(catalogSyncScopes(canonical,['cinematics','cinematics/meta',maps,assemblies],{catalogScopes:3}));
 for(const root of [maps,assemblies]){
  assert.ok(!folders.includes(root));assert.ok(folders.includes(root+'/'+id));
  assert.ok(folders.indexOf(root+'/'+id)<folders.indexOf(root+'/meta'));
  assert.ok(nestedCatalogScope(root+'/'+id));assert.ok(!nestedCatalogScope(root+'/not-an-official-id'));
  assert.ok(scopeContains(root+'/'+id+'/12.json',root+'/'+id));
  assert.ok(!scopeContains(root+'/meta/content.json',root+'/'+id));
 }
 assert.deepEqual(catalogSyncScopes(['cinematics',assemblies+'/meta',assemblies+'/'+id],['cinematics'],{catalogScopes:3}).sort(),
  [assemblies+'/'+id,assemblies+'/meta'].sort());
 assert.ok(catalogSyncScopes(canonical,[],{catalogScopes:2}).every(path=>!path.startsWith(maps)&&!path.startsWith(assemblies)));
});

test('scheduled folder progress is reported by domain without exposing item paths and keeps project metadata first while missing',async()=>{
 const scope='binari',folders=['concept','concept/item-alpha','concept/meta','info','projectMeta','props'];
 const events=[],pushed=[];
 const report=await syncFolderPass({
  scope,pds:{folders:async()=>({scope,folders})},
  ngs:async(_,args)=>({scope,folders:args.projectMeta?['info']:[],catalogScopes:3,...(args.projectMeta?{projectMeta:true}:{})}),
  push:async({folder})=>{pushed.push(folder);return {ok:true,written:Number(folder==='projectMeta'),failed:0};},
  onProgress:(project,event)=>{assert.equal(project,scope);events.push(event);},
 });
 assert.equal(report.completedFolders,pushed.length);
 assert.ok(pushed.indexOf('projectMeta')<pushed.indexOf('info'));
 assert.deepEqual(events.map(e=>e.domain+':'+e.state),
  ['projectMeta:started','projectMeta:completed','concept:started','concept:completed','info:started','info:completed','props:started','props:completed','@root:started','@root:completed']);
 assert.equal(events[0].totalFolders,pushed.length);
 assert.equal(events[0].projectMeta,'acknowledged');
 assert.equal(events.find(e=>e.domain==='concept'&&e.state==='completed').domainCompleted,3);
 assert.equal(events.find(e=>e.domain==='projectMeta'&&e.state==='completed').written,1);
 assert.equal(events.at(-1).completedFolders,pushed.length);
 assert(!JSON.stringify(events).includes('item-alpha'));
});

test('published layer scopes are opt-in and their catalog transfers after all set assets',async()=>{
 const base='background-layers';
 const set=base+'/background.layers.'+'a'.repeat(64);
 const pds=createFolderMcpClient({call:async (name,args)=>{
  assert.equal(name,'npc_project_sync_folders');
  return {scope,actorScopes:true,catalogScopes:3,folders:['cinematics','cinematics/meta',
   ...(args.backgroundLayerScopes?[base,set,base+'/meta']:[])]};
 }});
 const ngs=async()=>({scope,actorScopes:true,catalogScopes:3,folders:['cinematics','cinematics/meta']});
 const pushed=[];
 const opts={scope,pds,ngs,push:async({folder})=>{pushed.push(folder);return {written:0,failed:0};}};
 await syncFolderPass(opts);
 assert(!pushed.some(x=>x.startsWith(base)));
 pushed.length=0;
 await syncFolderPass({...opts,backgroundLayerScopes:true});
 assert.deepEqual(pushed.filter(x=>x.startsWith(base)),[set,base+'/meta']);
});

test('start-map metadata and pinned image subtree sync only to a negotiated Local receiver',async()=>{
 const base='cinematics/map-start',pushed=[];
 const pds=createFolderMcpClient({call:async(name,args)=>{
  assert.equal(name,'npc_project_sync_folders');
  return {scope,catalogScopes:3,actorScopes:true,folders:['cinematics','cinematics/meta',...(args.mapStartScopes?[base]:[])],
   ...(args.mapStartScopes?{mapStartScopes:true}:{})};
 }});
 const ngs=async()=>({scope,actorScopes:true,catalogScopes:3,folders:['cinematics','cinematics/meta']});
 const opts={scope,pds,ngs,push:async({folder})=>{pushed.push(folder);return {written:0,failed:0};}};
 await syncFolderPass(opts);assert(!pushed.includes(base));pushed.length=0;
 await syncFolderPass({...opts,mapStartScopes:true});
 assert.deepEqual(pushed.filter(x=>x===base),[base]);pushed.length=0;
 await syncFolderPass({...opts,mapStartScopes:true,ngs:async()=>({scope,folders:['cinematics']})});
 assert(!pushed.includes(base));
});

test('Space keeps the prior background catalog if the canonical catalog advances mid-pass',async()=>{
 const base='background-layers';
 const set=base+'/background.layers.'+'a'.repeat(64);
 const folder=base+'/meta',path=folder+'/content.json';
 let sha='a'.repeat(64),writes=[],deferred=[];
 const pds={
  folders:async()=>({scope,catalogScopes:3,actorScopes:true,folders:['cinematics','cinematics/meta',base,set,folder]}),
  compare:async()=>({scope,groups:[{folder,files:[{path,sha256:sha,size:1}]}],deleted:[]}),
 };
 const ngs=async()=>({scope,catalogScopes:3,actorScopes:true,folders:['cinematics','cinematics/meta']});
 const pass=(mutate)=>syncFolderPass({scope,pds,ngs,retry:false,backgroundLayerScopes:true,pinBackgroundCatalog:true,
  push:async ({folder:f,pds:source})=>{
   if(f===set&&mutate)sha='b'.repeat(64);
   if(f===folder){await source.compare(scope,[],{folder});writes.push(sha);}
   return {written:0,failed:0};
  },onError:(_id,e,f)=>{assert.equal(f,folder);deferred.push(e.message);}});
 await pass(true);
 assert.deepEqual(writes,[]);
 assert.deepEqual(deferred,['PDS_BACKGROUND_CATALOG_ADVANCED']);
 await pass(false);
 assert.deepEqual(writes,['b'.repeat(64)]);
});

test('source compare ignores hosted nested history in direct-only published item scopes without sending tombstones for it',async()=>{
 const roots=['background-layers/background.layers.','cinematics/assembly-props/prop.assembly.'];
 for(const root of roots){
  const folder=root+'a'.repeat(64);
  const active={path:folder+'/source.json',sha256:sha('source')};
  const stale={path:folder+'/placement.json',sha256:sha('old placement')};
  const version={path:folder+'/versions/request.official.'+'b'.repeat(64)+'/source.json',sha256:sha('old source')};
  const removed=[],compared=[];
  const pds=createCanonicalPdsSyncClient({call:async(name,args)=>{
   assert.equal(name,'npc_folders_compare');
   assert.deepEqual(args,{scope,folder,files:compared.length?[stale]:[active,stale],includeDeleted:true});
   compared.push(args.files);
   return {scope,groups:[],deleted:[stale]};
  }});
  const result=await pushSpaceProjectFiles({scope,folder,pds,upload:()=>assert.fail(),ngs:async(name,args)=>{
   if(name==='ngs_file_sync_begin')return receipt(scope,[active,stale,version]);
   if(name==='ngs_file_sync_remove'){removed.push(args.path);return {removed:true};}
   if(name==='ngs_file_sync_finish')return {ok:true,written:0};
   assert.equal(name,'ngs_file_sync_plan');
   assert.equal(args.totalFiles,0);
   return {ok:true};
  }});
  assert.deepEqual(result,{ok:true,written:0,failed:0});
  assert.deepEqual(removed,[stale.path]);
  assert.equal(compared.length,2);

  const bad=createCanonicalPdsSyncClient({call:async()=>({scope,groups:[],deleted:[version]})});
  await assert.rejects(bad.compare(scope,[active,version],{folder,includeDeleted:true}),/PDS_NGS_FILE_SYNC_INVALID/);
 }
 const recursive='cinematics/background-archive/'+'a'.repeat(64);
 const nested={path:recursive+'/versions/old.json',sha256:sha('existing')};
 const untouched=createCanonicalPdsSyncClient({call:async(_name,args)=>{
  assert.deepEqual(args.files,[nested]);
  return {scope,groups:[],deleted:[]};
 }});
 await untouched.compare(scope,[nested],{folder:recursive,includeDeleted:true});
});



for(const category of ['stories','concept','character-plans','prop-documents','background-layers','scenes','maps','assemblies','bgm','tts','fixture-assets'])test(category+' uses the same child sessions and digest verification',async()=>{
 const tools={index:'fixture_index_v1',begin:'fixture_begin_v1',commit:'fixture_commit_v1'};
 const names=category!=='fixture-assets'?{index:'ngs_category_sync_v1_index',begin:'ngs_category_sync_v1_begin',commit:'ngs_category_sync_v1_commit'}:tools;
 const engine=category!=='fixture-assets'?withStoryFolderSync:push=>withCategoryFolderSync(push,{categories:new Map([[category,{
  ...tools,openSource:(pds,scope)=>args=>pds.categorySnapshot(scope,category,args),
 }]])});
 const item=name=>category==='fixture-assets'?name:(category==='scenes'?'':category==='background-layers'?'background.layers.':'request.official.')+name.toLowerCase().repeat(64);
 const leaf={stories:'overview/story.md',concept:'content.md','character-plans':'overview/overview.md','prop-documents':'overview/overview.md'}[category]??'story.md';
 const a=row(category+'/'+item('A')+'/'+leaf,Buffer.from('same'));
 const d=row(category+'/'+item('D')+'/'+leaf,Buffer.from('removed'));
 const e=row(category+'/'+item('E')+'/'+leaf,Buffer.from('new'));
 const folderHash=r=>sha(JSON.stringify([[r.path,r.sha256]])),old=sha('old'),source=sha('source'),lease=sha('lease'),events=[];
 let applied=false;
 const pds={
  async categorySnapshot(s,c,args){
   assert.equal(c,category);
   assert.equal(s,scope);events.push(args.action+(args.folder?':'+args.folder:''));
   if(args.action==='begin')return args.sha256===source?{sha256:source}:{sha256:source,lease,folders:[
    {name:item('A'),sha256:folderHash(a)},{name:item('E'),sha256:folderHash(e)}]};
   assert.equal(args.lease,lease);
   if(args.action==='files')return {folder:item('E'),sha256:folderHash(e),files:[e]};
   return {ok:true};
  },
  async compare(s,known,{folder}){
   events.push('live-delete:'+folder);
   return {scope:s,groups:[],deleted:known};
  },
 };
 const jobs=[];
 const wrapped=engine(async options=>{
  jobs.push(options.folder);
  await options.ngs('ngs_file_sync_begin',{scope,folder:options.folder});
  const sent=options.folder===category+'/'+item('E');
  const known=sent?[]:[{path:d.path,sha256:d.sha256}];
  const initial=await options.pds.compare(scope,known,{folder:options.folder,includeDeleted:true});
  assert.deepEqual(initial,{scope,groups:sent?[{folder:category+'/'+item('E'),files:[e]}]:[],deleted:known});
  if(!sent)await options.pds.compare(scope,initial.deleted,{folder:options.folder,includeDeleted:true});
  await options.ngs('ngs_file_sync_finish',{syncId:id});
  return {ok:true,written:sent?1:0,failed:0};
 });
 const options={scope,pds,folder:category,ngs:async (name,args)=>{
  if(name===names.begin){assert(args.folder.startsWith(category+'/'));return;}
  if(name===names.commit){
   assert.equal(args.sha256,args.folder===category+'/'+item('E')?folderHash(e):null);
   events.push(name);return;
  }
  assert.equal(name,names.index);
  events.push(args.folders?'receiver-folders':'receiver-hash');
  if(args.folders)return {scope,sha256:old,folders:[{name:item('A'),sha256:folderHash(a)},{name:item('D'),sha256:folderHash(d)}]};
  if(events.filter(x=>x===names.commit).length===2)applied=true;
  return {scope,sha256:applied?source:old};
 }};
 assert.equal((await wrapped(options)).written,1);
 assert.deepEqual(jobs,[category+'/'+item('D'),category+'/'+item('E')]);
 assert(!events.includes('files:A'));
 assert(events.includes('live-delete:'+category+'/'+item('D')));
 assert.equal(events.at(-1),'end');
 events.splice(0);
 assert.equal((await wrapped(options)).written,0);
 assert.deepEqual(events,['receiver-hash','begin']);
});

test('cold source never opens a receiver pass; older source or receiver keeps legacy',async()=>{
 let pushes=0;
 const wrapped=withStoryFolderSync(async()=>++pushes,{allowLegacy:true});
 const strict=withStoryFolderSync(async()=>assert.fail('Space must not fall back'));
 const options={scope,folder:'stories',ngs:async()=>({scope,sha256:sha('old')})};
 await assert.rejects(wrapped({...options,pds:{categorySnapshot:async()=>{throw Error('not ready');}}}),/not ready/);
 assert.equal(pushes,0);
 await assert.rejects(strict({...options,pds:{categorySnapshot:async()=>null}}),/PDS_CATEGORY_SNAPSHOT_REQUIRED/);
 assert.equal(await wrapped({...options,pds:{categorySnapshot:async()=>null}}),1);
 assert.equal(await wrapped({...options,ngs:async()=>{throw Error('NGS_FILE_SYNC_SCOPE_DENIED');},
  pds:{categorySnapshot:async()=>assert.fail('old receiver should not acquire lease')}}),2);
});

test('official Concept copies add a scoped pass without replacing legacy scopes',async()=>{
 const newId='concept/request.official.'+'a'.repeat(64);
 const discover=()=>({scope,folders:['concept/meta','concept/one',newId]});
 for(const [state,wanted] of [['legacy',['concept/one','concept/meta']],['not-ready',['concept/one','concept/meta']],
  ['ready',['concept','concept/one','concept/meta']]]){
  const jobs=[];
  await syncFolderPass({scope,base:'concept',retry:false,
   pds:{folders:async()=>discover(),categorySnapshot:async(_s,category,args)=>{
    assert.equal(category,'concept');assert.equal(args.action,'ready');return {state};
   }},
   ngs:async()=>discover(),
   push:async options=>{jobs.push(options.folder);return {ok:true,written:0,failed:0};},
  });
  assert.deepEqual(jobs,wanted,state);
 }
});

test('replica copies top-level scene items before retiring old paths and does not compare both root and children',()=>{
 const item='scenes/'+'d'.repeat(64),legacy='cinematics/'+item;
 const source=['scenes',item,'cinematics','cinematics/meta'];
 const receiver=['cinematics','cinematics/meta',legacy];
 const scopes=orderSyncScopes(catalogSyncScopes(source,receiver,{catalogScopes:3}));
 assert.equal(scopes.includes('scenes'),false);
 assert.ok(scopes.indexOf(item)<scopes.indexOf(legacy));
 assert.ok(scopes.indexOf(item)<scopes.indexOf('cinematics/meta'));
});

test('source mutation ends the old session without retry, removal, or false permanent file failure',async()=>{
 const original=row('npcs/meta/content.json',Buffer.from('before'));
 const old={path:'npcs/meta/old.json',sha256:sha('existing')};
 const events=[];
 const result=pushProjectFiles({scope,folder:'npcs/meta',
  pds:{compare:async()=>({scope,groups:[{folder:'npcs/meta',files:[original]}],deleted:[old]}),
   file:(_scope,path,pin)=>{events.push(['read',path,pin]);return {body:new ReadableStream({
    pull(c){c.error(Error('FOLDER_SOURCE_CHANGED'));}})};}},
  ngs:async(name,args)=>{events.push([name,args]);return name==='ngs_file_sync_begin'?receipt(scope,[old]):{ok:true};},
  upload:()=>assert.fail('stale source must not open any upload'),
 });
 await assert.rejects(result,/FOLDER_SOURCE_CHANGED/);
 assert.deepEqual(events.map(x=>x[0]),['ngs_file_sync_begin','ngs_file_sync_plan','read','ngs_file_sync_abort']);
 assert.deepEqual(events.at(-1)[1],{syncId:id,reason:'source-changed'});
});

test('a stale category yields to other categories and can recover on the next ordinary pass',async()=>{
 const visited=[],recovering=[];
 let changed=true;
 const options={scope,pds:{folders:async()=>({scope,folders:['npcs','props']})},
  ngs:async()=>({scope,folders:['npcs','props']}),
  onError:(_scope,error,folder)=>recovering.push([folder,error.message]),
  sleep:()=>assert.fail('recoverable source change must not block other categories'),
  push:async({folder})=>{visited.push(folder);
   if(folder==='npcs'&&changed)throw Error('STORIES_SNAPSHOT_SOURCE_CHANGED');
   return {written:folder==='npcs'?1:0};}};
 const before=await syncFolderPass(options);
 changed=false;
 const after=await syncFolderPass(options);
 assert.deepEqual(visited.filter(Boolean),['npcs','props','npcs','props']);
 assert.equal(after.completedFolders,before.completedFolders+1);
 assert.deepEqual(recovering,[['npcs','STORIES_SNAPSHOT_SOURCE_CHANGED']]);
});
