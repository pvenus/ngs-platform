import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sampleSceneCinematic} from '../build/scene-cinematic-preview.mjs';

const group={stateId:'cinematic',fadeInMs:300,fadeOutMs:400,crossfadeMs:200,
 cuts:[{directionId:'a',durationMs:1000,framing:'cover-to-fit',pushPercent:0},
 {directionId:'b',durationMs:1000,framing:'push-in',pushPercent:10}],
 subtitles:[{startMs:200,endMs:800,text:'첫 자막'},{startMs:900,endMs:1000,text:'짧은 자막'}]};

test('samples overlapping cuts, framing, boundary fade and a single completion instant',()=>{
 const beginning=sampleSceneCinematic(group,0);
 assert.equal(beginning.durationMs,2000);
 assert.equal(beginning.opacity,0);
 assert.equal(beginning.cuts[0].coverWeight,1);
 assert.equal(sampleSceneCinematic(group,150).opacity,.5);
 const middle=sampleSceneCinematic(group,900);
 assert.deepEqual(middle.cuts.map(x=>[x.directionId,x.opacity]),[['a',1],['b',.5]]);
 assert.equal(middle.cuts[1].scale,1);
 assert.ok(sampleSceneCinematic(group,1100).cuts[0].scale>1);
 assert.equal(sampleSceneCinematic(group,1800).opacity,.5);
 assert.equal(sampleSceneCinematic(group,1999).finished,false);
 assert.deepEqual(sampleSceneCinematic(group,2000),{durationMs:2000,opacity:0,cuts:[],subtitles:[],finished:true});
});

test('subtitle cue fades cap at half of short cues and never leak past the configured duration',()=>{
 assert.deepEqual(sampleSceneCinematic(group,199).subtitles,[]);
 assert.equal(sampleSceneCinematic(group,200).subtitles[0].opacity,0);
 assert.equal(sampleSceneCinematic(group,310).subtitles[0].opacity,.5);
 assert.equal(sampleSceneCinematic(group,500).subtitles[0].opacity,1);
 assert.equal(sampleSceneCinematic(group,690).subtitles[0].opacity,.5);
 assert.deepEqual(sampleSceneCinematic(group,800).subtitles,[]);
 assert.equal(sampleSceneCinematic(group,925).subtitles[0].opacity,.5);
 assert.equal(sampleSceneCinematic(group,950).subtitles[0].opacity,1);
 assert.deepEqual(sampleSceneCinematic(group,1000).subtitles,[]);
});

test('crossfade clamps so three adjacent clips never become visible at once',()=>{
 const tiny={...group,crossfadeMs:1000,subtitles:[],cuts:Array.from({length:3},(_,index)=>({...group.cuts[0],directionId:String(index),durationMs:100}))};
 assert.equal(sampleSceneCinematic(tiny,0).durationMs,300);
 for(let ms=0;ms<300;ms++)assert.ok(sampleSceneCinematic(tiny,ms).cuts.length<=2);
});
