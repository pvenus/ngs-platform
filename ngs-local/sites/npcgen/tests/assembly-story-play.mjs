import test from 'node:test';
import assert from 'node:assert/strict';
import {storyPlayBeats,storyPortrait,assemblyDialogueLayout,isAssemblyPlaybackBeat} from '../build/assembly-story-play.mjs';
const oid=c=>'request.official.'+c.repeat(64),sha='a'.repeat(64);
const npc='npc.guardian';
const actor={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId:oid('a'),officialRequestId:oid('a'),revision:1,
 settings:{name:'결',npcId:npc,tts:null,motions:[]},intent:'요청',characterNotes:'메모'};
const story={schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:oid('b'),officialRequestId:oid('b'),revision:1,title:'굿판',intent:'연출',
 script:{roles:[{id:'gyeol',label:'결',description:'수호령'}],beats:[
  {id:'setup',kind:'direction',roleId:null,text:'',direction:'문을 본다.'},
  {id:'line',kind:'dialogue',roleId:'gyeol',text:'아저씨.',direction:'낮게 말한다.'},
  {id:'shot',kind:'cinematic',roleId:null,text:'',direction:'어둠이 다가온다.'}
 ]},bindings:{actors:[{roleId:'gyeol',actorId:oid('a')}],cinematics:[{beatId:'shot',cinematicId:oid('c')}],tts:[{beatId:'line',voiceId:oid('d'),sha256:sha}]}};
test('story play preserves original beat order and attaches only authoritative bindings',()=>{
 const r=storyPlayBeats(story,[actor]);
 assert.deepEqual(r.map(({id,kind})=>[id,kind]),[['setup','direction'],['line','dialogue'],['shot','cinematic']]);
 assert.equal(r[1].actor,actor);assert.equal(r[1].label,'결');assert.equal(r[1].voice.voiceId,oid('d'));assert.equal(r[2].cinematicId,oid('c'));
 assert.equal(r[0].voice,undefined);assert.equal(storyPlayBeats(story,[])[1].actor,undefined);
 assert.equal(storyPlayBeats({...story,bindings:{...story.bindings,cinematics:[{beatId:'line',cinematicId:oid('d')}]}}).length,0);
});
test('dialogue uses only the published representative portrait of its bound NPC',()=>{
 const url='/api/npc-workspace?projectId=binari&npcId='+npc+'&media=portrait&sha256='+sha;
 const rep={posePreset:'representative',referenceType:'portrait',url};
 assert.equal(storyPortrait({npc:{id:npc},portraits:[{...rep,posePreset:'combat'},rep]},'binari',npc),url);
 for(const bad of [{...rep,referenceType:'pixel'},{...rep,url:url.replace('npc.guardian','npc.other')},{...rep,url:'https://example.com'+url}])
  assert.equal(storyPortrait({npc:{id:npc},portraits:[bad]},'binari',npc),null);
});

test('one published play run orders arrivals and a real puzzle completion without restarting',async()=>{
 const {createAssemblyStoryTriggerRun}=await import('../build/assembly-story-play.mjs');
 const {validStoryFlow}=await import('../build/assembly-contract.mjs');
 const flow={storyId:oid('b'),storyOfficialId:oid('b'),storyRevision:1,triggers:[
  {id:'opening',kind:'region.enter',targetId:'yard',fromBeatId:'setup',toBeatId:'setup'},
  {id:'near-well',kind:'area.enter',targetId:'well',area:{x:15,y:73,radius:8},fromBeatId:'line',toBeatId:'line'},
  {id:'ritual',kind:'puzzle.completed',targetId:'water-bowl',fromBeatId:'shot',toBeatId:'shot'},
 ]};
 assert.equal(validStoryFlow(flow),true);
 let done,played=[];
 const run=createAssemblyStoryTriggerRun(flow,(t,end)=>{played.push(t.id);done=end;});
 const move=(regionId,x=500,y=550)=>run.move({regionId,position:{x,y}});
 move('threshold');assert.deepEqual(played,[]);
 move('yard');assert.deepEqual(played,['opening']);
 move('yard');assert.equal(played.length,1);done();
 move('well',500,550);assert.equal(played.length,1);
 move('well',150,730);assert.deepEqual(played,['opening','near-well']);done();
 move('yard');run.completed('other');assert.equal(played.length,2);
 run.completed('water-bowl');assert.deepEqual(played,['opening','near-well','ritual']);
 done();run.completed('water-bowl');move('yard');assert.equal(played.length,3);
 run.close();assert.equal(validStoryFlow({...flow,triggers:[flow.triggers[0],flow.triggers[0]]}),false);
});

test('gameplay never turns synopsis or missing cinematic direction into narration',()=>{
 assert.deepEqual(storyPlayBeats(story,[actor]).filter(isAssemblyPlaybackBeat).map(x=>x.id),['line','shot']);
 assert.deepEqual(storyPlayBeats({...story,bindings:{...story.bindings,cinematics:[]}},[actor]).filter(isAssemblyPlaybackBeat).map(x=>x.id),['line']);
});

test('unscored cuts retain the base BGM; dedicated music switches only after playback starts',async()=>{
 const {mountAssemblyBgm}=await import('../build/assembly-story-play.mjs');
 const {validAssemblyBgm}=await import('../build/assembly-contract.mjs');
 const pin={id:oid('e'),sha256:sha};
 assert.equal(validAssemblyBgm(pin),true);
 assert.equal(validAssemblyBgm({id:'../../a',sha256:sha}),false);
 const calls=[];
 class Node extends EventTarget{
  setAttribute(k,v){this[k]=v;} removeAttribute(k){delete this[k];}
  append(...children){this.children=children;} remove(){this.removed=true;}
 }
 const scope=new AbortController(),host=new Node();
 host.ownerDocument={createElement:()=>new Node()};
 const makeAudio=()=>Object.assign(new Node(),{
  paused:true,currentTime:12.75,
  play(){this.paused=false;calls.push('play');return Promise.resolve();},
  pause(){this.paused=true;calls.push('pause');},
  load(){calls.push('release');},
 });
 const audio=makeAudio(),special=makeAudio();
 const media=[audio,special];
 const music=mountAssemblyBgm({pin,projectId:'binari',signal:scope.signal,host,createAudio:()=>media.shift()});
 assert.equal(audio.loop,true);
 assert.match(audio.src,/^\/api\/audio-workspace\?projectId=binari&id=request\.official\./);
 assert.deepEqual(calls,['play']);
 assert.equal(await music.ready,true);
 music.setCinematic(true);music.setCinematic(true);assert.equal(audio.paused,false);
 assert.deepEqual(calls,['play']);
 music.setCinematic(true,{id:oid('f'),sha256:'b'.repeat(64)});
 assert.equal(audio.paused,false,'do not pause base until dedicated actually starts');
 await new Promise(setImmediate);
 assert.equal(special.paused,false);assert.equal(audio.paused,true);
 music.setCinematic(false);assert.equal(audio.paused,false);assert.equal(audio.currentTime,12.75);
 host.children[0].dispatchEvent(new Event('click'));
 music.setCinematic(true);music.setCinematic(false);assert.equal(audio.paused,true);
 scope.abort();assert.ok(!audio.src);assert.equal(calls.at(-1),'release');
});

test('the Seojin and Gyeol pairing has distinct staging without changing other stories',()=>{
 const roles=[{id:'seojin',label:'서진'},{id:'gyeol',label:'결'}];
 assert.equal(assemblyDialogueLayout(roles,'seojin'),'seojin');
 assert.equal(assemblyDialogueLayout(roles,'gyeol'),'gyeol');
 assert.equal(assemblyDialogueLayout(roles,'unknown'),'');
 assert.equal(assemblyDialogueLayout(roles.slice(1),'gyeol'),'');
 assert.equal(assemblyDialogueLayout([{id:'seojin',label:'다정'},roles[1]],'seojin'),'');
});

test('an encountered main trigger interrupts a companion aside without dropping the main trigger',async()=>{
 const {createAssemblyStoryTriggerRun}=await import('../build/assembly-story-play.mjs');
 const played=[];
 const run=createAssemblyStoryTriggerRun({triggers:[
  {id:'aside',kind:'region.enter',targetId:'gate'},
  {id:'main',kind:'region.enter',targetId:'yard'}
 ]},(cue,finish)=>{
  played.push(cue.id);
  if(cue.id==='aside')return ()=>{played.push('closed aside');finish();};
 },cue=>cue.id==='aside');
 run.move({regionId:'gate'});
 run.move({regionId:'path'});
 assert.deepEqual(played,['aside']);
 run.move({regionId:'yard'});
 assert.deepEqual(played,['aside','closed aside','main']);
});

test('restoring scene progress replays only an unfinished cinematic and latches completed stages',async()=>{
 const {createAssemblyStoryTriggerRun}=await import('../build/assembly-story-play.mjs');
 const flow={triggers:[{id:'intro',kind:'region.enter',targetId:'gate'},{id:'cut',kind:'puzzle.completed',targetId:'sprinkle'},{id:'leave',kind:'region.enter',targetId:'house'}]};
 const calls=[];let end,saved;
 const run=createAssemblyStoryTriggerRun(flow,(cue,finish)=>{calls.push(cue.id);end=finish;},()=>false,
  {resume:{index:2,activeId:'cut',donePuzzles:['sprinkle']},onProgress:s=>saved=s});
 run.move({regionId:'yard'});assert.deepEqual(calls,['cut']);assert.equal(saved.activeId,'cut');
 end();run.move({regionId:'house'});assert.deepEqual(calls,['cut','leave']);end();assert.equal(saved.activeId,null);
 run.reset();run.move({regionId:'gate'});assert.deepEqual(calls,['cut','leave','intro']);
});

test('assembly fades are off-overlap by default and hold the endpoint frames', async()=>{
 const {defaultAssemblyFade:f,assemblyFadeFrame:at}=await import('../build/assembly-story-play.mjs');
 assert.deepEqual(f,{inMs:350,outMs:350,overlap:false});
 assert.deepEqual(at(175,1000,f),{media:0,darkness:.5,done:false});
 assert.deepEqual(at(350,1000,f),{media:0,darkness:0,done:false});
 assert.deepEqual(at(850,1000,f),{media:500,darkness:0,done:false});
 assert.deepEqual(at(1525,1000,f),{media:1000,darkness:.5,done:false});
 assert.deepEqual(at(1700,1000,f),{media:1000,darkness:1,done:true});
 assert.deepEqual(at(175,1000,{...f,overlap:true}),{media:175,darkness:.5,done:false});
 assert.deepEqual(at(1000,1000,{...f,overlap:true}),{media:1000,darkness:1,done:true});
 assert.deepEqual(at(1000,1000,{inMs:0,outMs:0,overlap:false}),{media:1000,darkness:0,done:true});
});

test('per-beat fades validate strictly without invalidating old published triggers',async()=>{
 const {validStoryFlow}=await import('../build/assembly-contract.mjs');
 const old={storyId:oid('a'),storyOfficialId:oid('a'),storyRevision:1,triggers:[{id:'intro',kind:'region.enter',targetId:'gate',fromBeatId:'shot',toBeatId:'line'}]};
 assert.equal(validStoryFlow(old),true);
 const updated=f=>({...old,triggers:[{...old.triggers[0],cinematicFades:{shot:f}}]});
 assert.equal(validStoryFlow(updated({inMs:350,outMs:350,overlap:false})),true);
 for(const f of [{inMs:-1,outMs:350,overlap:false},{inMs:350,outMs:10001,overlap:false},{inMs:350,outMs:350,overlap:0}])
  assert.equal(validStoryFlow(updated(f)),false);
});

test('passing through required zones during opening dialogue does not strand bowl completion', async()=>{
 const {createAssemblyStoryTriggerRun}=await import('../build/assembly-story-play.mjs');
 const flow={triggers:[{id:'opening',kind:'region.enter',targetId:'gate'},
  {id:'first-yard',kind:'region.enter',targetId:'yard'},{id:'well',kind:'region.enter',targetId:'well'},
  {id:'return',kind:'region.enter',targetId:'yard'},{id:'offered',kind:'puzzle.completed',targetId:'bowl'}]};
 const seen=[];let endIntro;const run=createAssemblyStoryTriggerRun(flow,(cue,done)=>{
  seen.push(cue.id);if(cue.id==='opening')endIntro=done;else done();
 });
 run.move({regionId:'gate'});run.move({regionId:'yard'});run.move({regionId:'well'});run.move({regionId:'path'});
 assert.deepEqual(seen,['opening']);endIntro();
 assert.deepEqual(seen,['opening','first-yard','well']);
 run.move({regionId:'yard'});run.completed('bowl');
 assert.deepEqual(seen,['opening','first-yard','well','return','offered']);
});
