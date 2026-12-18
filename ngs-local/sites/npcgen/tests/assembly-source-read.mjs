import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {dispatchWorkspaceRead} from '../build/workspace-read-registry.mjs';
const oid='request.official.'+'1'.repeat(64);
const image=Buffer.from('content');
const digest=createHash('sha256').update(image).digest('hex');
const path='npcs/npc-test/assets/portraits/representative/portrait.png';
const request=(query,{roles=['assembly','npcs','cinematics','props','audio'],bytes=image,listChildren=()=>[],reads=[]}={})=>dispatchWorkspaceRead({
 pathname:'/api/assembly-source',query:new URLSearchParams({projectId:'binari',...query}),
 openProject:()=>({readBytes:(path)=>{reads.push(path);return bytes;},head:()=>({sha256:digest}),listChildren}),
 authorize:(_,role)=>{if(!roles.includes(role))throw Object.assign(Error('denied'),{status:403});},
});
test('reads only canonical source files and matching media, never a compiled package',async()=>{
 assert.deepEqual((await request({path,sha256:digest})).bytes,image);
 assert.deepEqual((await request({path:'actors/'+oid+'/metadata.json'})).bytes,image);
 for(const bad of ['.env','../../private.json','npcs/npc-test/../secret.png','assemblies/assembly.scene.'+'a'.repeat(64)+'/data/2/runtime/manifest.json','actors/'+oid+'/other.json']){
  await assert.rejects(request({path:bad}),{status:400});
 }
 await assert.rejects(request({path}),{status:400});
 await assert.rejects(request({path,sha256:'a'.repeat(64)}),{status:409});
});
test('requires both assembly and source resource grants before storage read',async()=>{
 for(const roles of [['assembly'],['npcs']]){
  const reads=[];await assert.rejects(request({path,sha256:digest},{roles,reads}),{status:403});
  assert.deepEqual(reads,[]);
 }
});
test('portrait discovery only returns exact-digest portrait paths',async()=>{
 const base='npcs/npc-test/assets/portraits';
 const listChildren=(dir)=>dir===base?[{name:'representative',kind:'directory'},{name:'secret.txt',kind:'file'}]:
   [{name:'portrait.png',kind:'file'}];
 assert.deepEqual((await request({path:base,sha256:digest,view:'portrait-files'},{listChildren})).json,{files:[path]});
 const unmatched='b'.repeat(64);
 assert.deepEqual((await request({path:base,sha256:unmatched,view:'portrait-files'},{listChildren})).json,{files:[]});
});
