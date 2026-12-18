import test from 'node:test';
import assert from 'node:assert/strict';
import {attachMechanics,detachMechanics} from '../build/assembly-mechanics-editor.mjs';

const scopes=[{id:'market',puzzle:{type:'market',params:{}}},{id:'kite',states:[{id:'cut'},{id:'paint'},{id:'end'}],
 puzzle:{type:'mechanics',params:{mechanics:[{id:'m',kind:'cut',stateId:'cut',placementId:'paper',settings:{},completedSignal:'done'}]}},
 transitions:[{from:'cut',to:'paint',trigger:{type:'puzzle-signal',puzzleId:'m',signal:'done'}},
              {from:'paint',to:'end',trigger:{type:'dialogue-complete'}}],dialogueBindings:[{stateId:'paint'}]}];
const puzzleMounts=[{id:'mount-m',puzzleSceneId:'kite',stateId:'entry',triggerProp:'trigger',returnStateId:'return',continuationStateId:'after'}];

test('mechanics and explicit mounts separate and roundtrip without touching legacy market',()=>{
 const original={puzzleScenes:scopes,puzzleMounts,playback:{actions:[]}};
 const {legacy,scenes,mounts}=detachMechanics(original);
 assert.deepEqual(legacy.puzzleScenes,[scopes[0]]);
 assert.equal('puzzleMounts' in legacy,false);
 assert.deepEqual(attachMechanics(legacy,scenes,mounts),original);
});

test('mechanics-only load does not send an invalid empty market array to legacy canvas',()=>{
 const original={puzzleScenes:[scopes[1]],puzzleMounts};
 const {legacy,scenes,mounts}=detachMechanics(original);
 assert.equal('puzzleScenes' in legacy,false);
 assert.deepEqual(attachMechanics(legacy,scenes,mounts),original);
});
