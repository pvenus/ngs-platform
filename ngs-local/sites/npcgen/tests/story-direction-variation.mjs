import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {admitCinematicRequest} from '../build/cinematic-workspace.mjs';
import {validCinematicSourceGenerate} from '../build/cinematic-sequence-contract.mjs';
const id=n=>'request.official.'+n.repeat(64),owner=id('a'),original=id('b');
const bytes=Uint8Array.from({length:60},(_,i)=>i), sha256=createHash('sha256').update(bytes).digest('hex');
const title='항아리와 손',pin={storyId:id('c'),revision:2,beatIds:['chapter-source']};
const source={kind:'story-direction',storyOwnerId:owner,officialRequestId:original,sha256};
const payload={schemaVersion:'ngs.cinematic-source-generate.v1',projectId:'binari',title:title+' · 변형',prompt:'항아리만 줄여주세요.',
 references:{backgroundSha256:null,characters:[],story:pin,images:[source]}};
const manifest={schemaVersion:'ngs.cinematic-source-result.v1',projectId:'binari',officialRequestId:original,title,sha256,bytes:bytes.length,
 width:1536,height:768,storyOwnerId:owner,storyDirection:pin};
const folder='stories/'+owner+'/directions/'+original;
test('UI intake reads the selected scoped still, rejects other owners and changed PNG',async()=>{
 const requestType='cinematic.source.generate',calls=[];
 let current=bytes;
 const storage={readBytes:async path=>{
  calls.push(path);if(path===folder+'/metadata.json')return new TextEncoder().encode(JSON.stringify(manifest));
  if(path===folder+'/source.png')return current;return null;
 }};
 const check=p=>admitCinematicRequest({command:{requestType,payload:p},openProject:async()=>storage,authorize:async()=>true});
 assert.equal(validCinematicSourceGenerate(payload),true);
 await check(payload);
 assert.deepEqual(calls,[folder+'/metadata.json',folder+'/source.png']);
 await assert.rejects(check({...payload,references:{...payload.references,images:[{...source,storyOwnerId:id('e')}]}}),/CINEMATIC_DIRECTION_SOURCE_NOT_FOUND/);
 await assert.rejects(check({...payload,references:{...payload.references,story:{...pin,revision:3}}}),/CINEMATIC_DIRECTION_SOURCE_CHANGED/);
 current=Uint8Array.from({length:bytes.length},()=>1);
 await assert.rejects(check(payload),/CINEMATIC_DIRECTION_SOURCE_CHANGED/);
});
