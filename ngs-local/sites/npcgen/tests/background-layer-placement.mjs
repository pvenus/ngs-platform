import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {backgroundPlacementCanvas,backgroundPlacementIds,backgroundPlacementPin,backgroundPlacementPoint,backgroundMapExtraHitsFoot,validBackgroundCollisionOverrides,
 isBackgroundPlacementProp,backgroundPlacementRoot,validateBackgroundPlacement,validBackgroundPlacementHead,backgroundPlacementRenderPlan,backgroundPlacementCenteredScale,backgroundPlacementCenter,backgroundPlacementAtCenter,backgroundPlacementRect,validBackgroundPropHeightBand,backgroundPropDepth,backgroundPropDrawsInFront,backgroundPropHitsFoot,backgroundPropFadesAtFoot,stepBackgroundPlayer,backgroundPropDepthMasks,createBackgroundPropInteraction,backgroundPropPerspective,backgroundPropPerspectiveRow,backgroundPropPerspectiveScale,backgroundFarParallax,backgroundFarParallaxRect} from '../build/background-layer-placement-contract.mjs';
import {backgroundPlacementDraft,backgroundPlacementResult} from '../build/background-layer-placement-ui.mjs';
import {admitWorkspaceMapAssembly} from '../build/workspace-map-assembly-admission.mjs';
import {backgroundLayerWorkspaceRead} from '../build/background-layer-workspace-read.mjs';
import {fileUpdateRef,validFileUpdate} from '../build/file-update-envelope.mjs';
const hash=x=>x.repeat(64);
const bundle=x=>'background.layers.'+hash(x),request=x=>'request.official.'+hash(x);
const assets=[{id:'original',role:'original',sha256:hash('a'),bytes:57},{id:'sky',role:'far',sha256:hash('b'),bytes:57,width:2560,height:1440},
 {id:'distant-scenery',role:'middle',sha256:hash('c'),bytes:57,width:2560,height:1440},{id:'prop-sheet',role:'near',sha256:hash('d'),bytes:57}];
const placementAssets=backgroundPlacementIds.slice(2).map((id,i)=>({id,sha256:hash(String(i+4)),bytes:57,width:30,height:40}));
const set={id:bundle('1'),title:'폐가 상세',scene:'폐가 앞',revision:1,publishedAt:1,officialRequestId:request('1'),depthGroup:'detail-prop-sheet',
 reference:{bundleId:bundle('2'),officialRequestId:request('2'),sha256:hash('a')},
 layers:assets.slice(1).map(({id,role})=>({id,role,direction:'분리'})),assets,placementAssets};
const pieces=[...assets.slice(1,3),...placementAssets].map(({id,sha256})=>({id,sha256,sourceBundleId:set.id,needsPlacement:isBackgroundPlacementProp(id)}));
const placed=backgroundPlacementDraft(pieces).map((a,i)=>({...a,placed:true,x:i*11,y:i*7}));
const content=backgroundPlacementResult(placed);
const head={schemaVersion:'ngs.background-layer-placement.v1',projectId:'binari',bundleId:set.id,revision:2,officialRequestId:request('3'),updatedAt:2,content,
 source:{bundleId:set.id,revision:1,officialRequestId:set.officialRequestId,sha256:createHash('sha256').update(JSON.stringify(set)).digest('hex')}};
const payload={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:backgroundPlacementRoot,path:set.id,kind:'metadata'},
 expected:backgroundPlacementPin(set),content};
test('the editor does not auto-place props and saved placement reconstructs addresses and transforms',()=>{
 const d=backgroundPlacementDraft(pieces);
 assert.deepEqual(d.map(p=>p.placed),[true,true,true,false,false,false]);
 assert.equal(backgroundPlacementResult(d),null);
 assert.equal(backgroundPlacementResult(d.map(p=>({...p,visible:p.placed}))).assets.length,6);
 assert.deepEqual(content.canvas,backgroundPlacementCanvas);
 assert.deepEqual(backgroundPlacementResult(backgroundPlacementDraft(pieces,content)),content);
 assert.equal(backgroundPlacementDraft(pieces.map(p=>p.id===pieces[3].id?{...p,sha256:hash('f')}:p),content)[3].placed,false);
 assert.deepEqual(backgroundPlacementPoint({left:100,top:50,width:640,height:360},260,140),{x:640,y:360});
 assert.equal(validateBackgroundPlacement({...content,assets:content.assets.toReversed()}),false);
 assert.equal(validateBackgroundPlacement({...content,assets:content.assets.map((p,i)=>i===3?{...p,crop:{...p.crop,width:3000}}:p)}),false);
});
test('official file.update targets the immutable placement revision and rejects stale or foreign sources',async()=>{
 assert.equal(validFileUpdate(payload),true);
 const command={requestType:'file.update',payload};
 const read=async(path,query)=>{
  assert.equal(path,'/api/background-layers');assert.equal(query.get('placementBundleId'),set.id);return {set,placement:null};
 };
 assert.equal(fileUpdateRef(payload),'binari/background-layers/'+set.id+'/placement.json');
 await admitWorkspaceMapAssembly({command,read});
 await assert.rejects(admitWorkspaceMapAssembly({command,read:async()=>({set,placement:head})}),/REVISION_CONFLICT/);
 const other=structuredClone(command);other.payload.content.assets[3].sha256=hash('f');
 await assert.rejects(admitWorkspaceMapAssembly({command:other,read}),/ASSET_CHANGED/);
});
test('placement HEAD is read only for its authorized detail result, verifying the published source hash',async()=>{
 const projectBytes=new Map();
 const put=(path,data)=>projectBytes.set(path,Buffer.from(JSON.stringify(data)));
 const prefix='background-layers';
 put(prefix+'/meta/content.json',{schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[set.id],entries:{[set.id]:{sha256:head.source.sha256}}});
 put(prefix+'/'+set.id+'/source.json',set);
 put(prefix+'/'+set.id+'/placement.json',head);
 const call=(query)=>backgroundLayerWorkspaceRead({query:new URLSearchParams(query),openProject:async()=>({readBytes:async p=>projectBytes.get(p)??null}),authorize:id=>assert.equal(id,'binari')});
 const value=await call({projectId:'binari',placementBundleId:set.id});
 assert.equal(validBackgroundPlacementHead(value.json.placement,set),true);
 assert.deepEqual(value.json.placement.content,content);
 assert.deepEqual((await call({projectId:'binari'})).json.sets,[set]);
 put(prefix+'/'+set.id+'/placement.json',{...head,source:{...head.source,sha256:hash('f')}});
 await assert.rejects(call({projectId:'binari',placementBundleId:set.id}),/REPLICA_UNAVAILABLE/);
});

test('scene map chooser reads saved detail placements only for exact roots linked to its story',async()=>{
 const storyId=request('6'),prefix='background-layers',storage=new Map(),reads=[];
 const put=(path,data)=>storage.set(path,Buffer.from(JSON.stringify(data)));
 const main=(x,label)=>{const {depthGroup,reference,placementAssets,...common}=set;
  return {...common,id:bundle(x),officialRequestId:request(x),title:label};};
 const other={...set,id:bundle('4'),officialRequestId:request('4'),reference:{...set.reference,bundleId:bundle('5'),officialRequestId:request('5')}};
 const undrawn={...set,id:bundle('7'),officialRequestId:request('7')};
 const rows=[set,main('2','연결 굿 마당'),other,main('5','다른 스토리 배경'),undrawn,main('8','둘째 마당')],entries={};
 for(const row of rows){
  const path=prefix+'/'+row.id+'/source.json';put(path,row);entries[row.id]={sha256:createHash('sha256').update(storage.get(path)).digest('hex')};
 }
 put(prefix+'/meta/content.json',{schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:rows.map(x=>x.id),entries});
 put(prefix+'/'+set.id+'/placement.json',head);
 put('stories/'+storyId+'/overview/metadata.json',{storyId,backgroundReferences:[bundle('2'),bundle('8')]});
 const query=new URLSearchParams({projectId:'binari',mapStoryId:storyId});
 const call=()=>backgroundLayerWorkspaceRead({query,authorize:id=>assert.equal(id,'binari'),openProject:async()=>({
  readBytes:async path=>{reads.push(path);return storage.get(path)??null;},
 })});
 const result=(await call()).json;
 assert.equal(result.storyId,storyId);
 assert.deepEqual(result.backgrounds.map(r=>r.id).sort(),[bundle('2'),bundle('8')]);
 assert.deepEqual(result.maps,[{backgroundId:bundle('2'),backgroundTitle:'연결 굿 마당',bundleId:set.id,title:set.title,
   sourceSha256:head.source.sha256,placementRevision:2,placementOfficialRequestId:head.officialRequestId}]);
 assert(!reads.includes(prefix+'/'+other.id+'/placement.json'));
 put(prefix+'/'+set.id+'/placement.json',{...head,source:{...head.source,sha256:hash('e')}});
 assert.deepEqual((await call()).json.maps,[]);
});
test('web and Unity use one draw plan, including QHD crop, order, visibility and hash pins',()=>{
 const edited=structuredClone(head);
 Object.assign(edited.content.assets[3],{x:-9,y:1425,scale:125});
 edited.content.assets[4].visible=false;
 Object.assign(edited.content.assets[5],{x:2700,y:120});
 const plan=backgroundPlacementRenderPlan(set,edited);
 assert.ok(plan);
 assert.deepEqual(plan.layers.map(x=>x.sortOrder),[0,1,2,3,4,5]);
 assert.deepEqual(plan.layers[3].clip,{left:0,top:1425,width:28.5,height:15,sourceX:7.2,sourceY:0,sourceWidth:22.8,sourceHeight:12});
 assert.equal(plan.layers[4].visible,false);
 assert.equal(plan.layers[5].clip,null);
 assert.deepEqual(backgroundPlacementRect(edited.content.assets[3],30,40).clip,plan.layers[3].clip);
 assert.equal(backgroundPlacementRenderPlan(set,{...edited,bundleId:bundle('2')}),null);
 edited.content.assets[3].sha256=hash('f');
 assert.equal(backgroundPlacementRenderPlan(set,edited),null);
});

test('a prop front slice covers the actor only when its feet are strictly above the start line',()=>{
 const depth={startY:800,endY:715};
 assert.equal(backgroundPropDrawsInFront(depth,810),false);
 assert.equal(backgroundPropDrawsInFront(depth,800),false);
 assert.equal(backgroundPropDrawsInFront(depth,799),true);
 assert.equal(backgroundPropDrawsInFront(depth,714),true);
});
test('faint pixels are excluded from fade geometry without changing foot collision geometry',()=>{
 const row={id:'scene-props',visible:true,x:20,y:20,scale:100,heightBand:{start:5,end:10}};
 const mask={width:20,height:20,alpha:new Uint8Array(400).fill(1)};
 const depth=backgroundPropDepth(row,20,20);
 const foot={x:30,y:28,radius:2,bodyHeight:7};
 assert.equal(backgroundPropFadesAtFoot(row,mask,foot),false);
 assert.equal(backgroundPropHitsFoot(row,mask,{...foot,y:33}),true);
 assert.deepEqual(backgroundPropDepthMasks(depth,mask),{collisionRects:[{x:0,y:10,width:20,height:5}],frontOpaqueRects:[]});
 mask.alpha[7*20+10]=63;
 assert.equal(backgroundPropFadesAtFoot(row,mask,foot),false);
 mask.alpha[7*20+10]=64;
 assert.equal(backgroundPropFadesAtFoot(row,mask,foot),true);
 mask.alpha[2*20+10]=255;
 assert.deepEqual(backgroundPropDepthMasks(depth,mask).frontOpaqueRects,[{x:10,y:2,width:1,height:1},{x:10,y:7,width:1,height:1}]);
 mask.alpha[7*20+10]=0;
 assert.equal(backgroundPropFadesAtFoot(row,mask,foot),false,'only the body would overlap');
});
test('map-wide Extra adds collision and Clearance cuts both Extra and prop silhouettes',()=>{
 const extra={x:100,y:100,width:40,height:40},hole={x:115,y:115,width:20,height:20};
 const overrides={extra:[extra],clearances:[hole]};
 const inside={x:125,y:125,radius:2},outside={x:110,y:125,radius:2};
 assert.equal(validBackgroundCollisionOverrides(overrides),true);
 assert.equal(validBackgroundCollisionOverrides({...overrides,extra:[{...extra,x:2555}]}),false);
 assert.equal(backgroundMapExtraHitsFoot(overrides,outside),true);
 assert.equal(backgroundMapExtraHitsFoot(overrides,inside),false);
 assert.equal(backgroundMapExtraHitsFoot(overrides,{...inside,x:115}),true);
 const turned={extra:[{x:100,y:104,width:40,height:12,angle:90}],clearances:[]};
 assert.equal(backgroundMapExtraHitsFoot(turned,{x:120,y:127,radius:1}),true);
 assert.equal(backgroundMapExtraHitsFoot(turned,{x:105,y:110,radius:1}),false);
 assert.equal(backgroundMapExtraHitsFoot({...turned,clearances:[{x:116,y:106,width:8,height:8,angle:45}]},
   {x:120,y:110,radius:1}),false);
 assert.equal(validBackgroundCollisionOverrides({...turned,extra:[{...turned.extra[0],angle:181}]}),false);
 const mask={width:40,height:40,alpha:new Uint8Array(1600).fill(255)};
 const row={id:'scene-props',visible:true,x:100,y:100,scale:100};
 assert.equal(backgroundPropHitsFoot(row,mask,inside),true);
 assert.equal(backgroundPropHitsFoot(row,mask,inside,[hole]),false);
 assert.equal(backgroundPropHitsFoot(row,mask,outside,[hole]),true);
 assert.deepEqual(backgroundPlacementResult(placed,overrides).collisionOverrides,overrides);
 const saved={...head,content:{...content,collisionOverrides:overrides}};
 assert.deepEqual(backgroundPlacementRenderPlan(set,saved).collisionOverrides,overrides);
 assert.equal(validFileUpdate({...payload,content:{...content,collisionOverrides:overrides}}),true);
});
test('optional two-height settings split one PNG, constrain foot collision and fade only the front from above',()=>{
 const sprite={id:'scene-props',x:100,y:100,scale:150,visible:true,heightBand:{start:10,end:30}};
 const mask={width:40,height:40,alpha:new Uint8Array(40*40)};
 for(let y=0;y<40;y++)for(let x=0;x<17;x++)mask.alpha[y*40+x]=255;
 const depth=backgroundPropDepth(sprite,40,40);
 assert.equal(depth.startY,145);assert.equal(depth.endY,115);
 assert.equal(depth.front.sourceHeight,30);assert.equal(depth.back.sourceY,30);
 assert.equal(depth.back.top,depth.startY);
 assert.deepEqual(backgroundPropDepthMasks(depth,mask),{
  collisionRects:[{x:0,y:10,width:17,height:20}],
  frontOpaqueRects:[{x:0,y:0,width:17,height:30}],
 });

 assert.equal(backgroundPropDepth({...sprite,heightBand:{start:0,end:40}},40,40).back,null);
 assert.equal(validBackgroundPropHeightBand({start:0,end:40},40),true);
 assert.equal(validBackgroundPropHeightBand({start:40,end:40},40),false);
 const foot={x:110,y:130,radius:3,bodyHeight:20};
 assert.equal(backgroundPropHitsFoot(sprite,mask,foot),true);
 assert.equal(backgroundPropHitsFoot(sprite,mask,{...foot,x:145}),false);
 assert.equal(backgroundPropHitsFoot(sprite,mask,{...foot,y:152}),false);
 assert.equal(backgroundPropHitsFoot({...sprite,heightBand:undefined},mask,foot),true);
 assert.equal(backgroundPropFadesAtFoot(sprite,mask,{...foot,y:111}),true);
 assert.equal(backgroundPropFadesAtFoot(sprite,mask,{...foot,y:115}),false);
 assert.equal(backgroundPropFadesAtFoot(sprite,mask,{...foot,y:152}),false);
 assert.equal(backgroundPropFadesAtFoot(sprite,mask,{...foot,y:111,x:145}),false);
 const next=stepBackgroundPlayer({...foot,y:160},0,-40,p=>backgroundPropHitsFoot(sprite,mask,p));
 assert.ok(next.y>145);
});
test('height band is saved per prop and carried in the common export; non-props and out-of-source values are rejected',()=>{
 const updated=structuredClone(head);updated.content.assets[3].heightBand={start:3,end:25};
 assert.deepEqual(backgroundPlacementDraft(pieces,updated.content)[3].heightBand,{start:3,end:25});
 const plan=backgroundPlacementRenderPlan(set,updated);
 assert.equal(plan.layers[3].depth.splitSourceY,37);
 assert.equal(plan.layers[3].depth.endSourceY,15);
 assert.equal(validFileUpdate({...payload,content:updated.content}),true);
 updated.content.assets[3].heightBand.end=41;
 assert.equal(backgroundPlacementRenderPlan(set,updated),null);
 updated.content.assets[0].heightBand={start:3,end:25};
 assert.equal(validFileUpdate({...payload,content:updated.content}),false);
});

test('adjacent prop components decide their collisions and fades independently',()=>{
 const mask={width:20,height:20,alpha:new Uint8Array(400).fill(255)};
 const row={id:'scene-props',x:20,y:20,scale:100,visible:true,heightBand:{start:5,end:10}};
 const first=createBackgroundPropInteraction(row,mask);
 const second=createBackgroundPropInteraction({...row,id:'left-foreground-props',x:80},mask);
 const actor={x:23,y:33,radius:2,bodyHeight:8};
 assert.equal(first.collidesWithActor(actor),true);
 assert.equal(second.collidesWithActor(actor),false);
 const actorAbove={...actor,y:28};
 assert.equal(first.frontOpacityForActor(actorAbove),.5);
 assert.equal(second.frontOpacityForActor(actorAbove),1);
 const uncropped=createBackgroundPropInteraction({...row,heightBand:undefined},mask);
 assert.equal(uncropped.depth,null);
 assert.equal(uncropped.collidesWithActor({...actor,y:23}),true);
 assert.equal(uncropped.frontOpacityForActor(actorAbove),1);
 assert.equal(createBackgroundPropInteraction({...row,id:'whole-ground',heightBand:undefined},mask),null);
 const gap={...mask,alpha:new Uint8Array(400)};
 gap.alpha[4*20+3]=255;
 const bare={...row,heightBand:undefined};
 assert.equal(backgroundPropHitsFoot(bare,gap,{x:23.5,y:24.5,radius:.2}),true);
 assert.equal(backgroundPropHitsFoot(bare,gap,{x:29.5,y:24.5,radius:.2}),false);
 gap.alpha[4*20+7]=63;
 assert.equal(backgroundPropHitsFoot(bare,gap,{x:27.5,y:24.5,radius:.2}),false);
 gap.alpha[4*20+7]=64;
 assert.equal(backgroundPropHitsFoot(bare,gap,{x:27.5,y:24.5,radius:.2}),true);
 assert.deepEqual(backgroundPlacementRenderPlan(set,head).layers[3].fullCollision,[]);
 assert.equal(createBackgroundPropInteraction({...row,visible:false},mask),null);
});

test('prop grows at most 1% only above a configured collider start, with a fixed base pivot',()=>{
 const prop={id:'left-foreground-props',x:100,y:822,scale:200,visible:true};
 assert.equal(backgroundPropPerspective(prop,717,342),null);
 assert.equal(backgroundPropPerspectiveScale(null,100),1);
 const rock={...prop,heightBand:{start:70,end:140}};
 const rp=backgroundPropPerspective(rock,717,342);
 const depth=backgroundPropDepth(rock,717,342);
 assert.equal(rp.top,depth.startY);
 assert.equal(backgroundPropPerspectiveScale(rp,depth.startY+1),1);
 assert.equal(backgroundPropPerspectiveScale(rp,depth.startY),1);
 assert.ok(backgroundPropPerspectiveScale(rp,depth.startY-1)>1);
 assert.equal(backgroundPropPerspectiveScale(rp,depth.startY-1000),1.01);
 const grown=backgroundPropPerspectiveRow(rp,rock,depth.startY-160);
 assert.ok(grown.scale>200&&grown.scale<=202);
 assert.ok(Math.abs(grown.y+342*grown.scale/100-rp.pivotY)<1e-8);
 assert.ok(Math.abs(grown.x+717*grown.scale/200-rp.pivotX)<1e-8);
 assert.equal(backgroundPropPerspectiveRow(rp,rock,depth.startY+20),rock);
 assert.equal(backgroundPropPerspective({...rock,id:'whole-ground'},717,342),null);
 const zero={...rock,heightBand:{start:0,end:342}};
 assert.equal(backgroundPropPerspective(zero,717,342).top,1506);
});

test('far layers save centered 110% and 120% defaults; both renderers use the saved dimensions without extra zoom',()=>{
 const draft=backgroundPlacementDraft(pieces);
 assert.deepEqual(draft.map(({x,y,scale})=>[x,y,scale]),[
  [-128,-72,110],[-256,-144,120],[0,0,100],[0,0,100],[0,0,100],[0,0,100],
 ]);
 const saved=backgroundPlacementResult(draft.map(a=>({...a,visible:a.placed})));
 const plan=backgroundPlacementRenderPlan(set,{...head,content:saved});
 const [sky,mountains]=plan.layers;
 assert.equal(sky.parallax.scale,1);assert.equal(mountains.parallax.scale,1);
 assert.equal(backgroundFarParallaxRect(sky.parallax,sky).width,2816);
 assert.equal(backgroundFarParallaxRect(mountains.parallax,mountains).height,1728);
 assert.equal(backgroundFarParallax({...draft[0],id:'whole-ground'},2560,1440),null);
 for(const [actor,skyShift,farShift] of [[1680,-.4,-2],[880,.4,2]]){
  assert.equal(backgroundFarParallaxRect(sky.parallax,sky,actor).left,-128+skyShift);
  assert.equal(backgroundFarParallaxRect(mountains.parallax,mountains,actor).left,-256+farShift);
  assert.equal(backgroundFarParallaxRect(sky.parallax,sky,actor).top,-72);
 }
 assert.ok(Math.abs(backgroundFarParallaxRect(sky.parallax,sky,1e5).left+153.6)<1e-8);
 assert.equal(saved.assets[0].parallax,undefined);
 Object.assign(saved.assets[0],{x:0,y:0,scale:100});
 Object.assign(saved.assets[1],{x:-400,y:-128,scale:132});
 const reopened=backgroundPlacementDraft(pieces,saved);
 assert.deepEqual(reopened.slice(0,2).map(({x,y,scale})=>[x,y,scale]),[[0,0,100],[-400,-128,132]]);
 assert.equal(backgroundPlacementRenderPlan(set,{...head,content:saved}).layers[0].width,2560);
 assert.equal(backgroundFarParallax(reopened[0],2560,1440).maxShift,0);
});

test('resize keeps the current image center and restores its position when reversing a whole-pixel change',()=>{
 const row={x:27,y:79,scale:100},scaled=backgroundPlacementCenteredScale(row,640,480,125);
 assert.deepEqual(scaled,{x:-53,y:19,scale:125});
 assert.deepEqual(backgroundPlacementCenteredScale(scaled,640,480,100),row);
 assert.deepEqual(backgroundPlacementCenter(row,640,480),backgroundPlacementCenter(scaled,640,480));
 assert.deepEqual(backgroundPlacementAtCenter({x:0,y:0},2560,1440,110),{x:-128,y:-72});
 assert.deepEqual(backgroundPlacementCenter({x:-256,y:-144,scale:120},2560,1440),{x:0,y:0});
});
test('left and right bounds intersect the PNG for collision only, not front opacity',()=>{
 const mask={width:20,height:20,alpha:new Uint8Array(400).fill(255)};
 const wide={id:'scene-props',x:20,y:20,scale:100,visible:true,heightBand:{start:5,end:10}};
 const row={...wide,heightBand:{...wide.heightBand,left:8,right:12}};
 const inside={x:30,y:33,radius:1,bodyHeight:8},outside={...inside,x:23};
 assert.equal(validBackgroundPropHeightBand(row.heightBand,20,20),true);
 assert.equal(validBackgroundPropHeightBand({...row.heightBand,right:21},20,20),false);
 assert.equal(backgroundPropHitsFoot(wide,mask,outside),true);
 assert.equal(backgroundPropHitsFoot(row,mask,outside),false);
 assert.equal(backgroundPropHitsFoot(row,mask,inside),true);
 assert.equal(backgroundPropFadesAtFoot(row,mask,{...outside,y:28}),true);
 const original=backgroundPropDepthMasks(backgroundPropDepth(wide,20,20),mask);
 const next=backgroundPropDepthMasks(backgroundPropDepth(row,20,20),mask);
 assert.deepEqual(next.collisionRects,[{x:8,y:10,width:4,height:5}]);
 assert.deepEqual(next.frontOpaqueRects,original.frontOpaqueRects);
});

test('front prop smoothly fades and reverses from its current opacity without snapping',async()=>{
 const {createBackgroundPropOpacityTransition}=await import('../build/background-layer-placement-contract.mjs');
 const advance=createBackgroundPropOpacityTransition();
 assert.deepEqual(advance(.5,0),{value:1,active:true});
 let prev=1;
 for(let i=0;i<10;i++){
  const next=advance(.5,.02);
  assert.ok(next.value<=prev&&next.value>=.5);
  if(i===0)assert.ok(next.value<1&&next.value>.5);
  prev=next.value;
 }
 assert.equal(prev,.5);
 const partlyRestored=advance(1,.05).value;
 assert.ok(partlyRestored>.5&&partlyRestored<1);
 assert.equal(advance(.5,0).value,partlyRestored);
 for(let i=0;i<5;i++)advance(.5,.05);
 assert.deepEqual(advance(.5),{value:.5,active:false});
 for(let i=0;i<6;i++)advance(1,.05);
 assert.deepEqual(advance(1),{value:1,active:false});
});

test('actor perspective saves two independent height/scale pairs and changes scale by height alone',async()=>{
 const {validateBackgroundActorPerspective,backgroundActorPerspectiveScale}=await import('../build/background-layer-placement-contract.mjs');
 const perspective={start:{height:100,scale:100},end:{height:900,scale:50}};
 const draft=backgroundPlacementResult(placed,{clearances:[{x:0,y:0,width:1,height:1}],extra:[]},perspective);
 assert.deepEqual(draft.actorPerspective,perspective);
 assert.equal(validFileUpdate({...payload,content:draft}),true);
 assert.equal(backgroundActorPerspectiveScale(perspective,0),1);
 assert.equal(backgroundActorPerspectiveScale(perspective,500),.75);
 assert.equal(backgroundActorPerspectiveScale(perspective,1440),.5);
 assert.equal(backgroundActorPerspectiveScale({start:perspective.end,end:perspective.start},500),.75);
 assert.equal(backgroundActorPerspectiveScale(undefined,500),1);
 for(const bad of [{...perspective,end:{height:100,scale:50}},{...perspective,end:{height:900,scale:0}},
  {...perspective,end:{height:1441,scale:50}},{...perspective,end:{height:900,scale:50,x:10}}]){
  assert.equal(validateBackgroundActorPerspective(bad),false);
  assert.equal(validFileUpdate({...payload,content:{...draft,actorPerspective:bad}}),false);
 }
 assert.ok(!Object.hasOwn(backgroundPlacementResult(placed),'actorPerspective'));
});

test('saved hills are separate from collision and mirror all eight headings by type',async()=>{
 const {backgroundHillMotion,validBackgroundHillZones}=await import('../build/background-layer-placement-contract.mjs');
 const hillZones={left:[{x:20,y:20,width:90,height:90}],right:[{x:200,y:20,width:90,height:90,angle:17}]};
 const inside={x:65,y:65},mirror={x:245,y:65};
 assert.equal(validBackgroundHillZones(hillZones),true);
 assert.equal(validBackgroundHillZones({...hillZones,right:[{x:0,y:0,width:1,height:1,angle:181}]}),false);
 const inputs=[[0,1],[1,1],[1,0],[1,-1],[0,-1],[-1,-1],[-1,0],[-1,1]];
 const directions=point=>inputs.map(([x,y])=>backgroundHillMotion(hillZones,point,x,y)?.direction);
 assert.deepEqual(directions(inside),['nw',null,'se','se','se',null,'nw','nw']);
 assert.deepEqual(directions(mirror),['ne','ne','ne',null,'sw','sw','sw',null]);
 assert.equal(backgroundHillMotion(hillZones,{x:400,y:65},1,1),null);
 const saved=backgroundPlacementResult(placed,undefined,undefined,hillZones);
 assert.equal(validFileUpdate({...payload,content:saved}),true);
 assert.deepEqual(backgroundPlacementRenderPlan(set,{...head,content:saved}).hillZones,hillZones);
 assert.equal(validFileUpdate({...payload,content:{...saved,hillZones:{...hillZones,right:[] , fake:[]}}}),false);
});

test('prop rotation clips the original alpha mask and leaves sorting/fading heights untouched',()=>{
 const band={start:18,end:22,left:5,right:35,angle:90};
 const row={id:'scene-props',x:0,y:0,scale:100,visible:true,heightBand:band};
 const flat={...row,heightBand:{...band,angle:0}};
 const mask={width:40,height:40,alpha:new Uint8Array(1600).fill(255)};
 const hit={x:20.5,y:30.5,radius:.4},unrotated={x:30.5,y:20.5,radius:.4};
 const claimed=structuredClone(payload);
 claimed.content.assets[3].heightBand={...band,right:30};
 assert.equal(validFileUpdate(claimed),true);
 for(const angle of [181,-181,1.5,'10',null]){
  claimed.content.assets[3].heightBand.angle=angle;
  assert.equal(validFileUpdate(claimed),false);
 }
 assert.equal(backgroundPropHitsFoot(row,mask,hit),true);
 assert.equal(backgroundPropHitsFoot(flat,mask,hit),false);
 assert.equal(backgroundPropHitsFoot(row,mask,unrotated),false);
 assert.equal(backgroundPropHitsFoot(flat,mask,unrotated),true);
 assert.equal(backgroundPropHitsFoot(row,mask,hit,[{x:19,y:29,width:3,height:3}]),false);
 const depth=backgroundPropDepth(row,40,40),flatDepth=backgroundPropDepth(flat,40,40);
 assert.equal(depth.startY,flatDepth.startY);
 assert.equal(depth.endY,flatDepth.endY);
 assert.equal(backgroundPropDepthMasks(depth,mask).collisionRects.some(r=>r.y+r.height>30),true);
 mask.alpha[30*40+20]=0;
 assert.equal(backgroundPropHitsFoot(row,mask,hit),false);
});

test('2× native prop dimensions double placement at 200% and stay native through map retention and export',async t=>{
 const {mkdir,mkdtemp,readFile,writeFile,rm}=await import('node:fs/promises');
 const {join}=await import('node:path');
 const {tmpdir}=await import('node:os');
 const {deflateSync,crc32}=await import('node:zlib');
 const {captureMapLayerSnapshot,mapLayerProjection,retainMapLayerAssets}=await import('../build/map-layer-source.mjs');
 const {decodeBackgroundPropMask}=await import('../build/prop-package-contract.mjs');
 const {exportPlacement}=await import('../../../../tools/background-placement/export-placement.mjs');
 const {backgroundPlacementFiles}=await import('../build/background-layer-placement-contract.mjs');
 const dir=await mkdtemp(join(tmpdir(),'background-texture-density-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const chunk=(type,value)=>{
  const b=Buffer.alloc(12+value.length);
  b.writeUInt32BE(value.length);b.write(type,4);value.copy(b,8);b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
 };
 const png=(w,h,density)=>{
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=6;
  const raw=Buffer.alloc((w*4+1)*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(Math.floor(x/density)===5||Math.floor(y/density)>=12)
   raw[y*(w*4+1)+x*4+4]=255;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
 };
 const a=png(30,40,1),b=png(60,80,2);
 assert.equal((await decodeBackgroundPropMask(a,30,40)).alpha.length,1200);
 assert.equal((await decodeBackgroundPropMask(b,60,80)).alpha.length,4800);
 await assert.rejects(decodeBackgroundPropMask(a,60,80),/PNG/);
 const plain=structuredClone(set),hi=structuredClone(set),plainHead=structuredClone(head),hiHead=structuredClone(head);
 const candidates=new Map(),hashPng=bytes=>createHash('sha256').update(bytes).digest('hex');
 for(const [s,h] of [[plain,plainHead],[hi,hiHead]]){
  for(const [i,p] of backgroundPlacementFiles(s).entries()){
   const scale=s===hi&&i===3?2:1;
   Object.assign(p,{width:30*scale,height:40*scale});
   const bytes=scale===2?b:a;
   p.bytes=bytes.length;p.sha256=hashPng(bytes);candidates.set(p.sha256,bytes);
   h.content.assets[i].sha256=p.sha256;
  }
  Object.assign(h.content.assets[3],{x:-4,y:8,scale:200,heightBand:{start:8,end:20,left:1,right:25,angle:12}});
  h.source.sha256=hashPng(Buffer.from(JSON.stringify(s)));
 }
 const base=backgroundPlacementRenderPlan(plain,plainHead).layers[3],dense=backgroundPlacementRenderPlan(hi,hiHead).layers[3];
 assert.deepEqual([dense.imageWidth,dense.imageHeight],[60,80]);
 assert.equal(dense.width,base.width*2);assert.equal(dense.height,base.height*2);
 assert.deepEqual([dense.left,dense.top],[base.left,base.top]);
 assert.equal(dense.depth.splitSourceY,72);assert.equal(dense.depth.endSourceY,60);
 assert.equal(dense.clip.sourceWidth,58);assert.equal(dense.perspective.top,dense.depth.startY);
 const binding={bundleId:hi.id,placementRevision:hiHead.revision,placementOfficialRequestId:hiHead.officialRequestId};
 const snapshot=captureMapLayerSnapshot({set:hi,placement:hiHead,binding});
 assert.equal(snapshot.set.assets[3].width,60);
 assert.ok(mapLayerProjection(snapshot.set,snapshot.placement,binding));
 const stored=new Map();
 await retainMapLayerAssets({snapshot,binding,readPng:async sha=>candidates.get(sha),retainPng:async(sha,bytes)=>stored.set(sha,bytes)});
 assert.equal(stored.get(dense.sha256),b);
 const source=join(dir,hi.id);
 await mkdir(source);
 await writeFile(join(source,'source.json'),JSON.stringify(hi));
 await writeFile(join(source,'placement.json'),JSON.stringify(hiHead));
 for(const [sha,bytes] of candidates)await writeFile(join(source,sha+'.png'),bytes);
 const output=join(dir,'export');
 const plan=await exportPlacement(source,output);
 assert.equal(plan.layers[3].imageWidth,60);
 assert.deepEqual(await readFile(join(output,dense.png)),b);
 assert.deepEqual(plan.layers[3].depth.collisionRects,
  backgroundPropDepthMasks(dense.depth,await decodeBackgroundPropMask(b,60,80)).collisionRects);
});

test('shared workspace exposes only valid hashed 2× detail-prop textures and the 5120×2880 atlas',async()=>{
 const detail=structuredClone(set);
 const paths='background-layers',root=paths+'/'+detail.id;
 const storage=new Map(),put=(key,obj)=>storage.set(key,Buffer.from(JSON.stringify(obj)));
 const pngHeader=(w,h)=>{
  const b=Buffer.alloc(57);
  Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);
  b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b;
 };
 const publish=(asset,png)=>{
  asset.sha256=createHash('sha256').update(png).digest('hex');asset.bytes=png.length;
  storage.set(root+'/'+asset.sha256+'.png',png);return asset.sha256;
 };
 const refreshCatalog=()=>{
  put(root+'/source.json',detail);
  put(paths+'/meta/content.json',{schemaVersion:'ngs.background-layer-folder-catalog.v1',itemIds:[detail.id],
   entries:{[detail.id]:{sha256:createHash('sha256').update(storage.get(root+'/source.json')).digest('hex')}}});
 };
 const sheet=detail.assets.at(-1);
 Object.assign(sheet,{width:5120,height:2880});
 const atlas=publish(sheet,pngHeader(5120,2880));
 const prop=detail.placementAssets.find(x=>x.id==='scene-props');Object.assign(prop,{width:60,height:80});
 const texture=publish(prop,pngHeader(60,80));refreshCatalog();
 const call=query=>backgroundLayerWorkspaceRead({query:new URLSearchParams({projectId:'binari',...query}),
  openProject:async()=>({readBytes:async path=>storage.get(path)??null}),authorize:()=>{}});
 assert.equal((await call({})).json.sets[0].placementAssets[1].width,60);
 assert.ok((await call({assetSha256:atlas})).bytes.equals(pngHeader(5120,2880)));
 assert.ok((await call({assetSha256:texture})).bytes.equals(pngHeader(60,80)));
 const wrong=publish(prop,pngHeader(30,40));refreshCatalog();
 await assert.rejects(call({assetSha256:wrong}),/REPLICA_UNAVAILABLE/);
 detail.placementAssets[0].width=5120;refreshCatalog();
 await assert.rejects(call({}),/REPLICA_UNAVAILABLE/);
});

test('native high-resolution limits are specific to props and retain the 64 MiB texture cap',async()=>{
 const {backgroundPlacementFiles,validBackgroundPlacementTexture}=await import('../build/background-layer-placement-contract.mjs');
 const high={id:'scene-props',width:5120,height:2880,bytes:64*1024*1024,sha256:hash('a')};
 assert.equal(validBackgroundPlacementTexture(high),true);
 assert.equal(validBackgroundPlacementTexture({...high,id:'whole-ground'}),false);
 assert.equal(validBackgroundPlacementTexture({...high,id:'sky'}),false);
 assert.equal(validBackgroundPlacementTexture({...high,width:5121}),false);
 assert.equal(validBackgroundPlacementTexture({...high,height:2881}),false);
 assert.equal(validBackgroundPlacementTexture({...high,bytes:high.bytes+1}),false);
 assert.equal(validBackgroundPlacementTexture({...high,textureScale:2}),false);
 assert.equal(validBackgroundPropHeightBand({start:10,end:200,left:4000,right:5120,angle:20}),true);
 assert.ok(backgroundPlacementFiles({...set,placementAssets:set.placementAssets.map(a=>a.id===high.id?high:a)}));
});
