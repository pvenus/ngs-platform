import assert from 'node:assert/strict';
import test from 'node:test';
import {spaceViewerResponse} from '../build/space-viewer-export.mjs';
import {checkedRelay,relayFetch,runBridge} from '../build/space-viewer-bridge.mjs';

const space='https://binari.example.test',loop='http://127.0.0.1:5281';
const actor={'oai-authenticated-user-id':'team-editor','oai-authenticated-user-email':'team@sample.test'};
const sha256='a'.repeat(64),rows=[
 {path:'project.json',sha256,size:2},
 {path:'npcs/npc.abc/metadata.json',sha256,size:128},
 {path:'cinematics/assemblies/not-for-this-user.json',sha256,size:128},
 {path:'npcs/.backup/metadata.json',sha256,size:12},
 {path:'ops/config.json',sha256,size:39},
];
function viewer(path,{headers=actor,method='GET',...overrides}={}){
 const options={authorizeParticipant:async user=>user.userId==='team-editor',authorizeResource:async (user,id,r)=>r==='npcs',
  replica:{listWithSizes:async()=>rows},bridgeScript:'fixture();',...overrides};
 return spaceViewerResponse(new Request(space+path,{headers,method}),options);
}

test('manifest uses native participant grant then per-workspace grants, no OPS and no hidden files',async()=>{
 assert.equal((await viewer('/api/viewer/manifest',{headers:{}})).status,401);
 assert.equal((await viewer('/api/viewer/manifest',{authorizeParticipant:async()=>false})).status,403);
 assert.equal((await viewer('/api/viewer/manifest',{headers:{...actor,origin:loop}})).status,403);
 assert.equal((await viewer('/api/viewer/manifest',{headers:{...actor,'Sec-Fetch-Site':'cross-site'}})).status,403);
 assert.equal((await viewer('/api/viewer/manifest',{method:'POST'})).status,405);
 assert.equal((await viewer('/api/viewer/manifest?a=b')).status,400);
 const proof=await viewer('/api/viewer/manifest');
 assert.equal(proof.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(await proof.json(),{projectId:'binari',resources:['project','npcs','motion-presets','audio'],files:rows.slice(0,2)});
});

test('bridge is top-level native-authenticated, requires explicit consent, retains opener and avoids credential exports',async()=>{
 const unauth=await viewer('/viewer/bridge',{headers:{}});
 assert.equal(unauth.status,401);assert.match(await unauth.text(),/로그인/);
 assert.equal((await viewer('/viewer/bridge',{headers:{...actor,'Sec-Fetch-Dest':'iframe'}})).status,403);
 const page=await viewer('/viewer/bridge',{headers:{...actor,'Sec-Fetch-Dest':'document','Sec-Fetch-Site':'cross-site'}});
 assert.equal(page.status,200);
 assert.equal(page.headers.get('cross-origin-opener-policy'),'unsafe-none');
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 const html=await page.text();
 assert.match(html,/viewer-allow/);assert.match(html,/src="\/viewer\/bridge.js"/);
 assert.equal(await(await viewer('/viewer/bridge.js')).text(),'fixture();');
 assert.equal((await viewer('/viewer/bridge.js',{headers:{...actor,origin:loop}})).status,403);
});

test('pinned binary ranges reject traversal, unauthorized targets and stale writes; bound actual body',async()=>{
 const bytes=new TextEncoder().encode('hello world');
 const info={size:bytes.length,customMetadata:{sha256},etag:'E1'};
 let checked;
 const replica={
  head:async()=>info,
  get:async(_path,opts)=>{
   checked=opts;
   const {offset,length}=opts.range;
   return {...info,body:new Response(bytes.subarray(offset,offset+length)).body};
  }
 };
 const path='npcs/npc.abc/metadata.json';
 const req=(p,offset=6,sha=sha256)=>'/api/viewer/file?'+new URLSearchParams({path:p,offset,sha256:sha});
 const found=await viewer(req(path),{replica});
 assert.equal(found.status,200);assert.equal(found.headers.get('x-ngs-file-offset'),'6');
 assert.equal(found.headers.get('x-ngs-file-size'),'11');assert.equal(found.headers.get('x-ngs-file-sha256'),sha256);
 assert.equal(await found.text(),'world');
 assert.deepEqual(checked,{onlyIf:{etagMatches:'E1'},range:{offset:6,length:5}});
 assert.equal((await viewer(req(path,11),{replica})).status,416);
 assert.equal((await viewer(req(path,0,'f'.repeat(64)),{replica})).status,409);
 assert.equal((await viewer(req('npcs/../ops/config.json',0),{replica})).status,400);
 assert.equal((await viewer(req('cinematics/assemblies/not-for-this-user.json',0),{replica,authorizeResource:async (u,p,r)=>r==='cinematics'})).status,403);
 assert.equal((await viewer(req('npcs/.backup/metadata.json',0),{replica})).status,400);
 assert.equal((await viewer(req(path),{replica:{...replica,get:async()=>({...info,etag:'new',body:new Response(bytes).body})}})).status,409);
 assert.equal((await viewer(req(path),{replica:{...replica,get:async()=>({...info,body:new Response(bytes).body})}})).status,503);
});

test('browser relay never exports Space tokens and preserves the same official queue body',async()=>{
 const session={backend:'space',state:'authenticated',requestWritable:true,csrfToken:'secret-csrf',contextId:'secret-context'};
 const direct=()=>Promise.resolve(Response.json(session));
 const remote=await relayFetch(checkedRelay({path:'/__npcgen_session',method:'GET'},space),direct);
 const view=await remote.json();assert.notEqual(view.csrfToken,session.csrfToken);assert.notEqual(view.contextId,session.contextId);
 const body=JSON.stringify({requestType:'npc.workflow',payload:{test:'unchanged'}});
 const input={path:'/api/requests',method:'POST',headers:{'content-type':'application/json',
  'x-npcgen-csrf':view.csrfToken,'x-npcgen-frontend-context':view.contextId},body};
 let writes=0;
 const cap=async()=>Response.json({...session,motionFolderDeleteEnabled:true});
 const latest=checkedRelay({path:'/__npcgen_session',method:'GET',workspaceProtocol:4},space);
 assert.equal((await (await relayFetch(latest,cap)).json()).motionFolderDeleteEnabled,true);
 assert.equal((await (await relayFetch(checkedRelay({path:'/__npcgen_session',method:'GET'},space),cap)).json()).motionFolderDeleteEnabled,undefined);
 assert.equal(checkedRelay({...input,workspaceProtocol:4},space),null);
 const result=await relayFetch(checkedRelay(input,space),async (url,opts)=>{
  if(url.pathname==='/__npcgen_session')return direct();
  writes++;
  assert.equal(url.href,space+'/api/requests');assert.equal(opts.credentials,'same-origin');assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.get('x-npcgen-csrf'),session.csrfToken);
  assert.equal(opts.headers.get('x-npcgen-frontend-context'),session.contextId);
  assert.equal(opts.body,body);return Response.json({ok:true},{status:202});
 });
 assert.equal(writes,1);assert.equal(result.status,202);
 const denied=await relayFetch(checkedRelay(input,space),async()=>Response.json({...session,requestWritable:false}));
 assert.equal(denied.status,403);
 assert.equal(checkedRelay({...input,path:'/api/space-machine-mcp'},space),null);
 assert.equal(checkedRelay({...input,path:'//evil.test/api/requests'},space),null);
 assert.equal(checkedRelay({...input,path:'/viewer/../api/requests'},space),null);
 assert.equal(checkedRelay({...input,headers:{...input.headers,authorization:'secret'}},space),null);
 assert.equal(checkedRelay({...input,headers:{...input.headers,'x-npcgen-csrf':'secret'}},space),null);
 assert.equal(checkedRelay({method:'GET',path:'/api/requests?queueId=1&queueId=2'},space),null);
});


test('approved browser broker binds opener source, fixed origin, nonce and request ID',async()=>{
 const out=[],hooks={},timer={},textNode={},nonce='b'.repeat(64);
 const button={addEventListener(type,handler){hooks[type]=handler;}};
 const peer={postMessage(message,origin){out.push({message,origin});}};
 const window={opener:peer};window.top=window;
 let reloaded=0;
 const location={origin:space,hash:'#'+nonce,reload(){reloaded++;}};
 runBridge({window,document:{getElementById:id=>id==='viewer-status'?textNode:button},
  location,addEventListener:(type,handler)=>{hooks[type]=handler;},
  setInterval:(fn,ms)=>{assert.equal(ms,2000);timer.tick=fn;return 3;},
  clearInterval:(n)=>{assert.equal(n,3);delete timer.tick;},
  fetch:async()=>Response.json({queue:[]})});
 const data={type:'ngs-viewer.request.v1',nonce,id:'42',method:'GET',path:'/api/requests'};
 await hooks.message({origin:loop,source:peer,data});
 assert.deepEqual(out,[]);
 hooks.click({isTrusted:false});assert.deepEqual(out,[]);
 hooks.click({isTrusted:true});
 assert.deepEqual(out.shift(),{origin:loop,message:{type:'ngs-viewer.ready.v1',nonce,workspaceProtocol:6}});
 timer.tick();
 assert.deepEqual(out.shift(),{origin:loop,message:{type:'ngs-viewer.ready.v1',nonce,workspaceProtocol:6}});
 for(const invalid of [{origin:space,source:peer,data},{origin:loop,source:{},data},{origin:loop,source:peer,data:{...data,nonce:'x'}}]){
  await hooks.message(invalid);
  assert.deepEqual(out,[]);
 }
 await hooks.message({origin:loop,source:peer,data});
 const [{message,origin}]=out;
 assert.equal(origin,loop);assert.equal(message.type,'ngs-viewer.response.v1');assert.equal(message.id,'42');
 assert.equal(message.nonce,nonce);assert.deepEqual(JSON.parse(new TextDecoder().decode(message.body)),{queue:[]});
 await hooks.message({origin:loop,source:peer,data});assert.equal(out.length,1);
 hooks.hashchange();assert.equal(reloaded,0);
 location.hash='#'+'c'.repeat(64);hooks.hashchange();assert.equal(reloaded,1);
 timer.tick();assert.equal(timer.tick,undefined);
 await hooks.message({origin:loop,source:peer,data:{...data,id:'43'}});assert.equal(out.length,1);

});

test('negotiated folder index exposes only granted scopes; checked folder manifests never enumerate the project',async()=>{
 const requests=[];
 const replica={
  call:async(name,args)=>{requests.push([name,args]);return {scope:'binari',folders:['info','npcs','cinematics','assembly','ops']};},
  listWithSizes:async folder=>{assert.ok(folder);requests.push(['list',folder]);return rows;},
  head:async path=>{requests.push(['head',path]);return null;}
 };
 const list=await viewer('/api/viewer/manifest?layout=folder-list',{replica});
 assert.deepEqual(await list.json(),{projectId:'binari',resources:['project','npcs','motion-presets','audio'],folders:['info','npcs']});
 assert.equal((await viewer('/api/viewer/manifest?layout=folder&folder=cinematics',{replica})).status,403);
 assert.equal((await viewer('/api/viewer/manifest?layout=folder&folder=ops',{replica})).status,403);
 assert.equal((await viewer('/api/viewer/manifest?layout=folder&folder=npcs%2F%2Ex',{replica})).status,400);
 assert.equal((await viewer('/api/viewer/manifest?layout=folder&folder=npcs&folder=info',{replica})).status,400);
 const npcs=await viewer('/api/viewer/manifest?layout=folder&folder=npcs',{replica});
 assert.deepEqual((await npcs.json()).files,[]);
 const item=await viewer('/api/viewer/manifest?layout=folder&folder=npcs%2Fnpc.abc',{replica});
 assert.deepEqual((await item.json()).files,rows.slice(1,2));
 const root=await viewer('/api/viewer/manifest?layout=folder&folder=',{replica});
 assert.deepEqual((await root.json()).files,[]);
 assert.deepEqual(requests.slice(0,3),[['ngs_file_sync_folders',{scope:'binari'}],['list','npcs'],['list','npcs/npc.abc']]);
 assert.deepEqual(requests.slice(3).map(x=>x[1]).sort(),['icon.png','info/project.json','project.json','projectMeta/project.json']);
});

test('motion scoped readers see owner folders, old readers see stable hash aliases without duplicate storage',async()=>{
 const entries=[
  {path:'motion-presets/meta/content.json',sha256,size:11},
  {path:'motion-presets/run/metadata.json',sha256,size:11},
  {path:'motion-presets/run/directions/sw.mp4',sha256,size:11},
 ];
 const calls=[];
 const replica={
  call:async(_name,args)=>({scope:'binari',folders:['motion-presets',...(args.motionPresetScopes?['motion-presets/meta','motion-presets/run']:[])]}),
  listWithSizes:async folder=>{calls.push(folder);return entries.filter(row=>!folder||row.path.startsWith(folder+'/'));},
  head:async path=>entries.find(x=>x.path===path)?{size:11,etag:'verified-etag',customMetadata:{sha256}}:null,
  get:async path=>{assert.equal(path,entries[2].path);return {size:11,etag:'verified-etag',customMetadata:{sha256},body:new Response('hello world').body};},
 };
 const req=async path=>(await viewer(path,{replica})).json();
 const base='/api/viewer/manifest?layout=';
 assert.deepEqual((await req(base+'folder-list')).folders,['motion-presets']);
 assert.deepEqual((await req(base+'folder-list&motionPresetScopes=1')).folders,
                  ['motion-presets','motion-presets/meta','motion-presets/run']);
 assert.deepEqual((await req(base+'folder&folder=motion-presets%2Frun')).files,entries.slice(1));
 assert.deepEqual((await req(base+'folder&folder=motion-presets')).files.map(x=>x.path),
                  ['motion-presets/assets/'+sha256+'.mp4','motion-presets/presets/run.json']);
 const path='motion-presets/assets/'+sha256+'.mp4';
 const oldAsset=await viewer('/api/viewer/file?'+new URLSearchParams({path,sha256,offset:0}),{replica});
 assert.equal(oldAsset.status,200);assert.equal(await oldAsset.text(),'hello world');
 assert.deepEqual(calls,['motion-presets/run','motion-presets','motion-presets']);
});

test('generic scope discovery keeps legacy whole reads and maps the cinematic root-only alias',async()=>{
 const paths=[
  'cinematics/sequence-archive.json','cinematics/scenes/scene1/source.png','cinematics/meta/content.json','ui/assets/meta/content.json'];
 const entries=paths.map(path=>({path,sha256,size:11}));
 const calls=[];
 const replica={
  call:async(_name,args)=>({scope:'binari',folders:args.catalogScopes?['cinematics','cinematics/meta','cinematics/scenes/scene1','ui','ui/assets','ui/assets/meta']:['cinematics','ui']}),
  listWithSizes:async(folder,{rootOnly}={})=>{calls.push([folder,rootOnly]);return entries;},
 };
 const req=async (path,grants=()=>true)=>(await viewer(path,{replica,authorizeResource:grants})).json();
 const base='/api/viewer/manifest?layout=';
 assert.deepEqual((await req(base+'folder-list')).folders,['cinematics','ui']);
 assert.deepEqual((await req(base+'folder-list&catalogScopes=1')).folders,
                  ['cinematics','cinematics/meta','cinematics/scenes/scene1','ui','ui/assets','ui/assets/meta','cinematics/@root']);
 assert.deepEqual((await req(base+'folder-list&catalogScopes=1',(_,__,r)=>r==='assembly')).folders,['cinematics']);
 const aliases=await req(base+'folder&folder=cinematics%2F%40root');
 assert.deepEqual(aliases.files,[entries[0]]);
 assert.deepEqual(calls,[['cinematics/@root',true]]);
});

test('catalog v2 requires opt-in for Background and Prop; older Viewer still reads Background aliases',async()=>{
 const root='cinematics/background-archive',id='b'.repeat(64),canonical=root+'/'+id+'/source.png';
 const entries=[
  {path:root+'/meta/content.json',sha256,size:11},{path:canonical,sha256,size:11},
  {path:root+'/sequences/one/frame.png',sha256,size:11}
 ];
 const replica={
  call:async(_name,args)=>({scope:'binari',folders:['cinematics','cinematics/meta',root,'props',...(args.catalogScopes===2?
   [root+'/meta',root+'/'+id,root+'/sequences','props/meta','props/chest']:[])]}),
  listWithSizes:async folder=>folder.endsWith('/@root')?[{path:root+'/'+id+'.json',sha256,size:11}]:entries.filter(item=>item.path.startsWith(folder+'/')),
  head:async path=>entries.some(x=>x.path===path)?{size:11,etag:'pinned',customMetadata:{sha256}}:null,
  get:async path=>{assert.equal(path,canonical);return {size:11,etag:'pinned',customMetadata:{sha256},body:new Response('hello world').body};}
 };
 const request=path=>viewer(path,{replica,authorizeResource:()=>true});
 const base='/api/viewer/manifest?layout=';
 const v1=await (await request(base+'folder-list&catalogScopes=1')).json();
 assert.ok(v1.folders.includes(root));assert.ok(!v1.folders.includes(root+'/meta'));
 const v2=await (await request(base+'folder-list&catalogScopes=2')).json();
 assert.ok(v2.folders.includes(root+'/meta'));assert.ok(v2.folders.includes(root+'/@root'));assert.ok(v2.folders.includes('props/chest'));
 const bare=await (await request(base+'folder&folder='+encodeURIComponent(root))).json();
 assert.deepEqual(bare.files.map(x=>x.path),[root+'/'+id+'.png',root+'/sequences/one/frame.png']);
 const scopes=await (await request(base+'folder&folder='+encodeURIComponent(root+'/@root'))).json();
 assert.deepEqual(scopes.files.map(x=>x.path),[root+'/'+id+'.json']);
 const body=await request('/api/viewer/file?'+new URLSearchParams({path:root+'/'+id+'.png',offset:0,sha256}));
 assert.equal(body.status,200);assert.equal(await body.text(),'hello world');
});

test('projectMeta projects canonical pairs for current clients and legacy aliases for installed viewers',async()=>{
 const nodes=['projectMeta/project.json','projectMeta/icon.png','info/project.json','info/icon.png'];
 const entries=nodes.map((path,i)=>({path,sha256:(i+1).toString().repeat(64),size:11}));
 const item=path=>entries.find(e=>e.path===path);
 const requests=[];
 const head=async path=>item(path)?{size:11,etag:'stored',customMetadata:{sha256:item(path).sha256}}:null;
 const replica={
  call:async()=>({scope:'binari',folders:['projectMeta','info']}),
  listWithSizes:async folder=>entries.filter(row=>!folder||row.path.startsWith(folder+'/')),
  head,get:async path=>{requests.push(path);return {...await head(path),body:new Response('hello world').body};},
 };
 const req=path=>viewer(path,{replica});
 const root='/api/viewer/manifest?layout=';
 assert.deepEqual((await (await req(root+'folder-list')).json()).folders,['info']);
 assert.deepEqual((await (await req(root+'folder-list&projectMeta=1')).json()).folders,['projectMeta','info']);
 assert.deepEqual((await (await req(root+'folder&folder=projectMeta&projectMeta=1')).json()).files,entries.slice(0,2));
 assert.deepEqual((await (await req(root+'folder&folder=info&projectMeta=1')).json()).files,entries.slice(2));
 const old=await (await req(root+'folder&folder=info')).json();
 assert.deepEqual(old.files,entries.slice(0,2).map(e=>({...e,path:e.path.replace('projectMeta/','info/')})));
 const res=await req('/api/viewer/file?'+new URLSearchParams({path:'info/project.json',sha256:entries[0].sha256,offset:0}));
 assert.equal(res.status,200);assert.equal(await res.text(),'hello world');
 assert.deepEqual(requests,['projectMeta/project.json']);
});

test('catalog v3 grants map and assembly item folders independently',async()=>{
 const id='request.official.'+'d'.repeat(64), maps='cinematics/maps', assemblies='cinematics/assemblies';
 const map=maps+'/'+id,assembly=assemblies+'/'+id, base='/api/viewer/manifest?layout=';
 const folders=['cinematics','cinematics/meta',maps,maps+'/meta',map,assemblies,assemblies+'/meta',assembly];
 const entries=[map+'/4.json',assembly+'/5.json'].map(path=>({path,sha256,size:11}));
 const replica={call:async(_name,a)=>{assert.equal(a.catalogScopes,3);return {scope:'binari',folders};},listWithSizes:async()=>entries};
 const req=(suffix,resource)=>viewer(base+suffix,{replica,authorizeResource:(_,__,r)=>r===(resource==='ui'?'ui-assets':resource)});
 const list=await (await req('folder-list&catalogScopes=3','assembly')).json();
 assert.deepEqual(list.folders,['cinematics',assemblies+'/meta',assembly]);
 const cinema=await (await req('folder-list&catalogScopes=3','cinematics')).json();
 assert.ok(cinema.folders.includes(map));assert.ok(!cinema.folders.includes(assembly));
 const read=await (await req('folder&folder='+encodeURIComponent(assembly),'assembly')).json();
 assert.deepEqual(read.files,[entries[1]]);
 assert.equal((await req('folder&folder='+encodeURIComponent(assembly),'cinematics')).status,403);
});

test('browser relay accepts narrow folder exports without allowing arbitrary upload, credential headers, or path traversal',()=>{
 const get=path=>checkedRelay({method:'GET',path},space);
 for(const path of ['/api/viewer/manifest','/api/viewer/manifest?layout=folder-list&projectMeta=1&catalogScopes=3',
  '/api/viewer/manifest?layout=folder&folder=projectMeta&projectMeta=1',
  '/api/viewer/manifest?layout=folder&folder=cinematics%2Fmaps%2Frequest.official.'+'a'.repeat(64)+'&projectMeta=1',
  '/api/viewer/manifest?layout=folder&folder=&projectMeta=1',
  '/api/viewer/file?path=projectMeta%2Fproject.json&sha256='+'b'.repeat(64)+'&offset=0&projectMeta=1'])assert.ok(get(path),path);
 for(const path of ['/api/viewer/manifest?layout=folder&folder=..%2Fsecret',
  '/api/viewer/manifest?layout=folder&folder=npcs&folder=concept','/api/viewer/manifest?layout=folder&folder=projectMeta',
  '/api/viewer/manifest?layout=folder-list&catalogScopes=7','/api/viewer/file?projectMeta=1','/api/ngs-file-sync-file'])assert.equal(get(path),null,path);
 assert.equal(checkedRelay({method:'GET',path:'/api/viewer/manifest',headers:{cookie:'untouchable'}},space),null);
 assert.equal(checkedRelay({method:'POST',path:'/api/viewer/file',body:'{}'},space),null);
});

test('Actor and Story catalogs appear only on negotiated Viewer discovery and use the existing cinematics grant',async()=>{
 const replica={call:async()=>({scope:'binari',folders:['cinematics','cinematics/actors','stories']})};
 const endpoint='/api/viewer/manifest?layout=folder-list&projectMeta=1&catalogScopes=3';
 const response=await viewer(endpoint,{replica});
 assert.equal(response.status,200);
 assert.equal((await response.json()).folders.includes('cinematics/actors'),false);
 const modern=await viewer(endpoint+'&actorScopes=1',{replica,authorizeResource:async(_user,_project,r)=>r==='cinematics'});
 assert.equal(modern.status,200);
 assert.deepEqual((await modern.json()).folders,['cinematics','cinematics/actors','stories']);
 const denied=await viewer(endpoint+'&actorScopes=1',{replica,authorizeResource:async()=>false});
 assert.equal((await denied.json()).folders.includes('cinematics/actors'),false);
 assert.equal(checkedRelay({path:endpoint+'&actorScopes=1',method:'GET'},space)?.method,'GET');
});

test('authorized Viewer sync can discover and read pinned detailed background set folders',async()=>{
 const root='background-layers',bundle=root+'/background.layers.'+'b'.repeat(64);
 const files=[{path:root+'/meta/content.json',sha256,size:32},{path:bundle+'/placement.json',sha256,size:64}];
 const options={authorizeResource:async (_user,_id,resource)=>resource==='cinematics',
  replica:{call:async()=>({scope:'binari',folders:[root,root+'/meta',bundle]}),
   listWithSizes:async folder=>files.filter(file=>file.path.startsWith(folder+'/'))}};
 const response=await viewer('/api/viewer/manifest?layout=folder-list&catalogScopes=3&actorScopes=1',options);
 assert.equal(response.status,200);
 assert.deepEqual((await response.json()).folders,[root,root+'/meta',bundle]);
 const url='/api/viewer/manifest?'+new URLSearchParams({layout:'folder',folder:bundle});
 assert.ok(checkedRelay({path:url,method:'GET'},space));
 assert.deepEqual((await (await viewer(url,options)).json()).files,[files[1]]);
 assert.equal((await viewer(url,{...options,authorizeResource:async()=>false})).status,403);
 const rejected='/api/viewer/manifest?'+new URLSearchParams({layout:'folder',folder:root+'/fake-set'});
 assert.equal(checkedRelay({path:rejected,method:'GET'},space),null);
 assert.equal((await viewer(rejected,options)).status,400);
});

test('prop documents export only exact overview and metadata to a cinematics grant',async()=>{
 const base='prop-documents/request.official.'+'a'.repeat(64)+'/overview/';
 const matches=['metadata.json','overview.md','stray.md'].map(name=>({path:base+name,sha256,size:1}));
 const get=(granted,endpoint='/api/viewer/manifest')=>viewer(endpoint,{authorizeResource:async (u,p,r)=>r===granted,
  replica:{listWithSizes:async()=>matches,call:async()=>({scope:'binari',folders:['prop-documents']})}});
 assert.deepEqual((await (await get('cinematics')).json()).files,matches.slice(0,2));
 assert.deepEqual((await (await get('props')).json()).files,[]);
 const discovery='/api/viewer/manifest?layout=folder-list&projectMeta=1&catalogScopes=3&actorScopes=1';
 assert.deepEqual((await (await get('cinematics',discovery)).json()).folders,['prop-documents']);
 assert.deepEqual((await (await get('props',discovery)).json()).folders,[]);
});

test('independent production roots reuse existing grants in discovery, export and browser relay',async()=>{
 const id='request.official.'+'f'.repeat(64);
 const scopes=[['scenes/'+'f'.repeat(64),'cinematics','source.png'],['ui-assets/'+id,'ui','manifest.json'],['maps/'+id,'cinematics','map-start/2.start.json'],
  ['maps/start-map-workspace','cinematics','map-start/placement.json'],
  ['actors/'+id,'cinematics','metadata.json'],['assemblies/'+id,'assembly','3.json'],
  ['titles/'+id,'ui','metadata.json']];
 const folders=scopes.map(([folder])=>folder);
 const entries=scopes.map(([folder,,file])=>({path:folder+'/'+file,sha256,size:11}));
 const replica={call:async()=>({scope:'binari',folders}),listWithSizes:async()=>entries};
 const opts=resource=>({replica,authorizeResource:async(_,__,r)=>r===(resource==='ui'?'ui-assets':resource)});
 for(const [i,[folder,grant]] of scopes.entries()){
  const index=await viewer('/api/viewer/manifest?layout=folder-list&catalogScopes=3&actorScopes=1',opts(grant));
  assert.equal(index.status,200);
  assert.deepEqual((await index.json()).folders,scopes.filter(([,r])=>grant===r).map(([f])=>f));
  const path='/api/viewer/manifest?'+new URLSearchParams({layout:'folder',folder});
  assert.ok(checkedRelay({method:'GET',path},space));
  assert.equal((await viewer(path,opts(grant==='cinematics'?'ui':'cinematics'))).status,403);
  const list=await viewer(path,opts(grant));
  assert.equal(list.status,200);
  assert.deepEqual((await list.json()).files,[entries[i]]);
 }
});
