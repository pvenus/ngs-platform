import test from 'node:test';
import assert from 'node:assert/strict';
import {validSceneAssemblyGraph} from '../build/file-update-envelope.mjs';
import {nestSceneAssemblyGraph} from '../build/assembly-scene-editor.mjs';

const mapId='map.instance.'+'a'.repeat(64);
const actorId='request.official.'+'b'.repeat(64);
const graph={title:'비조작 액터 조립',initialStateId:'state-00000000-0000-0000-0000-000000000001',states:[{id:'state-00000000-0000-0000-0000-000000000001',title:'시작',x:0,y:0}],transitions:[],references:[],storyId:actorId,
 playerActorFrames:[{id:'actor-frame-'+'c'.repeat(32),title:'플레이어',actorId}],
 worldActorFrames:[{id:'world-actor-frame-'+'d'.repeat(32),title:'배치 액터',actorId,placement:{mapId,x:510,y:699,facing:'s',memoryId:'market'}}]};
test('world actor serialization is independent of player frames and canvas geometry',()=>{
 const saved=nestSceneAssemblyGraph(graph);
 assert.ok(validSceneAssemblyGraph(saved));
 assert.deepEqual(saved.worldActorFrames,graph.worldActorFrames);
 assert.deepEqual(saved.playerActorFrames,graph.playerActorFrames);
 assert.deepEqual(nestSceneAssemblyGraph({...graph,worldActorFrames:[]}).worldActorFrames,undefined);
});
test('world actor frame rejects coordinate, direction, identity and field shape errors',()=>{
 const saved=nestSceneAssemblyGraph(graph);
 for(const fix of [
  g=>g.worldActorFrames.push({...g.worldActorFrames[0]}),
  g=>{g.worldActorFrames[0].placement.y=1001},
  g=>{g.worldActorFrames[0].placement.x=0.5},
  g=>{g.worldActorFrames[0].placement.facing='left'},
  g=>{g.worldActorFrames[0].placement.memoryId='/not-a-memory'},
  g=>{g.worldActorFrames[0].isPlayer=true},
  g=>{g.worldActorFrames[0].id=g.playerActorFrames[0].id},
 ]){
  const copy=structuredClone(saved);fix(copy);assert.equal(validSceneAssemblyGraph(copy),false);
 }
 assert.ok(validSceneAssemblyGraph({...saved,worldActorFrames:[{...saved.worldActorFrames[0],placement:null,actorId:null}]}));
});
