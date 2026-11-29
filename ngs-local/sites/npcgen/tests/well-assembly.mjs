import test from 'node:test';
import assert from 'node:assert/strict';
import {blankAssemblyMap,buildWellRehearsal,dragWellPlacement} from '../build/well-assembly-ui.mjs';
import {wellAssemblySlots} from '../build/well-puzzle-demo.mjs';

const sha=s=>s.repeat(64),id='request.official.'+sha('c');
function fixture(){
 const regions=['a','b'].map((key,i)=>({id:'zone-'+(i+1),name:'구역 '+i,description:'테스트 배경',backgroundId:'background.'+sha(key),imageSha256:sha(key)}));
 const map={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId:id,officialRequestId:id,revision:1,updatedAt:0,graph:{title:'테스트 맵',
  regions,startRegionId:'zone-1',connections:[{id:'route-1',from:'zone-1',to:'zone-2',label:'이동',hit:{x:10,y:20,width:10,height:10},spawn:{x:10,y:10}}]}};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,pixel:{sha256:r.imageSha256,width:1536,height:1024}}));
 const bindings=Object.fromEntries(Object.keys(wellAssemblySlots).map(k=>[k,k+'-v1']));
 const props=Object.values(bindings).map(propId=>({propId,revision:1,sha256:sha('d')}));
 const media=Object.fromEntries(Object.entries(bindings).map(([role,propId])=>[role,{propId,source:{revision:1,sha256:sha('d')},
  media:{pixel:{mediaType:'image/png',width:307,height:205,url:'/api/prop-workspace?asset='+propId}}}]));
 return {map,backgrounds,bindings,props,media,layout:{altar:{regionId:'zone-1',x:40,y:60},well:{regionId:'zone-2',x:50,y:60}}};
}

test('Assembly binds all design ports to exact published art, keeping separate positions and the real outgoing map links',()=>{
 const f=fixture(),a=buildWellRehearsal(f);
 assert.equal(a.initialRegion,'zone-1');assert.deepEqual(a.connections,f.map.graph.connections);
 assert.deepEqual(a.positions,f.layout);assert.deepEqual(Object.keys(a.art),Object.keys(wellAssemblySlots));
 assert.match(a.regions[1].src,new RegExp(sha('b')));
 assert.match(a.art.lid,/lid-v1/);
});
test('Assembly refuses stale props and invalid regions but renders an unpinned background blank',()=>{
 const f=fixture();
 assert.throws(()=>buildWellRehearsal({...f,media:{...f.media,lid:{...f.media.lid,source:{revision:2,sha256:sha('d')}}}}),/PROP_ART/);
 const blank=buildWellRehearsal({...f,backgrounds:f.backgrounds.slice(1)});
 assert.equal(blank.regions[0].src,undefined);
 assert.match(blank.regions[1].src,new RegExp(sha('b')));
 assert.deepEqual(blank.connections,f.map.graph.connections);
 assert.throws(()=>buildWellRehearsal({...f,layout:{...f.layout,well:{...f.layout.well,regionId:'zone-9'}}}),/PLACEMENT/);
});

test('deleted Map original creates only blank placement regions without old art or fabricated links',()=>{
 const f=fixture();
 const map=blankAssemblyMap({map:{mapId:id,revision:32},puzzles:[{layout:f.layout}]});
 assert.deepEqual(map.graph.regions.map(x=>x.id),['zone-1','zone-2']);
 assert.deepEqual(map.graph.connections,[]);
 const rehearsal=buildWellRehearsal({...f,map});
 assert.deepEqual(rehearsal.regions.map(x=>x.src),[undefined,undefined]);
 assert.deepEqual(rehearsal.positions,f.layout);
 assert.deepEqual(Object.keys(rehearsal.art),Object.keys(f.bindings));
});

test('Dragging a base can change zones but a child retains its owner and adjusts only by an offset',()=>{
 const f=fixture(),attachments={bowl:{x:5,y:-10},lid:{x:5,y:-10}};
 const args={regionId:'zone-2',clientX:170,clientY:230,rect:{left:100,top:100,width:200,height:200},layout:f.layout,attachments};
 assert.deepEqual(dragWellPlacement({...args,role:'table'}).layout.altar,{regionId:'zone-2',x:35,y:65});
 assert.equal(dragWellPlacement({...args,role:'bowl'}),null);
 assert.deepEqual(dragWellPlacement({...args,role:'lid'}).attachments.lid,{x:-12,y:5});
 assert.equal(dragWellPlacement({...args,role:'well',clientY:50}),null);
 assert.deepEqual(f.layout.altar,{regionId:'zone-1',x:40,y:60});
});

test('assembly apply distinguishes an expired session, stale meta and ambiguous intake',async()=>{
 const {assemblyApplyFailure}=await import('../build/well-assembly-ui.mjs');
 assert.match(assemblyApplyFailure('FRONTEND_SESSION_CONTEXT_CHANGED',409),/새로고침/);
 assert.match(assemblyApplyFailure('ASSEMBLY_REVISION_CONFLICT',409),/다른 편집/);
 assert.match(assemblyApplyFailure('ASSEMBLY_LAYOUT_UNREACHABLE',400),/왕복/);
 assert.match(assemblyApplyFailure('OTHER',503),/HTTP 503/);
 assert.match(assemblyApplyFailure('NETWORK_ERROR'),/접수 여부/);
 assert.doesNotMatch(assemblyApplyFailure('private backend trace',500),/trace/);
});

test('Assembly sight resolves only published paired background and actual equal-size prop spirit lanes',()=>{
 const f=fixture();
 f.backgrounds[0].cinematic={sha256:sha('e'),width:1536,height:1024};
 f.media.bowl.media.detail={...f.media.bowl.media.pixel,url:'/api/prop-workspace?size=detail',width:1535,height:1025};
 f.media.bowl.media.spirit={...f.media.bowl.media.pixel,url:'/api/prop-workspace?size=spirit'};
 f.media.table.media.spirit={...f.media.table.media.pixel,url:'/api/prop-workspace?size=wrong-size',width:1535};
 f.media.well.media.spirit={...f.media.well.media.pixel,url:'https://outside.invalid/uncached'};
 const a=buildWellRehearsal(f);
 assert.ok(a.regions[0].pixelSrc.endsWith(sha('a')));
 assert.ok(a.regions[0].spiritSrc.endsWith(sha('e')));
 assert.equal(a.regions[1].pixelSrc,a.regions[1].spiritSrc);
 assert.deepEqual(a.spiritArt,{bowl:'/api/prop-workspace?size=spirit'});
 assert.deepEqual(a.artSizes.bowl,{width:307,height:205});
 assert.equal(a.positions,f.layout);
 assert.equal(a.graph,f.map.graph);
});

test('Assembly pins new backgrounds without using the raw original in either sight mode',()=>{
 const f=fixture(),region=f.map.graph.regions[0];
 const lane=(sha256)=>({sha256,width:1536,height:1024});
 f.backgrounds[0]={backgroundId:region.backgroundId,...lane(sha('a')),cinematic:lane(sha('d')),
  variants:{original:lane(sha('a')),pixel:lane(sha('e')),spiritual:lane(sha('f'))}};
 const art=buildWellRehearsal(f).regions[0];
 assert.match(art.src,new RegExp(sha('e')));
 assert.match(art.pixelSrc,new RegExp(sha('e')));
 assert.match(art.spiritSrc,new RegExp(sha('f')));
 delete f.backgrounds[0].variants.spiritual;
 const fallback=buildWellRehearsal(f).regions[0];
 assert.equal(fallback.spiritSrc,fallback.pixelSrc);
 delete f.backgrounds[0].variants.pixel;
 const missing=buildWellRehearsal(f).regions[0];
 assert.equal(missing.src,undefined);
 assert.equal(missing.spiritSrc,undefined);
 assert.equal(missing.width,1536);
});
