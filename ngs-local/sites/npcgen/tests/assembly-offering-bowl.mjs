import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssemblyOfferingBowl,offeringCueSettled} from '../build/assembly-offering-bowl.mjs';
import {validAssemblyTrailLinks,validAssemblyPuzzle,assemblyPuzzleType} from '../build/assembly-contract.mjs';

test('post-offering bowl is unpickable until completion of its exact cue, then used exactly once',()=>{
 const bowl=createAssemblyOfferingBowl('offer-cut');
 assert.equal(bowl.pickup(),false);assert.equal(bowl.canSprinkle(),false);
 assert.equal(bowl.finishCue('offer-cut',false),false);
 assert.equal(bowl.finishCue('other-cut',true),false);
 assert.equal(bowl.finishCue('offer-cut',true),true);
 assert.equal(bowl.bowlState('altar-filled'),'altar-filled');
 assert.equal(bowl.pickup(),true);assert.equal(bowl.pickup(),false);
 assert.equal(bowl.bowlState('altar-filled'),'carried-filled');
 assert.equal(bowl.canSprinkle(),true);assert.equal(bowl.used(),true);
 assert.equal(bowl.bowlState('altar-filled'),'carried-empty');
 assert.equal(bowl.used(),false);assert.equal(bowl.finishCue('offer-cut',true),false);
 assert.equal(bowl.pickup(),false);
 bowl.reset();assert.equal(bowl.canPickup(),false);
});

test('checkpoint cannot make a bowl available without the original well solution',()=>{
 const bowl=createAssemblyOfferingBowl('offer-cut');
 bowl.restore('held',false);assert.equal(bowl.canSprinkle(),false);
 bowl.restore('garbled',true);assert.equal(bowl.canPickup(),false);
 bowl.restore('held',true);assert.equal(bowl.canSprinkle(),true);
 bowl.restore('spent',true);assert.equal(bowl.canSprinkle(),false);assert.equal(bowl.snapshot(),'spent');
});

const location={regionId:'yard',x:50,y:60},pin={propId:'test-bowl',revision:1,sha256:'a'.repeat(64)};
const point=id=>({id,layout:location,binding:pin});
const puzzle={id:'water',type:assemblyPuzzleType,layout:{altar:location,well:location},
 attachments:{bowl:{x:0,y:0},lid:{x:0,y:0}},bindings:{table:pin,bowl:pin,well:pin,lid:pin},
 sprinkle:{...point('sprinkled'),afterOfferingTriggerId:'offer-cut'},
 trail:{afterTriggerId:'sprinkle-cut',points:[point('trace'),point('trace-final')]}};
const cue=(id,targetId,kind='puzzle.completed')=>({id,targetId,kind});
const offer=cue('offer-cut','water'),sprinkle=cue('sprinkle-cut','sprinkled');
test('metadata limits afterOfferingTriggerId to sprinkle and requires offer then sprinkle in the same flow',()=>{
 assert.equal(validAssemblyPuzzle(puzzle),true);
 assert.equal(validAssemblyPuzzle({...puzzle,trail:{...puzzle.trail,points:[puzzle.sprinkle,point('trace-final')]}}),false);
 assert.equal(validAssemblyTrailLinks([puzzle],{triggers:[offer,sprinkle]}),true);
 assert.equal(validAssemblyTrailLinks([puzzle],{triggers:[sprinkle,offer]}),false);
 assert.equal(validAssemblyTrailLinks([puzzle],{triggers:[offer]}),false);
 assert.equal(validAssemblyTrailLinks([puzzle],{triggers:[cue('offer-cut','another'),sprinkle]}),false);
 assert.equal(validAssemblyTrailLinks([puzzle],{triggers:[cue('offer-cut','water','region.enter'),sprinkle]}),false);
 assert.equal(validAssemblyTrailLinks([puzzle],undefined),false);
 const legacy={...puzzle,sprinkle:point('sprinkled')};
 assert.equal(validAssemblyPuzzle(legacy),true);
 assert.equal(validAssemblyTrailLinks([legacy],{triggers:[sprinkle,offer]}),true);
});

test('requiresSpiritSight is a boolean and only valid on the sprinkle step',()=>{
 const entry={...puzzle.sprinkle,requiresSpiritSight:true};
 assert.equal(validAssemblyPuzzle({...puzzle,sprinkle:entry}),true);
 const generated={...entry,visual:'spirit-trace'};delete generated.binding;
 assert.equal(validAssemblyPuzzle({...puzzle,sprinkle:generated}),true);
 assert.equal(validAssemblyPuzzle({...puzzle,sprinkle:{...generated,requiresSpiritSight:false}}),false);
 assert.equal(validAssemblyPuzzle({...puzzle,sprinkle:{...entry,requiresSpiritSight:'true'}}),false);
 assert.equal(validAssemblyPuzzle({...puzzle,trail:{...puzzle.trail,points:[{...point('trace'),requiresSpiritSight:true},point('trace-final')]}}),false);
});

test('resuming a settled offering recovers an old altar snapshot without resetting held or spent bowls',()=>{
 const flow={triggers:[{id:'intro',kind:'region.enter',targetId:'yard'},offer,sprinkle]};
 const checkpoint={index:2,activeId:null,donePuzzles:['water']};
 assert.equal(offeringCueSettled(flow,checkpoint,offer.id),true);
 assert.equal(offeringCueSettled(flow,{...checkpoint,activeId:offer.id},offer.id),false);
 assert.equal(offeringCueSettled(flow,{...checkpoint,index:1},offer.id),false);
 assert.equal(offeringCueSettled(flow,{...checkpoint,donePuzzles:[]},offer.id),false);
 const recovered=createAssemblyOfferingBowl(offer.id);
 recovered.restore('awaiting-offer',true,true);assert.equal(recovered.pickup(),true);
 const empty=createAssemblyOfferingBowl(offer.id);
 empty.restore(null,false,true);assert.equal(empty.canPickup(),false);
 const spent=createAssemblyOfferingBowl(offer.id);
 spent.restore('spent',true,true);assert.equal(spent.canPickup(),false);
});
