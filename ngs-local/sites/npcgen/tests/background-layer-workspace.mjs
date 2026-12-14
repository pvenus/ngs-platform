import {browserAssets} from '../build/browser-assets.generated.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validLayerRequest} from '../build/background-layer-workspace-ui.mjs';
import {paginateCatalogRoster,searchCatalogRoster} from '../build/catalog-roster-edit.mjs';

const original={schemaVersion:'ngs.background-layer-workflow.v1',projectId:'binari',title:'폐가 진입',
 scene:'젖은 한지와 등불',layers:[{id:'far',role:'far',direction:'산 능선'},{id:'middle',role:'middle',direction:'숲'},{id:'near',role:'near',direction:'가까운 바위'}]};
const fresh={...original,layers:[original.layers[0],{id:'whole-ground',role:'middle',direction:'통바닥'},{id:'whole-props',role:'near',direction:'전체 프랍'}]};
test('creative and revision dialogs emit distinct accepted shape and preserve set ownership',()=>{
 assert.equal(validLayerRequest(original),false);
 assert.equal(validLayerRequest(fresh),true);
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
 assert.match(page,/\['background-layers','배경 레이어',true\]/);
 assert.match(page,/tab==='background-layers'\)[\s\S]{0,400}await mountBackgroundLayerWorkspace/);
 assert.ok(browserAssets.some(([path])=>path==='/background-layer-workspace-ui.mjs'));
 assert.match(workspace,/mountCatalogRosterLayout\(/);
 assert.match(workspace,/notice.textContent='배경 레이어 목록을 불러오지 못했어요/);
 assert.match(workspace,/ready=hostedGeneration\|\|value.createEnabled===true;splitReady=hostedGeneration\|\|value.detailSplitEnabled===true/);
 const rows=Array.from({length:30},(_,i)=>({id:String(i),title:i===29?'우물 뒤뜰':'폐가 '+i}));
 assert.equal(paginateCatalogRoster(rows,2).rows.length,5);
 assert.equal(paginateCatalogRoster(searchCatalogRoster(rows,'우물',['title']),1).rows[0].id,'29');
});

test('catalog reads enforce project access and do not claim create/update readiness without backend',async()=>{
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const q=new URLSearchParams({projectId:'binari'});
 const opts={query:q,authorize(id){assert.equal(id,'binari');},openProject:async()=>({head:async()=>null,readBytes:async()=>null})};
 assert.deepEqual(await backgroundLayerWorkspaceRead(opts),{json:{sets:[],createEnabled:false,updateEnabled:false,deleteEnabled:false}});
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
 let ready=false,newLayerModes=false;const queued=[];
 const server=createLocalProjectPageServer({root,requestQueue:{enqueue(cmd){queued.push(cmd);return {status:'queued'};}},
  readBackgroundLayerDeleteReady:async()=>ready,readBackgroundLayerCapabilities:async()=>({createEnabled:ready,updateEnabled:ready,detailSplitEnabled:newLayerModes,regenerateEnabled:newLayerModes})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const list=origin+'/api/background-layers?projectId=binari';
 assert.equal((await fetch(list)).status,401);
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0];
 const {csrfToken,contextId}=await boot.json();
 const post=(requestType,payload)=>fetch(origin+'/api/requests',{method:'POST',headers:{cookie,origin,'content-type':'application/json',
   'x-npcgen-csrf':csrfToken,'x-npcgen-frontend-context':contextId},
   body:JSON.stringify({requestType,payload,idempotencyKey:'layer-pilot-fixture'})});
 const staged={...original,layers:[original.layers[0],original.layers[2],original.layers[1]]};
 const {backgroundLayerFolderDeletePayload}=await import('../build/prop-folder-delete-contract.mjs');
 const remove=backgroundLayerFolderDeletePayload({id:'background.layers.'+'a'.repeat(64),
  expected:{revision:1,officialRequestId:'request.official.'+'b'.repeat(64)}});
 assert.equal((await post('file.delete',remove)).status,404);
 assert.equal((await post('background.layer.workflow',fresh)).status,404);
 assert.deepEqual(queued,[]);
 ready=true;
 assert.deepEqual(await (await fetch(list,{headers:{cookie}})).json(),{sets:[],createEnabled:true,updateEnabled:true,deleteEnabled:true});
 assert.equal((await post('background.layer.unknown',original)).status,400);
 assert.equal((await post('background.layer.update',original)).status,400);
 assert.equal((await post('background.layer.update',{...original,schemaVersion:'ngs.background-layer-update.v1',targetId:'background.layers.'+'1'.repeat(64),expectedRevision:1})).status,400);
 assert.equal((await post('background.layer.workflow',original)).status,400);
 assert.equal((await post('background.layer.workflow',staged)).status,400);
 assert.equal((await post('background.layer.workflow',fresh)).status,202);
 assert.equal(queued.length,1);
 assert.deepEqual(queued[0].payload,fresh);
 assert.equal((await post('file.delete',{...remove,target:{...remove.target,path:'meta'}})).status,400);
 assert.equal((await post('file.delete',remove)).status,202);
 assert.deepEqual(queued[1].payload,remove);
 assert.equal((await post('background.layer.workflow',splitSixFixture)).status,400);
 const split={...splitSixFixture,depthGroup:'detail-middle-three',layers:[...splitSixFixture.layers.slice(0,3),{id:'middle-background',role:'middle',direction:'자연 배경'},...splitSixFixture.layers.slice(3)]};
 const regen={...original,reference:originalPin,depthGroup:'regenerate-three'};
 assert.equal((await post('background.layer.workflow',split)).status,404);
 assert.equal((await post('background.layer.workflow',regen)).status,404);
 newLayerModes=true;
 assert.equal((await post('background.layer.workflow',split)).status,409);
 const {hashReplicaBytes}=await import('../build/workspace-read-storage.mjs');
 const canonicalRoot=join(root,'binari','background-layers');
 mkdirSync(join(canonicalRoot,'meta'),{recursive:true,mode:0o700});
 mkdirSync(join(canonicalRoot,originalPin.bundleId),{mode:0o700});
 const source=Buffer.from(JSON.stringify({...withAssets(original),id:originalPin.bundleId,officialRequestId:originalPin.officialRequestId,revision:1,publishedAt:1}));
 writeFileSync(join(canonicalRoot,originalPin.bundleId,'source.json'),source,{mode:0o600});
 writeFileSync(join(canonicalRoot,'meta','content.json'),JSON.stringify({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[originalPin.bundleId],
  entries:{[originalPin.bundleId]:{sha256:await hashReplicaBytes(source)}}}),{mode:0o600});
 assert.equal((await post('background.layer.workflow',split)).status,202);
 assert.equal((await post('background.layer.workflow',regen)).status,202);

 const stale={...split,reference:{...originalPin,sha256:'e'.repeat(64)}};
 assert.equal((await post('background.layer.workflow',stale)).status,409);
 assert.equal(queued.length,4);
 assert.deepEqual(queued[2].payload,split);
 assert.deepEqual(queued[3].payload,regen);
 const continuation={...fresh,scene:'뜰 중앙에 굿터를 두고 집을 화면 뒤에 배치',sceneReference:{...originalPin,viewpoint:'대문 안쪽에서 집을 바라봄'}};
 assert.equal((await post('background.layer.workflow',{...continuation,sceneReference:{...continuation.sceneReference,viewpoint:''}})).status,400);
 assert.equal((await post('background.layer.workflow',{...continuation,sceneReference:{...continuation.sceneReference,sha256:'f'.repeat(64)}})).status,409);
 assert.equal((await post('background.layer.workflow',continuation)).status,202);
 assert.deepEqual(queued[4].payload,continuation);
 const whole=continuation;
 assert.equal((await post('background.layer.workflow',{...whole,sceneReference:null})).status,400);
 assert.equal((await post('background.layer.workflow',{...staged,sceneReference:whole.sceneReference})).status,400);
 const {splitDetailPayload}=await import('../build/background-layer-workspace-ui.mjs');
 const wrongMode={...split,depthGroup:'detail-prop-sheet',layers:[{id:'sky',role:'far',direction:'하늘'},{id:'distant-scenery',role:'middle',direction:'원경'},{id:'prop-sheet',role:'near',direction:'프랍'}]};
 assert.equal((await post('background.layer.workflow',wrongMode)).status,409);
 const plateSet={...JSON.parse(source),layers:whole.layers,
  assets:[JSON.parse(source).assets[0],...whole.layers.map(({id,role},i)=>({id,role,sha256:String(i+1).repeat(64),bytes:256}))]};
 const bytes=Buffer.from(JSON.stringify(plateSet));
 writeFileSync(join(canonicalRoot,originalPin.bundleId,'source.json'),bytes,{mode:0o600});
 writeFileSync(join(canonicalRoot,'meta','content.json'),JSON.stringify({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[originalPin.bundleId],
  entries:{[originalPin.bundleId]:{sha256:await hashReplicaBytes(bytes)}}}),{mode:0o600});
 const sheet=splitDetailPayload('binari',plateSet,{},'프랍 시트');
 assert.equal(sheet.depthGroup,'detail-prop-sheet');
 assert.deepEqual(sheet.layers.map(x=>x.id),['sky','distant-scenery','prop-sheet']);
 assert.equal((await post('background.layer.workflow',sheet)).status,202);
 assert.deepEqual(queued[5].payload,sheet);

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

test('folder roster reads stable per-set source, verifies its catalog pin, and serves only member images',async()=>{
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const {hashReplicaBytes}=await import('../build/workspace-read-storage.mjs');
 const b='background-layers', id='background.layers.'+'f'.repeat(64), paths=new Map();
 const json=v=>new TextEncoder().encode(JSON.stringify(v));
 const raw=Buffer.alloc(80,3),sha256=await hashReplicaBytes(raw);
 const source={id,title:original.title,scene:original.scene,revision:1,publishedAt:1,layers:original.layers,
  assets:[{id:'original',role:'original',sha256,bytes:raw.length},...original.layers.map((l,i)=>({id:l.id,role:l.role,sha256:String(i+1).repeat(64),bytes:80}))]};
 const save=async row=>{
  const data=json(row);paths.set(b+'/'+id+'/source.json',data);
  paths.set(b+'/meta/content.json',json({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[id],entries:{[id]:{sha256:await hashReplicaBytes(data)}}}));
 };
 await save(source);paths.set(b+'/'+id+'/'+sha256+'.png',raw);
 const read=asset=>backgroundLayerWorkspaceRead({query:new URLSearchParams({projectId:'binari',...(asset?{assetSha256:asset}:{})}),
  openProject:async()=>({readBytes:async path=>paths.get(path)??null}),authorize(){}});
 assert.deepEqual((await read()).json.sets,[source]);
 assert.deepEqual((await read(sha256)).bytes,raw);
 const updated={...source,title:'같은 폴더 수정',revision:2};
 paths.set(b+'/'+id+'/source.json',json(updated));
 assert.equal((await read()).json.unavailableSets,1); // never expose the unverified revision.
 await save(updated);
 assert.deepEqual((await read()).json.sets,[updated]);
 await assert.rejects(read('e'.repeat(64)),/ASSET_NOT_FOUND/);
});

test('layer folder discovery uses common per-item scopes and syncs index after set folders',async()=>{
 const {nestedCatalogScope,catalogSyncScopes,orderSyncScopes}=await import('../build/folder-mcp-client.mjs');
 const root='background-layers',marker=root+'/meta',id=root+'/background.layers.'+'a'.repeat(64);
 assert.equal(nestedCatalogScope(id),true);
 assert.equal(nestedCatalogScope(marker),true);
 assert.equal(nestedCatalogScope(root+'/arbitrary.txt'),false);
 assert.deepEqual(orderSyncScopes(catalogSyncScopes([marker,id],[],{catalogScopes:3})),[id,marker]);
 assert.deepEqual(catalogSyncScopes([marker,id],[],{catalogScopes:2}),[]);
});

test('full-resolution layer previews are constrained to the detail panel',()=>{
 const ui=readFileSync(new URL('../build/background-layer-workspace-ui.mjs',import.meta.url),'utf8');
 const css=readFileSync(new URL('../build/local-project-page.css',import.meta.url),'utf8');
 assert.match(ui,/prop-surface background-layer-preview/);
 assert.match(css,/\.background-layer-preview\{[^}]*width:100%;max-width:100%;min-width:0;margin:12px 0;overflow:hidden/);
 assert.match(css,/\.background-layer-preview>img\{[^}]*width:100%;max-width:100%;height:auto;max-height:58vh;object-fit:contain/);
});

test('near and far group counts vary independently but require a published reference pin',()=>{
 const reference={bundleId:'background.layers.'+'a'.repeat(64),officialRequestId:'request.official.'+'b'.repeat(64),sha256:'c'.repeat(64)};
 const one={...original,depthGroup:'near',reference,aspectRatio:'3:1',layers:[{id:'near-01',role:'near',direction:'가장자리'}]};
 const far={...original,depthGroup:'far',reference,layers:Array.from({length:5},(_,i)=>({
  id:'far-0'+(i+1),role:i===0?'far':'middle',direction:'먼 곳'}))};
 assert.equal(validLayerRequest(one),true);
 assert.equal(validLayerRequest(far),true);
 assert.equal(validLayerRequest({...far,reference:null}),false);
 assert.equal(validLayerRequest({...far,depthGroup:'near'}),false);
 assert.equal(validLayerRequest({...one,layers:[]}),false);
 assert.equal(validLayerRequest({...one,aspectRatio:'16:9'}),false);
});

test('formal decomposition catalog accepts 14 semantic parts and rejects invalid order, geometry and pins',async()=>{
 const {validBackgroundLayerComparison}=await import('../build/background-layer-comparison-contract.mjs');
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const {hashReplicaBytes}=await import('../build/workspace-read-storage.mjs');
 const id='background.layers.'+'e'.repeat(64), assetSha='a'.repeat(64);
 const encode=x=>Buffer.from(JSON.stringify(x)), base='background-layers';
 const parts=Array.from({length:14},(_,i)=>({id:'part-'+i,order:i,x:i,y:i,width:20,height:20,
  meaning:'폐가 요소 '+i,band:i<4?'far':i<10?'middle':'near',depth:i/13,softness:0,shade:i/13}));
 const row={id,title:'비나리 · 산속 폐가 진입 · 배경 분리 검증',scene:'정식 원본 레이어 분리',revision:1,publishedAt:1,
  reference:{bundleId:'background.layers.'+'d'.repeat(64),officialRequestId:'request.official.'+'c'.repeat(64),sha256:assetSha},
  decomposition:{schemaVersion:'ngs.background-layer-decomposition.v1',width:2560,height:1440,sourceSha256:assetSha,parts},
  layers:parts.map(p=>({id:p.id,role:p.band,direction:p.meaning})),
  assets:[{id:'original',role:'original',sha256:assetSha,bytes:80},...parts.map(p=>({id:p.id,role:p.band,sha256:'b'.repeat(64),bytes:80}))]};
 assert.equal(validBackgroundLayerComparison(row),true);
 const mutated=fn=>{const v=structuredClone(row);fn(v);return v;};
 for(const bad of [
  mutated(v=>v.decomposition.parts[1].order=0),
  mutated(v=>v.decomposition.parts[1].width=2560),
  mutated(v=>v.decomposition.parts[1].depth=1.01),
  mutated(v=>v.reference.sha256='b'.repeat(64)),
  mutated(v=>v.decomposition.parts[1].band='near'),
  mutated(v=>v.decomposition.parts[1].id=v.decomposition.parts[0].id),
 ]) assert.equal(validBackgroundLayerComparison(bad),false);
 const read=async value=>{
  const bytes=encode(value);
  const catalog=encode({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[id],entries:{[id]:{sha256:await hashReplicaBytes(bytes)}}});
  return backgroundLayerWorkspaceRead({query:new URLSearchParams({projectId:'binari'}),authorize(){},openProject:async()=>({readBytes:async path=>
   path===base+'/meta/content.json'?catalog:path===base+'/'+id+'/source.json'?bytes:null})});
 };
 assert.deepEqual((await read(row)).json.sets,[row]);
 const generated=mutated(v=>delete v.reference);
 assert.equal(validBackgroundLayerComparison(generated),true);
 assert.deepEqual((await read(generated)).json.sets,[generated]);
 const invalidResult=(await read(mutated(v=>v.decomposition.parts.reverse()))).json;
 assert.deepEqual(invalidResult.sets,[]);assert.equal(invalidResult.unavailableSets,1);
});

test('regeneration uses the formal image workflow and checks full-canvas groups without claiming pixel equivalence',async()=>{
 const {paintedLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 const painted={layers:original.layers,
  assets:[{id:'original',role:'original'},...original.layers.map(({id,role})=>({id,role}))]};
 assert.deepEqual(paintedLayerComparison(painted).parts.map(({band,width,height})=>[band,width,height]),
  [['far',2560,1440],['middle',2560,1440],['near',2560,1440]]);
 assert.equal(paintedLayerComparison({...painted,depthGroup:'near'}),null);
 assert.equal(paintedLayerComparison({...painted,layers:painted.layers.toReversed()}),null);
 const ui=readFileSync(new URL('../build/background-layer-workspace-ui.mjs',import.meta.url),'utf8');
 assert.match(ui,/3단 레이어 변형/);
 assert.match(ui,/const open=base\?regenerateDepthForm:splitDetailForm/);
 assert.doesNotMatch(ui,/새 원본 분리 재생성|수정 요청|기존 6장 분리 요청|3단 세부 레이어 분리/);
 assert.match(ui,/send:queue\(submit,type\)/);
 assert.doesNotMatch(ui,/adaptiveLayerType/);
});

const originalPin={bundleId:'background.layers.'+'b'.repeat(64),officialRequestId:'request.official.'+'c'.repeat(64),sha256:'a'.repeat(64)};
const splitSixIds=[
 ['sky','far'],['distant-scenery','middle'],['middle-path','middle'],
 ['middle-props','middle'],['near-path','near'],['near-props','near'],
];
const splitSixFixture={...original,depthGroup:'split-six',reference:originalPin,
 layers:splitSixIds.map(([id,role])=>({id,role,direction:'가림 뒤를 다시 그립니다.'}))};
const withAssets=row=>({...row,assets:[{id:'original',role:'original',sha256:originalPin.sha256,bytes:80},
 ...row.layers.map(({id,role},i)=>({id,role,sha256:String(i+1).repeat(64),bytes:80}))]});
test('six-stage request requires a published three-depth source and fixed canvas and roles',async()=>{
 const {isSplitSixSource}=await import('../build/background-layer-request-contract.mjs');
 const {paintedLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 assert.equal(isSplitSixSource({...withAssets(original),id:originalPin.bundleId,officialRequestId:originalPin.officialRequestId}),true);
 assert.equal(isSplitSixSource({...withAssets(original),id:originalPin.bundleId,officialRequestId:originalPin.officialRequestId,depthGroup:'far'}),false);
 assert.ok(validLayerRequest(splitSixFixture));
 assert.equal(validLayerRequest({...splitSixFixture,aspectRatio:'3:1'}),false);
 assert.equal(validLayerRequest({...splitSixFixture,layers:splitSixFixture.layers.toReversed()}),false);
 assert.equal(validLayerRequest({...splitSixFixture,layers:splitSixFixture.layers.slice(0,5)}),false);
 assert.equal(validLayerRequest({...splitSixFixture,reference:null}),false);
 assert.equal(validLayerRequest({...splitSixFixture,schemaVersion:'ngs.background-layer-update.v1',targetId:originalPin.bundleId,expectedRevision:1}),false);
 const parts=paintedLayerComparison(withAssets(splitSixFixture)).parts;
 assert.deepEqual(parts.map(({id,band})=>[id,band]),[
  ['sky','far'],['distant-scenery','far'],['middle-path','middle'],['middle-props','middle'],['near-path','near'],['near-props','near']]);
 assert.equal(paintedLayerComparison(withAssets({...splitSixFixture,layers:splitSixFixture.layers.toReversed()})),null);
});
test('six composited layer checkboxes are on by default and preserve individual choices across modes',async t=>{
 const draw=[];
 class Element {
  constructor(type){this.typeName=type;this.children=[];this.events=new Map();this.style={};this.naturalWidth=2560;this.naturalHeight=1440;}
  append(...nodes){this.children.push(...nodes);}
  setAttribute(){}
  addEventListener(type,fn){this.events.set(type,fn);}
  set src(v){this.url=v;if(this.onload)queueMicrotask(this.onload);}
  getContext(){return {clearRect(){draw.length=0;},drawImage(img,x,y){draw.push([img.url,x,y]);}};}
 }
 const prior=globalThis.document;globalThis.document={createElement:type=>new Element(type)};t.after(()=>{globalThis.document=prior;});
 const {appendBackgroundLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 const owner=new Element('div');
 appendBackgroundLayerComparison({owner,set:withAssets(splitSixFixture),signal:new AbortController().signal,assetUrl:sha=>sha});
 const [controls,toggles]=owner.children[0].children;
 const boxes=toggles.children.slice(1).map(x=>x.children[0]);
 const settled=()=>new Promise(resolve=>setImmediate(resolve));
 const click=async i=>{controls.children[i].events.get('click')();await settled();};
 assert.equal(boxes.length,6);
 assert.ok(boxes.every(x=>x.checked));
 assert.ok(toggles.hidden);
 await click(1);
 assert.equal(toggles.hidden,false);
 assert.deepEqual(draw.map(([sha])=>sha[0]),['1','2','3','4','5','6']);
 boxes[2].checked=false;boxes[2].events.get('change')();await settled();
 assert.deepEqual(draw.map(([sha])=>sha[0]),['1','2','4','5','6']);
 await click(2);
 assert.deepEqual(draw.map(([sha,x])=>[sha[0],x]),[['1',0],['2',0],['4',-12],['5',-36],['6',-36]]);
 await click(0);
 await click(1);
 assert.equal(boxes[2].checked,false);
 assert.deepEqual(draw.map(([sha])=>sha[0]),['1','2','4','5','6']);
});

test('seven-layer option keeps the closer backdrop separate from sky and the original middle props',async()=>{
 const {splitSevenLayers,splitSevenGroup}=await import('../build/background-layer-request-contract.mjs');
 const {paintedLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 const packet={...splitSixFixture,depthGroup:splitSevenGroup,
  layers:splitSevenLayers.map(({id,role})=>({id,role,direction:'해당 깊이만 새 이미지로 그립니다.'}))};
 assert.ok(validLayerRequest(packet));
 assert.equal(validLayerRequest({...packet,layers:packet.layers.slice(1)}),false);
 assert.equal(validLayerRequest({...packet,aspectRatio:'3:1'}),false);
 const parts=paintedLayerComparison(withAssets(packet)).parts;
 assert.equal(parts.length,7);
 assert.deepEqual(parts.slice(0,3).map(p=>[p.id,p.band]),[['sky','far'],['distant-scenery','far'],['near-backdrop','far']]);
 assert.ok(parts[2].depth>parts[1].depth&&parts[2].depth<parts[3].depth);
});

test('vision follow-up pins the published split itself, not its three-depth parent',async()=>{
 const {splitSpec,visionSourceGroup,ownLayerPin,referencePin}=await import('../build/background-layer-request-contract.mjs');
 const reference={bundleId:'background.layers.'+'c'.repeat(64),officialRequestId:'request.official.'+'d'.repeat(64),sha256:'e'.repeat(64)};
 for(const n of ['six','seven']){
  const group='vision-'+n,parent='split-'+n;
  const source={id:'background.layers.'+'f'.repeat(64),officialRequestId:'request.official.'+'a'.repeat(64),
   depthGroup:parent,reference,assets:[{role:'original',sha256:reference.sha256}]};
  const payload={...original,depthGroup:group,reference:ownLayerPin(source),layers:splitSpec(group).map(({id,role})=>({id,role,direction:'영안 먹빛'}))};
  assert.equal(visionSourceGroup(source),group);
  assert.equal(visionSourceGroup({...source,depthGroup:group}),null);
  assert.notDeepEqual(payload.reference,referencePin(source));
  assert.equal(validLayerRequest(payload),true);
  assert.equal(validLayerRequest({...payload,layers:payload.layers.slice(1)}),false);
  assert.equal(validLayerRequest({...payload,aspectRatio:'3:1'}),false);
 }
});

test('shared far retains an addressable reference without putting it in the painted stack',async()=>{
 const {sharedFarGroup,splitSpec,visionSourceGroup}=await import('../build/background-layer-request-contract.mjs');
 const {paintedLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 const spec=splitSpec(sharedFarGroup);
 const v={...original,depthGroup:sharedFarGroup,reference:originalPin,layers:spec.map(({id,role})=>({id,role,direction:'원본 재구성'}))};
 const set={...v,assets:[{id:'original',role:'original'},...v.layers],farSourceAsset:{sha256:'a'.repeat(64),bytes:1024,width:2560,height:1440}};
 assert.equal(validLayerRequest(v),true);
 assert.equal(visionSourceGroup(set),'vision-seven');
 const comparison=paintedLayerComparison(set);
 assert.equal(comparison.parts.length,7);
 assert.deepEqual(comparison.parts.slice(0,3).map(x=>x.id),['sky','distant-scenery','near-backdrop']);
 assert.ok(!comparison.parts.some(x=>x.id==='original'||x.id==='far-source'));
});

test('workspace serves the archived far original from the derived bundle even with no upstream catalog entry',async()=>{
 const {sharedFarGroup,splitSpec}=await import('../build/background-layer-request-contract.mjs');
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const {hashReplicaBytes}=await import('../build/workspace-read-storage.mjs');
 const id='background.layers.'+'e'.repeat(64),raw=Buffer.alloc(80,13),sha256=await hashReplicaBytes(raw);
 const base='background-layers',folder=base+'/'+id;
 const row={...withAssets({...original,reference:originalPin,depthGroup:sharedFarGroup,
  layers:splitSpec(sharedFarGroup).map(({id,role})=>({id,role,direction:'원경 원본에서 분리'}))}),
  id,revision:1,publishedAt:1,sourceDepthSha256:{far:sha256},
  farSourceAsset:{sha256,bytes:80,width:2560,height:1440}};
 const bytes=Buffer.from(JSON.stringify(row));
 const catalog=Buffer.from(JSON.stringify({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[id],entries:{[id]:{sha256:await hashReplicaBytes(bytes)}}}));
 const result=await backgroundLayerWorkspaceRead({query:new URLSearchParams({projectId:'binari',assetSha256:sha256}),
  authorize(){},openProject:async()=>({readBytes:async path=>path===base+'/meta/content.json'?catalog:
   path===folder+'/source.json'?bytes:path===folder+'/'+sha256+'.png'?raw:null})});
 assert.deepEqual(result,{mime:'image/png',bytes:raw});
});

test('workspace serves verified normal comparison pixels retained by a vision set after source deletion',async()=>{
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const {hashReplicaBytes}=await import('../build/workspace-read-storage.mjs');
 const id='background.layers.'+'e'.repeat(64),raw=Buffer.alloc(80,19),sha256=await hashReplicaBytes(raw);
 const base='background-layers',folder=base+'/'+id;
 const {splitSpec}=await import('../build/background-layer-request-contract.mjs');
 const layers=splitSpec('vision-six').map(({id,role})=>({id,role,direction:'영안 변환'}));
 const row={...withAssets({...original,layers,depthGroup:'vision-six',reference:originalPin}),
  id,revision:1,publishedAt:1,sourceLayerSha256:Object.fromEntries(layers.map(l=>[l.id,sha256]))};
 const metadata=Buffer.from(JSON.stringify(row));
 const catalog=Buffer.from(JSON.stringify({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[id],entries:{[id]:{sha256:await hashReplicaBytes(metadata)}}}));
 const read=value=>backgroundLayerWorkspaceRead({query:new URLSearchParams({projectId:'binari',assetSha256:sha256}),
  authorize(){},openProject:async()=>({readBytes:async path=>path===base+'/meta/content.json'?catalog:
   path===folder+'/source.json'?metadata:path===folder+'/'+sha256+'.png'?value:null})});
 assert.deepEqual(await read(raw),{mime:'image/png',bytes:raw});
 await assert.rejects(read(Buffer.alloc(80,21)));
});
test('fresh creation exposes route reference without legacy depth options',()=>{
 const ui=readFileSync(new URL('../build/background-layer-workspace-ui.mjs',import.meta.url),'utf8');
 const form=ui.slice(ui.indexOf('function backgroundLayerRequestForm'),ui.indexOf('const detailedDirections='));
 assert.doesNotMatch(form,/field\('구성'|같은 구도 원본|picker/);
 assert.match(form,/원경·통바닥·전체 프랍/);
 assert.doesNotMatch(form,/stagedDepthRoles|분리 방식|참조 필수/);
 assert.doesNotMatch(form,/legacyGroup|editType/);
 assert.match(form,/field\('장면 요청 사항',scene\)/);
});

test('formal popup sends only far, whole ground and all props through Local relay with an optional reference',async t=>{
 const {createHash}=await import('node:crypto');
 const {backgroundLayerRequestForm}=await import('../build/background-layer-workspace-ui.mjs');
 const {createRSQueueConsumer}=await import('../build/rs-mcp.mjs');
 class Element {
  constructor(tag){this.tag=tag;this.children=[];this.events=new Map();}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  addEventListener(type,fn){this.events.set(type,fn);}
  remove(){}
  showModal(){this.open=true;}
  close(){this.open=false;this.events.get('close')?.();}
 }
 const previous=globalThis.document;
 globalThis.document={createElement:tag=>new Element(tag)};
 t.after(()=>{globalThis.document=previous;});
 const notice=new Element('p'),owner=new Element('section'),submitted=[];
 const queueId='ngs.local.00000000-0000-4000-8000-000000000001';
 const open=()=>backgroundLayerRequestForm(owner,{projectId:'binari',notice,
  sources:[{...withAssets(original),id:originalPin.bundleId,officialRequestId:originalPin.officialRequestId}],
  signal:new AbortController().signal,submit:async packet=>{
   submitted.push(packet);return new Response(JSON.stringify({queueId,status:'queued'}),{status:202});
  }});
 const form=open().children.find(n=>n.tag==='form');
 const readLabels=form=>new Map(form.children.flatMap(n=>n.tag==='div'?n.children:[n])
  .filter(n=>n.tag==='label').map(n=>[n.textContent,n.children[0]]));
 const labels=readLabels(form);
 const send=form.children.at(-1).children.at(-1);
 const values={'이름':'원경 검수','장면 요청 사항':'한국 산문','원경 요청 사항':'','통바닥 요청 사항':'길을 넓게 잇기'};
 assert.deepEqual([...labels.keys()],['이름','새 구도에 참고할 기존 장면 (선택)','참조 지점과 바라보는 방향','장면 요청 사항','원경 요청 사항','통바닥 요청 사항','전체 프랍 요청 사항']);
 labels.get('이름').value=values['이름'];
 form.events.get('input')();assert.equal(send.disabled,true);
 for(const [key,value] of Object.entries(values))labels.get(key).value=value;
 form.events.get('input')();assert.equal(send.disabled,false);
 await form.events.get('submit')({preventDefault(){}});
 assert.equal(submitted.length,1);
 assert.match(notice.textContent,/정식 요청을 접수/);
 const {requestType,payload}=submitted[0];
 assert.deepEqual(payload.layers.map(l=>l.id),['far','whole-ground','whole-props']);
 const dirs=Object.fromEntries(payload.layers.map(({id,direction})=>[id,direction]));
 assert.match(dirs.far,/먼 풍경/);
 assert.match(dirs['whole-props'],/배치된 사물/);
 assert.equal(dirs['whole-ground'],values['통바닥 요청 사항']);
 const {backgroundLayerFigureLabel:figureLabel}=await import('../build/background-layer-workspace-ui.mjs');
 const result={previewAssets:[]};
 assert.deepEqual(['sky','distant-scenery','near-backdrop','middle-path','middle-props','near-path','near-props'].map(id=>figureLabel(result,{id,role:'middle'})),
 ['원경-원경 · 하늘','원경-중경 · 먼 배경','원경-근경 · 가까운 배경','중경-땅','중경-프랍','근경-길','근경-프랍']);
 assert.equal(Object.hasOwn(payload,'depthGroup'),false);
 const row={queueId,idempotencyKey:queueId,requestType,payload};
 const officialRequestId='request.official.'+createHash('sha256').update(JSON.stringify(
  ['request.official.v1','local','binari',queueId])).digest('hex');
 const forwarded=[];
 const relay=createRSQueueConsumer({callNGS:async(name,args)=>name==='ngs_request_queue_list'?{requests:[row]}:
  {queueId:args.queueId,status:'acknowledged'},callRS:async(name,args)=>{
   assert.equal(name,'request_submit');forwarded.push(args.payload);return {officialRequestId,status:'registered'};
  }});
 assert.equal((await relay.pollOnce()).acknowledged,1);
 assert.deepEqual(forwarded,[payload]);
 assert.equal(Object.hasOwn(payload,'sceneReference'),false);
 const followForm=open().children.find(n=>n.tag==='form'),follow=readLabels(followForm);
 const followSend=followForm.children.at(-1).children.at(-1);
 for(const [key,value] of Object.entries(values))follow.get(key).value=value;
 const selector=follow.get('새 구도에 참고할 기존 장면 (선택)'),view=follow.get('참조 지점과 바라보는 방향');
 selector.value=originalPin.bundleId;
 selector.events.get('change')();assert.equal(view.required,true);assert.equal(view.disabled,false);
 followForm.events.get('input')();assert.equal(followSend.disabled,true);
 view.value='대문 안에서 집을 바라봄';
 followForm.events.get('input')();assert.equal(followSend.disabled,false);
 await followForm.events.get('submit')({preventDefault(){}});
 const continuation=submitted[1].payload;
 assert.deepEqual(continuation.sceneReference,{...originalPin,viewpoint:view.value});
 assert.equal(continuation.scene,values['장면 요청 사항']);
 assert.equal(Object.hasOwn(continuation,'reference'),false);
 row.payload=continuation;
 assert.equal((await relay.pollOnce()).acknowledged,1);
 assert.deepEqual(forwarded[1],continuation);
 selector.value='';selector.events.get('change')();
 assert.equal(view.required,false);assert.equal(view.disabled,true);
});

test('fresh result has three tabs and only the corresponding planes are composited',async t=>{
 const {sharedFarLayers}=await import('../build/background-layer-request-contract.mjs');
 const {appendBackgroundLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 const draw=[];
 class Element {
  constructor(){this.children=[];this.events=new Map();this.style={};this.naturalWidth=2560;this.naturalHeight=1440;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  addEventListener(type,fn){this.events.set(type,fn);}
  set src(v){this.url=v;if(this.onload)queueMicrotask(this.onload);}
  getContext(){return {clearRect(){draw.length=0;},drawImage(img){draw.push(img.url);}};}
 }
 const prior=globalThis.document;globalThis.document={createElement:()=>new Element()};t.after(()=>{globalThis.document=prior;});
 const owner=new Element(),final=sharedFarLayers.map(v=>({...v,sha256:'final-'+v.id})),
  set={layers:final,assets:[{id:'original',role:'original',sha256:'first'},...final],
   previewAssets:['far','middle','near'].map(id=>({id,role:id,sha256:'preview-'+id}))};
 appendBackgroundLayerComparison({owner,set,assetUrl:x=>x,signal:new AbortController().signal});
 const [controls,toggles,stage,status,parts]=owner.children[0].children;
 assert.deepEqual(controls.children.map(b=>b.textContent),['첫 원본','3단 레이어 합성본','최종 레이어 합성본']);
 assert.equal(stage.children[0].url,'first');
 const pick=async i=>{controls.children[i].events.get('click')();await new Promise(resolve=>setImmediate(resolve));};
 const checkedRows=()=>toggles.children.slice(1);
 const settled=()=>new Promise(resolve=>setImmediate(resolve));
 const setChecked=async(row,value)=>{const box=row.children[0];box.checked=value;box.events.get('change')();await settled();};
 assert.equal(toggles.hidden,true);
 await pick(1);
 assert.equal(toggles.hidden,false);assert.equal(parts.hidden,true);
 const originals=checkedRows();
 assert.deepEqual(originals.map(row=>row.children[1].textContent),['원경','중경','근경']);
 assert.deepEqual(draw,['preview-far','preview-middle','preview-near']);
 await setChecked(originals[0],false);
 assert.deepEqual(draw,['preview-middle','preview-near']);
 assert.match(status.textContent,/2\/3장 표시/);
 await pick(2);
 const derived=checkedRows();
 assert.equal(parts.hidden,false);
 assert.deepEqual(derived.map(row=>row.children[1].textContent),
  ['원경-원경 · 하늘','원경-중경 · 먼 배경','원경-근경 · 가까운 배경','중경-땅','중경-프랍','근경-길','근경-프랍']);
 assert.deepEqual(draw,final.map(v=>v.sha256));
 await setChecked(derived[1],false);
 await pick(0);assert.equal(toggles.hidden,true);
 await pick(1);
 assert.deepEqual(draw,['preview-middle','preview-near']);
 await setChecked(originals[1],false);await setChecked(originals[2],false);
 assert.deepEqual(draw,[]);assert.match(status.textContent,/0\/3장 표시/);
 await pick(2);
 assert.deepEqual(draw,final.filter((_,i)=>i!==1).map(v=>v.sha256));
});

test('new native far assets retain provider geometry and only the sky gets display-time edge continuation',async t=>{
 const {freshFinalLayers}=await import('../build/background-layer-request-contract.mjs');
 const {appendBackgroundLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const {hashReplicaBytes}=await import('../build/workspace-read-storage.mjs');
 const id='background.layers.'+'f'.repeat(64),base='background-layers',paths=new Map();
 const raw=Buffer.alloc(80,3),hash=await hashReplicaBytes(raw);
 const native=(idUrl,i)=>({
  id:idUrl,bytes:80,sha256:i===0?hash:String(i+1).repeat(64),
  ...(i<3?{width:1536,height:1024,placement:{x:0,y:[0,270,480][i],width:2560,height:960,fit:'contain',alignY:['top','center','bottom'][i]}}:{width:2560,height:1440})
 });
 const fixture={id,title:original.title,scene:original.scene,revision:1,publishedAt:1,layers:freshFinalLayers.map(l=>({...l,direction:'분리'})),
  assets:[{id:'original',role:'original',bytes:80,sha256:'a'.repeat(64),width:2560,height:1440},...freshFinalLayers.map((l,i)=>({...native(l.id,i),role:l.role}))],
  previewAssets:['far','middle','near'].map((k,i)=>({id:k,role:k,width:2560,height:1440,bytes:80,sha256:(i+8).toString(16).repeat(64)}))};
 const put=async f=>{
  const data=Buffer.from(JSON.stringify(f));
  paths.set(base+'/'+id+'/source.json',data);
  paths.set(base+'/meta/content.json',Buffer.from(JSON.stringify({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[id],entries:{[id]:{sha256:await hashReplicaBytes(data)}}})));
 };
 await put(fixture);
 paths.set(base+'/'+id+'/'+hash+'.png',raw);
 const read=asset=>backgroundLayerWorkspaceRead({query:new URLSearchParams({projectId:'binari',...(asset?{assetSha256:asset}:{})}),
  openProject:async()=>({readBytes:async path=>paths.get(path)??null}),authorize(){}});
 assert.deepEqual((await read()).json.sets,[fixture]);assert.deepEqual((await read(hash)).bytes,raw);
 const draw=[];
 class Element {
  constructor(){this.children=[];this.events=new Map();this.style={};}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  addEventListener(type,fn){this.events.set(type,fn);}
  set src(v){this.url=v;const a=fixture.assets.find(a=>a.sha256===v);this.naturalWidth=a?.width;this.naturalHeight=a?.height;if(this.onload)queueMicrotask(this.onload);}
  getContext(){return {clearRect(){draw.length=0;},drawImage(img,...args){draw.push([img.url,...args]);}};}
 }
 const prior=globalThis.document;globalThis.document={createElement:()=>new Element()};t.after(()=>{globalThis.document=prior;});
 const owner=new Element();
 appendBackgroundLayerComparison({owner,set:fixture,assetUrl:x=>x,signal:new AbortController().signal});
 const [controls]=owner.children[0].children;
 controls.children[2].events.get('click')();await new Promise(resolve=>setImmediate(resolve));
 const calls=id=>draw.filter(([v])=>fixture.assets.find(a=>a.id===id).sha256===v).map(([, ...args])=>args);
 assert.equal(calls('sky').length,6); // side and lower edge continuation are not resource mutations
 assert.deepEqual(calls('sky')[2],[560,0,1440,960]);
 assert.deepEqual(calls('distant-scenery'),[[560,270,1440,960]]);
 assert.deepEqual(calls('near-backdrop'),[[560,480,1440,960]]);
 assert.deepEqual(calls('middle-background'),[[0,0]]);
 assert.deepEqual(calls('middle-path'),[[0,0]]);
 const bad=structuredClone(fixture);bad.assets[1].placement.fit='stretch';await put(bad);
 assert.equal((await read()).json.unavailableSets,1);
});

test('three sections share the same roster, and split notes do not leak across depths',async()=>{
 const {backgroundLayerPanelRows,splitDetailPayload,regenerateDepthPayload}=await import('../build/background-layer-workspace-ui.mjs');
 const source={...withAssets(original),id:originalPin.bundleId,officialRequestId:originalPin.officialRequestId};
 const historical={...withAssets(splitSixFixture),id:'historic'};
 assert.deepEqual(backgroundLayerPanelRows([source,historical],'base'),[source]);
 assert.deepEqual(backgroundLayerPanelRows([source,historical],'detail'),[historical]);
 const notes={far:'푸른 하늘',middle:'넓은 길',near:'낮은 돌'};
 const split=splitDetailPayload('binari',source,{...notes,'middle-path':'넓은 길','middle-background':'대숲','middle-props':'산문','near-props':'낮은 담장'}),regen=regenerateDepthPayload('binari',source,notes);
 assert.ok(validLayerRequest(split)&&validLayerRequest(regen));
 assert.deepEqual(split.reference,originalPin);
 assert.deepEqual(split.layers.map(x=>x.direction.split(' / ').at(-1)),['푸른 하늘','푸른 하늘','넓은 길','대숲','산문','낮은 돌','낮은 담장']);
 const emptyArchitecture=splitDetailPayload('binari',source,notes).layers.filter(l=>l.id.endsWith('-props'));
 assert.deepEqual(emptyArchitecture.map(l=>l.direction),Array(2).fill('원본에서 건축물만 분리해 주세요.'));
 assert.deepEqual(regen.layers.map(x=>x.direction),['푸른 하늘','넓은 길','낮은 돌']);
});

test('image tab always displays three-layer composite above the original and has only three checkboxes',async t=>{
 const {appendBackgroundImageReview}=await import('../build/background-layer-comparison-ui.mjs');
 const drawn=[];
 class El {
  constructor(tag){this.tag=tag;this.children=[];this.events=new Map();this.style={};this.naturalWidth=2560;this.naturalHeight=1440;}
  append(...nodes){this.children.push(...nodes);}
  setAttribute(){}
  addEventListener(type,fn){this.events.set(type,fn);}
  set src(v){this.url=v;if(this.onload)queueMicrotask(this.onload);}
  getContext(){return {clearRect(){drawn.length=0},drawImage(img){drawn.push(img.url)}};}
 }
 const prev=globalThis.document;globalThis.document={createElement:tag=>new El(tag)};t.after(()=>{globalThis.document=prev;});
 const owner=new El('section');
 appendBackgroundImageReview({owner,set:withAssets(original),assetUrl:x=>x,signal:new AbortController().signal});
 await new Promise(resolve=>setImmediate(resolve));
 const [heading,controls,canvasWrap,_,originalFigure]=owner.children[0].children;
 assert.equal(heading.textContent,'3단 레이어 합성본');
 assert.equal(canvasWrap.children[0].tag,'canvas');
 assert.equal(originalFigure.children[1].url,originalPin.sha256);
 const boxes=controls.children.slice(1).map(label=>label.children[0]);
 assert.equal(boxes.length,3);assert.ok(boxes.every(x=>x.type==='checkbox'&&x.checked));
 assert.deepEqual(drawn.map(x=>x[0]),['1','2','3']);
 boxes[1].checked=false;boxes[1].events.get('change')();
 assert.deepEqual(drawn.map(x=>x[0]),['1','3']);
});

test('detail runs follow the selected background, not the currently selected three-depth set',async()=>{
 const {backgroundLayerFamily,backgroundLayerMainRows,backgroundLayerMainRow}=await import('../build/background-layer-workspace-ui.mjs');
 const source={...withAssets(original),id:originalPin.bundleId,officialRequestId:originalPin.officialRequestId};
 const a={...source,depthGroup:'regenerate-three',id:'background.layers.'+'1'.repeat(64),officialRequestId:'request.official.'+'2'.repeat(64),reference:originalPin};
 const aPin={bundleId:a.id,officialRequestId:a.officialRequestId,sha256:a.assets[0].sha256};
 const b={...a,id:'background.layers.'+'3'.repeat(64),officialRequestId:'request.official.'+'4'.repeat(64),reference:aPin};
 const detailA={...withAssets(splitSixFixture),id:'background.layers.'+'5'.repeat(64),officialRequestId:'request.official.'+'6'.repeat(64),depthGroup:'detail-three',reference:aPin};
 const detailOriginal={...detailA,id:'background.layers.'+'7'.repeat(64),reference:originalPin};
 const stale={...detailA,id:'background.layers.'+'8'.repeat(64),reference:{...aPin,sha256:'9'.repeat(64)}};
 const roots=[source,{...source,id:'background.layers.'+'0'.repeat(64),officialRequestId:'request.official.'+'9'.repeat(64)}];
 const otherPin={bundleId:roots[1].id,officialRequestId:roots[1].officialRequestId,sha256:roots[1].assets[0].sha256};
 const otherDetail={...detailA,id:'background.layers.'+'c'.repeat(64),reference:otherPin};
 const detailNested={...detailA,id:'background.layers.'+'d'.repeat(64),
  reference:{bundleId:b.id,officialRequestId:b.officialRequestId,sha256:b.assets[0].sha256}};
 const empty={...source,id:'background.layers.'+'f'.repeat(64)};
 const rows=[otherDetail,stale,detailA,detailOriginal,detailNested,b,a,...roots,empty];
 const ui=readFileSync(new URL('../build/background-layer-workspace-ui.mjs',import.meta.url),'utf8');
 assert.match(ui,/function renderRows\(restore\)[\s\S]{0,200}const available=backgroundLayerMainRows\(rows\)/);
 assert.deepEqual(backgroundLayerMainRows(rows),[...roots,empty]);
 assert.equal(backgroundLayerMainRow(rows,detailA.id),source);
 assert.equal(backgroundLayerMainRow(rows,b.id),source);
 assert.equal(backgroundLayerMainRow(rows,stale.id),null);
 assert.deepEqual(backgroundLayerFamily(rows,b,'base'),{source,rows:[source,b,a]});
 const detailRows=[detailA,detailOriginal,detailNested];
 assert.deepEqual(backgroundLayerFamily(rows,a,'detail'),{source:a,rows:detailRows});
 assert.deepEqual(backgroundLayerFamily(rows,detailA,'detail'),{source:a,rows:detailRows});
 assert.deepEqual(backgroundLayerFamily(rows,source,'detail'),{source,rows:detailRows});
 assert.deepEqual(backgroundLayerFamily(rows,roots[1],'detail'),{source:roots[1],rows:[otherDetail]});
 assert.deepEqual(backgroundLayerFamily(rows,empty,'detail'),{source:empty,rows:[]});
 assert.deepEqual(backgroundLayerFamily(rows,stale,'detail'),{source:null,rows:[]});
});

test('optional absent planes are taken out of the detail composite, not replaced by fake assets',async()=>{
 const {paintedLayerComparison}=await import('../build/background-layer-comparison-ui.mjs');
 const {splitSpec}=await import('../build/background-layer-request-contract.mjs');
 const skippedLayers={'near-props':'no_architecture','near-background':'no_nature'};
 const layers=splitSpec('detail-eight').filter(l=>!Object.hasOwn(skippedLayers,l.id)).map(({id,role})=>({id,role,direction:id}));
 const set={depthGroup:'detail-eight',layers,assets:[{role:'original'},...layers],skippedLayers};
 assert.deepEqual(paintedLayerComparison(set).parts.map(p=>p.id),layers.map(p=>p.id));
 assert.equal(paintedLayerComparison({...set,skippedLayers:undefined}),null);
});

test('detail preview groups expose individual files, and only far or props can be replaced in place',async()=>{
 const {backgroundDetailPreviewGroups,replaceBackgroundDetailPayload}=await import('../build/background-layer-workspace-ui.mjs');
 const ids=['sky','distant-scenery','prop-sheet'];
 const row={id:'background.layers.'+'f'.repeat(64),revision:3,depthGroup:'detail-prop-sheet',title:'폐가 상세',scene:'원본을 분리합니다.',
  reference:{bundleId:'background.layers.'+'a'.repeat(64),officialRequestId:'request.official.'+'b'.repeat(64),sha256:'c'.repeat(64)},
  layers:ids.map((id,i)=>({id,role:['far','middle','near'][i],direction:'기존 요청'})),assets:ids.map(id=>({id})),
  placementAssets:['whole-ground','scene-props','left-foreground-props','right-foreground-props'].map(id=>({id}))};
 assert.deepEqual(backgroundDetailPreviewGroups(row).map(g=>[g.title,g.assets.map(a=>a.id)]),[
  ['원경',['sky','distant-scenery']],['프랍',['scene-props','left-foreground-props','right-foreground-props']],['땅',['whole-ground']]]);
 const far=replaceBackgroundDetailPayload('binari',row,'far','톤 유지');
 assert.equal(far.targetId,row.id);
 assert.equal(far.expectedRevision,3);
 assert.equal(far.replaceSection,'far');
 assert.equal(far.layers[2].direction,'기존 요청');
 assert.match(far.layers[0].direction,/능선을 전부 지우고/);
 assert.equal(replaceBackgroundDetailPayload('binari',row,'props').replaceSection,'props');
 assert.equal(replaceBackgroundDetailPayload('binari',row,'ground'),null);
 assert.equal(validLayerRequest({...far,targetId:'invalid'}),false);
 assert.equal(validLayerRequest({...far,replaceSection:'ground'}),false);
});

test('3-plane regeneration accepts a current whole-ground + whole-props source, with exact ownership',async()=>{
 const {isCurrentBackgroundLayerReference,isSplitSixSource,ownLayerPin}=await import('../build/background-layer-request-contract.mjs');
 const {regenerateDepthPayload}=await import('../build/background-layer-workspace-ui.mjs');
 const source={...withAssets(fresh),id:originalPin.bundleId,officialRequestId:originalPin.officialRequestId};
 const request=regenerateDepthPayload('binari',source,{'whole-props':'장례식 분위기로 변경'},'장례식 3단 레이어');
 assert.equal(request.layers.find(layer=>layer.id==='whole-props').direction,'장례식 분위기로 변경');
 assert.equal(Object.hasOwn(request,'sceneReference'),false);
 assert.equal(isSplitSixSource(source),false,'old server incorrectly rejects a current whole-prop base');
 assert.ok(validLayerRequest(request));
 assert.ok(isCurrentBackgroundLayerReference(request,source));
 assert.ok(isCurrentBackgroundLayerReference(request,{...source,depthGroup:'regenerate-three'}));
 assert.equal(isCurrentBackgroundLayerReference({...request,reference:{...request.reference,sha256:'9'.repeat(64)}},source),false);
 assert.equal(isCurrentBackgroundLayerReference({...request,reference:{...request.reference,officialRequestId:'request.official.'+'9'.repeat(64)}},source),false);
 assert.equal(isCurrentBackgroundLayerReference(request,{...source,layers:source.layers.slice(0,2)}),false);
 assert.equal(isCurrentBackgroundLayerReference(request,{...source,assets:source.assets.slice(0,3)}),false);
 const previous={...withAssets(original),id:source.id,officialRequestId:source.officialRequestId};
 const previousRequest=regenerateDepthPayload('binari',previous,{},'기존 형식');
 assert.ok(isCurrentBackgroundLayerReference(previousRequest,previous));
 assert.equal(isCurrentBackgroundLayerReference(request,previous),false);
 assert.equal(isCurrentBackgroundLayerReference(previousRequest,source),false);
 assert.ok(isCurrentBackgroundLayerReference({...fresh,sceneReference:{...ownLayerPin(source),viewpoint:'같은 마당'}},source));
 assert.match(readFileSync(new URL('../build/local-project-page-server.mjs',import.meta.url),'utf8'),/if\(!isCurrentBackgroundLayerReference\(payload,source\)\)[\s\S]{0,100}BACKGROUND_LAYER_REFERENCE_NOT_CURRENT/);
});

test('background list isolates unfinished folders without bypassing entry hashes',async()=>{
 const {backgroundLayerWorkspaceRead}=await import('../build/background-layer-workspace-read.mjs');
 const {createHash}=await import('node:crypto');
 const ids=['a','b','c','d'].map(x=>'background.layers.'+x.repeat(64));
 const [a,b,c,d]=ids, base='background-layers/';
 const make=id=>Buffer.from(JSON.stringify({id,title:id,revision:1,publishedAt:1,scene:'',
  layers:[{id:'far',role:'far',direction:''},{id:'near',role:'near',direction:''}],
  assets:[{id:'original',role:'original'},{id:'far',role:'far'},{id:'near',role:'near'}].map(x=>({...x,sha256:'e'.repeat(64),bytes:100}))}));
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const sources=new Map([[a,make(a)],[c,make(d)],[d,make(d)]]);
 const entries=Object.fromEntries(ids.map(id=>[id,{sha256:sha(make(id))}]));
 const catalog=()=>Buffer.from(JSON.stringify({schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:ids,entries}));
 const opts={query:new URLSearchParams('projectId=binari'),authorize(){},openProject:async()=>({
  async readBytes(path){
   if(path===base+'meta/content.json')return catalog();
   const id=path.split('/')[1]; if(id===b&&!sources.has(b))throw Object.assign(Error('pending'),{status:503});
   return sources.get(id)??null;
  }
 })};
 const partial=(await backgroundLayerWorkspaceRead(opts)).json;
 assert.deepEqual(partial.sets.map(x=>x.id),[a,d]);
 assert.equal(partial.unavailableSets,2);
 sources.set(b,make(b));sources.set(c,make(c));
 const recovered=(await backgroundLayerWorkspaceRead(opts)).json;
 assert.deepEqual(recovered.sets.map(x=>x.id),ids);
 assert.equal(recovered.unavailableSets,undefined);
});
