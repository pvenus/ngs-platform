import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyChromeFixture} from './chrome-ready-fixture.mjs';
import {recommendationValues,normalizeRecommendationBatch,matchesRecommendation} from '../build/design-recommendation-ui.mjs';

const fields=[{key:'role',label:'역할',type:'text',required:true,recommendable:false,value:'영혼 수호자'},
 {key:'name',label:'이름',type:'text',required:true,recommendable:true,maxLength:20}];
const display={title:'한지 도령',summary:'옷깃을 겹칩니다.',tags:['저채도','겹옷깃'],filters:{strategy:'stable',context:['달빛']}};
const fixture={batchId:'b1',formVersion:'v1',preserved:['역할'],candidates:[{id:'a',display,values:{name:'도령'}}]};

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
 assert.equal(matchesRecommendation(display,new Set(['tag:저채도','tag:비단'])),false);
 assert.equal(matchesRecommendation(display,new Set(['filter:strategy:explore'])),false);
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
 const button=text=>[...document.querySelectorAll('dialog button')].find(node=>node.textContent===text);
 const fail=message=>{throw Error(message);};
 const check=(value,message)=>{if(!value)fail(message);};
 const calls=[],sent=[],life=new AbortController();let batch=0,refs=0;
 const request=async (url,opts)=>{
  if(url.endsWith('/status'))return {connected:true};
  const body=JSON.parse(opts.body);calls.push({url,body});
  if(url.endsWith('/selection'))return {ok:true};
  const candidates=Array.from({length:body.count},(_,i)=>({...seed.candidates[0],id:'c'+i,display:{...seed.candidates[0].display,
    title:'안 '+i,tags:i===0?['저채도']:['비단']},values:{name:'시안 '+i}}));
  return {...seed,batchId:'b'+(++batch),candidates};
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
  check(dlg.querySelector('form div').hidden,'new mode should hide reference');
  button('추천받기').click();await until(()=>!!button('전체 3건 요청'));
  check(refs===0,'new mode loaded reference');check(sent.length===0,'unexpected send');
  dlg.querySelector('article button').click();check(sent.length===0,'review silently submitted');
  const review=button('정식 요청 보내기').form;review.querySelector('textarea').value='편집 이름';
  button('정식 요청 보내기').click();await until(()=>dlg.textContent.includes('접수 1건'));
  check(sent[0].values.name==='편집 이름'&&sent[0].values.role==='영혼 수호자'&&sent[0].values.slug==='c0','edited/fixed values mismatch');
  check(calls.filter(r=>r.url.endsWith('/selection')).length===1,'chosen candidate not learned');
  const checkbox=[...dlg.querySelectorAll('details label')].find(node=>node.textContent.includes('저채도')).querySelector('input');checkbox.click();
  check(dlg.querySelectorAll('article').length===1,'filter did not constrain display');
  button('전체 2건 요청').click();check(sent.length===1,'send all bypassed confirmation');
  button('전체 요청 확인').click();await until(()=>dlg.textContent.includes('접수 2건'));
  check(sent.length===3&&new Set(sent.map(row=>row.meta.candidateId)).size===3,'filter altered total or repeated accepted row');
  check(calls.filter(r=>r.url.endsWith('/selection')).length===1,'send all mutated learning');
  const [mode,ref]=dlg.querySelectorAll('select');mode.value='reference';mode.dispatchEvent(new Event('change'));
  await until(()=>ref.options.length===2);check(refs===0,'selected reference sent before confirmation');
  ref.value='g';button('추천받기').click();await until(()=>calls.filter(r=>r.url.endsWith('/recommend')).length===2);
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
 const button=text=>[...document.querySelectorAll('dialog button')].find(node=>node.textContent===text);
 try{
  await until(()=>!ui.button.disabled);
  assert(plus.previousElementSibling===ui.button,'recommend icon not immediately left of actual plus');
  ui.button.click();button('추천받기').click();await until(()=>!!button('전체 3건 요청'));
  assert(sent.length===0,'candidate generation should not submit');
  button('개별 요청 검토').click();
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
