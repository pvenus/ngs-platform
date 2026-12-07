import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyChromeFixture} from './chrome-ready-fixture.mjs';
import {recommendationValues,normalizeRecommendationBatch,matchesRecommendation,recommendationTagGroups} from '../build/design-recommendation-ui.mjs';

const fields=[{key:'role',label:'역할',type:'text',required:true,recommendable:false,value:'영혼 수호자'},
 {key:'name',label:'이름',type:'text',required:true,recommendable:true,maxLength:20}];
const display={title:'한지 도령',summary:'옷깃을 겹칩니다.',tags:['저채도','겹옷깃'],filters:{strategy:'stable',context:['달빛']}};
const fixture={batchId:'b1',formVersion:'v1',preserved:['역할'],recommendedTags:['비단','저채도'],candidates:[{id:'a',display,values:{name:'도령'}}]};

test('candidate display data never becomes submitted values, locked fields use local definitions',()=>{
 const [row]=normalizeRecommendationBatch(fixture,'v1',fields,1).candidates;
 assert.deepEqual(row.request,{name:'도령',role:'영혼 수호자'});
 assert.equal(row.display,display);
 assert.throws(()=>recommendationValues(fields,{name:'나무',role:'다른 역할'}),/NOT_EDITABLE/);
 assert.throws(()=>normalizeRecommendationBatch(fixture,'v2',fields,1),/RESPONSE_INVALID/);
 assert.throws(()=>normalizeRecommendationBatch(fixture,'v1',fields,1,'request.v1'),/RESPONSE_INVALID/);
 assert.throws(()=>normalizeRecommendationBatch({...fixture,candidates:[...fixture.candidates,...fixture.candidates]},'v1',fields,2),/RESPONSE_INVALID/);
});

test('filter combines different dimensions, accepts any selected strategy within strategy',()=>{
 assert.equal(matchesRecommendation(display,new Set(['tag:저채도','filter:strategy:stable','filter:strategy:explore','filter:context:달빛'])),true);
 assert.equal(matchesRecommendation(display,new Set(['tag:저채도','tag:비단'])),true);
 assert.equal(matchesRecommendation(display,new Set(['tag:무광','tag:비단'])),false);
 assert.equal(matchesRecommendation(display,new Set(['tag:저채도','tag:비단','filter:context:낮'])),false);
 assert.equal(matchesRecommendation(display,new Set()),true);
 assert.equal(matchesRecommendation(display,new Set(['filter:strategy:explore'])),false);
});

test('tag groups keep independent rank and cap each row, not other tags',()=>{
 const rows=[{display:{tags:['먹색','린넨','빛','긴옷','무광','숨김']}},{display:{tags:['린넨','은색','층']}}];
 assert.deepEqual(recommendationTagGroups(rows,['무광','없는 태그','먹색','무광']),{
  recommended:['무광','먹색'],other:['린넨','빛','긴옷','은색','층'],
 });
});

const browser=process.env.CHROME_BIN;
test('shared popup submits explicit individual edits or whole batch; filters do not change send-all scope',{skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-recommend-browser-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const module=await readFile(new URL('../build/design-recommendation-ui.mjs',import.meta.url));
 const html=`<!doctype html><meta charset="utf-8"><main><button id="plus">+</button></main><output id="result">pending</output>
 <script type="module">
 import {mountDesignRecommendation} from '/design-recommendation-ui.mjs';
 const fields=${JSON.stringify(fields)}, seed=${JSON.stringify(fixture)}, result=document.querySelector('#result');
 const sleep=()=>new Promise(resolve=>setTimeout(resolve,25));const until=async fn=>{for(let i=0;i<80;i++){if(fn())return;await sleep();}throw Error('timed out');};
 const button=text=>[...document.querySelectorAll('dialog button')].find(node=>node.textContent===text||node.getAttribute('aria-label')===text);
 const fail=message=>{throw Error(message);};
 const check=(value,message)=>{if(!value)fail(message);};
 const calls=[],sent=[],life=new AbortController();let batch=0,refs=0,hold=false,rejectHeld,queued,polls=0;
 const request=async (url,opts)=>{
  if(url.endsWith('/status'))return {connected:true};
  const body=JSON.parse(opts.body);calls.push({url,body});
  if(url.endsWith('/selection'))return {ok:true};
  if(url.endsWith('/recommend-progress')){
   if(++polls===1)return {jobId:'browser-fixture',progress:{phase:'draft',completed:1,total:3}};
   return queued;
  }
  if(hold)return new Promise((_,reject)=>{rejectHeld=reject;});
  const candidates=Array.from({length:body.count},(_,i)=>({...seed.candidates[0],id:'c'+i,display:{...seed.candidates[0].display,
    title:'안 '+i,...(i===0?{summaryKeywords:['직선 옷깃','중년 여성','먹청색']}:{}),tags:i===0?['저채도','단정']:['비단','단정'],filters:{purpose:'수호자의 단정한 실루엣'}},values:{name:'시안 '+i}}));
  const response={...seed,batchId:'b'+(++batch),candidates};
  if(batch===1){queued=response;return {jobId:'browser-fixture',progress:{phase:'plan',completed:0,total:body.count}};}
  return response;
 };
 const plus=document.querySelector('#plus');
 const ui=mountDesignRecommendation(document.querySelector('main'),{before:plus,request,signal:life.signal,adapter:{
  requestType:'npc.workflow',formVersion:'v1',fields,loadReferences:async()=>[{id:'g',label:'결',load:async()=>{refs++;return {name:'결'};}}],
  prepare:(values,{candidateId})=>({...values,slug:candidateId}),
  submit:async (values,meta)=>{sent.push({values,meta});return {status:'registered'};}
 }});
 try{
  await until(()=>!ui.button.disabled);
  check(plus.previousElementSibling===ui.button,'recommend icon placement');
  ui.button.click();
  const dlg=document.querySelector('dialog');check(dlg?.open,'popup not open');
  check(dlg.querySelector('.design-recommendation-reference').hidden,'new mode should hide reference');
  const sourceForm=dlg.querySelector('form'),originalNotes=sourceForm.querySelector('textarea');
  originalNotes.value='원래 요청';
  check(button('추천 홈').hidden&&!sourceForm.hidden,'home screen starts in the wrong state');
  button('추천받기').click();
  check(sourceForm.hidden&&!button('추천 홈').hidden&&button('추천 홈').disabled,'input remained visible during recommendation');
  button('추천받기').click();check(calls.filter(r=>r.url.endsWith('/recommend')).length===1,'hidden form submitted twice');
  await until(()=>dlg.textContent.includes('1/2 태그 조합 설계 중'));
  await until(()=>dlg.textContent.includes('2/2 추천안 만드는 중'));
  await until(()=>!!button('전체 3건 요청'));
  check(sourceForm.hidden&&!button('추천 홈').disabled,'state not switched to results');
  check(refs===0,'new mode loaded reference');check(sent.length===0,'unexpected send');
  check(dlg.querySelectorAll('tbody').length===1,'purpose grouping');
  const ranked=[...dlg.querySelectorAll('[aria-label="추천 태그"] label')].map(node=>node.textContent);
  check(ranked.join(',')==='비단,저채도','recommended tag order');
  check(dlg.querySelector('[aria-label="기타 태그"] label').textContent==='단정','other tags row');
  const all=()=>dlg.querySelector('thead input');
  all().click();check(dlg.querySelectorAll('tbody input:checked').length===3,'header select all');
  dlg.querySelector('tbody input').click();check(all().indeterminate,'partial selection state');
  all().click();all().click();check(dlg.querySelectorAll('tbody input:checked').length===0,'header clear');
  check(dlg.querySelector('tr[data-recommendation-id="c0"] td:nth-child(3) p').textContent==='직선 옷깃 · 중년 여성 · 먹청색','keyword summary order');
  check(dlg.querySelector('tr[data-recommendation-id="c1"] td:nth-child(3) p').textContent==='옷깃을 겹칩니다.','legacy summary fallback');
  const chips=[...dlg.querySelectorAll('tr[data-recommendation-id="c0"] .design-recommendation-hashtag')];
  check(chips.length===2&&chips[0].textContent==='#저채도'&&chips[0].dataset.tagRank==='2'&&
   chips[1].textContent==='#단정'&&!chips[1].dataset.tagRank,'hashtag rank markers mismatch');
  check(!!button('상세보기').querySelector('svg')&&!!button('추가 추천').querySelector('svg'),'row buttons are not icons');
  button('상세보기').click();
  const popup=()=>document.querySelector('dialog[aria-label="개별 요청 검토"]');
  check(popup()?.open&&sent.length===0,'detail not a popup or review silently submitted');
  check(popup().textContent.includes('직선 옷깃 · 중년 여성 · 먹청색'),'detail summary is missing');
  button('검토 닫기').click();check(!popup()&&sent.length===0,'closing review sent a request');
  button('상세보기').click();
  const review=button('정식 요청 보내기').form;review.querySelector('textarea').value='편집 이름';
  button('정식 요청 보내기').click();await until(()=>dlg.textContent.includes('접수 1건'));
  check(sent[0].values.name==='편집 이름'&&sent[0].values.role==='영혼 수호자'&&sent[0].values.slug==='c0','edited/fixed values mismatch');
  check(calls.filter(r=>r.url.endsWith('/selection')).length===1,'chosen candidate not learned');
  button('상세보기').click();check(popup()?.open&&!button('정식 요청 보내기')&&popup().textContent.includes('편집 이름'),'accepted detail is not readonly');button('검토 닫기').click();
  const checkbox=()=>[...dlg.querySelectorAll('[aria-label="추천 태그"] label')].find(node=>node.textContent.includes('저채도')).querySelector('input');checkbox().click();
  check(dlg.querySelectorAll('tr[data-recommendation-id]').length===1,'filter did not constrain display');
  const other=dlg.querySelector('[aria-label="기타 태그"] input');other.click();
  check(dlg.querySelectorAll('tr[data-recommendation-id]').length===3,'recommended and other tags did not form a union without duplicates');
  other.click();
  const silk=[...dlg.querySelectorAll('[aria-label="추천 태그"] label')].find(node=>node.textContent.includes('비단')).querySelector('input');
  silk.click();check(dlg.querySelectorAll('tr[data-recommendation-id]').length===3,'two recommended tags did not form a union');silk.click();
  check(all().disabled,'accepted checklist should be disabled');
  checkbox().click();
  dlg.querySelector('[data-recommendation-id="c1"] input').click();
  button('선택 1건 요청').click();check(sent.length===1,'selected send bypassed confirmation');
  button('선택 요청 확인').click();await until(()=>sent.length===2&&!!button('전체 1건 요청'));
  check(sent[1].meta.candidateId==='c1','unselected candidate submitted');
  checkbox().click();
  button('전체 1건 요청').click();check(sent.length===2,'send all bypassed confirmation');
  button('전체 요청 확인').click();await until(()=>sent.length===3&&!!button('전체 0건 요청'));
  check(sent.length===3&&new Set(sent.map(row=>row.meta.candidateId)).size===3,'filter altered total or repeated accepted row');
  check(calls.filter(r=>r.url.endsWith('/selection')).length===2,'send all mutated learning');
  hold=true;
  const beforeRefine=calls.length;
  originalNotes.value='아직 제출하지 않은 새 요청';
  button('추가 추천').click();
  const findRefine=()=>document.querySelector('dialog[aria-label="이 안에서 추가 추천"]');
  check(findRefine()?.open&&findRefine().textContent.includes('기준 시안: 안 0'),'refinement popup or source label missing');
  check(calls.length===beforeRefine&&!!dlg.querySelector('table'),'opening popup started a request');
  button('취소').click();
  check(!findRefine()&&calls.length===beforeRefine&&!!dlg.querySelector('table'),'cancelling popup changed the list');
  button('추가 추천').click();
  findRefine().querySelector('input[type=number]').value='2';
  findRefine().querySelector('textarea').value='소매만 좁게';
  button('추가 추천받기').click();
  check(!findRefine()&&originalNotes.value==='아직 제출하지 않은 새 요청','refinement changed the initial form');
  check(!dlg.querySelector('table')&&!dlg.querySelector('[aria-label="추천 태그"]'),'old table remained before the response');
  check(dlg.textContent.includes('태그 조합을 설계하고 추천안을 만드는 중'),'loading status missing');
  await until(()=>!!rejectHeld);
  check(calls.at(-1).body.count===2&&calls.at(-1).body.parent.candidateId==='c0','refinement count or parent missing');
  check(calls.at(-1).body.instructions.includes('원래 요청')&&calls.at(-1).body.instructions.includes('소매만 좁게')&&
   !calls.at(-1).body.instructions.includes('아직 제출하지 않은 새 요청'),'refinement mixed in unsent initial form');
  const priorSelection=calls.filter(r=>r.url.endsWith('/selection')).at(-1).body;
  check(priorSelection.seenCandidateIds.join(',')==='c0','refinement did not use previous filters');
  rejectHeld(Error('추천 실패 테스트'));
  await until(()=>dlg.textContent.includes('추천 실패 테스트'));
  check(!dlg.querySelector('table'),'old results returned on failure');
  hold=false;
  check(sourceForm.hidden&&!button('추천 홈').disabled,'failed request did not stay on status page');
  button('추천 홈').click();
  check(!sourceForm.hidden&&button('추천 홈').hidden&&originalNotes.value==='아직 제출하지 않은 새 요청','home did not restore initial form');
  button('추천받기').click();await until(()=>!!button('전체 3건 요청'));
  all().click();check(dlg.querySelectorAll('tbody input:checked').length===3,'new batch checkbox setup');
  button('추천 홈').click();
  const storedTable=dlg.querySelector('table');
  check(storedTable.closest('section').hidden&&!button('결과보기').hidden,'home did not hide previous results or offer return');
  button('결과보기').click();
  check(dlg.querySelector('table')===storedTable&&!storedTable.closest('section').hidden&&
   dlg.querySelectorAll('tbody input:checked').length===3,'return did not restore previous result or selection');
  button('추천 홈').click();
  hold=true;rejectHeld=undefined;
  button('추천받기').click();
  check(!dlg.querySelector('table')&&!button('선택 3건 요청')&&button('결과보기').hidden,'new request retained old table or selection');
  await until(()=>!!rejectHeld);rejectHeld(Error('새 추천 실패'));
  await until(()=>dlg.textContent.includes('새 추천 실패'));
  hold=false;button('추천 홈').click();
  const [mode,ref]=dlg.querySelectorAll('select');mode.value='reference';mode.dispatchEvent(new Event('change'));
  await until(()=>ref.options.length===2);
  const refGroup=dlg.querySelector('.design-recommendation-reference');
  check(!refGroup.hidden&&refGroup.previousElementSibling?.contains(mode)&&refGroup.contains(ref),
   'reference selector should sit immediately beneath design mode');
  mode.value='new';mode.dispatchEvent(new Event('change'));check(refGroup.hidden&&!ref.required,'new mode retained the reference row');
  mode.value='reference';mode.dispatchEvent(new Event('change'));
  check(refs===0,'selected reference sent before confirmation');
  ref.value='g';button('추천받기').click();await until(()=>calls.filter(r=>r.url.endsWith('/recommend')).length===5);
  check(refs===1&&calls.at(-1).body.reference.name==='결','reference missing');
  result.textContent='PASS';
 }catch(error){result.textContent=error.message;}finally{life.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(req.url==='/design-recommendation-ui.mjs'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(module);return;}
  res.writeHead(404).end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 await verifyChromeFixture(t,{browser,profile,url:'http://127.0.0.1:'+server.address().port+'/',selector:'#result'});
});

test('real NPC adapter uses plus neighbor and request JSON with the same submit callback',{skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-recommend-adapter-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const received=[];
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <main><h3>NPC 목록</h3></main><output id="result">pending</output>
 <script type="module">
 import {mountDesignRecommendation} from '/design-recommendation-ui.mjs';
 import {mountNpcOneStop} from '/local-npc-one-stop-ui.mjs';
 import {npcRecommendationAdapter} from '/local-npc-workspace-ui.mjs';
 const output=document.querySelector('#result'),owner=document.querySelector('main'),life=new AbortController();
 const until=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,25));}throw Error('timed out');};
 const assert=(condition,message)=>{if(!condition)throw Error(message);};
 const request=async(path,options)=>{const response=await fetch(path,options);if(!response.ok)throw Error('fixture request failed');return response.json();};
 const sent=[];
 const submit=async body=>{sent.push(body);return Response.json({status:'registered',officialRequestId:'request.official.fixture'},{status:201});};
 const plus=mountNpcOneStop(owner,{submit,request,signal:life.signal,basic:true});
 const adapter=npcRecommendationAdapter({submit,loadRoster:async()=>({npcs:[]})});
 const ui=mountDesignRecommendation(owner,{before:plus,adapter,request,signal:life.signal});
 const button=text=>[...document.querySelectorAll('dialog button')].find(node=>node.textContent===text||node.getAttribute('aria-label')===text);
 try{
  await until(()=>!ui.button.disabled);
  assert(plus.previousElementSibling===ui.button,'recommend icon not immediately left of actual plus');
  ui.button.click();button('추천받기').click();await until(()=>!!button('전체 3건 요청'));
  assert(sent.length===0,'candidate generation should not submit');
  button('상세보기').click();
  const appearance=[...document.querySelectorAll('dialog form label')].find(node=>node.textContent.startsWith('외형')).querySelector('textarea');
  appearance.value='소매를 더 짧게';
  button('정식 요청 보내기').click();await until(()=>document.querySelector('dialog').textContent.includes('접수 1건'));
  assert(sent.length===1&&sent[0].requestType==='npc.workflow','official intake mismatch');
  assert(sent[0].payload.schemaVersion==='ngs.npc-one-stop.basic.v2'&&sent[0].payload.intent.includes('소매를 더 짧게'),'official draft values mismatch');
  assert(document.querySelector('dialog').textContent.includes('원래 안의 취향으로 기록하지 않았어요'),'edited choice should not learn original tags');
  output.textContent='PASS';
 }catch(error){output.textContent=error.message;}finally{life.abort();}
 </script>`;
 const server=createServer(async(req,res)=>{
  const url=req.url;
  if(url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(url==='/api/design-recommendation/status'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({connected:true}));return;}
  if(url==='/api/design-recommendation/recommend'){
   const parts=[];for await(const chunk of req)parts.push(chunk);
   const body=JSON.parse(Buffer.concat(parts));received.push(body);
   const fields=Object.fromEntries(body.fields.map(field=>[field.key,field]));
   if(!fields.appearance?.recommendable||body.requestType!=='npc.workflow'){res.writeHead(400).end();return;}
   const candidates=Array.from({length:body.count},(_,i)=>({id:'c'+i,display:{...display,title:'추천 '+i},
    values:{name:'시안 '+i,slug:'draft-'+i,role:'수호령',goal:'보호',behavior:'신중',palette:'먹색',appearance:'단정한 옷',notes:'눈매 유지'}}));
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify({...fixture,formVersion:body.formVersion,
    ...(body.submissionSchema?{submissionSchema:body.submissionSchema}:{}),candidates}));return;
  }
  if(/^\/[a-z0-9-]+\.(?:mjs|css)$/u.test(url)){
   try{
    const content=await readFile(new URL('../build'+url,import.meta.url));
    res.setHeader('Content-Type',url.endsWith('.css')?'text/css':'text/javascript');res.end(content);return;
   }catch{}
  }
  res.writeHead(404).end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 await verifyChromeFixture(t,{browser,profile,url:'http://127.0.0.1:'+server.address().port+'/',selector:'#result'});
 assert.equal(received.length,1);
});
