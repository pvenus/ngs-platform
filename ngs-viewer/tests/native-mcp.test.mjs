import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {realpath,mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spaceViewerMcpResponse} from '../../space-hosting/overlay/build/space-viewer-mcp.mjs';
import {nativeViewerRemote} from '../lib/native-mcp.mjs';
import {backgroundViewerSync} from '../lib/background.mjs';
import {openMirror} from '../lib/mirror.mjs';

const origin='https://binari.example.test', payload=Buffer.from('{"title":"비나리"}');
const hash=createHash('sha256').update(payload).digest('hex'),item={path:'project.json',sha256:hash,size:payload.length};
const actor={'oai-authenticated-user-id':'test-member','oai-authenticated-user-email':'member@sample.test'};
const etag='item-etag', info={size:payload.length,etag,customMetadata:{sha256:hash}};
const options={
 replica:{listWithSizes:async()=>[item,{path:'ops/private.json',size:1,sha256:hash}],
          head:async()=>info,get:async()=>({...info,body:new Blob([payload]).stream()})},
 authorizeParticipant:async user=>user.userId===actor['oai-authenticated-user-id'],
 authorizeResource:async()=>false,
};
const path='/api/viewer/file?'+new URLSearchParams({path:item.path,sha256:hash,offset:0});
function nativeCall(name,args,identity=actor,settings=options){
 return spaceViewerMcpResponse(new Request(origin+'/mcp',{method:'POST',
  headers:{'content-type':'application/json',...identity},
  body:JSON.stringify({jsonrpc:'2.0',id:'fixture',method:'tools/call',params:{name,arguments:args}})}),settings);
}
test('native Space port fails closed without platform actor or team grant and has no write tool',async()=>{
 for(const [headers,status] of [[{},401],[{...actor,'oai-authenticated-user-id':'outsider'},403]]){
  const r=await (await nativeCall('ngs_viewer_manifest',{},headers)).json();
  assert.equal(r.result.structuredContent.status,status);
 }
 assert.equal(await nativeCall('delete_file',{}),null);
 const forbidden=await (await nativeCall('ngs_viewer_file_chunk',{path:'ops/private.json',sha256:hash,offset:0})).json();
 assert.notEqual(forbidden.result.structuredContent.status,200);
});

test('native client retries an expired bearer once without exporting it or taking redirects',async()=>{
 let calls=0,reasons=[];
 const remote=nativeViewerRemote({origin,accessToken:async ({refresh})=>{reasons.push(refresh);return refresh?'test.new':'test.expired';},
  request:async (url,init)=>{
   calls++;assert.equal(url.href,origin+'/mcp');assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');
   if(init.headers.authorization==='Bearer test.expired')return new Response(null,{status:401});
   return spaceViewerMcpResponse(new Request(url,{...init,headers:{...init.headers,...actor}}),options);
  }});
 const got=await remote(path);
 assert.equal(got.status,200);assert.equal(got.fileSha256,hash);assert.deepEqual(got.bytes,payload);
 assert.deepEqual(reasons,[false,true]);assert.equal(calls,2);
 await assert.rejects(remote('https://other.example/mcp'),/VIEWER_NATIVE_MCP_ROUTE/);
 assert.equal(calls,2);
});

test('background sync publishes and rechecks a real P2 with no browser', {skip:process.platform==='win32'},async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'ngs-native-p2-'))),mirror=await openMirror(root);
 const events=[];
 const remote=nativeViewerRemote({origin,accessToken:async()=>'test.token',request:(url,init)=>
  spaceViewerMcpResponse(new Request(url,{...init,headers:{...init.headers,...actor}}),options)});
 const bg=backgroundViewerSync({mirror,remote,onState:e=>events.push(e)});
 t.after(async()=>{await bg.close();await mirror.close();await rm(root,{recursive:true,force:true});});
 await bg.start();
 assert.deepEqual(events.at(-1),{state:'completed',files:1,changed:1,failed:0,removed:0});
 assert.deepEqual(await readFile(join(root,'binari',item.path)),payload);
 await bg.start();
 assert.deepEqual(events.at(-1),{state:'completed',files:1,changed:0,failed:0,removed:0});
});

test('native request submission uses the existing signed-in actor, one call, no CSRF exposure',async()=>{
 let submissions=0;
 const command={requestType:'fixture.test',payload:{projectId:'binari'}};
 const settings={...options,requestQueue:async(url,identity,value)=>{
  assert.deepEqual(identity,actor);
  if(url.pathname==='/__npcgen_session')return Response.json({state:'authenticated',requestWritable:true,csrfToken:'secret',contextId:'secret'});
  assert.equal(url.pathname,'/api/requests');assert.deepEqual(value,command);submissions++;
  return Response.json({status:'queued',queueId:'ngs.space.e4913818-1123-46c4-a6ee-eedb416b96c6'},{status:202});
 }};
 const submit=await(await nativeCall('ngs_viewer_request_submit',{command},actor,settings)).json();
 assert.equal(submit.result.structuredContent.status,202);
 assert.equal(submissions,1);
 const deny=await(await nativeCall('ngs_viewer_request_submit',{command},{...actor,'oai-authenticated-user-id':'outsider'},settings)).json();
 assert.equal(deny.result.structuredContent.status,403);assert.equal(submissions,1);
 const session=await(await nativeCall('ngs_viewer_request_session',{},actor,settings)).json();
 assert.deepEqual(session.result.structuredContent.data,{state:'authenticated',requestWritable:true});
});

test('native Codex MCP negotiates case-sensitive projectMeta under original project grant',async()=>{
 const modern={...item,path:'projectMeta/project.json'};
 const settings={...options,replica:{...options.replica,call:async()=>({scope:'binari',folders:['projectMeta']}),
   listWithSizes:async folder=>{assert.equal(folder,'projectMeta');return [modern];}}};
 const remote=nativeViewerRemote({origin,accessToken:async()=>'test.token',request:(url,init)=>
  spaceViewerMcpResponse(new Request(url,{...init,headers:{...init.headers,...actor}}),settings)});
 const metadata=await remote('/api/viewer/manifest?layout=folder-list&catalogScopes=2&projectMeta=1');
 assert.equal(metadata.status,200);
 assert.deepEqual(JSON.parse(metadata.bytes).folders,['projectMeta']);
 const scope=await remote('/api/viewer/manifest?layout=folder&folder=projectMeta&projectMeta=1');
 assert.deepEqual(JSON.parse(scope.bytes).files,[modern]);
 const data=await remote('/api/viewer/file?'+new URLSearchParams({path:modern.path,sha256:hash,offset:0,projectMeta:1}));
 assert.equal(data.status,200);assert.deepEqual(data.bytes,payload);
});

test('versioned Story routes use dedicated native tools and browser admission',async()=>{
 const {checkedRelay}=await import('../../space-hosting/overlay/build/space-viewer-bridge.mjs');
 const folder='stories/request.official.'+'a'.repeat(64);
 const prefix='/api/viewer/story-sync/v1/';
 const index=prefix+'index?'+new URLSearchParams({since:'3',digest:hash});
 const files=prefix+'files?'+new URLSearchParams({folder,storyDigest:hash});
 const tools=[];
 const settings={...options,authorizeResource:async(_actor,_project,resource)=>resource==='cinematics',
  replica:{...options.replica,storySyncIndex:async base=>{assert.deepEqual(base,{cursor:'3',sha256:hash});return {cursor:'4',sha256:hash,reset:false,folders:[]};},
   storySyncFiles:async(path,pin)=>{assert.equal(path,folder);assert.equal(pin,hash);return [];}}};
 const remote=nativeViewerRemote({origin,accessToken:async()=>'test.token',request:(url,init)=>{
  tools.push(JSON.parse(init.body).params.name);
  return spaceViewerMcpResponse(new Request(url,{...init,headers:{...init.headers,...actor}}),settings);
 }});
 assert.equal((await remote(index)).status,200);
 assert.equal((await remote(files)).status,200);
 assert.deepEqual(tools,['ngs_viewer_story_index_v1','ngs_viewer_story_files_v1']);
 for(const path of [index,files])assert.ok(checkedRelay({method:'GET',path},origin));
 assert.equal(checkedRelay({method:'GET',path:'/api/viewer/manifest?layout=story-index'},origin),null);
 assert.equal(checkedRelay({method:'GET',path:files+'&storyDigest='+hash},origin),null);
 await assert.rejects(remote('/api/viewer/manifest?layout=story-index'),/VIEWER_NATIVE_MCP_ROUTE/);
});

test('Master Concept v1 stays isolated from Stories and uses the Concept grant',async()=>{
 const {checkedRelay}=await import('../../space-hosting/overlay/build/space-viewer-bridge.mjs');
 const folder='concept/request.official.'+'b'.repeat(64);
 const settings={...options,authorizeResource:async(_actor,_project,resource)=>resource==='concept',
  replica:{...options.replica,conceptSyncIndex:async()=>({cursor:'1',sha256:hash,reset:true,folders:[]}),
   conceptSyncFiles:async(path,pin)=>{assert.equal(path,folder);assert.equal(pin,hash);return [];}}};
 const seen=[];
 const remote=nativeViewerRemote({origin,accessToken:async()=>'test.token',request:(url,init)=>{
  seen.push(JSON.parse(init.body).params.name);
  return spaceViewerMcpResponse(new Request(url,{...init,headers:{...init.headers,...actor}}),settings);
 }});
 for(const path of ['/api/viewer/concept-sync/v1/index','/api/viewer/concept-sync/v1/files?'+new URLSearchParams({folder,storyDigest:hash})]){
  assert.equal((await remote(path)).status,200);
  assert.ok(checkedRelay({method:'GET',path},origin));
 }
 assert.equal((await remote('/api/viewer/story-sync/v1/index')).status,403);
 assert.deepEqual(seen,['ngs_viewer_concept_index_v1','ngs_viewer_concept_files_v1','ngs_viewer_story_index_v1']);
});

for(const [category,route] of [['character-plans','character-sync'],['prop-documents','prop-document-sync']])test(category+' index and files are JSON across both native endpoints',async()=>{
 const {checkedRelay}=await import('../../space-hosting/overlay/build/space-viewer-bridge.mjs');
 const folder=category+'/request.official.'+'c'.repeat(64);
 const value={cursor:'2',sha256:hash,reset:true,folders:[{path:folder,sha256:hash}]};
 const documentSync={[category]:{index:async()=>value,files:async(path,pin)=>{
  assert.equal(path,folder);assert.equal(pin,hash);return [{path:folder+'/overview/overview.md',size:4,sha256:hash}];
 }}};
 const settings={...options,authorizeResource:async(_actor,_project,resource)=>resource==='cinematics',
  replica:{...options.replica,documentSync}};
 const remote=nativeViewerRemote({origin,accessToken:async()=>'test.token',request:(url,init)=>
  spaceViewerMcpResponse(new Request(url,{...init,headers:{...init.headers,...actor}}),settings)});
 const prefix='/api/viewer/'+route+'/v1/';
 const index=await remote(prefix+'index');assert.equal(index.status,200);assert.deepEqual(JSON.parse(index.bytes),value);
 const url=prefix+'files?'+new URLSearchParams({folder,storyDigest:hash});
 const files=await remote(url);assert.equal(files.status,200);assert.equal(JSON.parse(files.bytes).files.length,1);
 assert.ok(checkedRelay({method:'GET',path:url},origin));
 assert.equal(checkedRelay({method:'GET',path:prefix+'files?'+new URLSearchParams({folder:folder.replace(category,'stories'),storyDigest:hash})},origin),null);
});
