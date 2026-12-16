import test from 'node:test';
import assert from 'node:assert/strict';
import {validSceneAssemblyGraph} from '../build/file-update-envelope.mjs';
import {createHash} from 'node:crypto';
import {dispatchWorkspaceRead} from '../build/workspace-read-registry.mjs';
const id='assembly.scene.'+'b'.repeat(64),oid='request.official.'+'b'.repeat(64);
const node='state-4765e24e-be60-400e-b5de-0cacc89f7342',root='assemblies/'+id,ver=root+'/data/1/';
const json=v=>Buffer.from(JSON.stringify(v));
const states={initialStateId:node,states:[{id:node,title:'시작',x:20,y:20}],transitions:[]};
const refs={references:[{stateId:node,kind:'warp',id:'missing.portal'}]};
const files=new Map([[ver+'scene-states.json',json(states)],[ver+'references.json',json(refs)]]);
const fileHashes=Object.fromEntries(['scene-states.json','references.json'].map(name=>[name,createHash('sha256').update(files.get(ver+name)).digest('hex')]));
files.set(root+'/metadata.json',json({id,projectId:'binari',schemaVersion:'ngs.scene-assembly',title:'조립',revision:1,officialRequestId:oid,updatedAt:1,files:fileHashes}));
const project={listChildren:async()=>[{kind:'directory',name:id},{kind:'directory',name:oid}],
 readBytes:async name=>files.get(name)??null};
const read=(extra,authorize=()=>{})=>dispatchWorkspaceRead({pathname:'/api/assembly-workspace',
 query:new URLSearchParams({projectId:'binari',view:'scene-graph',...extra}),openProject:async()=>project,authorize});
test('shared assembly read uses new folders only and verifies separate files without resolving external IDs',async()=>{
 assert.deepEqual((await read({})).json.assemblies.map(r=>r.id),[id]);
 assert.deepEqual((await read({item:id})).json.assembly.content,{title:'조립',...states,...refs});
 await assert.rejects(read({item:oid}),{status:400});
 await assert.rejects(read({item:id},()=>{throw Object.assign(Error('denied'),{status:403});}),{status:403});
 const key=ver+'references.json',old=files.get(key);files.set(key,json({references:[]}));
 try{await assert.rejects(read({item:id}),{status:503});}finally{files.set(key,old);}
});

test('scene graph has separate main and substate transitions with a scoped entry and exit',()=>{
 const multi=i=>'state-'+('00000000-0000-4000-8000-'+String(i).padStart(12,'0'));
 const [a,b,c,d,e]=[1,2,3,4,5].map(multi);
 const state=(id,extra={})=>({id,title:id,x:0,y:0,...extra});
 const value={title:'씬',initialStateId:a,states:[state(a,{entryStateId:c,exitStateId:d}),state(b,{entryStateId:e,exitStateId:e}),
    state(c,{parentId:a}),state(d,{parentId:a}),state(e,{parentId:b})],
    transitions:[{from:a,to:b},{from:c,to:d}],references:[]};
 assert.equal(validSceneAssemblyGraph(value),true);
 for(const change of [
  v=>v.transitions.push({from:c,to:e}),
  v=>v.transitions.push({from:d,to:b}),
  v=>v.states[0].exitStateId=e,
  v=>v.states[3].parentId=c,
  v=>v.initialStateId=c,
 ]){
  const candidate=structuredClone(value);change(candidate);
  assert.equal(validSceneAssemblyGraph(candidate),false);
 }
});
