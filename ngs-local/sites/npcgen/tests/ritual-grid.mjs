import {validPuzzleRecipes,appliedRecipeGraphics,puzzleProductionFrom,puzzleProductionMatches,puzzleRecipeTarget,puzzleRecipeSchema} from '../build/puzzle-production-contract.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {composeRitualAssembly,assembleRitualDraft,makeRitualPlacement,ritualGrid} from '../build/ritual-grid.mjs';
import {validRitualAssembly,ritualExternalType,ritualAssemblyTarget,ritualAssemblyRef} from '../build/ritual-assembly-contract.mjs';
import {fileUpdateSchema,validFileUpdate,fileUpdateRef} from '../build/file-update-envelope.mjs';
import {mapStartRoot} from '../build/map-start-contract.mjs';
const rid=c=>'request.official.'+c.repeat(64), bid=c=>'background.layers.'+c.repeat(64);
function fixture(){
 const a=bid('a'),b=bid('b');
 const binds=[a,b].map((bundleId,i)=>({bundleId,placementRevision:3+i,placementOfficialRequestId:rid(i?'b':'a')}));
 const start={revision:2,officialRequestId:rid('c'),content:{layers:binds,start:{bundleId:a,x:300,y:800}}};
 const portals={revision:8,officialRequestId:rid('d'),content:{startMap:{revision:2,officialRequestId:rid('c')},
  portals:[{id:'portal-test',from:a,to:b,point:{x:550,y:600},arrival:{x:100,y:600},range:32}]}};
 const grids=new Map(binds.map(pin=>[pin.bundleId,ritualGrid({canvas:{width:2560,height:1440},layers:[{id:'scene-props'}],
  revision:pin.placementRevision,officialRequestId:pin.placementOfficialRequestId})]));
 const p=makeRitualPlacement(start,portals,binds);p.rules.loss=0;
 const add=(id,kind,map,x,h,extra={})=>p.pieces.push({id,kind,map,x,y:600,h,active:true,...extra});
 add('bell','bell',a,475,1,{heading:0,spread:120,strength:50,range:6});
 add('relay','relay',b,125,1,{phase:15,minInput:15,gain:2});
 add('goal','goal',b,175,2,{required:100});
 add('curtain','blocker',a,420,2,{bottom:0,radius:.75,propId:'scene-props',transmission:.4});
 p.modifiers.push({from:'curtain',to:'bell'});
 p.links.push({from:'bell',to:'out:portal-test'},{from:'in:portal-test',to:'relay'},{from:'relay',to:'goal'});
 p.graphics.push({node:'bell',on:{propId:'bell-prop',revision:2,sha256:'e'.repeat(64)},off:null});
 const scene=assembleRitualDraft({puzzles:[{id:'old-well',type:'binari.ritual-well-water-demo'}]},p);
 scene.puzzles.push({id:'dodge',type:ritualExternalType,runtimeId:'dodge-minigame',required:false});
 scene.effects.push({sources:[{puzzle:'dodge',goal:null}],mode:'all',targetPuzzle:'ritual-resonance',target:'curtain',active:false});
 return {scene,context:{start,portals,grids}};
}
test('dodge only emits success; ON blocker weakens only its connected bell; relay transforms its own IO',()=>{
 const {scene,context}=fixture(), inspect=inputs=>composeRitualAssembly(scene,context,inputs);
 const a=inspect();
 assert.equal(a.ready,false);
 assert.equal(a.results.get('ritual-resonance').io.get('bell').output.net,20);
 assert.equal(a.results.get('ritual-resonance').io.get('relay').input.net,20);
 assert.equal(a.results.get('ritual-resonance').io.get('relay').output.net,40);
 assert.equal(a.results.get('ritual-resonance').goals.get('goal').wave.net,40);
 const b=inspect(new Map([['dodge-minigame',true]]));
 assert.equal(b.ready,true);assert.equal(b.results.get('ritual-resonance').goals.get('goal').wave.net,100);
 assert.equal(b.instances.get('ritual-resonance').nodes.get('curtain').active,false);
 const graphics=scene.puzzles[0].placement.graphics;
 graphics[0].on.sha256='f'.repeat(64);
 assert.equal(inspect(new Map([['dodge-minigame',true]])).results.get('ritual-resonance').goals.get('goal').wave.net,100);
 assert.equal(composeRitualAssembly(JSON.parse(JSON.stringify(scene)),context).ready,false);
 assert.equal(inspect().instances.get('ritual-resonance').nodes.get('curtain').active,true);
 assert.equal(scene.puzzles[0].placement.pieces.find(n=>n.id==='curtain').active,true);
 assert.equal(scene.puzzles.some(p=>p.type.includes('well')),false);
});
test('no goal cap; every required target decides success and the portal itself has no artificial attenuation',()=>{
 const {scene,context}=fixture(),p=scene.puzzles[0].placement;
 p.pieces.push({...p.pieces.find(n=>n.id==='goal'),id:'second',x:230,required:1});
 const r=composeRitualAssembly(scene,context,new Map([['dodge-minigame',true]]));
 assert.equal(r.results.get('ritual-resonance').segments.get('out:portal-test').pass,1);
 assert.equal(r.results.get('ritual-resonance').goals.size,2);
 assert.equal(r.ready,false);
});
test('distances drive amplification and half-wave cancellation without double-counting',()=>{
 const {scene,context}=fixture(),p=scene.puzzles[0].placement;
 p.rules.wavelength=6.4;
 const a=p.maps[0].bundleId;
 const bell=p.pieces[0];
 Object.assign(bell,{x:300,h:2,strength:60,spread:360,range:10});
 p.pieces=[bell,{...bell,id:'other',x:100},{id:'goal-a',map:a,kind:'goal',x:500,y:600,h:2,required:100,active:true}];
 p.links=[{from:'bell',to:'goal-a'},{from:'other',to:'goal-a'}];p.modifiers=[];scene.effects=[];
 const solve=()=>composeRitualAssembly(scene,context).results.get('ritual-resonance').goals.get('goal-a');
 assert.ok(solve().wave.net<.001);
 assert.equal(solve().wave.raw,120);
 p.pieces[1].x=300;
 assert.ok(solve().wave.net>120);
 assert.equal(solve().ready,true);
});
test('wall only affects paths within its height; floor-space projection round-trips',()=>{
 const {scene,context}=fixture(),p=scene.puzzles[0].placement,a=p.maps[0];
 context.grids.set(a.bundleId,ritualGrid({canvas:{width:2560,height:1440},layers:[{id:'scene-props'}],
  revision:a.placementRevision,officialRequestId:a.placementOfficialRequestId,
  actorPerspective:{start:{height:0,scale:75},end:{height:500,scale:25}}},
  (q,h)=>q.x>=1280&&q.x<=1310&&h<1.5));
 const grid=context.grids.get(a.bundleId), at=grid.toImage(grid.toGround({x:477,y:633,h:1}));
 assert.ok(Math.abs(at.y-633)<.01&&Math.abs(at.x-477)<.01);
 p.pieces[0].h=0;
 const r=composeRitualAssembly(scene,context).results.get('ritual-resonance');
 assert.equal(r.segments.get('bell').reason,'프랍·장애물에 차단');
 p.pieces[0].h=2.25;
 assert.equal(composeRitualAssembly(scene,context).results.get('ritual-resonance').segments.get('bell').reason,undefined);
});
const fixtureRecipes=()=>{
 const pin={propId:'bell-prop',revision:2,sha256:'e'.repeat(64)};
 const row={id:'test-puzzle',title:'울림 테스트',design:{id:'binari.resonance-prologue',revision:1},
  resources:Object.fromEntries(['bell','candle','relay','blocker','goal'].map(k=>[k,{on:k==='relay'?null:pin,off:null}]))};
 return {schemaVersion:puzzleRecipeSchema,revision:5,officialRequestId:rid('f'),content:{recipes:[row]}};
};
test('a recipe contains only resource slots, imports as one immutable publication and is not an assembly',()=>{
 const head=fixtureRecipes(), prod=puzzleProductionFrom(head,'test-puzzle');
 assert.equal(validPuzzleRecipes(head.content),true);
 assert.equal(puzzleProductionMatches(prod,head),true);
 const payload={schemaVersion:fileUpdateSchema,projectId:'binari',target:{root:mapStartRoot,path:puzzleRecipeTarget,kind:'metadata'},
  expected:{revision:0,officialRequestId:null},content:head.content};
 assert.equal(validFileUpdate(payload),false);
 const misplaced=structuredClone(head.content);misplaced.recipes[0].layout={x:20,y:30};
 assert.equal(validPuzzleRecipes(misplaced),false);
 head.content.recipes[0].resources.bell.on.sha256='d'.repeat(64);
 assert.equal(prod.recipe.resources.bell.on.sha256,'e'.repeat(64));
 assert.equal(puzzleProductionMatches(prod,head),false);
});
test('official request retains exact maps, runtime IDs, graphic pins and dependency graph',()=>{
 const {scene,context}=fixture();
 scene.production=puzzleProductionFrom(fixtureRecipes(),'test-puzzle');
 const place=scene.puzzles[0].placement;
 place.graphics=appliedRecipeGraphics(place.pieces,scene.production.recipe);
 assert.equal(validRitualAssembly(scene,context.start,context.portals),true);
 place.pieces[0].x=470;
 assert.equal(validRitualAssembly(scene,context.start,context.portals),true);
 const payload={schemaVersion:fileUpdateSchema,projectId:'binari',target:{root:mapStartRoot,path:ritualAssemblyTarget,kind:'metadata'},
  expected:{revision:0,officialRequestId:null},content:scene};
 assert.equal(validFileUpdate(payload),true);
 assert.equal(fileUpdateRef(payload),ritualAssemblyRef);
 const bad=structuredClone(scene);bad.puzzles[0].placement.graphics[0].on.sha256='invalid';
 assert.equal(validRitualAssembly(bad),false);
 context.portals.revision++;
 assert.equal(validRitualAssembly(scene,context.start,context.portals),false);
});
test('cross-puzzle dependencies cannot form an evaluation cycle',()=>{
 const {scene,context}=fixture();
 const other=structuredClone(scene.puzzles[0]);other.id='other';scene.puzzles.push(other);
 scene.effects=[{sources:[{puzzle:'other',goal:null}],mode:'all',targetPuzzle:'ritual-resonance',target:'curtain',active:false},
  {sources:[{puzzle:'ritual-resonance',goal:'goal'}],mode:'all',targetPuzzle:'other',target:'curtain',active:false}];
 assert.equal(validRitualAssembly(scene,context.start,context.portals),false);
 assert.throws(()=>composeRitualAssembly(scene,context),/순환/);
});
