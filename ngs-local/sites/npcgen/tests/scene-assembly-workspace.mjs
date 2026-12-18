import test from 'node:test';
import assert from 'node:assert/strict';
import {migrateScenePlayerActors,nestSceneAssemblyGraph,separateIndependentPuzzleScenes} from '../build/assembly-scene-editor.mjs';
import {validSceneAssemblyGraph,flattenSceneAssemblyGraph,projectIndependentPuzzleScenes} from '../build/file-update-envelope.mjs';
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
 const nested=nestSceneAssemblyGraph(value);
 assert.equal(validSceneAssemblyGraph(value),false,'Flat graph can still be read but cannot be submitted');
 assert.equal(validSceneAssemblyGraph(nested),true);
 const flat=flattenSceneAssemblyGraph(nested);
 assert.equal(flat.initialStateId,a);
 assert.deepEqual(new Map(flat.states.map(s=>[s.id,s])),new Map(value.states.map(s=>[s.id,s])));
 assert.deepEqual(flat.transitions,value.transitions);
 for(const change of [
  v=>v.mainStates[0].subTransitions.push({from:c,to:e}),
  v=>v.mainTransitions.push({from:c,to:d}),
  v=>v.mainStates[0].exitStateId=e,
  v=>v.mainStates[0].subStates[0].parentId=a,
  v=>v.initialMainStateId=c,
  v=>v.mainStates[0].x=-1_000_001,
  v=>v.mainStates[0].subStates[0].y=1_000_001,
 ]){
  const candidate=structuredClone(nested);change(candidate);
  assert.equal(validSceneAssemblyGraph(candidate),false);
 }
});
test('new scene save must first name its linked story',async()=>{
 const {validFileUpdate}=await import('../build/file-update-envelope.mjs');
 const content=nestSceneAssemblyGraph({title:'조립',...states,...refs});
 const payload={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:'canonical-files/binari/assemblies',path:'new',kind:'scene-graph'},
   expected:{revision:0,officialRequestId:null},content};
 assert.equal(validFileUpdate(payload),false);
 assert.equal(validFileUpdate({...payload,content:{...content,storyId:oid}}),true);
});
test('shared assembly reader returns pinned dialogue bindings from their separate hashed file',async()=>{
 const content=nestSceneAssemblyGraph({title:'조립',...states,...refs});
 const {title,references,dialogueBindings,actorBindings,mapBindings,...stateFile}=content;
 const line={dialogueId:oid,officialRequestId:oid,revision:1,lineId:'line-1'};
 const bindings=[{id:'dialogue-'+node,stateId:node,trigger:'onEnter',presentation:'portrait',lines:[line]}];
 const key=ver+'scene-states.json',metaKey=root+'/metadata.json',bindKey=ver+'dialogue-bindings.json',old=files.get(key),oldMeta=files.get(metaKey);
 const bytes=json(stateFile),bindBytes=json({dialogueBindings:bindings});
 files.set(key,bytes);files.set(bindKey,bindBytes);const meta=JSON.parse(oldMeta);
 meta.files['scene-states.json']=createHash('sha256').update(bytes).digest('hex');
 meta.files['dialogue-bindings.json']=createHash('sha256').update(bindBytes).digest('hex');files.set(metaKey,json(meta));
 try{
  assert.deepEqual((await read({item:id})).json.assembly.content,{...Object.fromEntries(Object.entries(content).filter(([k])=>!['actorBindings','mapBindings'].includes(k))),dialogueBindings:bindings});
  files.set(bindKey,json({dialogueBindings:[]}));
  await assert.rejects(read({item:id}),{status:503});
 }finally{files.set(key,old);files.set(metaKey,oldMeta);files.delete(bindKey);}
});
test('actor frame binds a story character and one exact portrait per emotion',async()=>{
 const {validFileUpdate}=await import('../build/file-update-envelope.mjs');
 const p={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:'canonical-files/binari/assemblies',path:'new',kind:'scene-graph'},expected:{revision:0,officialRequestId:null},
   content:nestSceneAssemblyGraph({title:'조립',...states,...refs,storyId:oid,actorBindings:[{speaker:'명선',characterId:oid,portraits:[{emotion:'차분함',npcId:'npc-myeongseon',media:'named-portrait/calm',sha256:'b'.repeat(64)}]}]})};
 assert(validFileUpdate(p));
 p.content.actorBindings[0].portraits.push({...p.content.actorBindings[0].portraits[0]});
 assert.equal(validFileUpdate(p),false);
});
test('shared assembly reader returns nested state JSON from the published files',async()=>{
 const content=nestSceneAssemblyGraph({title:'조립',...states,...refs});
 const {title,references,...stateFile}=content;
 const key=ver+'scene-states.json',metaKey=root+'/metadata.json',old=files.get(key),oldMeta=files.get(metaKey);
 const bytes=json(stateFile);
 files.set(key,bytes);const meta=JSON.parse(oldMeta);
 meta.files['scene-states.json']=createHash('sha256').update(bytes).digest('hex');files.set(metaKey,json(meta));
 try{assert.deepEqual((await read({item:id})).json.assembly.content,content);}
 finally{files.set(key,old);files.set(metaKey,oldMeta);}
});
test('player Actor ID returns from the verified actor bindings file without changing dialogue bindings',async()=>{
 const content=nestSceneAssemblyGraph({title:'조립',...states,...refs,storyId:oid,playerActorId:oid});
 const {title,references,playerActorId,actorBindings,dialogueBindings,storyId,mapBindings,...stateFile}=content;
 const entry=ver+'actor-bindings.json',stateKey=ver+'scene-states.json',metaKey=root+'/metadata.json';
 const old=files.get(metaKey),oldState=files.get(stateKey);
 const meta=JSON.parse(old);
 const update=(name,body)=>{
  const bytes=json(body);files.set(ver+name,bytes);meta.files[name]=createHash('sha256').update(bytes).digest('hex');files.set(metaKey,json(meta));
 };
 try{
  update('scene-states.json',stateFile);
  update('actor-bindings.json',{actorBindings:[],playerActorId});
  assert.deepEqual((await read({item:id})).json.assembly.content,{title,references,...stateFile,actorBindings:[],playerActorId});
  update('actor-bindings.json',{actorBindings:[],playerActorId:'myeongseon'});
  await assert.rejects(read({item:id}),{status:503});
 }finally{files.set(stateKey,oldState);files.set(metaKey,old);files.delete(entry);}
});

test('independent map references survive verified assembly read and may share a background pin',async()=>{
 const makeId=(kind,n)=>kind+n.repeat(64);
 const [past,now,missing]=['a','b','c'].map(n=>makeId('map.instance.',n));
 const background={backgroundId:makeId('background.layers.','a'),bundleId:makeId('background.layers.','b'),
  sourceSha256:'e'.repeat(64),placementRevision:3,placementOfficialRequestId:oid};
 const maps=[{id:past,title:'과거 마당',background},{id:now,title:'현재 마당',background}];
 const mapBinding=[{stateId:node,backgroundId:past}];
 const warps=[{id:'portal-a',from:past,to:now,point:{x:200,y:300},arrival:{x:500,y:400},range:32,facing:'e'}];
 const content=nestSceneAssemblyGraph({title:'조립',...states,...refs,maps,mapBindings:mapBinding,mapWarps:warps,
  mapArrivals:[{stateId:node,backgroundId:past,kind:'start',x:0,y:0,facing:'s'}]});
 assert(validSceneAssemblyGraph(content));
 assert.equal(content.mapBindings[0].mapId,past);
 assert.equal(content.mapWarps[0].to,now);
 const dangling=structuredClone(content);dangling.mapBindings[0].mapId=missing;
 assert(validSceneAssemblyGraph(dangling),'Missing map is reported in the editor, not rejected at save');
 const mixed=structuredClone(content);mixed.mapBindings[0].backgroundId=background.backgroundId;
 assert(!validSceneAssemblyGraph(mixed),'Legacy and explicit refs cannot be mixed');
 const repeated=structuredClone(content);repeated.maps[1].id=past;
 assert(!validSceneAssemblyGraph(repeated));
 const {title,references,maps:parts,mapBindings,mapArrivals,mapWarps,...stateFile}=content;
 const metaKey=root+'/metadata.json',oldMeta=files.get(metaKey),prevState=files.get(ver+'scene-states.json');
 const meta=JSON.parse(oldMeta);
 for(const [name,row] of Object.entries({'scene-states.json':stateFile,'map-bindings.json':{maps:parts,mapBindings,mapArrivals,mapWarps}})){
  const bytes=json(row);files.set(ver+name,bytes);meta.files[name]=createHash('sha256').update(bytes).digest('hex');
 }
 files.set(metaKey,json(meta));
 try {assert.deepEqual((await read({item:id})).json.assembly.content,content);}
 finally{files.set(ver+'scene-states.json',prevState);files.set(metaKey,oldMeta);files.delete(ver+'map-bindings.json');}
});

test('formal assembly playback metadata is verified as a separate immutable source file',async()=>{
 const {validScenePlayback}=await import('../build/file-update-envelope.mjs');
 const data={schemaVersion:'ngs.scene-playback.v1',actions:[],propRecipes:[],audioCues:[]};
 const content=nestSceneAssemblyGraph({title:'조립',...states,...refs,playback:data});
 assert(validSceneAssemblyGraph(content));
 assert(!validScenePlayback({...data,propRecipes:[{kind:'asset',path:'tmp/old.png'}]}));
 const {title,references,playback,...stateFile}=content;
 const metaKey=root+'/metadata.json',oldMeta=files.get(metaKey),prevState=files.get(ver+'scene-states.json');
 const meta=JSON.parse(oldMeta);
 for(const [name,row] of Object.entries({'scene-states.json':stateFile,'playback.json':playback})){
  const bytes=json(row);files.set(ver+name,bytes);meta.files[name]=createHash('sha256').update(bytes).digest('hex');
 }
 files.set(metaKey,json(meta));
 try {assert.deepEqual((await read({item:id})).json.assembly.content,content);}
 finally{files.set(ver+'scene-states.json',prevState);files.set(metaKey,oldMeta);files.delete(ver+'playback.json');}
});

test('legacy actor bindings migrate into independent frames, including two uses of one Asset',()=>{
 const child='state-00000000-0000-4000-8000-000000000001';
 const keep=new Map();
 const g=migrateScenePlayerActors({states:[{...states.states[0],playerActorId:oid},{id:child,title:'장터',x:4,y:5,parentId:node,playerActorId:oid}]},
  oid,(oldKey,newKey)=>keep.set(oldKey,newKey));
 assert.equal(g.playerActorFrames.length,3);
 assert.equal(new Set(g.playerActorFrames.map(f=>f.id)).size,3);
 assert(g.playerActorFrames.every(f=>f.actorId===oid));
 assert(!Object.hasOwn(g.states[0],'playerActorId'));
 assert.equal(g.states[1].playerActorFrameId,g.playerActorFrames[2].id);
 assert.equal(keep.get('state-player-actor:'+child),'player-actor-frame:'+g.playerActorFrames[2].id);
 assert.equal(migrateScenePlayerActors(g,oid),g,'second migration must not generate extra IDs');
});
test('published frame objects stay separate from state pointers, validate pointers and allow empty drafts',async()=>{
 const frame='actor-frame-'+'6'.repeat(32), spare='actor-frame-'+'7'.repeat(32);
 const content=nestSceneAssemblyGraph({title:'조립',...states,...refs,storyId:oid,
   states:[{...states.states[0],playerActorFrameId:frame}],defaultPlayerActorFrameId:frame,
   playerActorFrames:[{id:frame,title:'장터',actorId:oid},{id:spare,title:'미지정',actorId:null}]});
 assert(validSceneAssemblyGraph(content));
 for(const bad of [
  {...content,defaultPlayerActorFrameId:'actor-frame-'+'f'.repeat(32)},
  {...content,playerActorId:oid},
  {...content,playerActorFrames:[...content.playerActorFrames,content.playerActorFrames[0]]},
  {...content,playerActorFrames:content.playerActorFrames.slice(1)},
  {...content,mainStates:content.mainStates.map(s=>({...s,playerActorId:oid}))},
  {...content,playerActorFrames:content.playerActorFrames.map(f=>({...f,title:'거친\n제목'}))},
 ]) assert(!validSceneAssemblyGraph(bad));
 const {title,references,actorBindings,playerActorFrames,defaultPlayerActorFrameId,storyId,dialogueBindings,mapBindings,...stateFile}=content;
 const oldMeta=files.get(root+'/metadata.json'),oldState=files.get(ver+'scene-states.json'),meta=JSON.parse(oldMeta);
 for(const [k,v] of Object.entries({'actor-bindings.json':{actorBindings,playerActorFrames,defaultPlayerActorFrameId},
   'scene-states.json':stateFile,'dialogue-bindings.json':{storyId,dialogueBindings},'map-bindings.json':{mapBindings}})){
  const bytes=json(v);files.set(ver+k,bytes);meta.files[k]=createHash('sha256').update(bytes).digest('hex');
 }
 files.set(root+'/metadata.json',json(meta));
 try{
  assert.deepEqual((await read({item:id})).json.assembly.content,content);
 }finally{
  files.set(root+'/metadata.json',oldMeta);files.set(ver+'scene-states.json',oldState);
  for(const k of ['actor-bindings.json','dialogue-bindings.json','map-bindings.json'])files.delete(ver+k);
 }
});

test('frame-mode save removes only obsolete copies of the memory Actor ID',()=>{
 const playback={schemaVersion:'ngs.scene-playback.v1',actions:[{type:'memory',params:{actorId:oid,id:'market'}},
  {type:'other',params:{actorId:oid}}],propRecipes:[],audioCues:[]};
 const base={...states,...refs,title:'조립',playback};
 assert.equal(nestSceneAssemblyGraph(base).playback.actions[0].params.actorId,oid);
 const frames=nestSceneAssemblyGraph({...base,playerActorFrames:[],defaultPlayerActorFrameId:null});
 assert.deepEqual(frames.playback.actions[0].params,{id:'market'});
 assert.equal(frames.playback.actions[1].params.actorId,oid);
 assert.equal(playback.actions[0].params.actorId,oid,'save serialization must not mutate the editor draft');
});

test('independent puzzle scene files round-trip without host topology, cue or attachment duplication',async()=>{
 const key=i=>'state-'+('00000000-0000-4000-8000-'+String(i).padStart(12,'0'));
 const [host,origin,ret,continuation,entry,end]=[1,2,3,4,5,6].map(key);
 const state=(id,title)=>({id,title,x:0,y:0});
 const cue={id:'dialogue-'+entry,stateId:entry,trigger:'onEnter',presentation:'portrait',lines:[{dialogueId:oid,officialRequestId:oid,revision:1,lineId:'line-1'}]};
 const v={title:'독립 씬',storyId:oid,initialMainStateId:host,
  mainStates:[{...state(host,'호스트'),entryStateId:origin,exitStateId:continuation,
   subStates:[state(origin,'입구'),state(ret,'복귀'),state(continuation,'다음')],
   subTransitions:[{from:ret,to:continuation}]}],mainTransitions:[],references:[],dialogueBindings:[],actorBindings:[],mapBindings:[],
  playback:{schemaVersion:'ngs.scene-playback.v1',actions:[{type:'memory',stateId:origin,params:{id:'market',puzzleSceneId:'market-scene',
   triggerProp:'origin-prop',returnStateId:ret,continuationStateId:continuation}}],propRecipes:[],audioCues:[]},
  puzzleScenes:[{id:'market-scene',title:'장터 퍼즐 씬',entryStateId:entry,completionStateId:end,
   states:[state(entry,'대사'),state(end,'정리')],transitions:[{from:entry,to:end,trigger:{type:'dialogue-complete'}}],dialogueBindings:[cue],
   puzzle:{type:'market',params:{graphControl:true,coins:6,props:[],stateBridge:{},noticeStates:[]}}}]};
 assert(validSceneAssemblyGraph(v));
 const projection=projectIndependentPuzzleScenes(v);
 assert.deepEqual(separateIndependentPuzzleScenes(projection.content,projection.scopes),v);
 const flat=flattenSceneAssemblyGraph(v);assert.equal(flat.states.length,6);assert.equal(flat.transitions.length,4);
 for(const mutate of [
  x=>x.mainStates[0].subStates.push(state(entry,'중복')),
  x=>x.mainStates[0].subTransitions.push({from:origin,to:entry}),
  x=>x.dialogueBindings.push(cue),
  x=>x.puzzleScenes[0].transitions.push({from:entry,to:ret}),
  x=>{x.playback.actions[0].params.puzzleSceneId='missing';},
  x=>{x.playback.actions[0].params.scenes=[];}
 ]){const clone=structuredClone(v);mutate(clone);assert.equal(validSceneAssemblyGraph(clone),false);}
 const {title,storyId,references,dialogueBindings,actorBindings,mapBindings,playback,puzzleScenes,...layout}=v;
 const dataset={'scene-states.json':layout,'references.json':{references},'dialogue-bindings.json':{storyId,dialogueBindings},
  'actor-bindings.json':{actorBindings},'map-bindings.json':{mapBindings},'playback.json':playback,'puzzle-scenes.json':{puzzleScenes}};
 const replica=new Map(),hashes={};
 for(const [name,row] of Object.entries(dataset)){const bytes=json(row);replica.set(ver+name,bytes);hashes[name]=createHash('sha256').update(bytes).digest('hex');}
 replica.set(root+'/metadata.json',json({id,projectId:'binari',schemaVersion:'ngs.scene-assembly',title,revision:1,officialRequestId:oid,updatedAt:1,files:hashes}));
 const query=new URLSearchParams({projectId:'binari',view:'scene-graph',item:id});
 const request=()=>dispatchWorkspaceRead({pathname:'/api/assembly-workspace',query,openProject:async()=>({readBytes:async k=>replica.get(k)??null}),authorize:()=>{}});
 assert.deepEqual((await request()).json.assembly.content,v);
 replica.delete(ver+'puzzle-scenes.json');
 await assert.rejects(request(),{status:503});
});
