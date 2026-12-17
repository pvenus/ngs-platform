import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {emptyStoryBindings,validStoryRequest,validStoryRecord,storyPath,storyRoot} from '../build/story-contract.mjs';
import {storyWorkspaceRead} from '../build/story-workspace.mjs';
import {admitWorkspaceMapAssembly,mapAssemblyAction} from '../build/workspace-map-assembly-admission.mjs';
import {storyUpdatePayload,storyCharacterRefsPayload} from '../build/story-workspace-ui.mjs';

const id='request.official.'+'a'.repeat(64),oid='request.official.'+'b'.repeat(64);
const script={
 roles:[{id:'chief',label:'주인공',description:'처음 굿터를 찾아온 인물'}],
 beats:[
  {id:'before',kind:'cinematic',roleId:null,text:'',direction:'바람에 깃발이 흔들린다.'},
  {id:'hello',kind:'dialogue',roleId:'chief',text:'북이 울렸습니다.',direction:'바싹 긴장하고 낮은 목소리로.'},
  {id:'after',kind:'direction',roleId:null,text:'',direction:'뒤를 돌아본다.'},
 ]};
const story={schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:id,officialRequestId:oid,
 revision:2,title:'굿판의 첫 장면',intent:'고요함을 먼저 보여주세요.',script,bindings:emptyStoryBindings()};

test('Story draft needs no pre-existing Actor. Dialogue and direction are independent pins.',()=>{
 assert.equal(validStoryRequest({schemaVersion:'ngs.story-generate.v1',projectId:'binari',title:'굿터',intent:'첫 장면'},'story.generate'),true);
 assert.equal(validStoryRecord(story),true);
 const req=storyUpdatePayload(story,script,{actors:[{roleId:'chief',actorId:id}],cinematics:[{beatId:'before',cinematicId:oid}],tts:[{beatId:'hello',voiceId:oid,sha256:'b'.repeat(64)}]});
 assert.equal(validStoryRequest(req,'story.update'),true);
 assert.equal(validStoryRequest({...req,bindings:{...req.bindings,tts:[{...req.bindings.tts[0],beatId:'before'}]}},'story.update'),false);
 assert.equal(validStoryRequest({...req,bindings:{...req.bindings,cinematics:[{beatId:'before',cinematicId:'../../secret'}]}},'story.update'),false);
 assert.equal(validStoryRequest({...req,script:{...script,beats:[...script.beats,script.beats[0]]}},'story.update'),false);
 assert.equal(validStoryRequest({...req,script:{...script,beats:[{...script.beats[0],text:'낭독하지 않을 지문'}]}},'story.update'),false);
});

test('Story read checks project grant, returns exact raw bytes pin, and pins updates to current revision.',async()=>{
 const body=Buffer.from(JSON.stringify(story,null,2)+'\n'),sha256=createHash('sha256').update(body).digest('hex');
 const service=query=>storyWorkspaceRead({query,authorize:(project,resource)=>assert.deepEqual([project,resource],['binari','cinematics']),
  openProject:async()=>({listChildren:async path=>path===storyRoot?[{name:id,kind:'directory'}]:[],readBytes:async path=>path===storyRoot+'/'+id+'/metadata.json'?body:null})});
 assert.deepEqual((await service(new URLSearchParams({projectId:'binari'}))).json,{stories:[story]});
 assert.deepEqual((await service(new URLSearchParams({projectId:'binari',item:id}))).json,{story,sha256});
 await assert.rejects(service(new URLSearchParams({projectId:'binari',item:'x/../y'})),{status:400});
 const payload=storyUpdatePayload(story,script,emptyStoryBindings()),read=async(path,query)=>{assert.equal(path,storyPath);return (await service(query)).json;};
 assert.equal(mapAssemblyAction('story.update',payload),'storyEnabled');
 await admitWorkspaceMapAssembly({command:{requestType:'story.update',payload},read});
 await assert.rejects(admitWorkspaceMapAssembly({command:{requestType:'story.update',payload:{...payload,expectedRevision:1}},read}),{status:409,message:'STORY_REVISION_CONFLICT'});
});

test('multiple published stories all use the roster DTO, never the item hash wrapper',async()=>{
 const second={...story,storyId:oid,title:'두 번째 시안'};
 const data=new Map([story,second].map(row=>[`${storyRoot}/${row.storyId}/metadata.json`,new TextEncoder().encode(JSON.stringify(row))]));
 const answer=await storyWorkspaceRead({query:new URLSearchParams('projectId=binari'),authorize:()=>{},
  openProject:async()=>({listChildren:async()=>[id,oid].map(name=>({name,kind:'directory'})),readBytes:async path=>data.get(path)??null})});
 assert.deepEqual(new Set(answer.json.stories.map(row=>row.storyId)),new Set([id,oid]));
 assert.equal(answer.json.stories.length,2);assert.ok(answer.json.stories.every(row=>Object.hasOwn(row,'title')&&!Object.hasOwn(row,'story')));
});

test('Character Design admission uses no source for create, and the exact overview pin for regenerate and plan',async()=>{
 const base={schemaVersion:'ngs.character-design',projectId:'binari',title:'명선',intent:'선대 무당 개요',
  action:'generate',source:null,sourceNpcId:null};
 const submit=(payload,read)=>admitWorkspaceMapAssembly({command:{requestType:'character.design',payload},read});
 await submit(base,()=>assert.fail('new character must not look up a published story'));
 const overview={...story,character:{kind:'overview',category:null,base:null,sourceNpcId:null}};
 const source={id:story.storyId,revision:story.revision,officialRequestId:story.officialRequestId};
 let reads=0;
 const read=async(path,query)=>{
  ++reads;
  assert.equal(path,storyPath);
  assert.deepEqual(Object.fromEntries(query),{projectId:'binari',view:'characters',item:id});
  return {story:overview};
 };
 for(const payload of [{...base,action:'regenerate',source},{...base,action:'plan',source}]){
  await submit(payload,read);
  await assert.rejects(submit({...payload,source:{...source,revision:1}},read),{status:409,message:'STORY_REVISION_CONFLICT'});
  await assert.rejects(submit({...payload,source:{...source,officialRequestId:id}},read),{status:409,message:'STORY_REVISION_CONFLICT'});
  await assert.rejects(submit(payload,async()=>({story:{...overview,character:{kind:'plan'}}})),{status:409,message:'STORY_REVISION_CONFLICT'});
 }
 assert.equal(reads,6);
 await assert.rejects(submit({...base,source},()=>assert.fail('invalid create never reads')),{status:400,message:'NGS_STORY_PAYLOAD_INVALID'});
});


test('Character reference patch accepts only character pins and keeps story revision admission',async()=>{
 const payload=storyCharacterRefsPayload(story,[]);
 const ref={kind:'character-overview',id:oid};
 assert.equal(validStoryRequest({...payload,characterReferences:[ref]},'story.update'),true);
 assert.equal(validStoryRequest({...payload,characterReferences:[]},'story.update'),true);
 assert.equal(validStoryRequest({...payload,characterReferences:[{...ref,revision:1,officialRequestId:oid}]},'story.update'),false);
 assert.equal(validStoryRequest({...payload,characterReferences:[{...ref,kind:'story'}]},'story.update'),false);
 assert.equal(validStoryRequest({...payload,characterReferences:[ref,ref]},'story.update'),false);
 assert.equal(validStoryRequest({...payload,characterReferences:[{...ref,id}]},'story.update'),false);
 await admitWorkspaceMapAssembly({command:{requestType:'story.update',payload:{...payload,characterReferences:[ref]}},read:async()=>({story})});
 await assert.rejects(admitWorkspaceMapAssembly({command:{requestType:'story.update',payload:{...payload,characterReferences:[ref]}},
  read:async()=>({story:{...story,revision:3}})}),{status:409,message:'STORY_REVISION_CONFLICT'});
 const derive={schemaVersion:'ngs.story-derive',projectId:'binari',title:'다음 장',intent:'분위기 참고',
  design:{kind:'chapter',story:{id,revision:story.revision,officialRequestId:oid},chapter:null}};
 assert.equal(validStoryRequest({...derive,cast:[]},'story.derive'),false);
 assert.equal(validStoryRequest({...derive,references:[{...ref,revision:1,officialRequestId:oid}]},'story.derive'),false);
 await admitWorkspaceMapAssembly({command:{requestType:'story.derive',payload:derive},read:()=>assert.fail('derive pins use canonical PDS')});
});


test('Character workspace prefers the authoritative nested head and finds plans under their parent',async()=>{
 const pin={id,revision:2,officialRequestId:oid};
 const pid='request.official.'+'c'.repeat(64);
 const root='character-plans';
 const current={...story,character:{kind:'overview',category:null,base:null,sourceNpcId:null}};
 const legacy={...current,revision:1,officialRequestId:id};
 const plan={...current,storyId:pid,officialRequestId:pid,revision:1,character:{kind:'plan',category:null,base:pin,sourceNpcId:null}};
 const paths={
  [root+'/'+id+'/overview/metadata.json']:current,
  [root+'/'+id+'/plans/'+pid+'/metadata.json']:plan,
  ['cinematics/character-designs/'+id+'/metadata.json']:legacy,
 };
 const children={[root]:[id],[root+'/'+id+'/plans']:[pid],'cinematics/character-designs':[id]};
 const read=extra=>storyWorkspaceRead({query:new URLSearchParams({projectId:'binari',view:'characters',...extra}),
  authorize:async(project,resource)=>assert.deepEqual([project,resource],['binari','cinematics']),
  openProject:async()=>({listChildren:async path=>(children[path]??[]).map(name=>({name,kind:'directory'})),
   readBytes:async path=>paths[path]?Buffer.from(JSON.stringify(paths[path])):null})});
 assert.deepEqual((await read({})).json,{characters:[current],plans:[plan]});
 assert.deepEqual((await read({item:pid})).json.story,plan);
 assert.deepEqual((await read({item:id})).json.story,current);
});

test('generation provenance does not gate delivery of an independently saved direction',async()=>{
 const requestId='request.official.'+'e'.repeat(64);
 const image=Buffer.from([137,80,78,71,13,10,26,10,...new Array(49).fill(0)]);
 const result={schemaVersion:'ngs.cinematic-source-result.v1',projectId:'binari',officialRequestId:requestId,
  title:'연출',bytes:image.length,width:16,height:16,sha256:createHash('sha256').update(image).digest('hex'),
  storyOwnerId:id,storyDirection:{storyId:oid,revision:3,beatIds:['before']}};
 const base='stories/directions',root=base+'/'+requestId;
 const get=(input,allow=true)=>storyWorkspaceRead({query:new URLSearchParams({projectId:'binari',view:'directions',...input}),authorize:()=>allow,
  openProject:async()=>({listChildren:async path=>path===base?[{name:requestId,kind:'directory'}]:[],
   readBytes:async path=>!path.startsWith(root+'/')?null:path.endsWith('metadata.json')?Buffer.from(JSON.stringify(result)):image})});
 assert.deepEqual((await get({})).json,{directions:[result]});
 assert.deepEqual((await get({direction:requestId})).bytes,image);
 assert.deepEqual((await get({item:id,direction:requestId,sourceSha256:result.sha256})).bytes,image);
 await assert.rejects(get({item:id,direction:requestId,sourceSha256:'0'.repeat(64)}),{status:409});
 await assert.rejects(get({item:oid,direction:requestId,sourceSha256:result.sha256}),{status:404});
 await assert.rejects(get({direction:requestId,sourceSha256:result.sha256}),{status:400});
 assert.deepEqual((await get({item:requestId})).json,{directions:[]});
 await assert.rejects(get({direction:'../secrets'}),{status:400});
 await assert.rejects(get({direction:requestId},false),{status:403});
});

test('Markdown story reads exact verified source bytes and never requires a structured roster',async()=>{
 const {script,bindings,...metadata}=story;
 const markdown='# 굿판\n\n## 등장인물\n- 명선\n\n첫 장면.\n';
 const source=Buffer.from(markdown);
 const sha=createHash('sha256').update(source).digest('hex');
 const meta=Buffer.from(JSON.stringify({...metadata,markdownSha256:sha}));
 const data=new Map([[storyRoot+'/'+id+'/metadata.json',meta],[storyRoot+'/'+id+'/story.md',source]]);
 const service=()=>storyWorkspaceRead({query:new URLSearchParams({projectId:'binari',item:id}),authorize:()=>true,
  openProject:async()=>({listChildren:async()=>[],readBytes:async path=>data.get(path)??null})});
 const output=(await service()).json;
 assert.deepEqual(output.story,{...metadata,markdown});
 assert.equal(output.sha256,createHash('sha256').update(meta).digest('hex'));
 data.set(storyRoot+'/'+id+'/story.md',Buffer.from(markdown+'무단 변경'));
 await assert.rejects(service(),{status:503});
});


test('overview and plan use verified independent Markdown sources beside metadata',async()=>{
 const {script,bindings,...identity}=story;
 const pid='request.official.'+'c'.repeat(64);
 const overview={...identity,character:{kind:'overview',category:null,base:null,sourceNpcId:null}};
 const plan={...identity,storyId:pid,officialRequestId:pid,revision:1,character:{kind:'plan',category:null,base:{id,revision:2,officialRequestId:oid},sourceNpcId:null}};
 const data=new Map(),root='character-plans/'+id;
 for(const [row,folder,filename,value] of [[overview,root+'/overview','overview.md','# 명선\n'],[plan,root+'/plans/'+pid,'plan.md','## 말투\n']]){
  const bytes=Buffer.from(value);
  data.set(folder+'/metadata.json',Buffer.from(JSON.stringify({...row,markdownSha256:createHash('sha256').update(bytes).digest('hex')})));
  data.set(folder+'/'+filename,bytes);
 }
 const result=await storyWorkspaceRead({query:new URLSearchParams({projectId:'binari',view:'characters'}),authorize:()=>true,
  openProject:async()=>({listChildren:async path=>(path==='character-plans'?[id]:path===root+'/plans'?[pid]:[]).map(name=>({name,kind:'directory'})),readBytes:async path=>data.get(path)??null})});
 assert.deepEqual(result.json,{characters:[{...overview,markdown:'# 명선\n'}],plans:[{...plan,markdown:'## 말투\n'}]});
});

test('initial Story creation links whole stories and character plans, not individual timeline children',()=>{
 const initial={schemaVersion:'ngs.story-generate.v1',projectId:'binari',title:'새 원문',intent:'첫 이야기'};
 const pin={id,officialRequestId:oid,revision:2};
 assert.equal(validStoryRequest({...initial,references:[{...pin,kind:'story'}]},'story.generate'),true);
 assert.equal(validStoryRequest({...initial,references:[{...pin,kind:'character-overview'}]},'story.generate'),true);
 for(const kind of ['chapter','dialogue'])assert.equal(validStoryRequest({...initial,references:[{...pin,kind}]},'story.generate'),false);
});


test('Story prop links accept exact stable IDs and require a current main Markdown pin',async()=>{
 const {characterReferences,...base}=storyCharacterRefsPayload(story,[]);
 const payload={...base,propReferences:['ritual-jar','bell-tool']};
 assert.equal(validStoryRequest(payload,'story.update'),true);
 assert.equal(validStoryRequest({...payload,propReferences:[]},'story.update'),true);
 for(const propReferences of [['ritual-jar','ritual-jar'],['../outside'],['ritual-jar\n'],[{propId:'ritual-jar'}]])
  assert.equal(validStoryRequest({...payload,propReferences},'story.update'),false);
 assert.equal(validStoryRequest({...payload,characterReferences:[]},'story.update'),false);
 const {script,bindings,...head}=story,mdStory={...head,markdown:'# 프랍 연결 전 원문'};
 const command={requestType:'story.update',payload};
 await admitWorkspaceMapAssembly({command,read:async()=>({story:mdStory})});
 await assert.rejects(admitWorkspaceMapAssembly({command,read:async()=>({story:{...mdStory,revision:mdStory.revision+1}})}),{status:409,message:'STORY_REVISION_CONFLICT'});
});

test('Prop documents are independent published Markdown, use exact revision, and link image metadata only',async()=>{
 const source=Buffer.from('# 태항아리\n깨지기 전후의 역할');
 const path='prop-documents/'+id+'/overview/';
 const meta={schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:id,officialRequestId:id,revision:1,
  title:'태항아리',intent:'의식의 흔적',propDocument:{imagePropIds:['ritual-jar']},markdownSha256:createHash('sha256').update(source).digest('hex')};
 const bytes=Buffer.from(JSON.stringify(meta));
 let markdown=source;
 const service=query=>storyWorkspaceRead({query,authorize:(project,resource)=>assert.deepEqual([project,resource],['binari','cinematics']),
  openProject:async()=>({listChildren:async p=>p==='prop-documents'?[{name:id,kind:'directory'}]:[],
   readBytes:async p=>p===path+'metadata.json'?bytes:p===path+'overview.md'?markdown:null})});
 const propsQuery=new URLSearchParams({projectId:'binari',view:'prop-documents'});
 const {rows}= (await service(propsQuery)).json;
 assert.deepEqual(rows[0].propDocument,{imagePropIds:['ritual-jar']});
 assert.equal(rows[0].markdown,source.toString());
 assert.equal((await service(new URLSearchParams({projectId:'binari'}))).json.stories.length,0);
 const payload={schemaVersion:'ngs.prop-document',projectId:'binari',action:'link-images',title:meta.title,intent:meta.intent,
  source:{id,officialRequestId:id,revision:1},imagePropIds:['ritual-jar','broken-jar']};
 const read=async(path,query)=>path===storyPath?(await service(query)).json:{props:[{propId:'broken-jar'}]};
 const admit=p=>admitWorkspaceMapAssembly({command:{requestType:'prop.document',payload:p},read});
 assert.equal(validStoryRequest(payload,'prop.document'),true);
 assert.equal(validStoryRequest({...payload,markdown:'# forged'},'prop.document'),false);
 await admit(payload);
 await assert.rejects(admit({...payload,source:{...payload.source,revision:2}}),{status:409,message:'STORY_REVISION_CONFLICT'});
 await assert.rejects(admit({...payload,imagePropIds:['missing']}),{status:409,message:'PROP_IMAGE_LINK_MISSING'});
 markdown=Buffer.from('# altered');
 await assert.rejects(service(propsQuery),{status:503});
});

test('main Story revision accepts an explicit valid display name without weakening the revision pin',()=>{
 const revision={schemaVersion:'ngs.story-revise.v1',projectId:'binari',storyId:'request.official.'+'a'.repeat(64),
  expectedRevision:3,expectedOfficialRequestId:'request.official.'+'b'.repeat(64),instructions:'본문 개정',cast:[]};
 assert.equal(validStoryRequest({...revision,title:'새 표시 이름'},'story.revise'),true);
 assert.equal(validStoryRequest(revision,'story.revise'),true);
 for(const title of ['', ' ', ' 앞 공백','x'.repeat(101),null])
  assert.equal(validStoryRequest({...revision,title},'story.revise'),false);
 assert.equal(validStoryRequest({...revision,title:'이름',expectedRevision:0},'story.revise'),false);
});

test('dialogue request pins the chosen chapter and viewer reads dialogue.md without cast or runtime bindings',async()=>{
 const children='request.official.'+'c'.repeat(64),dialogueId='request.official.'+'d'.repeat(64);
 const design={kind:'dialogue',story:{id,revision:2,officialRequestId:oid},chapter:{id:children,revision:3,officialRequestId:children}};
 const request={schemaVersion:'ngs.story-derive',projectId:'binari',title:'태항아리 앞',intent:'손에 남은 기억을 떠올린다.',design};
 assert.equal(validStoryRequest(request,'story.derive'),true);
 assert.equal(validStoryRequest({...request,cast:[]},'story.derive'),false);
 assert.equal(validStoryRequest({...request,design:{...design,chapter:null}},'story.derive'),false);
 const text='- **명선** [감정: 주저함]: 잠깐, 여기 좀 서 있으마.\n';
 const raw=Buffer.from(text);
 const {script,bindings,...metadata}=story;
 const main={...metadata,markdown:'# 스토리\n'};
 const stored={...metadata,storyId:dialogueId,officialRequestId:dialogueId,revision:1,design};
 const map=new Map();
 const mainRoot=storyRoot+'/'+id;
 const childRoot=mainRoot+'/dialogues/'+dialogueId;
 map.set(mainRoot+'/overview/metadata.json',Buffer.from(JSON.stringify(main)));
 map.set(childRoot+'/metadata.json',Buffer.from(JSON.stringify({...stored,markdownSha256:createHash('sha256').update(raw).digest('hex')})));
 map.set(childRoot+'/dialogue.md',raw);
 const result=await storyWorkspaceRead({query:new URLSearchParams({projectId:'binari'}),authorize:()=>true,
  openProject:async()=>({
    listChildren:async path=>path===storyRoot?[{name:id,kind:'directory'}]:path===mainRoot+'/dialogues'?[{name:dialogueId,kind:'directory'}]:[],
    readBytes:async path=>map.get(path)??null,
  })});
 assert.deepEqual(result.json.variants,[{...stored,markdown:text}]);
 const actor='request.official.'+'f'.repeat(64),alien='request.official.'+'1'.repeat(64);
 map.set(mainRoot+'/overview/metadata.json',Buffer.from(JSON.stringify({...main,references:[{kind:'character-overview',id:actor}]})));
 for(const charId of [actor,alien])map.set('character-plans/'+charId+'/overview/metadata.json',
   Buffer.from(JSON.stringify({storyId:charId,title:charId===actor?'명선':'다른 캐릭터',character:{kind:'overview',imageNpcIds:['linked-npc']}})));
 const other='request.official.'+'e'.repeat(64);
 const otherRoot=storyRoot+'/'+other;
 map.set(otherRoot+'/overview/metadata.json',Buffer.from(JSON.stringify({...main,storyId:other,title:'다른 스토리'})));
 const reads=[];
 const sceneQuery=(view,item,allow=true)=>storyWorkspaceRead({
  query:new URLSearchParams({projectId:'binari',view,...(item?{item}:{})}),authorize:()=>allow,
  openProject:async()=>({listChildren:async path=>path===storyRoot?[id,other].map(name=>({name,kind:'directory'})):path===mainRoot+'/dialogues'?[{name:dialogueId,kind:'directory'}]:[],
   readBytes:async path=>{reads.push(path);return map.get(path)??null;}})
 });
 assert.deepEqual(new Set((await sceneQuery('scene-story-roster')).json.stories.map(x=>x.storyId)),new Set([id,other]));
 assert(reads.every(path=>path.endsWith('/overview/metadata.json')));
 reads.length=0;
 const scoped=(await sceneQuery('scene-dialogue-sources',id)).json;
 assert.deepEqual(scoped.variants,[{...stored,markdown:text}]);
 assert.deepEqual(scoped.characters,[{storyId:actor,title:'명선',imageNpcIds:['linked-npc']}]);
 assert(reads.every(path=>path.startsWith(mainRoot+'/')||path==='character-plans/'+actor+'/overview/metadata.json'));
 assert.deepEqual((await sceneQuery('scene-dialogue-sources',other)).json.variants,[]);
 await assert.rejects(sceneQuery('scene-dialogue-sources',null),{status:400});
 await assert.rejects(sceneQuery('scene-dialogue-sources',id,false),{status:403});

});
