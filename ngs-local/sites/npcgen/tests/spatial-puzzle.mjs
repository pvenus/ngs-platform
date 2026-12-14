import test from 'node:test';
import assert from 'node:assert/strict';
import {spatialPuzzleTarget,spatialPuzzleSchema,validSpatialPuzzles,spatialPuzzleBinding} from '../build/spatial-puzzle-contract.mjs';
import {spatialProject,spatialUnproject,mergeSpatialDraft} from '../build/spatial-puzzle-ui.mjs';
import {validFileUpdate,fileUpdateRef} from '../build/file-update-envelope.mjs';
import {admitWorkspaceMapAssembly} from '../build/workspace-map-assembly-admission.mjs';
import {mapStartRead} from '../build/map-start-read.mjs';
import {runtimeMapStartRoot} from '../build/map-start-contract.mjs';
import {oid,bid,layer,recipe,catalog,map,pin} from './spatial-puzzle-fixture.mjs';
const target=spatialPuzzleTarget(map.mapId);
const row={id:'candle-1',bundleId:layer.bundleId,position:{x:-1.5,y:2,z:3.5},...spatialPuzzleBinding(recipe)};
const content={mapId:map.mapId,pieces:[row]};
const payload={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:runtimeMapStartRoot,path:target,kind:'metadata'},
 expected:{revision:0,officialRequestId:null},content};
const state={schemaVersion:spatialPuzzleSchema,projectId:'binari',revision:1,officialRequestId:oid('f'),content};
const command={requestType:'file.update',payload};
test('0.5-unit coordinates remain exact under an isometric screen round trip, including height and negative X',()=>{
 const focus={x:1,y:.5,z:1.5};
 assert.deepEqual(spatialUnproject(spatialProject(row.position,focus,26),row.position.y,focus,26),row.position);
 assert.equal(validSpatialPuzzles(content,target),true);
 for(const invalid of [.1,Infinity,NaN,true,'2',Number.MAX_SAFE_INTEGER]){
  const bad=structuredClone(content);bad.pieces[0].position.y=invalid;assert.equal(validSpatialPuzzles(bad,target),false);
 }
 assert.equal(validSpatialPuzzles({...content,pieces:[row,row]},target),false);
});
test('official map-specific save rejects 2D, foreign zone, unmatched recipe or revision conflict',async()=>{
 const read=(values={})=>async(path,query)=>path==='/api/map-workspace'?{map:values.map??map}:
  query.has('puzzles')?{puzzleRecipes:values.catalog??catalog}:{spatialPuzzles:values.state??null};
 assert.equal(validFileUpdate(payload),true);
 assert.match(fileUpdateRef(payload),/map-start\/spatial-puzzles\.[a-f0-9]{64}\.json$/);
 await admitWorkspaceMapAssembly({command,read:read()});
 await assert.rejects(admitWorkspaceMapAssembly({command,read:read({map:{...map,graph:{...map.graph,mode:'2d'}}})}),/MAP_CHANGED/);
 const foreign=structuredClone(command);foreign.payload.content.pieces[0].bundleId=bid('f');
 await assert.rejects(admitWorkspaceMapAssembly({command:foreign,read:read()}),/MAP_CHANGED/);
 const forged=structuredClone(command);forged.payload.content.pieces[0].resources.on.sha256='1'.repeat(64);
 await assert.rejects(admitWorkspaceMapAssembly({command:forged,read:read()}),/RECIPE_CHANGED/);
 await assert.rejects(admitWorkspaceMapAssembly({command,read:read({state})}),/REVISION_CONFLICT/);
});
test('metadata public read uses only the distinct map-specific puzzle document',async()=>{
 const query=new URLSearchParams({projectId:'binari',spatialPuzzleMap:map.mapId});
 const calls=[];const openProject=async()=>({readBytes:async path=>{calls.push(path);return Buffer.from(JSON.stringify(state));}});
 assert.deepEqual(await mapStartRead({query,openProject,authorize:id=>assert.equal(id,'binari')}),{json:{spatialPuzzles:state}});
 assert.deepEqual(calls,['cinematics/map-start/'+target+'.json']);
 query.set('portals','1');
 await assert.rejects(mapStartRead({query,openProject,authorize:()=>{}}),{status:400});
});
test('concurrent edits merge only for different pieces, never overwrite an overlapping move',()=>{
 const local={...content,pieces:[{...row,position:{x:1.5,y:2,z:3.5}}]};
 const another={...row,id:'candle-2'};
 const remote={...content,pieces:[row,another]};
 assert.deepEqual(mergeSpatialDraft(content,local,remote),{...content,pieces:[local.pieces[0],another]});
 assert.equal(mergeSpatialDraft(content,local,{...content,pieces:[{...row,position:{x:2,y:2,z:3.5}}]}),null);
});

test('camera projection and pointer picking use the same world plane and half-unit snap',async()=>{
 const {spatialPuzzleCamera}=await import('../build/spatial-puzzle-camera.mjs');
 const {backgroundSpatialPlacement}=await import('../build/background-spatial-placement.mjs');
 const plan={bundleId:layer.bundleId,revision:2,officialRequestId:layer.placementOfficialRequestId,canvas:{width:2560,height:1440},layers:[]};
 const camera=spatialPuzzleCamera(backgroundSpatialPlacement(plan,{perspective:{strength:.8,depthUnits:20}}),plan);
 const world={x:-1.5,y:.5,z:3.5},at=camera.project(world);
 assert.deepEqual(camera.ground(at.x,at.y,world.y),world);
});

test('published rotated 3D obstacles clip to the walking boundary and ignore a crossed metadata revision',async()=>{
 const {spatialObstacleFootprint,spatialPuzzleCamera}=await import('../build/spatial-puzzle-camera.mjs');
 const {backgroundSpatialPlacement}=await import('../build/background-spatial-placement.mjs');
 const plan={bundleId:layer.bundleId,revision:2,officialRequestId:layer.placementOfficialRequestId,canvas:{width:2560,height:1440},layers:[]};
 const meta=backgroundSpatialPlacement(plan);const camera=spatialPuzzleCamera(meta,plan);
 const rect={shape:'box',x:45,y:800,width:260,height:160,angle:25};
 const clipped=spatialObstacleFootprint(rect,meta,camera);
 assert.ok(clipped.length>=3&&clipped.every(p=>p.x>=camera.frame.left-.01&&p.y>=camera.frame.far-.01));
 assert.ok(clipped.every(p=>camera.atHeight(p.x,p.y,0)));
 assert.deepEqual(spatialObstacleFootprint({...rect,x:900,y:100},meta,camera),[]);
 assert.equal(spatialPuzzleCamera({...meta,revision:3},plan),null);
});

test('3D F inspection requires an explicit published scale for the exact placement pin',async()=>{
 const inspected={...row,imageScalePercent:20,inspectPortrait:true};
 const cmd={...command,payload:{...payload,content:{...content,pieces:[inspected]}}};
 assert.equal(validFileUpdate(cmd.payload),true);
 for(const r of [{...row,inspectPortrait:true},{...inspected,inspectPortrait:false},{...inspected,imageScalePercent:21}])
  assert.equal(validSpatialPuzzles({...content,pieces:[r]},target),false);
 const image={mediaType:'image/png'},reads=[];
 const read=(available,ref=pin)=>async(path,q)=>{
  if(path==='/api/prop-workspace'){
   reads.push(q.toString());
   return {prop:{propId:ref.propId,source:{revision:ref.revision,sha256:ref.sha256},media:{detail:image},
    scaleVariants:[{scalePercent:available,spirit:image}]}};
  }
  if(path==='/api/map-workspace')return {map};
  return q.has('puzzles')?{puzzleRecipes:catalog}:{spatialPuzzles:null};
 };
 await admitWorkspaceMapAssembly({command:cmd,read:read(20)});
 assert.equal(reads.length,1);
 assert.equal(new URLSearchParams(reads[0]).get('sha256'),pin.sha256);
 await assert.rejects(admitWorkspaceMapAssembly({command:cmd,read:read(40)}),/SPATIAL_PUZZLE_RESOURCE_UNAVAILABLE/);
 await assert.rejects(admitWorkspaceMapAssembly({command:cmd,read:read(20,{...pin,revision:3})}),/SPATIAL_PUZZLE_RESOURCE_UNAVAILABLE/);
});
