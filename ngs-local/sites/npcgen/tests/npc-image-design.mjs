import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {npcImageDesignSchema,npcImageDesignType,validNpcImageDesign,validNpcDesignRows,composeNpcOriginalIntent} from '../build/npc-image-design-contract.mjs';
import {npcWorkspaceRead} from '../build/npc-workspace.mjs';
import {parseRequestSubmission} from '../build/local-request-submission.mjs';
const id='npc.sample',d0='0'.repeat(64),d1='1'.repeat(64),d2='2'.repeat(64),d3='3'.repeat(64);
const raw={id:'original',name:'원형',sha256:d0},cut={id:'cutout-'+d1,name:'고정',locked:true,sha256:d1,source:{id:'original',sha256:d0}};
const variant={id:'variant-'+d2,name:'변형',sha256:d2,source:{id:cut.id,sha256:cut.sha256}};
const make=(kind,fields={})=>({schemaVersion:npcImageDesignSchema,projectId:'binari',kind,intent:'표정이 차분한 뒷모습',...fields});
test('NPC original accepts only authored intent and derivative stages require an exact supported pin',()=>{
 assert.equal(validNpcImageDesign(make('original')),true);
 for(const fields of [{source:{id:cut.id,sha256:d1}},{npcId:id},{planningMarkdown:'문서'},{intent:'\0'}])
  assert.equal(validNpcImageDesign(make('original',fields)),false);
 for(const kind of ['variant','portrait']){
  const body=make(kind,{npcId:id,source:{id:variant.id,sha256:d2}});
  assert.deepEqual(parseRequestSubmission(Buffer.from(JSON.stringify({requestType:npcImageDesignType,idempotencyKey:'key',payload:body}))).payload,body);
  assert.equal(validNpcImageDesign({...body,source:{id:'original',sha256:d0}}),false);
  assert.equal(validNpcImageDesign({...body,source:{...body.source,url:'/npc.png'}}),false);
 }
});
test('locked cutout first and no lineage crossing or replacing the locked baseline',()=>{
 const manifest={npcId:id,original:raw,variants:[cut,variant]};
 assert.equal(validNpcDesignRows(manifest,id),true);
 assert.equal(validNpcDesignRows(manifest,'npc.other'),false);
 assert.equal(validNpcDesignRows({...manifest,variants:[{...cut,locked:false},variant]},id),false);
 assert.equal(validNpcDesignRows({...manifest,variants:[variant,cut]},id),false);
 assert.equal(validNpcDesignRows({...manifest,variants:[cut,{...variant,locked:true}]},id),false);
 assert.equal(validNpcDesignRows({...manifest,variants:[cut,{...variant,source:{id:cut.id,sha256:d3}}]},id),false);
});
test('migrated design media are internal fields and preserve old NPC roster and portrait identity',async()=>{
 const png=Buffer.from([137,80,78,71,13,10,26,10,123]);
 const hash=createHash('sha256').update(png).digest('hex');
 const npc={id,name:'NPC',portraitSets:{representative:{portraitAssetId:hash+'.png'}}};
 const legacy={representativeRequestId:'workflow.task.'+d0,assetId:hash+'.png',sha256:hash};
 const path='npcs/'+id+'/';
 const files=new Map([
  ['npcs/meta/content.json',Buffer.from(JSON.stringify({characterOrder:[id]}))],
  [path+'metadata.json',Buffer.from(JSON.stringify(npc))],
  [path+'assets/portraits/representative/portrait.png',png],
 ]);
 const project={readBytes:async path=>files.get(path)??null,listFiles:async()=>[]};
 const read=(extra)=>npcWorkspaceRead({openProject:async()=>project,query:new URLSearchParams({projectId:'binari',npcId:id,...extra}),authorize:()=>{}});
 const before=(await read()).json;
 assert.equal(before.design.original.legacy,true);assert.equal(before.design.variants.length,0);
 const actual={npcId:id,original:{...raw,sha256:hash},variants:[{...cut,sha256:hash,source:{id:'original',sha256:hash}}],legacy};
 files.set(path+'design/metadata.json',Buffer.from(JSON.stringify(actual)));
 files.set(path+'design/original/image.png',png);
 files.set(path+'design/variants/'+cut.id+'/image.png',png);
 const after=(await read()).json;
 assert.equal(after.npcs[0].representativePortraitSha256,hash);
 assert.deepEqual(after.portraits,before.portraits);
 assert.equal(after.design.variants[0].locked,true);
 assert.equal(after.design.original.legacy,true);
 assert.deepEqual((await read({media:'design/variant/'+cut.id,sha256:hash})).bytes,png);
 await assert.rejects(read({media:'design/variant/'+cut.id,sha256:d3}),e=>e.status===409);
 files.set(path+'design/metadata.json',Buffer.from(JSON.stringify({...actual,variants:[]})));
 assert.equal((await read()).json.design.unavailable,true);
 assert.deepEqual((await read()).json.portraits,before.portraits);
});

test('archived source is provenance only and all shared read adapters can keep the published child',async()=>{
 const png=Buffer.from([137,80,78,71,13,10,26,10,124]),hash=createHash('sha256').update(png).digest('hex');
 const child={id:'variant-'+d3,name:'후속 변형',sha256:hash,source:{id:variant.id,sha256:variant.sha256}};
 const manifest={npcId:id,original:raw,variants:[cut,child],archivedSources:{[variant.id]:variant.sha256}};
 assert.equal(validNpcDesignRows(manifest,id),true);
 for(const altered of [
  {...manifest,archivedSources:{}},
  {...manifest,archivedSources:{[variant.id]:d0}},
  {...manifest,archivedSources:{[cut.id]:d1}},
  {...manifest,variants:[cut,variant,child]},
  {...manifest,variants:[cut]},
 ])assert.equal(validNpcDesignRows(altered,id),false);
 const path='npcs/'+id+'/';
 const files=new Map([
  ['npcs/meta/content.json',Buffer.from(JSON.stringify({characterOrder:[id]}))],
  [path+'metadata.json',Buffer.from(JSON.stringify({id,name:'NPC'}))],
  [path+'design/metadata.json',Buffer.from(JSON.stringify(manifest))],
  [path+'design/variants/'+child.id+'/image.png',png],
 ]);
 const project={readBytes:async path=>files.get(path)??null,listFiles:async()=>[]};
 const read=(extra)=>npcWorkspaceRead({openProject:async()=>project,query:new URLSearchParams({projectId:'binari',npcId:id,...extra}),authorize:()=>{}});
 const view=(await read()).json.design;
 assert.deepEqual(view.variants.map(row=>row.id),[cut.id,child.id]);
 assert.deepEqual(view.variants[1].source,child.source);
 assert.equal(Object.hasOwn(view,'archivedSources'),false);
 assert.deepEqual((await read({media:'design/variant/'+child.id,sha256:hash})).bytes,png);
 await assert.rejects(read({media:'design/variant/'+variant.id,sha256:d2}),e=>e.status===404);
});

test('center portrait references only expand portrait generation, not variants',()=>{
 for(const key of ['named-portrait/center-test','portrait/representative/portrait','portrait/idle/portrait','portrait/combat/portrait']){
  const fields={npcId:id,source:{id:key,sha256:d2}};
  assert.equal(validNpcImageDesign(make('portrait',fields)),true);
  assert.equal(validNpcImageDesign(make('variant',fields)),false);
  assert.equal(validNpcImageDesign(make('portrait',{...fields,intent:''})),false);
 }
 for(const id of ['portrait/idle/pixel','eight-way/standard-idle/n','named-portrait/../same','named-portrait/uppercaseKey'])
  assert.equal(validNpcImageDesign(make('portrait',{npcId:'npc.sample',source:{id,sha256:d2}})),false);
});

test('original popup composes mandatory character facts, keeping master art separate',()=>{
 const facts={name:'[p] 명선',identity:'노년 무당',appearance:'은백색 쪽머리',costume:'무명 겉옷',palette:'먹남색(겉옷)'};
 const expected=['이름: [p] 명선','역할과 연령대: 노년 무당','외형과 식별 특징: 은백색 쪽머리','대표 의상과 소재: 무명 겉옷','퍼스널 컬러와 적용 부위: 먹남색(겉옷)'];
 const intent=composeNpcOriginalIntent(facts);
 assert.deepEqual(intent.split('\n').slice(0,5),expected);
 assert.match(intent,/화풍과 렌더링은 게시된 마스터 컨셉/);
 assert.doesNotMatch(intent,/추가 요청:/);
 assert.ok(composeNpcOriginalIntent(facts,'반측면').endsWith('추가 요청:\n반측면'));
 for(const key of Object.keys(facts))assert.throws(()=>composeNpcOriginalIntent({...facts,[key]:'  '}),/IDENTITY_REQUIRED/);
 assert.throws(()=>composeNpcOriginalIntent({...facts,name:'명선\n다른 줄'}),/IDENTITY_REQUIRED/);
 const body=make('original',{intent});
 assert.deepEqual(parseRequestSubmission(Buffer.from(JSON.stringify({requestType:npcImageDesignType,idempotencyKey:'structured-popup',payload:body}))).payload,body);
});

test('only named design portrait candidates can be explicitly designated',()=>{
 const payload={schemaVersion:'ngs.npc-design-generate',projectId:'binari',kind:'representative',intent:'대표 포트레이트 지정',
  npcId:'npc.design-'+'1'.repeat(64),source:{id:'named-portrait/design-'+'a'.repeat(40),sha256:'b'.repeat(64)}};
 assert.equal(validNpcImageDesign(payload),true);
 assert.equal(validNpcImageDesign({...payload,source:{...payload.source,id:'portrait/representative/portrait'}}),false);
});


test('selected prop pin is optional and applies to NPC design variants only',()=>{
 const source={id:'variant-'+d2,sha256:d2};
 const propReference={propId:'swaddle-wrap',revision:2,sha256:d0,imageSha256:d2};
 const body=make('variant',{npcId:'npc.sample',source});
 assert.equal(validNpcImageDesign(body),true);
 assert.equal(validNpcImageDesign({...body,propReference}),true);
 for(const extra of [null,{...propReference,revision:0},{...propReference,imageSha256:'none'},{...propReference,url:'/arbitrary'},{...propReference,propId:'../escape'}])
  assert.equal(validNpcImageDesign({...body,propReference:extra}),false);
 assert.equal(validNpcImageDesign({...body,kind:'portrait',propReference}),false);
});

test('center portrait display name is an isolated optional request field and remains separate from image intent',()=>{
 const payload=make('portrait',{npcId:id,source:{id:variant.id,sha256:d2},name:'연주 · 걱정'});
 assert.deepEqual(parseRequestSubmission(Buffer.from(JSON.stringify({requestType:npcImageDesignType,idempotencyKey:'portrait-name',payload}))).payload,payload);
 for(const invalid of ['', ' 앞뒤 공백 ', '제목\n두 줄', '제목\t두 칸', '제목\u2028줄', '😀'.repeat(101), null])
  assert.equal(validNpcImageDesign({...payload,name:invalid}),false);
 assert.equal(validNpcImageDesign({...payload,kind:'variant'}),false);
});
