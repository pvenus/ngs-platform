import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validAssemblyRequest,validAssemblyState,assemblyReachable} from '../build/assembly-contract.mjs';
import {assemblyWorkspaceRead} from '../build/assembly-workspace.mjs';
import {assemblyUpdateRoot,fileUpdateSchema,validFileUpdate} from '../build/file-update-envelope.mjs';

const id='request.official.'+'c'.repeat(64),pin={propId:'test-prop',revision:2,sha256:'a'.repeat(64)};
const puzzle={id:'placed-water',type:'binari.ritual-well-water-demo',layout:{altar:{regionId:'a',x:40,y:70},well:{regionId:'b',x:70,y:70}},
 attachments:{bowl:{x:1,y:-8},lid:{x:0,y:0}},bindings:{table:pin,bowl:pin,well:pin,lid:pin}};
const state={schemaVersion:'ngs.assembly.v1',projectId:'binari',assemblyId:id,revision:1,updatedAt:12,officialRequestId:id,title:'테스트 조립',
 map:{mapId:id,revision:2,officialRequestId:id},puzzles:[puzzle]};
test('Formal assembly update retains explicit complete bindings and permits removing the final puzzle',()=>{
 const base={schemaVersion:'ngs.assembly-update.v1',projectId:'binari',assemblyId:id,expectedRevision:1};
 assert.ok(validAssemblyState(state));assert.ok(validAssemblyRequest({...base,puzzles:[puzzle]},'assembly.update'));
 assert.ok(validAssemblyRequest({...base,puzzles:[]},'assembly.update'));
 assert.ok(!validAssemblyRequest({...base,puzzles:[{...puzzle,bindings:{...puzzle.bindings,lid:null}}]},'assembly.update'));
 const graph={startRegionId:'a',regions:[{id:'a'},{id:'b'}],connections:[{from:'a',to:'b'}]};
 assert.ok(!assemblyReachable(graph,[puzzle]));
 assert.ok(assemblyReachable({...graph,connections:[...graph.connections,{from:'b',to:'a'}]},[puzzle]));
});
test('Local replica serves the newest exact immutable assembly without rewriting map or props',async()=>{
 const root='cinematics/assemblies',base=root+'/'+id;
 const p={listChildren:async path=>path===root?[{kind:'directory',name:id}]:[{kind:'file',name:'1.json'},{kind:'file',name:'2.json'}],
  readBytes:async path=>path===base+'/1.json'?Buffer.from(JSON.stringify(state)):null};
 const read=query=>assemblyWorkspaceRead({query:new URLSearchParams(query),openProject:()=>p,authorize:()=>{}});
 assert.deepEqual((await read({projectId:'binari',item:id})).json,{assembly:state});
 assert.deepEqual((await read({projectId:'binari'})).json.assemblies.map(x=>[x.assemblyId,x.revision]),[[id,1]]);
});

test('Formal generation version 2 keeps whole-request and per-puzzle notes separate',()=>{
 const body={schemaVersion:'ngs.assembly-generate.v2',projectId:'binari',title:'굿터 조립',mapId:id,intent:'공통 연결 요청',
  puzzles:[{id:'first',type:puzzle.type,intent:'첫 배치는 앞마당'},{id:'second',type:puzzle.type,intent:'둘째 배치는 뒤뜰'}]};
 assert.ok(validAssemblyRequest(body,'assembly.generate'));
 assert.ok(!validAssemblyRequest({...body,puzzles:[body.puzzles[0],body.puzzles[0]]},'assembly.generate'));
 assert.ok(!validAssemblyRequest({...body,puzzles:[]},'assembly.generate'));
});

test('Explicit scales accept each complete bounded ratio and keep older records readable',()=>{
 const scale={table:75,bowl:60,well:100,lid:130};
 assert.ok(validAssemblyState({...state,puzzles:[{...puzzle,scale}]}));
 assert.ok(!validAssemblyState({...state,puzzles:[{...puzzle,scale:{...scale,table:301}}]}));
 assert.ok(!validAssemblyState({...state,puzzles:[{...puzzle,scale:{table:75}}]}));
 assert.ok(validAssemblyState(state));
});

test('canonical assembly catalog reads one verified head and rejects orphan folders',async()=>{
 const root='cinematics/assemblies',orphan='request.official.'+'a'.repeat(64);
 const head={...state,revision:2},raw=Buffer.from(JSON.stringify(head));
 const path=root+'/'+id+'/2.json';
 const files=new Map([[path,raw],[root+'/'+orphan+'/1.json',Buffer.from(JSON.stringify({...state,assemblyId:orphan}))]]);
 files.set(root+'/meta/content.json',Buffer.from(JSON.stringify({schemaVersion:'ngs.assembly-folder-catalog.v1',
  itemIds:[id],entries:{[id]:{revision:2,sha256:createHash('sha256').update(raw).digest('hex')}}})));
 const p={listChildren:()=>assert.fail('canonical catalog never enumerates'),readBytes:async path=>files.get(path)??null};
 const read=item=>assemblyWorkspaceRead({query:new URLSearchParams({projectId:'binari',...(item?{item}:{})}),openProject:()=>p,authorize:()=>{}});
 assert.deepEqual((await read(id)).json,{assembly:head});
 assert.deepEqual((await read()).json.assemblies.map(row=>row.assemblyId),[id]);
 await assert.rejects(read(orphan),{status:404});
 files.set(path,Buffer.concat([raw,Buffer.from(' ')]));
 await assert.rejects(read(id),{status:503});
});

test('published assembly owns a strict independent outro and keeps the versioned story pin',async()=>{
 const flow={storyId:id,storyRevision:1,storyOfficialId:id,finishAfterTriggerId:'finish',
  triggers:[{id:'finish',kind:'puzzle.completed',targetId:'placed-water',fromBeatId:'puddle',toBeatId:'puddle'}]};
 const clip={sequenceId:id,playbackRate:.6,fade:{inMs:500,outMs:500,overlap:true}};
 const contents={...state,storyFlow:flow,outro:{clips:[clip],bgm:{id,sha256:'9'.repeat(64)},audioFadeMs:3000}};
 assert.equal(validAssemblyState(contents),true);
 const edit={schemaVersion:fileUpdateSchema,projectId:'binari',target:{root:assemblyUpdateRoot,path:id,kind:'metadata'},
  expected:{revision:1,officialRequestId:id},content:{title:state.title,mapId:id,puzzles:[puzzle],storyFlow:flow,outro:contents.outro}};
 assert.equal(validFileUpdate(edit),true);
 assert.equal(validFileUpdate({...edit,content:{...edit.content,storyFlow:null}}),false);
 const assemblyFolder='cinematics/assemblies/'+id,body=Buffer.from(JSON.stringify(contents));
 const project={listChildren:async path=>path===assemblyFolder?[{kind:'file',name:'1.json'}]:[],
  readBytes:async path=>path===assemblyFolder+'/1.json'?body:null};
 const read=await assemblyWorkspaceRead({query:new URLSearchParams({projectId:'binari',item:id}),openProject:()=>project,authorize:()=>{}});
 assert.deepEqual(read.json.assembly.outro,contents.outro);
 assert.equal(validAssemblyState({...contents,storyFlow:{...flow,finishAfterTriggerId:undefined}}),false);
 const outroState=clips=>({...contents,outro:{...contents.outro,clips}});
 const titleCard={title:'비나리',subtitle:'BINARI'};
 const titleClip={...clip,sequenceId:'request.official.'+'e'.repeat(64),titleCard};
 assert.equal(validAssemblyState(outroState([clip,titleClip])),true);
 for(const clips of [[clip,clip],[{...clip,playbackRate:.71}],[{...clip,fade:{...clip.fade,inMs:-1}}],[],
  [titleClip,clip],[clip,{...titleClip,titleCard:{...titleCard,title:'a'.repeat(61)}}],
  [clip,{...titleClip,titleCard:{...titleCard,title:'a\n'}}],
  [clip,{...titleClip,titleCard:{...titleCard,subtitle:'abc\u202ede'}}]])
  assert.equal(validAssemblyState(outroState(clips)),false);
});
