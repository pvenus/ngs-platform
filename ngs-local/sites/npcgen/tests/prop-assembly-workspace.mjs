import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {propAssemblyCreateType,propAssemblyReviseType,propAssemblyCreateSchema,propAssemblyReviseSchema,
 propAssemblySubtree,propAssemblyCatalogSchema,validPropAssemblyRequest,propAssemblyReferenceChoices} from '../build/prop-assembly-contract.mjs';
import {propAssemblyWorkspaceRead} from '../build/prop-assembly-workspace-read.mjs';
import {propAssemblyFolderDeletePayload} from '../build/prop-folder-delete-contract.mjs';
import {catalogSyncScopes,orderSyncScopes,nestedCatalogScope,createFolderMcpClient} from '../build/folder-mcp-client.mjs';
import {createRSQueueConsumer,createSpaceRSQueueConsumer} from '../build/rs-mcp.mjs';

const hash=data=>createHash('sha256').update(data).digest('hex');
const json=v=>Buffer.from(JSON.stringify(v));
const id='prop.assembly.'+'a'.repeat(64),mate='prop.assembly.'+'b'.repeat(64),newest='prop.assembly.'+'c'.repeat(64);
const bg='background.layers.'+'d'.repeat(64),officialRequestId='request.official.'+'f'.repeat(64);
const png=Buffer.alloc(88,2),sheet=Buffer.alloc(100,3),sha256=hash(png);
const reference={itemId:bg,revision:3,artifactKind:'near-01',sha256};
const payload={schemaVersion:propAssemblyCreateSchema,projectId:'binari',name:'폐가 대문 지붕',propKind:'roof',requirements:'고정 측면과 사선 면',reference};
const revise={...payload,schemaVersion:propAssemblyReviseSchema,targetId:id,expectedRevision:1};
const asset=(id,bytes)=>({id,role:id,sha256:hash(bytes),bytes:bytes.length,width:120,height:180});
const row={id,name:payload.name,propKind:payload.propKind,requirements:payload.requirements,reference,revision:1,publishedAt:2,officialRequestId,
 status:'published',assets:[asset('original',png),asset('sprite-sheet',sheet)]};
const draft={...row,id:newest,name:'폐가 담벼락',propKind:'wall',publishedAt:3,status:'saving',assets:[row.assets[0]]};
function fixture(){
 const paths=new Map();
 const cat=(root,schemaVersion,rows)=>{
  const entries={};
  for(const row of rows){
   const source=json(row);paths.set(root+'/'+row.id+'/source.json',source);entries[row.id]={sha256:hash(source)};
  }
  paths.set(root+'/meta/content.json',json({schemaVersion,itemIds:rows.map(row=>row.id),entries}));
 };
 cat(propAssemblySubtree,propAssemblyCatalogSchema,[{...row,id:mate,publishedAt:1},row,draft]);
 const layers=[{id:'near-01',role:'near',direction:'실제 근경'}];
 const background={id:bg,title:'폐가 진입',scene:'먼 산과 마른 풀',revision:3,publishedAt:4,layers,depthGroup:'near',officialRequestId,
  assets:[{id:'original',role:'original',sha256:hash(sheet),bytes:sheet.length},{id:'near-01',role:'near',sha256,bytes:png.length}]};
 cat('cinematics/background-layer-sets','ngs.background-layer-folder-catalog.v1',[background]);
 for(const item of [id,newest,mate])paths.set(propAssemblySubtree+'/'+item+'/'+sha256+'.png',png);
 return {paths,background};
}

test('fixed image types, named requests and exact published near pin',()=>{
 const {background}=fixture();
 assert.deepEqual(propAssemblyReferenceChoices([background])[1].pin,reference);
 assert.equal(validPropAssemblyRequest(propAssemblyCreateType,payload),true);
 assert.equal(validPropAssemblyRequest(propAssemblyReviseType,revise),true);
 for(const invalid of [{...payload,name:''},{...payload,propKind:'roofing'},{...payload,reference:{...reference,artifactKind:'../near-01'}},
  {...payload,reference:{...reference,revision:0}},{...payload,artifact:'extra'}])
  assert.equal(validPropAssemblyRequest(propAssemblyCreateType,invalid),false);
 assert.equal(validPropAssemblyRequest(propAssemblyCreateType,revise),false);
});

test('reader takes canonical index, displays confirmed original while sheet pending and isolates stale item',async()=>{
 const {paths}=fixture();
 const read=(args={})=>propAssemblyWorkspaceRead({query:new URLSearchParams({projectId:'binari',...args}),
  authorize:()=>{},openProject:async()=>({readBytes:async p=>paths.get(p)??null})});
 assert.deepEqual((await read()).json.items.map(x=>[x.id,x.status,x.assets.length]),[
  [newest,'saving',1],[id,'published',2],[mate,'published',2]]);
 assert.equal((await read({itemId:newest,assetSha256:sha256})).mime,'image/png');
 assert.deepEqual((await read({itemId:newest,assetSha256:sha256})).bytes,png);
 await assert.rejects(read({itemId:newest,assetSha256:hash(sheet)}),/ASSET_NOT_FOUND/);
 paths.set(propAssemblySubtree+'/'+mate+'/source.json',json({...row,id:mate,name:'아직 인덱스에 없는 새 레코드'}));
 const current=(await read()).json;
 assert.deepEqual(current.syncingItemIds,[mate]);
 assert.deepEqual(current.items.map(x=>x.id),[newest,id]);
 await assert.rejects(read({itemId:mate,assetSha256:sha256}),/REPLICA_UNAVAILABLE/);
 await assert.rejects(read({itemId:'../title',assetSha256:sha256}),/QUERY_INVALID/);
});

test('Local NGS authenticated HTTP gate, create/revise pins, guarded delete and constrained shared detail',async t=>{
 const {createLocalProjectPageServer}=await import('../build/local-project-page-server.mjs');
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-prop-assembly-route-'));
 t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const root=join(parent,'projects'),project=join(root,'binari');
 mkdirSync(project,{recursive:true,mode:0o700});
 writeFileSync(join(project,'project.json'),'{"name":"비나리"}',{mode:0o600});
 for(const [path,body] of fixture().paths){
  const target=join(project,path);mkdirSync(dirname(target),{recursive:true,mode:0o700});writeFileSync(target,body,{mode:0o600});
 }
 let ready=false;const commands=[];
 const server=createLocalProjectPageServer({root,requestQueue:{enqueue(cmd){commands.push(cmd);return {queueId:'ngs.local.'+randomUUID(),status:'queued'};}},
  readPropAssemblyDeleteReady:async()=>ready,readPropAssemblyCapabilities:async()=>({createEnabled:ready,updateEnabled:ready})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port,list=origin+'/api/assembly-props?projectId=binari';
 assert.equal((await fetch(list)).status,401);
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0],{csrfToken,contextId}=await boot.json();
 const post=(requestType,payload)=>fetch(origin+'/api/requests',{method:'POST',headers:{origin,cookie,'content-type':'application/json',
  'x-npcgen-csrf':csrfToken,'x-npcgen-frontend-context':contextId},body:JSON.stringify({requestType,payload,idempotencyKey:randomUUID()})});
 const remove=propAssemblyFolderDeletePayload({id,expected:{revision:1,officialRequestId}});
 assert.equal((await post(propAssemblyCreateType,payload)).status,404);
 assert.equal((await post('file.delete',remove)).status,404);
 assert.deepEqual(commands,[]);
 ready=true;
 const listing=await (await fetch(list,{headers:{cookie}})).json();
 assert.equal(listing.items[0].status,'saving');
 assert.equal(listing.items[1].id,id);
 assert.equal(listing.createEnabled,true);assert.equal(listing.deleteEnabled,true);assert.equal(listing.updateEnabled,true);
 assert.equal((await post(propAssemblyCreateType,{...payload,reference:{...reference,sha256:hash(sheet)}})).status,409);
 assert.equal((await post(propAssemblyCreateType,{...payload,reference:{...reference,revision:2}})).status,409);
 assert.equal((await post(propAssemblyCreateType,payload)).status,202);
 assert.deepEqual(commands[0].payload,payload);
 assert.equal((await post(propAssemblyReviseType,{...revise,expectedRevision:2})).status,409);
 assert.equal((await post(propAssemblyReviseType,revise)).status,202);
 assert.equal((await post('file.delete',{...remove,target:{...remove.target,path:'meta'}})).status,400);
 assert.equal((await post('file.delete',remove)).status,202);
 assert.deepEqual(commands[2].payload,remove);
 const img=await fetch(list+'&itemId='+newest+'&assetSha256='+sha256,{headers:{cookie}});
 assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/png');
 assert.deepEqual(Buffer.from(await img.arrayBuffer()),png);
 const js=await fetch(origin+'/prop-assembly-workspace-ui.mjs');
 assert.equal(js.status,200);assert.match(await js.text(),/mountCatalogRosterLayout\(/);
});

test('official Local relay forwards bound input without changes; Space relay rejects it',async()=>{
 const k='ngs.local.'+randomUUID(),item={queueId:k,idempotencyKey:k,requestType:propAssemblyCreateType,payload};
 const receipt={status:'registered',officialRequestId:'request.official.'+hash(JSON.stringify(['request.official.v1','local','binari',k]))};
 const local=createRSQueueConsumer({callNGS:async(name)=>name==='ngs_request_queue_list'?{requests:[item]}:{queueId:k,status:'acknowledged'},
  callRS:async(_,cmd)=>{assert.deepEqual(cmd.payload,payload);return receipt;}});
 assert.equal((await local.pollOnce()).acknowledged,1);
 const space=createSpaceRSQueueConsumer({callNGS:async()=>({requests:[{...item,queueId:k.replace('.local.','.space.'),idempotencyKey:k.replace('.local.','.space.')}]}),callRS:assert.fail});
 assert.equal((await space.pollOnce()).rejected,1);
});

test('replica sync negotiates support, scopes canonical folders and schedules meta after item folders',async()=>{
 const m=propAssemblySubtree+'/meta',child=propAssemblySubtree+'/'+id;
 const sent=[];
 const client=createFolderMcpClient({call(name,args){sent.push(args);return {scope:'binari',catalogScopes:3,propAssemblyScopes:true,folders:[m,child]};}});
 assert.deepEqual((await client.folders('binari',{catalogScopes:3,actorScopes:true,backgroundLayerScopes:true,propAssemblyScopes:true})).folders,[m,child]);
 assert.deepEqual(sent[0],{scope:'binari',catalogScopes:3,actorScopes:true,backgroundLayerScopes:true,propAssemblyScopes:true});
 assert.equal(nestedCatalogScope(child),true);
 assert.equal(nestedCatalogScope(propAssemblySubtree+'/source.json'),false);
 assert.deepEqual(orderSyncScopes(catalogSyncScopes([m,child],[],{catalogScopes:3})),[child,m]);
 assert.deepEqual(catalogSyncScopes([m,child],[],{catalogScopes:2}),[]);
 const ui=readFileSync(new URL('../build/prop-assembly-workspace-ui.mjs',import.meta.url),'utf8');
 assert.match(ui,/background-layer-preview/);
});

test('native sync copies assembly-prop items before catalog and cannot prune them on a pre-feature sender',async()=>{
 const {syncFolderPass}=await import('../build/pds-mcp-file-sync.mjs');
 const scope='binari',m=propAssemblySubtree+'/meta',child=propAssemblySubtree+'/'+id;
 let sourceHasScopes=false;
 const pushed=[];
 const pds=createFolderMcpClient({call:async (name,args)=>{
  assert.equal(name,'npc_project_sync_folders');
  if(!sourceHasScopes&&args.propAssemblyScopes===true)throw Error('pre-feature source');
  const enabled=sourceHasScopes&&args.propAssemblyScopes===true;
  return {scope,catalogScopes:3,actorScopes:true,folders:['cinematics','cinematics/meta',...(enabled?[propAssemblySubtree,m,child]:[])],
   ...(enabled?{propAssemblyScopes:true}:{})};
 }});
 const opts={scope,pds,retry:false,propAssemblyScopes:true,backgroundLayerScopes:true,parallelFolders:true,
  ngs:async()=>({scope,catalogScopes:3,actorScopes:true,folders:['cinematics','cinematics/meta',propAssemblySubtree,m,child]}),
  push:async({folder})=>{pushed.push(folder);return {written:0,failed:0};}};
 await syncFolderPass(opts);
 assert.equal(pushed.some(x=>x.startsWith(propAssemblySubtree)),false);
 sourceHasScopes=true;
 pushed.length=0;
 await syncFolderPass(opts);
 assert.deepEqual(pushed.filter(x=>x.startsWith(propAssemblySubtree)),[child,m]);
});
