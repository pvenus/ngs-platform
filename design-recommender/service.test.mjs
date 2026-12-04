import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createDesignService} from './server.mjs';
import {makeHistory,retention} from './history.mjs';
import {normalizeRequest,normalizeOutput,modelSchema} from './contract.mjs';

const input={requestType:'npc.workflow',formVersion:'f1',fields:[
 {key:'name',label:'이름',type:'text',required:true,recommendable:false,value:'private-person'},
 {key:'appearance',label:'외형',type:'textarea',required:true,recommendable:true,maxLength:100},
],count:2,tags:['경쾌'],instructions:'private notes'};
const propose=(variant='짧은 망토')=>({preserved:['눈매'],candidates:[
 {title:'첫째',summary:'짧은 망토',tags:['어두운 남색'],contextTags:['경쾌'],changeTags:[variant,'공통 색'],strategy:'stable',values:{appearance:variant}},
 {title:'둘째',summary:'긴 망토',tags:[],contextTags:['경쾌'],changeTags:['긴 망토','공통 색'],strategy:'explore',values:{appearance:'긴 망토'}},
]});
async function temp(t){const dir=await mkdtemp(join(tmpdir(),'ngs-pref-test-'));t.after(()=>rm(dir,{force:true,recursive:true}));return dir;}

test('allowlists editable keys and rejects invalid typed, cardinality or duplicate outputs',()=>{
 const r=normalizeRequest(input),valid=normalizeOutput(r,propose());
 assert.deepEqual(valid.candidates[0].values,{appearance:'짧은 망토'});
 assert.equal(valid.candidates[0].display.filters.strategy,'stable');
 const bad=propose();bad.candidates[0].values.name='override';
 assert.throws(()=>normalizeOutput(r,bad),/INVALID_CODEX_RECOMMENDATION/);
 assert.throws(()=>normalizeRequest({...input,count:31}),/INVALID_RECOMMENDATION_REQUEST/);
 assert.throws(()=>normalizeRequest({...input,reference:{imageDataUrl:'http://invalid'}}),/INVALID_REFERENCE_IMAGE/);
});

test('only exposed alternatives affect preferences, continuation rewards only changed traits, history avoids personal input text',async t=>{
 const dir=await temp(t),h=makeHistory(dir),r=normalizeRequest(input),b=normalizeOutput(r,propose());
 await h.save(r,b);
 const log=await readFile(join(dir,'history',b.batchId+'.md'),'utf8');
 assert(!log.includes('private-person')&&!log.includes('private notes'));
 const [first,second]=b.candidates;
 await h.select({batchId:b.batchId,candidateIds:[first.id]});
 assert.deepEqual((await h.profile(r)).matched,[]);
 await h.select({batchId:b.batchId,candidateIds:[first.id],seenCandidateIds:[first.id,second.id]});
 await h.select({batchId:b.batchId,candidateIds:[first.id],seenCandidateIds:[first.id,second.id]});
 assert.deepEqual((await h.profile(r)).matched.map(x=>x.trait),['짧은 망토']);
 assert.deepEqual((await h.profile({...r,tags:['중후']})).matched,[]);
 const follow=normalizeRequest({...input,parent:{batchId:b.batchId,candidateId:first.id}});
 const c=normalizeOutput(follow,propose('비대칭 망토'));
 await h.save(follow,c);
 await h.select({batchId:c.batchId,candidateIds:[c.candidates[0].id],seenCandidateIds:c.candidates.map(x=>x.id)});
 const p=(await h.dashboard()).profile;
 assert.equal(p[0].trait,'비대칭 망토');
 assert.ok(p[0].weight>p[1].weight);
 assert.equal(p[1].shownAlternatives,1);
});

test('retains minimum hot and per scope plus summary rather than throwing away by date',async t=>{
 const dir=await temp(t),day=86_400_000;let now=300*day;
 const h=makeHistory(dir,{clock:()=>now});
 const r=normalizeRequest(input);
 for(let i=0;i<retention.minimumHot+8;i++){
  const b=normalizeOutput(r,propose());
  await h.save(r,b);
  await h.select({batchId:b.batchId,candidateIds:[b.candidates[0].id],seenCandidateIds:b.candidates.map(x=>x.id)});
 }
 const other=normalizeRequest({...input,requestType:'background.create'});
 const b=normalizeOutput(other,propose());
 now-=day;

 await h.save(other,b);
 now+=40*day;
 const d=await h.dashboard();
 assert.equal(d.batches,retention.minimumHot+1);
 assert((await readdir(dir)).includes('profile-summary.md'));
 assert(d.profile.some(e=>e.trait==='짧은 망토'));
});

test('independent HTTP page, CLI connectivity gating, origin controls and operations',async t=>{
 const dir=await temp(t),port=32_000+(process.pid%5000),origin='http://127.0.0.1:'+port;
 let connected=false;
 const s=createDesignService({history:makeHistory(dir),codex:{status:async()=>({connected}),recommend:async()=>propose()},port});
 await new Promise((ok,bad)=>s.once('error',bad).listen(port,'127.0.0.1',ok));t.after(()=>s.close());
 const post=(url,data,headers={})=>fetch(origin+url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
 assert.equal((await post('/api/recommend',input)).status,503);
 connected=true;
 assert.equal((await (await fetch(origin+'/api/status?refresh=1')).json()).connected,true);
 assert.equal((await fetch(origin+'/api/status',{headers:{Origin:'http://evil.invalid'}})).status,403);
 const page=await (await fetch(origin)).text();
 const nonce=/name="design-csrf" content="([0-9a-f]{64})"/.exec(page)?.[1];
 assert(nonce);
 assert.equal((await post('/api/manage/preferences',{value:'test'},{Origin:origin})).status,403);
 assert.equal((await post('/api/manage/preferences',{value:'test'},{Origin:origin,'X-Design-CSRF':nonce})).status,200);
 const recommend=await post('/api/recommend',input);
 assert.equal(recommend.status,200);
 const results=await recommend.json();
 const selection=await post('/api/selection',{batchId:results.batchId,candidateIds:[results.candidates[0].id]});
 assert.equal(selection.status,200);
 assert.equal((await post('/api/selection',{batchId:randomUUID(),candidateIds:[randomUUID()]})).status,400);
});

test('preserved constraints reach official-bound notes and refinement preserves selected mutable text',()=>{
 const submissionSchema='ngs.npc-one-stop.basic.v2';
 const r=normalizeRequest({...input,submissionSchema,fields:[...input.fields,{key:'notes',label:'추가 요청',type:'textarea',required:false,recommendable:true,maxLength:120}],
  parent:{batchId:randomUUID(),candidateId:randomUUID(),values:{appearance:'원래 의상',name:'do not copy',notes:'원래 의견'}}});
 assert.deepEqual(r.parent.values,{appearance:'원래 의상',notes:'원래 의견'});
 const model=propose();for(const c of model.candidates)c.values.notes='';
 const result=normalizeOutput(r,model);
 assert.equal(result.submissionSchema,submissionSchema);
 assert(result.candidates.every(c=>c.values.notes.includes('유지 조건: 눈매')));
});

test('ranked tags follow intent order, separate from compact presentation and detailed history tags',()=>{
 const m=propose();
 m.recommendedTags=['비단','어두운 남색','없는태그','비단'];
 m.candidates[0].purpose='달빛 잠입';
 m.candidates[0].tags=['어두운 남색','비단','직선','매듭','겹옷','숨김'];
 m.candidates[0].title='말없이 새벽길을 지키는 파수꾼이다.';
 m.candidates[0].summaryKeywords=['  직선 옷깃  ','중년 여성','얇은 비단','직선 옷깃'];
 const b=normalizeOutput(normalizeRequest(input),m);
 assert.deepEqual(b.recommendedTags,['비단','어두운 남색']);
 assert.deepEqual(b.candidates[0].display.tags,['어두운 남색','비단','직선','매듭','겹옷']);
 assert.deepEqual(b.candidates[0].display.filters.changes,['짧은 망토','공통 색']);
 assert.equal(b.candidates[0].display.filters.purpose,'달빛 잠입');
 assert.equal(b.candidates[0].display.title,'말없이 새벽길을 지키는 파수꾼이다.');
 assert.deepEqual(b.candidates[0].display.summaryKeywords,['직선 옷깃','중년 여성','얇은 비단']);
 assert.equal(b.candidates[0].display.summary,'직선 옷깃 · 중년 여성 · 얇은 비단');
 assert.equal(b.candidates[1].display.summary,'긴 망토');
 assert(!Object.hasOwn(b.candidates[0].values,'summaryKeywords'));
 for(const badTitle of ['문장이 두 줄이다.\n같은 제목이 아니다.','긴'.repeat(49)]){
  const bad={...m,candidates:[{...m.candidates[0],title:badTitle},m.candidates[1]]};
  assert.throws(()=>normalizeOutput(normalizeRequest(input),bad),/INVALID_CODEX_DISPLAY/);
 }
 m.candidates[0].summaryKeywords=['   '];
 assert.throws(()=>normalizeOutput(normalizeRequest(input),m),/INVALID_CODEX_DISPLAY/);
});

test('new proposals explore across directions before refining, without treating references as new',async()=>{
 const {designDirection}=await import('./codex.mjs');
 const brief=normalizeRequest({...input,count:3});
 assert.match(designDirection(brief),/at least 3 genuinely distinct.*at most 1/);
 assert.match(designDirection({...brief,count:12}),/at least 5 genuinely distinct.*at most 3/);
 assert.match(designDirection({...brief,count:30}),/at least 10 genuinely distinct.*at most 3/);
 assert.match(designDirection({...brief,reference:{name:'고정 인물'}}),/^REFERENCE MODE/);
 assert.match(designDirection({...brief,parent:{candidateId:randomUUID()}}),/^REFINE MODE/);
});

test('model schema requires the exact requested number of candidates',()=>{
 const r=normalizeRequest({...input,count:30});
 const list=modelSchema(r).properties.candidates;
 assert.equal(list.minItems,30);
 assert.equal(list.maxItems,30);
});

test('30 planned tag sets become 30 independent drafts without sending preferences to draft calls',async()=>{
 const {recommendStaged}=await import('./codex.mjs');
 const r=normalizeRequest({...input,count:30});
 const distinct=Array.from({length:30},(_,i)=>['공통 대비','개별 태그 '+(i+1)]);
 const calls=[];let running=0,peak=0;
 const result=await recommendStaged(r,{privateMarker:'isolated-taste-signal'},async ({stage,prompt,schema})=>{
  calls.push(stage);
  const data=JSON.parse(prompt.split('\n').at(-1));
  if(stage==='plan'){
   assert.equal(data.preferences.privateMarker,'isolated-taste-signal');
   assert.equal(schema.properties.slots.minItems,30);
   return {preserved:['눈매'],recommendedTags:['공통 대비',...distinct.slice(0,4).map(x=>x[1])],
    slots:distinct.map((tags,i)=>({purpose:'방향 '+Math.floor(i/3),direction:'설계 '+i,tags,strategy:'explore'}))};
  }
  assert.equal(Object.hasOwn(data,'preferences'),false);
  assert(!prompt.includes('isolated-taste-signal'));
  assert.equal(data.brief.instructions,input.instructions);
  assert.deepEqual(data.assigned.tags,distinct[data.assigned.index-1]);
  assert.equal(data.assigned.direction,'설계 '+(data.assigned.index-1));
  assert.deepEqual(data.preserved,['눈매']);
  assert.equal(data.brief.count,1);
  assert.equal(schema.properties.title.maxLength,48);
  assert.match(prompt,/one short natural Korean sentence.*what the character does and the atmosphere/);
  assert.match(prompt,/strongest visual design decision first/);
  assert.equal(schema.properties.summaryKeywords.maxItems,6);
  assert.match(prompt,/always include one clear gender presentation keyword/);
  running++;peak=Math.max(peak,running);
  await new Promise(r=>setTimeout(r,4-(data.assigned.index%4)));
  running--;
  const name='외형 '+data.assigned.index;
  return {title:name,summaryKeywords:[name,'중성적 인상'],contextTags:['경쾌'],changeTags:[name],values:{appearance:name}};
 });
 const out=normalizeOutput(r,result);
 assert.deepEqual(calls,['plan',...Array(30).fill('draft')]);
 assert.equal(peak,4);
 assert.equal(out.candidates.at(-1).display.title,'외형 30');
 assert.equal(out.candidates.at(-1).display.direction,'설계 29');
 assert.equal(Object.hasOwn(out.candidates.at(-1).values,'direction'),false);
 assert.deepEqual(out.candidates.at(-1).display.tags,distinct.at(-1));
 assert.equal(out.recommendedTags.length,5);
});

test('a duplicate planning combination starts no drafting processes',async()=>{
 const {recommendStaged}=await import('./codex.mjs');
 const r=normalizeRequest(input),slot={purpose:'연출',direction:'겹옷',tags:['저채도','겹옷'],strategy:'stable'};
 const stages=[];
 await assert.rejects(recommendStaged(r,{},async ({stage})=>{
  stages.push(stage);return {slots:[slot,{...slot,direction:'다른 방향',tags:[...slot.tags].reverse()}],preserved:[],recommendedTags:slot.tags};
 }),/INVALID_CODEX_PLAN/);
 assert.deepEqual(stages,['plan']);
});

test('async HTTP job returns both phases and saves only the completed batch',async t=>{
 const dir=await temp(t),port= 37_000+(process.pid%5000),origin='http://127.0.0.1:'+port;
 const history=makeHistory(dir);
 let publishDraft,finish;
 const draft=new Promise(resolve=>{publishDraft=resolve;});
 const done=new Promise(resolve=>{finish=resolve;});
 const s=createDesignService({history,port,codex:{
  status:async()=>({connected:true}),recommend:async(r,p,{onProgress})=>{
   await draft;onProgress({phase:'draft',completed:1,total:r.count});
   await done;return propose();
  },
 }});
 await new Promise((ok,bad)=>s.once('error',bad).listen(port,'127.0.0.1',ok));t.after(()=>s.close());
 const post=(path,body)=>fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const start=await post('/api/recommend',{...input,delivery:'job'});
 assert.equal(start.status,202);
 const {jobId,progress}=await start.json();assert.equal(progress.phase,'plan');
 assert.equal((await post('/api/recommend',{...input,delivery:'job'})).status,409);
 assert.equal((await history.dashboard()).batches,0);
 publishDraft();
 const intermediate=await post('/api/recommend-progress',{jobId});
 assert.equal(intermediate.status,202);
 assert.deepEqual((await intermediate.json()).progress,{phase:'draft',completed:1,total:2});
 finish();
 for(let i=0;i<30;i++){
  const end=await post('/api/recommend-progress',{jobId});
  if(end.status===200){
   assert.equal((await end.json()).candidates.length,2);
   assert.equal((await history.dashboard()).batches,1);
   return;
  }
  assert.equal(end.status,202);
  await new Promise(r=>setTimeout(r,10));
 }
 assert.fail('job did not complete');
});
