import test from 'node:test';
import assert from 'node:assert/strict';
import {validMapLayerBinding,mapLayerProjection} from '../build/map-layer-source.mjs';
import {backgroundPlacementIds} from '../build/background-layer-placement-contract.mjs';
const official=n=>'request.official.'+n.repeat(64);
const bundle=n=>'background.layers.'+n.repeat(64);
const all=backgroundPlacementIds.map((id,i)=>({id,sha256:String(i+1).repeat(64),width:2560,height:1440,bytes:100}));
const set={id:bundle('a'),revision:1,officialRequestId:official('a'),depthGroup:'detail-prop-sheet',assets:all.slice(0,2),placementAssets:all.slice(2)};
const placement={schemaVersion:'ngs.background-layer-placement.v1',projectId:'binari',bundleId:set.id,revision:2,officialRequestId:official('b'),updatedAt:2,
 source:{bundleId:set.id,revision:1,officialRequestId:set.officialRequestId,sha256:'c'.repeat(64)},
 content:{canvas:{width:2560,height:1440},assets:all.map(a=>({id:a.id,sourceBundleId:set.id,sha256:a.sha256,x:0,y:0,scale:100,visible:true})),
 collisionOverrides:{clearances:[],extra:[{x:10,y:10,width:30,height:20}]},
 actorPerspective:{start:{height:0,scale:100},end:{height:700,scale:50}}}};
const pin={bundleId:set.id,placementRevision:2,placementOfficialRequestId:official('b')};
test('map layer source is exact, includes the same collision plan and scopes scale to height',()=>{
 assert.equal(validMapLayerBinding(pin),true);
 for(const stale of [{...pin,bundleId:bundle('b')},{...pin,placementRevision:3},{...pin,placementOfficialRequestId:official('c')}])
  assert.equal(mapLayerProjection(set,placement,stale),null);
 assert.equal(validMapLayerBinding({...pin,collisions:[]}),false);
 const layer=mapLayerProjection(set,placement,pin);
 assert.deepEqual(layer.plan.collisionOverrides,placement.content.collisionOverrides);
 assert.equal(layer.actorScaleAtY(1000),1);
 assert.deepEqual(layer.plan.actorPerspective,placement.content.actorPerspective);
 assert.equal(layer.actorScaleAtY(1000*(1-350/1440)),.75);
 assert.equal(layer.actorScaleAtY(1000*(1-700/1440)),.5);
 assert.equal(layer.actorScaleAtY(0),.5);
});

test('authorized selection captures an exact saved layer and reopening never substitutes the new head',async()=>{
 const calls=[];
 const read=async(path,query)=>{
  calls.push([path,[...query]]);
  return {set,placement};
 };
 const {readMapLayer}=await import('../build/map-layer-source.mjs');
 await assert.rejects(readMapLayer({read,projectId:'binari',bundleId:set.id,binding:{...pin,bundleId:bundle('b')}}),/MAP_LAYER_REFERENCE_INVALID/);
 assert.equal(calls.length,0);
 const selected=await readMapLayer({read,projectId:'binari',bundleId:set.id});
 assert.deepEqual(selected.binding,pin);
 assert.deepEqual(calls,[['/api/background-layers',[['projectId','binari'],['placementBundleId',set.id]]]]);
 const newer={...placement,revision:3,officialRequestId:official('c')};
 assert.equal(await readMapLayer({read:async()=>({set,placement:newer}),projectId:'binari',bundleId:set.id,binding:pin}),null);
 assert.equal(await readMapLayer({read:async()=>({set,placement:null}),projectId:'binari',bundleId:set.id}),null);
});

test('layer collision uses transparent pixels and inherited extra/clearance, with no rectangular fallback',async()=>{
 const {readMapLayer,mapLayerCollision}=await import('../build/map-layer-source.mjs');
 const fixture=structuredClone(placement);
 for(const row of fixture.content.assets)if(row.id.endsWith('props'))row.visible=false;
 fixture.content.collisionOverrides.clearances=[{x:10,y:10,width:10,height:20}];
 const source=await readMapLayer({read:async()=>({set,placement:fixture}),projectId:'binari',bundleId:set.id});
 const collision=mapLayerCollision(source,new Map());
 assert.equal(collision.hitsFoot({x:14,y:20,radius:1}),false);
 assert.equal(collision.hitsFoot({x:28,y:20,radius:1}),true);
 assert.equal(collision.hitsFoot({x:80,y:80,radius:1}),false);
 fixture.content.assets.find(a=>a.id==='scene-props').visible=true;
 const withProp=await readMapLayer({read:async()=>({set,placement:fixture}),projectId:'binari',bundleId:set.id});
 assert.equal(mapLayerCollision(withProp,new Map()),null);
 const alpha=new Uint8Array(2560*1440);alpha[100*2560+100]=255;
 const ready=mapLayerCollision(withProp,new Map([['scene-props',{width:2560,height:1440,alpha}]]));
 assert.equal(ready.hitsFoot({x:100.5,y:100.5,radius:1}),true);
 assert.equal(ready.hitsFoot({x:105,y:105,radius:1}),false);
});

test('map-owned source survives ordinary changes to the detail layer head',async()=>{
 const {captureMapLayerSnapshot,projectMapLayerSnapshot}=await import('../build/map-layer-source.mjs');
 const latest=structuredClone(placement);
 latest.content.hillZones={left:[{x:10,y:20,width:40,height:50}],right:[]};
 const stored=captureMapLayerSnapshot({set,placement:latest,binding:pin});
 assert.ok(stored);
 const parsed=JSON.parse(JSON.stringify(stored));
 latest.content.actorPerspective.start.scale=70;
 latest.content.hillZones.left.length=0;
 assert.equal(projectMapLayerSnapshot(parsed,pin).actorScaleAtY(1000),1);
 assert.equal(projectMapLayerSnapshot(parsed,pin).plan.hillZones.left.length,1);
 assert.equal(projectMapLayerSnapshot(parsed,{...pin,placementRevision:3}),null);
 const tampered=structuredClone(parsed);
 tampered.set.assets[0].sha256='e'.repeat(64);
 assert.equal(projectMapLayerSnapshot(tampered,pin),null);
});

test('publishing a map stages the hashes actually in its placement, deduped, not the catalog head',async()=>{
 const {captureMapLayerSnapshot,retainMapLayerAssets}=await import('../build/map-layer-source.mjs');
 const {createHash}=await import('node:crypto');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jr1sAAAAASUVORK5CYII=','base64');
 const sha256=createHash('sha256').update(png).digest('hex');
 const one=(a)=>({...a,width:1,height:1,bytes:png.length,sha256});
 const selectedSet={...set,assets:set.assets.map(one),placementAssets:set.placementAssets.map(one)};
 const selectedHead=structuredClone(placement);
 selectedHead.content.assets.forEach(a=>a.sha256=sha256);
 const snapshot=captureMapLayerSnapshot({set:selectedSet,placement:selectedHead,binding:pin});
 const staged=[];
 const reader=async (hash,bytes)=>{assert.equal(hash,sha256);assert.equal(bytes,png.length);return png;};
 const writer=async (hash,bytes)=>{assert.deepEqual(bytes,png);staged.push(hash);};
 assert.deepEqual(await retainMapLayerAssets({snapshot,binding:pin,readPng:reader,retainPng:writer}),[sha256]);
 assert.deepEqual(staged,[sha256]);
 const corrupted=Buffer.from(png);corrupted[30]^=1;
 await assert.rejects(retainMapLayerAssets({snapshot,binding:pin,readPng:async()=>corrupted,retainPng:writer}),/MAP_LAYER_ASSET_MISMATCH/);
 assert.deepEqual(staged,[sha256]);
});

test('formal start metadata admits only current pins, keeps existing snapshots, rejects duplicate and detached starts',async()=>{
 const {mapStartTarget,mapStartRoot,mapStartPath,mapStartSchema,validMapStartContent}=await import('../build/map-start-contract.mjs');
 const {validFileUpdate}=await import('../build/file-update-envelope.mjs');
 const {admitWorkspaceMapAssembly}=await import('../build/workspace-map-assembly-admission.mjs');
 const {mapStartRead}=await import('../build/map-start-read.mjs');
 const {captureMapLayerSnapshot}=await import('../build/map-layer-source.mjs');
 const content={layers:[pin],start:{bundleId:set.id,x:467,y:712}};
 const payload={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:mapStartRoot,path:mapStartTarget,kind:'metadata'},
                expected:{revision:0,officialRequestId:null},content};
 assert.ok(validFileUpdate(payload));
 assert.ok(!validMapStartContent({...content,layers:[pin,pin]}));
 assert.ok(!validMapStartContent({...content,start:{...content.start,bundleId:bundle('d')}}));
 assert.ok(!validMapStartContent({...content,start:null}));
 const calls=[],command={requestType:'file.update',payload};
 let head=null;
 const read=async(path,q)=>{
  calls.push(path);
  if(path===mapStartPath)return {startMap:head};
  assert.equal(q.get('placementBundleId'),set.id);
  return {set,placement};
 };
 await admitWorkspaceMapAssembly({command,read});
 assert.deepEqual(calls.splice(0),[mapStartPath,'/api/background-layers']);
 head={schemaVersion:mapStartSchema,projectId:'binari',revision:1,officialRequestId:official('e'),content,
  snapshots:{[set.id]:{...captureMapLayerSnapshot({set,placement,binding:pin}),title:'테스트'}}};
 await assert.rejects(admitWorkspaceMapAssembly({command,read}),{status:409});
 payload.expected={revision:1,officialRequestId:official('e')};
 calls.length=0;
 await admitWorkspaceMapAssembly({command,read});
 assert.deepEqual(calls,[mapStartPath]);
 const query=new URLSearchParams({projectId:'binari'}), openProject=async()=>({
  readBytes:async path=>path==='maps/start-map-workspace/map-start/placement.json'?Buffer.from(JSON.stringify(head)):null,
 });
 assert.deepEqual((await mapStartRead({query,openProject,authorize:()=>{}})).json.startMap,head);
 query.set('image','e'.repeat(64));
 await assert.rejects(mapStartRead({query,openProject,authorize:()=>{}}),{status:404});
});
