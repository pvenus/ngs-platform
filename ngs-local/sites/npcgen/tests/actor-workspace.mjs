import test from 'node:test';
import assert from 'node:assert/strict';
import {actorAnimationChoices,actorAssemblyRecord,actorFrameTicks,actorDirections,actorFrameFolderInfo,publishedActorMotionChoices,publishedActorVoice} from '../build/actor-workspace-ui.mjs';
const npcId='npc.seojin';
const named='npcs/'+npcId+'/animation-items/animation.'+'a'.repeat(64)+'/assets/raw/se';
const walk='npcs/'+npcId+'/assets/animation-processed-directions/idle/walk/nw';
const legacy='npcs/'+npcId+'/assets/animation-frames/representative/walk/e';
test('Actor motion has eight independent slots, persists folder paths only and refuses a non-frame path',()=>{
 const record=actorAssemblyRecord({id:'actor.first',name:'서진',npcId,tts:{id:'voice.a',sha256:'a'.repeat(64)},
  motions:[{key:'walk_fast',slots:{e:{folderPath:named},w:{folderPath:walk}}},{key:'run',slots:{}}]});
 assert.deepEqual(Object.keys(record.motions[0].slots),actorDirections.map(([id])=>id));
 assert.equal(Object.keys(record.motions[0].slots).length,8);
 assert.deepEqual(record.motions[0].slots.e,{folderPath:named});
 assert.deepEqual(record.motions[0].slots.w,{folderPath:walk});
 assert.equal(record.motions[0].slots.ne,null);
 assert.equal(record.schemaVersion,'ngs.actor-assembly.v2');
 assert.deepEqual(record.tts,{id:'voice.a',sha256:'a'.repeat(64)});
 assert.throws(()=>actorAssemblyRecord({...record,motions:[{key:'걷기',slots:{}}]}),/ACTOR_MOTION_KEY_INVALID/);
 assert.throws(()=>actorAssemblyRecord({...record,motions:[{key:'walk',slots:{}},{key:'Walk',slots:{}}]}),/ACTOR_MOTION_KEY_INVALID/);
 for(const path of [named+'/raw-0.png',named.replace(npcId,'npc.other'),named.replace('/raw/','/../'),'/tmp/frames','npcs/'+npcId+'/i2v-animations/id/video.mp4'])
  assert.throws(()=>actorAssemblyRecord({...record,motions:[{key:'walk',slots:{n:{folderPath:path}}}]}),/ACTOR_ANIMATION_INVALID/);
 assert.deepEqual(actorFrameFolderInfo(legacy,npcId),{direction:'e',layer:'pixel'});
});
test('Actor uses actual catalog folder paths, rejects wrong layer and ignores all MP4 results',()=>{
 const t=(direction,layer,folderPath)=>({direction,frameFolders:[{layer,folderPath}]});
 const rows=actorAnimationChoices({npc:{id:npcId},
  animationCatalog:[{id:'walk',name:'걷기',frameSets:[{directions:[t('se','raw',named),t('e','raw',named)]}]}],
  frameSets:[{posePreset:'idle',presetId:'walk',directions:[t('nw','pixel',walk),t('e','alpha',legacy)]}],
  animations:[{url:'/legacy.mp4'}],i2vAnimations:[{url:'/i2v.mp4'}],
 });
 assert.deepEqual(rows.map(x=>[x.direction,x.pin.folderPath]),[['se',named],['nw',walk]]);
});

test('preview sources preserve the folder layer and never make I2V MP4 bindable',()=>{
 const [frames,video]=actorAnimationChoices({npc:{id:npcId},
  frameSets:[{posePreset:'idle',presetId:'walk',directions:[
   {direction:'nw',fps:12,frameFolders:[{layer:'pixel',folderPath:walk}],frames:[{rawUrl:'/raw.png',pixelUrl:'/a.png'},{pixelUrl:'/b.png'}]},
  ]}],
  i2vAnimations:[{id:'request.old',name:'I2V 시안',url:'/i2v.mp4',portrait:{direction:'se'}}],
 });
 assert.deepEqual(frames.preview,{kind:'frames',urls:['/a.png','/b.png'],fps:12});
 assert.equal(frames.source,'v2v');
 assert.equal(video.source,'i2v');
 assert.equal(video.pin,null);
 assert.deepEqual(video.preview,{kind:'video',url:'/i2v.mp4'});
});

test('Actor request contracts and read adapter reject unstable references and revision conflicts',async()=>{
 const {actorPath,actorRoot,validActorRequest}=await import('../build/actor-contract.mjs');
 const {dispatchWorkspaceRead}=await import('../build/workspace-read-registry.mjs');
 const {admitWorkspaceMapAssembly}=await import('../build/workspace-map-assembly-admission.mjs');
 const id='request.official.'+'d'.repeat(64),oid='request.official.'+'e'.repeat(64);
 const record=actorAssemblyRecord({id:'actor.test',name:'서진',npcId,tts:null,motions:[{key:'walk',slots:{n:{folderPath:walk}}}]});
 const settings={name:record.name,npcId,tts:record.tts,motions:record.motions};
 const gen={schemaVersion:'ngs.actor-generate.v1',projectId:'binari',settings,intent:'메타를 작성'};
 const update={schemaVersion:'ngs.actor-update.v1',projectId:'binari',actorId:id,expectedRevision:2,expectedOfficialRequestId:oid,settings,characterNotes:'메타 수정'};
 assert.equal(validActorRequest(gen,'actor.generate'),true);
 assert.equal(validActorRequest({...gen,actorId:id},'actor.generate'),false);
 assert.equal(validActorRequest({...update,intent:'replacement'},'actor.update'),false);
 const published={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId:id,officialRequestId:oid,revision:2,settings,intent:gen.intent,characterNotes:'원래 내용'};
 const file=actorRoot+'/'+id+'/metadata.json';
 const read=async(pathname,query)=>(await dispatchWorkspaceRead({pathname,query,authorize:(projectId,resource)=>{
  assert.equal(projectId,'binari');assert.equal(resource,'cinematics');
 },openProject:async()=>({
  listChildren:async root=>{assert.equal(root,actorRoot);return [{name:'..',kind:'directory'},{name:id,kind:'directory'}];},
  readBytes:async path=>path===file?new TextEncoder().encode(JSON.stringify(published)):null
 })})).json;
 assert.deepEqual((await read(actorPath,new URLSearchParams({projectId:'binari'}))).actors,[published]);
 await assert.rejects(read(actorPath,new URLSearchParams({projectId:'binari',item:'..'})),{status:400});
 await admitWorkspaceMapAssembly({command:{requestType:'actor.generate',payload:gen},read:()=>assert.fail('generate must not use replica for final authority')});
 await admitWorkspaceMapAssembly({command:{requestType:'actor.update',payload:update},read});
 await assert.rejects(admitWorkspaceMapAssembly({command:{requestType:'actor.update',payload:{...update,expectedRevision:1}},read}),{status:409});
});

test('Actor metadata is synced as a scoped cinematics folder even before the first map exists',async()=>{
 const {nestedCatalogScope,catalogSyncScopes}=await import('../build/folder-mcp-client.mjs');
 const folder='actors/request.official.'+'d'.repeat(64);
 assert.equal(nestedCatalogScope(folder),true);
 assert.deepEqual(catalogSyncScopes(['actors',folder],[],{catalogScopes:3}),['actors',folder]);
});

test('published Actor only previews exact bound frame folders and exact linked voice',()=>{
 const npcId='npc.actor',p='npcs/'+npcId+'/assets/animation-processed-directions/idle/walk/nw',q='npcs/'+npcId+'/assets/animation-sequences/idle/walk/se';
 const settings={name:'Actor',npcId,tts:{id:'voice1',sha256:'b'.repeat(64)},motions:[{key:'walk',variants:{pixel:{nw:{folderPath:p}},quarter:{se:{folderPath:q}}}}]};
 const frames={direction:'nw',fps:24,frameFolders:[{layer:'pixel',folderPath:p}],frames:[{pixelUrl:'/pixel'}]};
 const workspace={npc:{id:npcId},frameSets:[{presetId:'walk',posePreset:'idle',directions:[frames]}],
  i2vAnimations:[{id:'preview.1',name:'영상',url:'/video.mp4'}]};
 const [{key,lanes}]=publishedActorMotionChoices(settings,workspace);
 assert.equal(key,'walk');assert.deepEqual(lanes.map(l=>l.variant),['pixel','quarter']);
 assert.deepEqual(lanes[0].directions.find(d=>d.direction==='nw').clip.preview,{kind:'frames',urls:['/pixel'],fps:24});
 assert.deepEqual(lanes[1].directions.find(d=>d.direction==='se'),{direction:'se',label:'남동',assigned:true,clip:null});
 assert.deepEqual(publishedActorMotionChoices(settings,{...workspace,npc:{id:'npc.other'}}),[]);
 const voice={...settings.tts,npcId,ttsKind:'voice',url:'/exact'};
 assert.equal(publishedActorVoice(settings,[{...voice,sha256:'a'.repeat(64)},
  {...voice,ttsKind:'dialogue'},{...voice,ttsKind:'dialogue-direct'},voice]),voice);
 const shared={...voice,npcId:'npc.original-design'};
 assert.equal(publishedActorVoice(settings,[shared]),shared);
 assert.equal(publishedActorVoice(settings,[{...voice,url:'/wrong',id:'other'}]),null);
});

test('Actor per-motion frame percentage validates and preserves unedited legacy values',()=>{
 const base={id:'actor.frame',name:'서진',npcId,tts:null};
 const set=pace=>actorAssemblyRecord({...base,motions:[{key:'run',framePercent:pace,variants:{pixel:{},quarter:{}}}]});
 assert.equal(set(30).motions[0].framePercent,30);
 for(const value of [-1,1.5,101,'30',null])assert.throws(()=>set(value),/ACTOR_FRAME_PERCENT_INVALID/);
 assert.ok(!Object.hasOwn(set(undefined).motions[0],'framePercent'));
 assert.deepEqual(actorFrameTicks(25,0),[0]);
 assert.deepEqual(actorFrameTicks(3,100),[0,1,2]);
 const chosen=actorFrameTicks(25,30);
 assert.equal(chosen.length,25);assert.equal(new Set(chosen).size,8);
 assert.equal(chosen[0],0);assert.equal(chosen.at(-1),24);
 assert.deepEqual([...new Set(actorFrameTicks(25,1))],[0,24]);
});

test('optional Actor movement preserves legacy records and rejects malformed speeds',async()=>{
 const {validActorSettings,actorDefaultMovement}=await import('../build/actor-contract.mjs');
 const base={name:'서진',npcId,tts:null,motions:[]};
 assert.equal(validActorSettings(base),true);
 assert.equal(validActorSettings({...base,movement:actorDefaultMovement}),true);
 for(const movement of [null,{},[],{walkSpeed:'100',runSpeed:200},{walkSpeed:0,runSpeed:200},
  {walkSpeed:100,runSpeed:2001},{walkSpeed:99.5,runSpeed:200},{walkSpeed:100,runSpeed:90},{walkSpeed:100,runSpeed:200,extra:1}]){
  assert.equal(validActorSettings({...base,movement}),false);
 }
});
