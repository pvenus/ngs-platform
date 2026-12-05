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
