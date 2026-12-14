import test from 'node:test';
import assert from 'node:assert/strict';
import {npcRecommendationAdapter,spaceRecommendationViewerUrl} from '../build/local-npc-workspace-ui.mjs';
import {npcBasicFieldDefinitions} from '../build/local-npc-one-stop-ui.mjs';
import {npcImageDesignType,validNpcImageDesign} from '../build/npc-image-design-contract.mjs';
import {recommendationRoute,relayDesignRecommendation} from '../build/design-recommendation-relay.mjs';

test('NPC recommendation exports current form fields and preserves reference identity',async()=>{
 const adapter=npcRecommendationAdapter({loadRoster:async()=>({npcs:[{id:'npc.base',name:'결',role:'수호령',actId:'act02',chapters:['chapter05']}]}),get:async()=>({npc:{summary:'정찰꾼'},portraits:[]}),loadPortrait:async()=>undefined});
 const ref=(await adapter.loadReferences())[0];
 assert.deepEqual(await ref.load(),{name:'결',description:'수호령\n정찰꾼'});
 const fields=Object.fromEntries(adapter.fields(ref).map(row=>[row.key,row]));
 assert.deepEqual(Object.keys(fields),npcBasicFieldDefinitions().map(row=>row.key));
 assert.equal(fields.name.value,'결');
 assert.equal(fields.role.recommendable,false);
 assert.equal(fields.actId.value,'act02');
 assert.equal(fields.chapterId.value,'chapter05');
 assert.equal(fields.appearance.required,true);
});
test('One current image-design request per candidate with exact idempotent retry',async()=>{
 const sent=[];
 const adapter=npcRecommendationAdapter({makeId:()=> '01234567-89ab-4def-89ab-cdef01234567',submit:async value=>{
  sent.push(value);
  if(sent.length===1)throw Error('response lost');
  return Response.json({officialRequestId:'request.official.test',status:'registered'},{status:201});
 }});
 const v=adapter.prepare({name:'결',slug:'gyeol',role:'경호',actId:'act01',chapterId:'chapter01',goal:'보호',behavior:'신중',
  appearance:'새 복식',palette:'먹색',notes:'눈매 유지'});
 const selection={batchId:'a',candidateId:'1'};
 await assert.rejects(adapter.submit(v,selection),/response lost/u);
 assert.equal((await adapter.submit(v,selection)).status,'registered');
 assert.deepEqual(sent[0],sent[1]);
 assert.equal(sent[0].requestType,npcImageDesignType);
 assert.equal(sent[0].payload.kind,'original');
 assert.equal(validNpcImageDesign(sent[0].payload),true);
 assert.match(sent[0].payload.intent,/이름: 결/u);
 assert.match(sent[0].payload.intent,/외형·복식의 단서: 새 복식/u);
});
test('Recommendation relay permits only declared local routes and disables on disconnection',async()=>{
 assert.equal(recommendationRoute('/api/design-recommendation/status','GET',''),'status');
 assert.equal(recommendationRoute('/api/design-recommendation/manage','POST',''),null);
 assert.equal(recommendationRoute('/api/design-recommendation/recommend','POST','?url=x'),null);
 assert.deepEqual(await relayDesignRecommendation('status',undefined,async()=>{throw Error('offline');}),{status:200,data:{connected:false}});
 assert.deepEqual(await relayDesignRecommendation('recommend',{count:2},async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:5292/api/recommend');
  assert.equal(options.redirect,'error');
  assert.equal(options.headers.Origin,undefined);
  assert.equal(options.body,'{"count":2}');
  return Response.json({batchId:'one'});
 }),{status:200,data:{batchId:'one'}});
});

test('hosted PRS entry opens only the approved local Viewer and forwards no data',()=>{
 const origin='https://vinus-npcgen.park-venus0518.chatgpt.site';
 assert.equal(spaceRecommendationViewerUrl(origin,'binari',true),'http://127.0.0.1:5281/?projectId=binari&catalogArea=npcs');
 assert.equal(spaceRecommendationViewerUrl(origin,'binari',false),undefined);
 assert.equal(spaceRecommendationViewerUrl(origin,'other',true),undefined);
 assert.equal(spaceRecommendationViewerUrl('http://127.0.0.1:5274','binari',true),undefined);
 assert.equal(spaceRecommendationViewerUrl(origin+'.example','binari',true),undefined);
});
