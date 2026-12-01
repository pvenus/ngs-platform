import test from 'node:test';
import assert from 'node:assert/strict';
import {actorAnimationChoices,actorAssemblyRecord,actorDirections,actorFrameFolderInfo} from '../build/actor-workspace-ui.mjs';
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
