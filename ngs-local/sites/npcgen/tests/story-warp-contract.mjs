import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyCompletionIds,assemblyReachable,puzzleList,validAssemblyTrailLinks,validAssemblySceneStateLinks,validStoryFlow,validStoryWarp} from '../build/assembly-contract.mjs';
const oid='request.official.'+'a'.repeat(64);
const cue={id:'place-bowl',kind:'puzzle.completed',targetId:'water-ritual',fromBeatId:'first-line',toBeatId:'last-line'};
const flow=t=>({storyId:oid,storyOfficialId:oid,storyRevision:1,triggers:[t]});
const warp={regionId:'zone-5',x:25,y:68,facing:'nw'};

test('story warp and control lock are independently optional on any existing trigger',()=>{
 assert.equal(validStoryFlow(flow(cue)),true);
 assert.equal(validStoryFlow(flow({...cue,warp})),true);
 assert.equal(validStoryFlow(flow({...cue,lockControls:false})),true);
 assert.equal(validStoryFlow(flow({...cue,kind:'area.enter',targetId:'zone-1',area:{x:50,y:50,radius:8},warp,lockControls:true})),true);
 for(const facing of ['n','ne','e','se','s','sw','w','nw'])assert.equal(validStoryWarp({...warp,facing}),true);
});
test('story warp requires an exact, bounded point and valid facing',()=>{
 for(const value of [null,[],{...warp,x:-1},{...warp,x:100.01},{...warp,y:101},{...warp,x:true},{...warp,regionId:'ZONE-5'},{...warp,regionId:'a'.repeat(33)},{...warp,facing:'northwest'},{...warp,extra:'x'}]){
  assert.equal(validStoryWarp(value),false);
  assert.equal(validStoryFlow(flow({...cue,warp:value})),false);
 }
 for(const lockControls of [null,0,1,'true'])assert.equal(validStoryFlow(flow({...cue,lockControls})),false);
});


test('cinematic playback rate is independently optional and accepts finite decimal numbers only',()=>{
 for(const playbackRate of [0.1,0.5,1,2])assert.equal(validStoryFlow(flow({...cue,playbackRate})),true);
 for(const playbackRate of [0.099,2.01,'0.5',true,false,null,NaN,Infinity])assert.equal(validStoryFlow(flow({...cue,playbackRate})),false);
});

const binding=propId=>({propId,revision:1,sha256:'a'.repeat(64)});
const point=regionId=>({regionId,x:50,y:60});
const ground={id:'ground-sprinkle',layout:point('zone-3'),binding:binding('ritual-ground')};
const water={id:'water-ritual',type:'binari.ritual-well-water-demo',layout:{altar:point('zone-1'),well:point('zone-2')},
 attachments:{bowl:{x:0,y:0},lid:{x:0,y:0}},bindings:Object.fromEntries(['table','bowl','well','lid'].map(role=>[role,binding('ritual-'+role)]))};
test('sprinkle is an optional distinct completion ID with an exact prop pin and station',()=>{
 const first={...water,sprinkle:ground};
 assert.equal(puzzleList([first]),true);
 assert.deepEqual(assemblyCompletionIds([first]),['water-ritual','ground-sprinkle']);
 for(const p of [[first,{...water,id:'ground-sprinkle'}],[first,{...first,id:'other-water'}],
  [{...first,sprinkle:{...ground,id:water.id}}],[{...first,sprinkle:{...ground,layout:{...ground.layout,x:0}}}],
  [{...first,sprinkle:{...ground,binding:{...ground.binding,imageScalePercent:70}}}]])assert.equal(puzzleList(p),false);
});
test('sprinkle station is reachable from the well after the bowl is filled',()=>{
 const graph={startRegionId:'zone-1',regions:['zone-1','zone-2','zone-3'].map(id=>({id})),
  connections:[{from:'zone-1',to:'zone-2'},{from:'zone-2',to:'zone-1'}]};
 assert.equal(assemblyReachable(graph,[water]),true);
 assert.equal(assemblyReachable(graph,[{...water,sprinkle:ground}]),false);
 assert.equal(assemblyReachable({...graph,connections:[...graph.connections,{from:'zone-2',to:'zone-3'}]},[{...water,sprinkle:ground}]),true);
});


const trail={afterTriggerId:'reveal',points:[
 {id:'trace-one',layout:point('zone-4'),binding:binding('trace-01')},
 {id:'trace-last',layout:point('zone-5'),binding:binding('trace-02')}]};
const epilogue={id:'gate-puddle',layout:point('zone-6'),binding:binding('old-puddle'),afterTriggerId:'failure'};
const complete=(id,targetId)=>({...cue,id,targetId});
const stages={...flow(cue),triggers:[complete('reveal',ground.id),complete('failure','trace-last'),complete('finish','gate-puddle')]};
test('trail ids are exclusive, only last point and epilogue emit a completion target',()=>{
 const composed={...water,sprinkle:ground,trail:{...trail,epilogue}};
 assert.equal(puzzleList([composed]),true);
 assert.deepEqual(assemblyCompletionIds([composed]),[water.id,ground.id,'trace-last','gate-puddle']);
 assert.equal(puzzleList([{...water,trail}]),false);
 for(const invalid of [
  {...trail,points:trail.points.slice(0,1)},{...trail,points:[...trail.points,...trail.points]},
  {...trail,points:[{...trail.points[0],id:ground.id},trail.points[1]]},
  {...trail,epilogue:{...epilogue,id:'trace-one'}},{...trail,epilogue:{...epilogue,layout:{...epilogue.layout,x:91}}}
 ])assert.equal(puzzleList([{...water,sprinkle:ground,trail:invalid}]),false);
 assert.equal(puzzleList([composed,{...water,id:'trace-one'}]),false);
});
test('trail links enforce sprinkle reveal, then last trace failure cue, then puddle',()=>{
 const composed={...water,sprinkle:ground,trail:{...trail,epilogue}};
 assert.equal(validAssemblyTrailLinks([composed],stages),true);
 assert.equal(validAssemblyTrailLinks([composed],null),false);
 assert.equal(validAssemblyTrailLinks([composed],{...stages,triggers:stages.triggers.toReversed()}),false);
 assert.equal(validAssemblyTrailLinks([composed],{...stages,triggers:[complete('reveal',water.id),...stages.triggers.slice(1)]}),false);
 assert.equal(validAssemblyTrailLinks([composed],{...stages,triggers:stages.triggers.slice(0,1)}),false);
});
test('trail sequential walkability includes the epilogue region',()=>{
 const composed={...water,sprinkle:ground,trail:{...trail,epilogue}};
 const regions=Array.from({length:6},(_,i)=>({id:'zone-'+(i+1)}));
 const edges=[{from:'zone-2',to:'zone-1'},...regions.slice(0,-1).map((r,i)=>({from:r.id,to:regions[i+1].id}))];
 const graph={startRegionId:'zone-1',regions,connections:edges};
 assert.equal(assemblyReachable(graph,[composed]),true);
 assert.equal(assemblyReachable({...graph,connections:edges.slice(0,-1)},[composed]),false);
});


const flagConfig={
 rules:[
  {event:'prop.state',targetId:'water-ritual:bowl',state:'carried-empty',set:['picked-up']},
  {event:'puzzle.completed',targetId:'trace-last',set:['last-trace']},
  {event:'story.completed',targetId:'failure',set:['cut-finished']}],
 waypoints:[{portalId:'edge-1',requires:['picked-up']},{portalId:'edge-7',requires:['last-trace','cut-finished']}]
};
test('scene flags allow independent authored events and only known conjunctive waypoint requirements',()=>{
 const story={...stages,sceneState:flagConfig};
 assert.equal(validStoryFlow(story),true);
 for(const bad of [
    {...flagConfig,rules:[{event:'prop.state',targetId:'water-ritual:bowl',set:['picked-up']}]},
    {...flagConfig,rules:[{...flagConfig.rules[1],state:'carried-filled'}]},
    {...flagConfig,rules:[{...flagConfig.rules[2],targetId:'never-queued'}]},
    {...flagConfig,rules:[{...flagConfig.rules[0],targetId:'water-ritual.bowl'}]},
    {...flagConfig,rules:[...flagConfig.rules,flagConfig.rules[0]]},
    {...flagConfig,waypoints:[{portalId:'edge-1',requires:['never-set']}]},
    {...flagConfig,waypoints:[flagConfig.waypoints[0],flagConfig.waypoints[0]]}
 ])assert.equal(validStoryFlow({...stages,sceneState:bad}),false);
});
test('scene rules are pinned to real puzzle events, milestone completions and map portals',()=>{
 const composed={...water,sprinkle:ground,trail:{...trail,epilogue}};
 const graph={connections:[{id:'edge-1'},{id:'edge-7'}]};
 assert.equal(validAssemblySceneStateLinks([composed],{...stages,sceneState:flagConfig},graph),true);
 assert.equal(validAssemblySceneStateLinks([composed],{...stages,sceneState:flagConfig},{connections:[{id:'edge-1'}]}),false);
 assert.equal(validAssemblySceneStateLinks([water],{...stages,sceneState:flagConfig},graph),false);
 const bad={...flagConfig,rules:[{...flagConfig.rules[0],targetId:'unknown:bowl'},...flagConfig.rules.slice(1)]};
 assert.equal(validAssemblySceneStateLinks([composed],{...stages,sceneState:bad},graph),false);
});
