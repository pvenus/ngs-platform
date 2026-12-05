import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validLayerRequest} from '../build/background-layer-workspace-ui.mjs';
import {paginateCatalogRoster,searchCatalogRoster} from '../build/catalog-roster-edit.mjs';

const original={schemaVersion:'ngs.background-layer-workflow.v1',projectId:'binari',title:'폐가 진입',
 scene:'젖은 한지와 등불',layers:[{id:'valley',role:'far',direction:'산 능선'},{id:'frame',role:'near',direction:'가까운 바위'}]};
test('creative and revision dialogs emit distinct accepted shape and preserve set ownership',()=>{
 assert.equal(validLayerRequest(original),true);
 assert.equal(validLayerRequest({...original,layers:original.layers.toReversed()}),false);
 assert.equal(validLayerRequest({...original,layers:[original.layers[0],original.layers[0]]}),false);
 const revision={...original,schemaVersion:'ngs.background-layer-update.v1',targetId:'background.layers.'+'a'.repeat(64),expectedRevision:2};
 assert.equal(validLayerRequest(revision),true);
 assert.equal(validLayerRequest({...revision,expectedRevision:0}),false);
 assert.equal(validLayerRequest({...revision,targetId:'ordinary-background'}),false);
});
test('all category bindings select the common roster and route to the background-layer detail',()=>{
 const page=readFileSync(new URL('../build/local-project-page.js',import.meta.url),'utf8');
 const workspace=readFileSync(new URL('../build/background-layer-workspace-ui.mjs',import.meta.url),'utf8');
 const host=readFileSync(new URL('../build/local-project-page-server.mjs',import.meta.url),'utf8');
 assert.match(page,/\['background-layers','배경 레이어',true\]/);
 assert.match(page,/tab==='background-layers'\)[\s\S]{0,200}await mountBackgroundLayerWorkspace/);
 assert.match(host,/\['\/background-layer-workspace-ui.mjs'/);
 assert.match(workspace,/mountCatalogRosterLayout\(/);
 assert.match(workspace,/notice.textContent='배경 레이어 목록을 불러오지 못했어요/);
 assert.match(workspace,/ready=value.createEnabled===true;editReady=value.updateEnabled===true/);
 const rows=Array.from({length:30},(_,i)=>({id:String(i),title:i===29?'우물 뒤뜰':'폐가 '+i}));
 assert.equal(paginateCatalogRoster(rows,2).rows.length,5);
 assert.equal(paginateCatalogRoster(searchCatalogRoster(rows,'우물',['title']),1).rows[0].id,'29');
});

test('catalog reads enforce project access and do not claim create/update readiness without backend',async()=>{
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const q=new URLSearchParams({projectId:'binari'});
 const opts={query:q,authorize(id){assert.equal(id,'binari');},openProject:async()=>({head:async()=>null,readBytes:async()=>null})};
 assert.deepEqual(await backgroundLayerWorkspaceRead(opts),{json:{sets:[],createEnabled:false,updateEnabled:false}});
 await assert.rejects(backgroundLayerWorkspaceRead({...opts,query:new URLSearchParams('projectId=binari&projectId=binari')}),/QUERY_INVALID/);
 await assert.rejects(backgroundLayerWorkspaceRead({...opts,authorize(){throw Error('permission denied')}}),/permission denied/);
 await assert.rejects(backgroundLayerWorkspaceRead({...opts,query:new URLSearchParams({projectId:'binari',assetSha256:'a'.repeat(64)})}),/ASSET_NOT_FOUND/);
});

test('Local real HTTP surface rejects before readiness, then queues one distinct valid generation',async t=>{
 const {createLocalProjectPageServer}=await import('../build/local-project-page-server.mjs');
 const {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-layer-route-'));
 t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const root=join(parent,'projects');
 mkdirSync(join(root,'binari'),{recursive:true,mode:0o700});
 writeFileSync(join(root,'binari','project.json'),'{"name":"비나리"}',{mode:0o600});
 let ready=false;const queued=[];
 const server=createLocalProjectPageServer({root,requestQueue:{enqueue(cmd){queued.push(cmd);return {status:'queued'};}},
  readBackgroundLayerCapabilities:async()=>({createEnabled:ready,updateEnabled:ready})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const list=origin+'/api/background-layers?projectId=binari';
 assert.equal((await fetch(list)).status,401);
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0];
 const {csrfToken,contextId}=await boot.json();
 const post=(requestType,payload)=>fetch(origin+'/api/requests',{method:'POST',headers:{cookie,origin,'content-type':'application/json',
   'x-npcgen-csrf':csrfToken,'x-npcgen-frontend-context':contextId},
   body:JSON.stringify({requestType,payload,idempotencyKey:'layer-pilot-fixture'})});
 assert.equal((await post('background.layer.workflow',original)).status,404);
 assert.deepEqual(queued,[]);
 ready=true;
 assert.deepEqual(await (await fetch(list,{headers:{cookie}})).json(),{sets:[],createEnabled:true,updateEnabled:true});
 assert.equal((await post('background.layer.unknown',original)).status,400);
 assert.equal((await post('background.layer.update',original)).status,400);
 assert.equal((await post('background.layer.update',{...original,schemaVersion:'ngs.background-layer-update.v1',targetId:'background.layers.'+'1'.repeat(64),expectedRevision:1})).status,404);
 assert.equal((await post('background.layer.workflow',original)).status,202);
 assert.equal(queued.length,1);
 assert.deepEqual(queued[0].payload,original);
});

test('only exact PDS readiness opens the deployed Local layer actions',async()=>{
 const {readLocalBackgroundLayerCapabilities}=await import('../build/local-project-page-server.mjs');
 const good={capability:'workflow.background-layer-write.v1',createEnabled:true,updateEnabled:false};
 const read=v=>readLocalBackgroundLayerCapabilities(async url=>{
  assert.equal(url,'http://127.0.0.1:8030/v1/background-layers/ownership/workflow/readiness');
  return Response.json(v);
 });
 assert.deepEqual(await read(good),{createEnabled:true,updateEnabled:false});
 assert.deepEqual(await read({...good,capability:'other'}),{createEnabled:false,updateEnabled:false});
 assert.deepEqual(await read({...good,createEnabled:'true',updateEnabled:1}),{createEnabled:false,updateEnabled:false});
 assert.deepEqual(await readLocalBackgroundLayerCapabilities(async()=>new Response(null,{status:404})),{createEnabled:false,updateEnabled:false});
});
