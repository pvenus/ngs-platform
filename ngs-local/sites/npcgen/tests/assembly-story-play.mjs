import test from 'node:test';
import assert from 'node:assert/strict';
import {storyPlayBeats,storyPortrait} from '../build/assembly-story-play.mjs';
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
