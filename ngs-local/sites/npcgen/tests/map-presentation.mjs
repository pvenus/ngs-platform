import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mapStartRead} from '../build/map-start-read.mjs';
import {admitWorkspaceMapAssembly} from '../build/workspace-map-assembly-admission.mjs';
import {backgroundSpatialPlacement} from '../build/background-spatial-placement.mjs';
const id='background.layers.'+'b'.repeat(64), oid='request.official.'+'a'.repeat(64);
const canvas={width:2560,height:1440};
const map={bundleId:id,strength:.82,depthUnits:27,obstacles:[{shape:'ellipse',x:100,y:1100,width:90,height:75,angle:25},{shape:'box',x:190,y:1120,width:60,height:80,angle:-17}]};
const content={mode:'3d',maps:[map]};
const state={schemaVersion:'ngs.map-presentation',projectId:'binari',revision:1,officialRequestId:oid,content};
const payload={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:'canonical-files/binari/cinematics/map-start',path:'map-presentation',kind:'metadata'},
 expected:{revision:0,officialRequestId:null},content};
test('same independent selection contract at every hop',async()=>{
 {
  const {validFileUpdate,fileUpdateRef}=await import('../build/file-update-envelope.mjs');
  assert.equal(validFileUpdate(payload),true);
  assert.equal(fileUpdateRef(payload),'binari/cinematics/map-start/map-presentation.json');
  assert.equal(validFileUpdate({...payload,content:{...content,mode:'unsupported'}}),false);
  assert.equal(validFileUpdate({...payload,content:{...content,maps:[{...map,depthUnits:2}]}}),false);
  assert.equal(validFileUpdate({...payload,content:{...content,maps:[{...map,obstacles:[{...map.obstacles[0],shape:'clearance'}]}]}}),false);
 }
});
test('presentation read and revision admission do not change start/portal metadata',async()=>{
 const project={readBytes:async name=>name.endsWith('/map-presentation.json')?new Uint8Array(Buffer.from(JSON.stringify(state))):null};
 const args={query:new URLSearchParams({projectId:'binari',presentation:'1'}),authorize:async()=>{},openProject:async()=>project};
 assert.deepEqual((await mapStartRead(args)).json.mapPresentation,state);
 const command={requestType:'file.update',payload};
 const read=async()=>({mapPresentation:null,startMap:{content:{layers:[{bundleId:id}]}}});
 await admitWorkspaceMapAssembly({command,read});
 await assert.rejects(admitWorkspaceMapAssembly({command,read:async()=>({mapPresentation:state,startMap:null})}),/REVISION_CONFLICT/);
 await assert.rejects(admitWorkspaceMapAssembly({command,read:async()=>({mapPresentation:null,startMap:{content:{layers:[]}}})}),/UNKNOWN_MAP/);
});
test('new document pins the original placement and does not copy 2D masking rules',()=>{
 const plan={bundleId:id,revision:16,officialRequestId:oid,canvas,
  layers:[{id:'sky'},{id:'scene-props'},{id:'left-foreground-props',depth:{}},{id:'right-foreground-props'}],
  collisionOverrides:{clearances:[{x:0,y:0,width:100,height:200}],extra:[{x:0,y:0,width:100,height:200}]},
  actorPerspective:{start:{scale:70},end:{scale:20}},hillZones:{left:[],right:[]}};
 const spatial=backgroundSpatialPlacement(plan,{perspective:{strength:map.strength,depthUnits:map.depthUnits},obstacles:map.obstacles});
 for(const key of ['canvas','bundleId','revision','officialRequestId'])assert.deepEqual(spatial[key],plan[key]);
 assert.deepEqual(spatial.obstacles,map.obstacles);
 assert.equal(spatial.props.filter(p=>p.setsDepth).length,1);
 for(const key of ['hillZones','actorPerspective','collisionOverrides'])assert.equal(key in spatial,false);
 assert.deepEqual(backgroundSpatialPlacement(plan).obstacles,[]);
});
