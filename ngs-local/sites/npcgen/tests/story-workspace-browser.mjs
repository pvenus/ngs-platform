import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const chrome=process.env.CHROME_BIN;
function available(){try{accessSync(chrome);return true;}catch{return false;}}
test('Story UI handles whole-story references, eight tabs, versioned casts, uncast images, and assembly pins',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'story-workspace-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {sha256Hex} from '/browser-sha256.mjs';
 import {mountAssemblyStoryEditor} from '/assembly-story-play.mjs';
 import {mountStoryWorkspace} from '/story-workspace-ui.mjs';
 const get=id=>document.getElementById(id),check=(ok,label)=>{if(!ok)throw Error(label);};
 const wait=async f=>{for(let i=0;i<60;i++){if(f())return true;await new Promise(r=>setTimeout(r,17));}return false;};
 const id='request.official.'+'a'.repeat(64),actorId='request.official.'+'b'.repeat(64),sha='7'.repeat(64),voiceId='request.official.'+'d'.repeat(64),cinematicId='request.official.'+'e'.repeat(64);
 const script={roles:[{id:'hero',label:'주인공',description:'굿터의 방문객'}],beats:[
  {id:'begin',kind:'cinematic',roleId:null,text:'',direction:'굿터의 깃발 클로즈업'},
  {id:'speak',kind:'dialogue',roleId:'hero',text:'북이 울린다.',direction:'차분하게'},
 ]};
 const row={schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:id,officialRequestId:id,revision:1,
  title:'굿터',intent:'대사와 지문을 나누어 작성',script,bindings:{actors:[],cinematics:[],tts:[]}};
 const chapterId='request.official.'+'8'.repeat(64),lineId='request.official.'+'9'.repeat(64),other='request.official.'+'7'.repeat(64);
 const pin=x=>({id:x.storyId,officialRequestId:x.officialRequestId,revision:x.revision});
 const chapter={...row,storyId:chapterId,officialRequestId:chapterId,title:'제1장 · 아이의 집',script:{...script,beats:[script.beats[0]]},design:{kind:'chapter',story:pin(row),chapter:null}};
 const mdChapterId='request.official.'+'4'.repeat(64);
 const {script:_discard,bindings:_discardBindings,...chapterBase}=chapter;
 const mdChapter={...chapterBase,storyId:mdChapterId,officialRequestId:mdChapterId,title:'제2장 · 온전한 항아리',markdown:'# 태항아리의 기억\\n\\n## 필수 프랍\\n\\n- **온전한 항아리** — 과거를 연다.\\n\\n1. **아이가 태어나고 명선이 받아 복을 빈다.** 명선이 아이를 안는다.\\n\\n안전 예시: **<img src=x onerror=alert(1)>**.'};
 const line={...row,storyId:lineId,officialRequestId:lineId,title:'첫 대사안',design:{kind:'dialogue',story:pin(row),chapter:pin(chapter)}};
 const another={...row,storyId:other,officialRequestId:other,title:'먼 옛날'};
 const actor={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId,officialRequestId:actorId,revision:1,
  settings:{name:'서진',npcId:'npc.seojin',tts:null,motions:[]},intent:'입장',characterNotes:'모자와 도포'};
 const lineTextSha256=await sha256Hex(new TextEncoder().encode(script.beats[1].text));
 const charId='request.official.'+'6'.repeat(64);
 const {script:ignoredScript,bindings:ignoredBindings,...identity}=row;
 const character={...identity,storyId:charId,officialRequestId:charId,title:'명선',markdown:'## 개요\\n\\n선대 무당의 이야기.',character:{kind:'overview',category:null,base:null,sourceNpcId:null,imageNpcIds:['npc.seojin']}};
 const characterLink={id:charId,kind:'character-overview'};
 const continuityPin={...pin(another),kind:'story'};
 const sent=[];let unlinkStatus=202;
 const extraId='request.official.'+'2'.repeat(64);
 const extraCharacter={...character,storyId:extraId,officialRequestId:extraId,title:'서진의 딸',character:{...character.character,imageNpcIds:['npc.unlinked']}};
 const thirdId='request.official.'+'3'.repeat(64);
 const third={kind:'character-overview',id:thirdId};
 const thirdCharacter={...character,storyId:thirdId,officialRequestId:thirdId,title:'아이의 어머니'};
 let backgroundReads=0,backgroundRows=['1','2','3'].map((n,i)=>({id:'background.layers.'+n.repeat(64),title:['굿판','출산 집','마을'][i],assets:[{sha256:n.repeat(64)}]}));
 const hash=n=>n.repeat(64),rootLayer=backgroundRows[0].id;
 backgroundRows[0]={...backgroundRows[0],officialRequestId:'request.official.'+hash('1'),revision:1,
  assets:[{id:'original',sha256:hash('1')},...['far','whole-ground','whole-props'].map((id,i)=>({id,role:['far','middle','near'][i],sha256:hash(['2','3','4'][i])}))],
  layers:['far','whole-ground','whole-props'].map((id,i)=>({id,role:['far','middle','near'][i],direction:'기준'}))};
 const propRoot={propId:'jar-base',title:'태항아리 기준',revision:1,sha256:hash('5')};
 const unlinkedProp={...propRoot,propId:'unlinked-bell',title:'연결하지 않은 방울'};
 const propVariant={propId:'jar-cracked',title:'금 간 항아리',revision:2,sha256:hash('6'),sourceProp:{propId:'jar-base',revision:1,sha256:hash('5')}};
 const propAsset=(x,h)=>({url:'/api/prop-workspace?projectId=binari&propId='+x.propId+'&asset='+hash(h),mediaType:'image/png'});
 const directionRows=[{officialRequestId:cinematicId,title:'1장 원본 연출',storyOwnerId:id,storyDirection:{storyId:chapterId}},
  {officialRequestId:'request.official.'+hash('f'),title:'2장 원본 연출',storyOwnerId:id,storyDirection:{storyId:mdChapterId}}];
 const {script:noScript,bindings:noBindings,...plain}=row;
 const propRows=['태항아리','방울 무구','등잔'].map((title,i)=>{
  const docId='request.official.'+['c','d','e'][i].repeat(64);
  return {...plain,storyId:docId,officialRequestId:docId,title,markdown:'# '+title+' 개요',propDocument:{imagePropIds:i===0?['jar-base']:i===1?['unlinked-bell']:[]}};
 });
 const propStory={...plain,markdown:'# 프랍 검증',propReferences:['legacy-image']};
 let fixtureRows=[row,another],handle,characterLatest=character,characterPlans=[];
 const mount=async (assembly,initial={})=>{handle?.abort();handle=new AbortController();await mountStoryWorkspace({
  items:get('items'),detail:get('detail'),tools:get('tools'),projectId:'binari',assembly,signal:handle.signal,navigate:values=>'/?'+new URLSearchParams({catalogArea:'story',...values}),...initial,
  request:async path=>path.includes('view=prop-documents')?{rows:propRows}:path.includes('view=characters')?{characters:[characterLatest,extraCharacter,thirdCharacter],plans:characterPlans}:path.includes('view=directions')?{directions:directionRows}:path.startsWith('/api/story-workspace')?{stories:fixtureRows,variants:[chapter,line,mdChapter]}:path.startsWith('/api/background-layers')?(backgroundReads++,{sets:backgroundRows}):path.startsWith('/api/actor-workspace')?{actors:[actor]}:path.startsWith('/api/prop-workspace')?(()=>{const prop=[propRoot,propVariant].find(x=>path.includes('propId='+x.propId));return prop?{prop:{...prop,source:{revision:prop.revision,sha256:prop.sha256},media:{detail:propAsset(prop,prop===propRoot?'7':'8')}}}:{props:[propRoot,propVariant,unlinkedProp]};})():
   path.startsWith('/api/npc-workspace')?path.includes('npcId=')?{portraits:[
    {id:'portrait/representative/portrait',posePreset:'representative',referenceType:'portrait',label:'대표 원본',url:'/api/npc-workspace?npcId=npc.seojin&sha256='+hash('9')},
    {id:'portrait/idle/portrait',posePreset:'idle',referenceType:'portrait',label:'아이들 원본',url:'/api/npc-workspace?npcId=npc.seojin&sha256='+hash('a')},
    {id:'eight-way/standard-representative/n',posePreset:'representative',referenceType:'portrait',direction:'n',label:'6웨이 북쪽',url:'/api/npc-workspace?npcId=npc.seojin&sha256='+hash('b')}]}
    :{npcs:[{id:'npc.seojin',name:'서진'},{id:'npc.unlinked',name:'연결하지 않은 캐릭터'}]}:
   path.startsWith('/api/cinematic-workspace')?{scenes:[{title:'굿 장면',sequences:[cinematicId],clips:[]}]}:
   {results:[{title:'서진 대사',url:'/api/audio-workspace?projectId=binari&kind=tts&id='+voiceId+'&sha256='+sha,durationSeconds:2,ttsKind:'dialogue',story:{id},lineId:'speak',lineTextSha256,actorId,direction:'차분하게'}]},
  submit:async command=>{sent.push(command);if(unlinkStatus!==202)return Response.json({},{status:unlinkStatus});return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}
 });};
 const click=(root,caption)=>[...root.querySelectorAll('button')].find(b=>b.textContent===caption).click();
 const set=(node,value,event='input')=>{node.value=value;node.dispatchEvent(new Event(event,{bubbles:true}));};
 const dialog=()=>document.querySelector('dialog[open]');
 try {
  await mount(false);
  const detail=get('detail');
  check([...detail.querySelectorAll('[role=tab]')].map(b=>b.textContent).join('/')==='스토리/챕터/대사/연출/등장인물/참조 스토리/프랍/배경','detail tabs missing');
  const rowLabels=key=>[...detail.querySelectorAll('[data-catalog-tab-row="'+key+'"] [role=tab]')].map(a=>a.textContent).join('/');
  check(rowLabels('main')==='스토리/챕터/대사/연출'&&rowLabels('references')==='등장인물/참조 스토리/프랍/배경','story tabs are not split into content and reference rows');
  const rowKey=(key)=>detail.querySelector('[role=tab][aria-selected=true]').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  rowKey('ArrowDown');check(document.activeElement.textContent==='등장인물','arrow down must reach corresponding reference tab');
  rowKey('ArrowUp');check(document.activeElement.textContent==='스토리','arrow up must restore the content row');
  check(!get('items').textContent.includes(chapter.title),'chapter leaked into main story roster');
  get('tools').querySelector('[aria-label="스토리 생성 요청"]').click();
  set(dialog().querySelector('input'),'후속 이야기');set(dialog().querySelector('textarea'),'선행 이야기의 마지막 다음부터');
  const ref=dialog().querySelector('select');
  check(![...ref.options].some(option=>option.value===lineId||option.value===chapterId),'individual chapter/dialogue leaked into the main Story picker');
  set(ref,other,'change');click(dialog(),'참조 추가');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===1&&!dialog()),'main story not submitted');
  check(sent[0].payload.title==='후속 이야기','initial story name is not sent as metadata');
  check(sent[0].payload.references.map(r=>r.id).join(',')===[other].join(','),'whole story reference not preserved');
  check(!detail.querySelector('.npc-detail-heading h3')&&get('items').textContent.includes(row.title),'duplicate story header remains or roster lost its title');
  const regenButton=detail.querySelector('[role=tabpanel] .catalog-detail-panel-actions [aria-label="스토리 재생성"]');
  check(regenButton?.querySelector('svg path')?.getAttribute('d')==='M12 3H5v18h14V12M12 3v5h3M8 13h4m-4 4h7M19 3l.9 2.1L22 6l-2.1.9L19 9l-.9-2.1L16 6l2.1-.9Z'&&regenButton.title==='스토리 재생성','story regeneration icon');
  regenButton.click();
  const revisedName=dialog().querySelector('input');
  check(revisedName?.value===row.title,'regeneration name must default to the current story name');
  set(revisedName,'새 메인 이야기');
  click(dialog(),'재생성 요청 보내기');
  check(await wait(()=>sent.length===2&&!dialog()),'regeneration not submitted');
  check(sent[1].payload.storyId===id&&sent[1].payload.expectedRevision===1&&sent[1].payload.title==='새 메인 이야기','regeneration changed target or lost the title');
  const tab=name=>[...detail.querySelectorAll('[role=tab]')].find(b=>b.textContent===name).click();
  tab('챕터');
  check(detail.textContent.includes(chapter.title),'chapter missing');
  detail.querySelector('a[href*="storyChapter='+mdChapterId+'"]').click();
  const chapterMarkdown=detail.querySelector('[data-catalog-media="story-chapter"] .concept-markdown');
  check(chapterMarkdown?.querySelector('ul > li > strong')?.textContent==='온전한 항아리','asset list strong Markdown not rendered');
  check(chapterMarkdown.querySelector('ol > li > strong')?.textContent==='아이가 태어나고 명선이 받아 복을 빈다.','chapter action strong Markdown not rendered');
  check(chapterMarkdown.querySelector('p > strong')?.textContent==='<img src=x onerror=alert(1)>'&&!chapterMarkdown.querySelector('img'),'Markdown must never activate raw HTML');
  check(detail.querySelector('[aria-label="챕터 재생성"] svg path')?.getAttribute('d')===regenButton.querySelector('svg path').getAttribute('d'),'chapter regeneration should use the same icon');
  detail.querySelector('a[href*="storyChapter='+chapterId+'"]').click();

  detail.querySelector('[aria-label="챕터 버전 생성"]').click();
  check(!dialog().querySelector('select')&&!dialog().textContent.includes('등장인물과 NPC 기획')&&!dialog().textContent.includes('참조 캐릭터'),'chapter form still has cast or references');
  set(dialog().querySelector('input'), '장례식');set(dialog().querySelector('textarea'),'마당에서 시작');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===3&&!dialog()),'chapter not submitted');
  check(sent[2].requestType==='story.derive'&&sent[2].payload.design.story.id===id&&!('cast' in sent[2].payload)&&!('references' in sent[2].payload),'chapter incorrectly inherited references');
  tab('대사');set(detail.querySelector('select'),chapterId,'change');
  check(detail.textContent.includes(line.title),'chapter dialogue missing');
  detail.querySelector('[aria-label="대사 버전 생성"]').click();
  set(dialog().querySelector('input'),'숨 내쉬는 대사');set(dialog().querySelector('textarea'),'짧게');
  check(await wait(()=>dialog().querySelector('select').options.length===3),'NPC selector missing');
  set(dialog().querySelector('select'),'npc.seojin','change');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===4&&!dialog()),'dialogue not submitted');
  check(sent[3].payload.design.chapter.id===chapterId&&sent[3].payload.cast[0].id==='hero'&&sent[3].payload.cast[0].npcId==='npc.seojin','dialogue did not preserve chapter and NPC pins');
  const directionPlanId='request.official.'+hash('0');
  const directionPlan={...character,storyId:directionPlanId,officialRequestId:directionPlanId,title:'연결한 기획',
   character:{kind:'plan',category:null,base:pin(character),sourceNpcId:null}};
  characterPlans=[directionPlan];
  fixtureRows=[{...plain,markdown:'# 스토리',backgroundReferences:[rootLayer],propDocumentReferences:[propRows[0].storyId],
   references:[{id:directionPlanId,kind:'character-plan'}]},another];
  await mount(false,{storyTab:'direction',item:id});
  check(!detail.querySelector('select')&&!detail.textContent.includes('연출 이미지 목록')&&
   detail.textContent.includes('1장 원본 연출')&&detail.textContent.includes('2장 원본 연출'),'direction shows all story chapters without filter/header');
  detail.querySelector('[aria-label="연출 이미지 버전 생성"]').click();
  const selectBy=label=>[...dialog().querySelectorAll('label')].find(x=>x.firstChild.textContent===label)?.querySelector('select');
  set(dialog().querySelector('input'),'보드');set(dialog().querySelector('textarea'),'문턱에 선 두 사람의 실루엣 ');
  set(selectBy('참조 챕터'),mdChapterId,'change');
  check(selectBy('핵심 장면').value==='chapter-source','Markdown chapter reference missing');
  check(await wait(()=>!selectBy('배경 선택').disabled&&!selectBy('프랍 선택').disabled&&!selectBy('캐릭터 이미지 선택').disabled),'visual root catalogs not available');
  const values=label=>[...selectBy(label).options].map(o=>o.value).filter(Boolean);
  check(values('배경 선택').join()===rootLayer,'unlinked project backgrounds leaked into direction');
  check(values('프랍 선택').join()==='jar-base','prop must belong to a document linked to this story');
  check(values('캐릭터 이미지 선택').join()==='npc.seojin','portrait must belong to a linked character, including via its plan');
  set(selectBy('배경 선택'),rootLayer,'change');
  check(await wait(()=>dialog().textContent.includes('굿판 · 합성 이미지 추가')),'one composited background is missing');
  check(!dialog().textContent.includes('통바닥 추가')&&!dialog().textContent.includes('원경 추가')&&
   !dialog().textContent.includes('3단 레이어 전체 추가'),'separate layers must not be selectable');
  click(dialog(),'굿판 · 합성 이미지 추가');
  check(dialog().querySelectorAll('[aria-label$="프롬프트에 넣기"]').length===1,'the whole set must add exactly one image');
  set(selectBy('프랍 선택'),'jar-base','change');
  check(await wait(()=>dialog().textContent.includes('금 간 항아리 추가')),'prop parent did not expose variant');
  click(dialog(),'태항아리 기준 · 원본 추가');click(dialog(),'금 간 항아리 추가');
  set(selectBy('캐릭터 이미지 선택'),'npc.seojin','change');
  check(await wait(()=>dialog().textContent.includes('서진 · 대표 원본 추가'))&&!dialog().textContent.includes('6웨이 북쪽'),'portrait picker must include only center originals');
  click(dialog(),'서진 · 대표 원본 추가');click(dialog(),'서진 · 아이들 원본 추가');
  dialog().querySelector('[aria-label="[이미지 5] 프롬프트에 넣기"]').click();
  check(dialog().querySelector('textarea').value.includes('[이미지 5]'),'numbered tag did not enter prompt');
  dialog().querySelector('[aria-label="[이미지 2] 제거"]').click();
  check(dialog().querySelector('textarea').value.includes('[이미지 4]'),'prompt tag no longer matches selection order after removal');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===5&&!dialog()),'direction not submitted');
  const directionReq=sent[4].payload;
  const compositePin=await sha256Hex(new TextEncoder().encode(JSON.stringify(['2','3','4'].map(hash))));
  check(sent[4].requestType==='cinematic.source.generate'&&directionReq.references.story.storyId===mdChapterId&&
   directionReq.references.images.map(r=>r.kind).join(',')==='background-composite,prop,portrait,portrait'&&
   directionReq.references.images[0].sha256===compositePin&&directionReq.references.images[1].propId==='jar-cracked'&&
   directionReq.references.images[3].posePreset==='idle'&&directionReq.prompt.includes('[이미지 4]')&&
   directionReq.references.characters.length===0,'composite pin, asset order or prompt placeholders lost');
  fixtureRows=[row,another];characterPlans=[];
  await mount(false,{storyTab:'direction',item:id});
  detail.querySelector('[aria-label="연출 이미지 버전 생성"]').click();
  for(const key of ['배경 선택','프랍 선택','캐릭터 이미지 선택'])
   check(await wait(()=>selectBy(key)?.disabled&&selectBy(key).options[0].textContent.includes('연결된 이미지가 없습니다.')),
    'story without references must not fall back to project catalog: '+key);
  click(dialog(),'닫기');
  tab('대사');set(detail.querySelector('select'),chapterId,'change');
  tab('챕터');
  detail.querySelector('[aria-label="챕터 재생성"]').click();
  set(dialog().querySelector('textarea'),'태항아리의 역할을 보강해 주세요.');
  click(dialog(),'재생성 요청 보내기');
  check(await wait(()=>sent.length===6&&!dialog()),'chapter revision not submitted');
  check(sent[5].payload.storyId===chapterId&&sent[5].payload.expectedRevision===1&&sent[5].payload.expectedOfficialRequestId===chapterId&&!('cast' in sent[5].payload),'chapter revision lost its original pin');
  await mount(true);click(detail,'연결 수정');
  check(await wait(()=>dialog()?.querySelectorAll('select').length===3),'resources not offered');
  const [actors,clips]=dialog().querySelectorAll('select');
  set(actors,actorId,'change');set(clips,cinematicId,'change');set(dialog().querySelectorAll('select')[2],voiceId+'#'+sha,'change');
  click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===7&&!dialog()),'assembly bind not submitted');
  check(sent[6].payload.bindings.actors[0].actorId===actorId&&sent[6].payload.bindings.cinematics[0].cinematicId===cinematicId&&sent[6].payload.bindings.tts[0].sha256===sha,'assembly pins missing');
  const assembly=document.createElement('section');document.body.append(assembly);
  const bgmId='request.official.'+'f'.repeat(64);
  await mountAssemblyStoryEditor({parent:assembly,projectId:'binari',signal:handle.signal,
   assembly:{assemblyId:actorId,officialRequestId:actorId,revision:1,title:'조립',map:{mapId:id},puzzles:[]},
   request:async path=>path.startsWith('/api/story-workspace')?{stories:[]}:
    path.startsWith('/api/map-workspace')?{map:{graph:{regions:[]}}}:
    {results:[{title:'탐색곡',url:'/api/audio-workspace?projectId=binari&id='+bgmId+'&sha256='+sha,durationSeconds:60}]},
   submit:async command=>{sent.push(command);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}});
  const bgm=assembly.querySelector('label select');
  check(await wait(()=>bgm.options.length===2&&!bgm.disabled),'assembly BGM chooser missing');
  set(bgm,bgmId+':'+sha,'change');click(assembly,'연결 적용');
  check(await wait(()=>sent.length===8),'BGM update not submitted');
  const picked=sent[7].payload.content;
  check(picked.bgm.id===bgmId&&picked.bgm.sha256===sha&&!Object.hasOwn(picked,'storyFlow'),'BGM did not preserve story trigger bindings');
  await mount(false);tab('등장인물');
  detail.querySelector('[aria-label="캐릭터 참조 추가"]').click();
  check(await wait(()=>dialog()?.querySelectorAll('input[type=checkbox]').length===3&&!dialog().querySelector('ol,select')),'add popup must only show available character checkboxes');
  check(dialog().querySelector('button[type=submit]').disabled,'empty character picker allows submitting');
  const addChoice=name=>[...dialog().querySelectorAll('fieldset label')].find(x=>x.textContent===name).querySelector('input');
  addChoice('명선').click();
  click(dialog(),'추가 요청 보내기');
  check(await wait(()=>sent.length===9&&!dialog()),'character reference save missing');
  const patch=sent[8];
  check(patch.requestType==='story.update'&&patch.payload.characterReferences.length===1&&JSON.stringify(patch.payload.characterReferences[0])===JSON.stringify({kind:'character-overview',id:charId}),'exact character reference missing');
  check(!Object.hasOwn(patch.payload,'script')&&!Object.hasOwn(patch.payload,'bindings')&&patch.payload.expectedRevision===1,'reference edit changed original');
  row.references=[continuityPin,characterLink];
  await mount(false);tab('등장인물');
  const refRow=[...detail.querySelectorAll('[data-catalog-media="story-characters"] ul a')].find(a=>a.textContent.includes('명선'));
  check(refRow&&new URL(refRow.href).searchParams.get('storyVariant')===charId,'published character list route missing');
  refRow.click();
  const viewer=detail.querySelector('.cinematic-animation-preview');
  check(viewer.querySelector('.concept-markdown')?.textContent.includes('선대 무당의 이야기.'),'character overview Markdown missing');
  check(!viewer.querySelector('form,.prop-control')&&!/참조 r1|참조 편집|역할과 일대일/.test(detail.textContent),'reference editing metadata or hint leaked');
  const icon=viewer.querySelector('header a');
  check(icon?.querySelector('svg')&&!icon.textContent&&icon.parentElement.style.justifyContent==='flex-end'&&
   new URL(icon.href).searchParams.get('catalogArea')==='character-design','upper-right icon link missing');
  tab('챕터');detail.querySelector('[aria-label="챕터 버전 생성"]').click();
  set(dialog().querySelector('input'),'새 챕터');set(dialog().querySelector('textarea'),'기본 등장인물 사용');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===10&&!dialog())&&!('references' in sent[9].payload)&&!('cast' in sent[9].payload),'chapter inherited character documents');
  tab('대사');set(detail.querySelector('select'),chapterId,'change');
  detail.querySelector('[aria-label="대사 버전 생성"]').click();
  set(dialog().querySelector('input'),'새 대사');set(dialog().querySelector('textarea'),'기본 등장인물 사용');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===11&&!dialog())&&sent[10].payload.references[0].id===charId,'dialogue did not inherit character documents');
  tab('스토리');
  const mainPanel=detail.querySelector('[role=tabpanel]');
  check(mainPanel.textContent.includes('굿터의 깃발')&&mainPanel.childElementCount===2&&mainPanel.lastElementChild.classList.contains('concept-markdown'),'story tab must contain only rendered Markdown');
  check(!/마크다운 원문|참조 순서|생성 요청|메인 스토리 원문/.test(mainPanel.textContent),'story tab leaked controls or metadata into reading area');
  characterLatest={...character,markdown:'최신 개요 본문',revision:2,officialRequestId:'request.official.'+'5'.repeat(64)};
  await mount(false,{storyTab:'characters',storyVariant:charId,item:id});
  const initialDetail=detail.querySelector('.cinematic-animation-preview');
  check(initialDetail.textContent.includes('최신 개요 본문')&&!initialDetail.textContent.includes('리비전'),'stable link did not show the latest overview text');
  detail.querySelector('[aria-label="캐릭터 참조 추가"]').click();
  check(await wait(()=>dialog()?.querySelectorAll('fieldset input').length===2),'fresh character picker did not list only unlinked characters');
  check(!dialog().textContent.includes('명선'),'already-linked overview is offered again');
  const characterSearch=dialog().querySelector('input[type=search]');
  set(characterSearch,'딸');addChoice('서진의 딸').click();
  set(characterSearch,'어머니');addChoice('아이의 어머니').click();
  check(dialog().textContent.includes('2개 선택'),'selection was lost across search');
  click(dialog(),'추가 요청 보내기');
  check(await wait(()=>sent.length===12&&!dialog()),'batch reference addition not submitted');
  const refs=sent[11].payload.characterReferences;
  check(sent[11].requestType==='story.update'&&refs.length===3&&refs[0].id===charId&&refs[1].id===extraId&&refs[2].id===thirdId&&refs.every(x=>Object.keys(x).length===2),'one metadata request did not preserve existing link and add both selections');
  const planId='request.official.'+'4'.repeat(64);
  const plan={kind:'character-plan',id:planId};
  const characterPlan={...character,storyId:planId,officialRequestId:planId,character:{kind:'plan',category:null,base:pin(character),sourceNpcId:null}};
  characterPlans=[characterPlan];
  row.references=[continuityPin,...refs,plan];
  await mount(false,{storyTab:'characters',storyVariant:charId,item:id});
  check(!detail.querySelector('.catalog-roster-checkbox:not([hidden])'),'read mode shows checkboxes');
  detail.querySelector('[aria-label="목록 편집"]').click();
  const selectRow=name=>detail.querySelector('.catalog-roster-checkbox[aria-label="'+name+' 선택"]').click();
  selectRow('명선');selectRow('서진의 딸');
  click(detail,'선택 연결 해제 (2)');
  check(dialog().textContent.includes('연결만 끊습니다')&&dialog().textContent.includes('명선')&&dialog().textContent.includes('서진의 딸'),'confirmation must show both selected links and boundary');
  click(dialog(),'취소');
  check(await wait(()=>!document.querySelector('dialog'))&&sent.length===12,'cancel submitted a request');
  click(detail,'선택 연결 해제 (2)');unlinkStatus=409;click(dialog(),'연결 해제 요청');
  check(await wait(()=>!document.querySelector('dialog')&&detail.textContent.includes('새로고침한 뒤 다시 선택')),'stale response must tell user to refresh');
  click(detail,'선택 연결 해제 (2)');unlinkStatus=202;click(dialog(),'연결 해제 요청');
  check(await wait(()=>!dialog()&&sent.length===14&&detail.textContent.includes('메타 수정 요청을 접수했습니다')),'unlink was not queued');
  const unlink=sent[13];
  check(unlink.requestType==='story.update'&&JSON.stringify(unlink.payload.characterReferences)===JSON.stringify([third]),'one patch must omit selected links and their grouped plans, retaining unselected links');
  check(unlink.idempotencyKey===sent[12].idempotencyKey&&unlink.payload.expectedRevision===1&&unlink.payload.expectedOfficialRequestId===id,'missing revision guard or retry identity');
  check(Object.keys(unlink.payload).length===6&&row.references.length===5&&detail.textContent.includes('명선'),'request changed source or hid unconfirmed rows');
  row.references=[continuityPin,third];row.revision=2;row.officialRequestId='request.official.'+'1'.repeat(64);
  await mount(false,{storyTab:'characters',item:id});
  check(!detail.querySelector('[data-catalog-media="story-characters"] ul').textContent.includes('명선'),'published unlink not reflected on refresh');
  fixtureRows=[propStory,another];detail.style.width='175px';
  await mount(false,{storyTab:'props',item:id});
  check(await wait(()=>detail.querySelector('[data-catalog-media="story-props"]')),'props detail route missing');
  const emptyEdit=detail.querySelector('[aria-label="목록 편집"]');
  check(emptyEdit&&!emptyEdit.disabled,'empty references must still expose the standard edit control');
  emptyEdit.click();
  const emptyUnlink=[...detail.querySelectorAll('button')].find(x=>x.textContent==='선택 연결 해제');
  check(emptyUnlink&&!emptyUnlink.hidden&&emptyUnlink.disabled,'empty edit should disable unlink without hiding its control');
  emptyEdit.click();
  const tabList=detail.querySelector('[data-catalog-tab-row="references"]');
  const mainTabList=detail.querySelector('[data-catalog-tab-row="main"]');
  check([tabList,mainTabList].every(row=>row.scrollWidth>row.clientWidth&&getComputedStyle(row.lastElementChild).flexShrink==='0')&&tabList.scrollLeft>0,'each row must scroll independently without squeezing tabs');
  detail.querySelector('[aria-label="프랍 문서 참조 추가"]').click();
  check(await wait(()=>dialog()?.querySelectorAll('fieldset .story-character-picker-list input').length===3),'prop picker missing options');
  addChoice('태항아리').click();addChoice('방울 무구').click();
  click(dialog(),'추가 요청 보내기');
  check(await wait(()=>sent.length===15&&!dialog()),'batch prop request not sent');
  const linkProps=sent[14];
  check(linkProps.requestType==='story.update'&&JSON.stringify(linkProps.payload.propDocumentReferences)===JSON.stringify(propRows.slice(0,2).map(x=>x.storyId))&&!('script' in linkProps.payload),'prop add must be one metadata-only request');
  propStory.propDocumentReferences=propRows.map(x=>x.storyId);
  await mount(false,{storyTab:'props',storyVariant:propRows[0].storyId,item:id});
  check(await wait(()=>detail.querySelector('.concept-markdown')?.textContent.includes('태항아리 개요')),'linked prop preview missing');
  check(new URL(detail.querySelector('[aria-label="프랍 문서 열기"]').href).searchParams.get('catalogArea')==='prop-documents','must link to prop document');
  detail.querySelector('[aria-label="목록 편집"]').click();
  selectRow('태항아리');selectRow('방울 무구');click(detail,'선택 연결 해제 (2)');
  click(dialog(),'연결 해제 요청');
  check(await wait(()=>sent.length===16&&!dialog())&&JSON.stringify(sent[15].payload.propDocumentReferences)===JSON.stringify([propRows[2].storyId]),'batch unlink must preserve untouched prop');
  await mount(false,{storyTab:'backgrounds',item:id});
  const backgroundArea=()=>detail.querySelector('[data-catalog-media="story-backgrounds"]');
  check(backgroundArea()?.querySelector('[aria-label="목록 편집"]'),'empty background list lacks edit');
  backgroundArea().querySelector('[aria-label="배경 레이어 참조 추가"]').click();
  check(await wait(()=>dialog()?.querySelectorAll('fieldset .story-character-picker-list input').length===3),'background picker missing published sets');
  const bgSearch=dialog().querySelector('input[type=search]');
  set(bgSearch,'굿판');addChoice('굿판').click();
  set(bgSearch,'출산');addChoice('출산 집').click();
  check(dialog().textContent.includes('2개 선택'),'background picker lost the first selection');
  click(dialog(),'추가 요청 보내기');
  check(await wait(()=>sent.length===17&&!dialog())&&sent[16].payload.backgroundReferences.join(',')===backgroundRows.slice(0,2).map(x=>x.id).join(','),'background batch metadata submission');
  propStory.backgroundReferences=backgroundRows.map(x=>x.id);
  await mount(false,{storyTab:'backgrounds',storyVariant:backgroundRows[0].id,item:id});
  check(await wait(()=>backgroundArea()?.querySelector('img[alt="굿판"]')),'background preview missing');
  check(new URL(backgroundArea().querySelector('[aria-label="배경 레이어 열기"]').href).searchParams.get('catalogArea')==='background-layers','background route is not its source workspace');
  backgroundArea().querySelector('[aria-label="목록 편집"]').click();
  selectRow('굿판');selectRow('출산 집');click(detail,'선택 연결 해제 (2)');click(dialog(),'연결 해제 요청');
  check(await wait(()=>sent.length===18&&!dialog())&&sent[17].payload.backgroundReferences.join(',')===backgroundRows[2].id&&!('propReferences' in sent[17].payload),'background unlink must preserve other links');
  backgroundRows=Array.from({length:30},(_,i)=>{const digest=(i+101).toString(16).padStart(64,'0');return {id:'background.layers.'+digest,title:'새 배경 '+(i+1),assets:[{sha256:digest}]};});
  await mount(false,{storyTab:'backgrounds',item:id});
  const startReads=backgroundReads;
  const showBackgroundPicker=()=>detail.querySelector('[aria-label="배경 레이어 참조 추가"]').click();
  showBackgroundPicker();
  check(await wait(()=>dialog()?.querySelectorAll('fieldset .story-character-picker-list input').length===25),'reference chooser must page at 25');
  check(backgroundReads===startReads+1&&dialog().textContent.includes('전체 30개'),'first page must report all candidates and fetch live');
  addChoice('새 배경 1').click();
  dialog().querySelector('[aria-label="다음 페이지"]').click();
  check(dialog().querySelectorAll('fieldset .story-character-picker-list input').length===5&&dialog().textContent.includes('2 / 2'),'all remaining candidates must be reachable');
  addChoice('새 배경 30').click();
  check(dialog().textContent.includes('2개 선택'),'paging discarded previous checks');
  dialog().querySelector('[aria-label="이전 페이지"]').click();
  check(addChoice('새 배경 1').checked,'checkbox selection was not restored across pages');
  click(dialog(),'닫기');
  backgroundRows=backgroundRows.slice(1);
  showBackgroundPicker();
  check(await wait(()=>dialog()?.textContent.includes('전체 29개')),'reopening reused the previous catalog');
  check(backgroundReads===startReads+2&&![...dialog().querySelectorAll('fieldset label')].some(x=>x.textContent==='새 배경 1'),'a deleted background leaked from the open workspace cache');
  click(dialog(),'닫기');
  backgroundRows=Array.from({length:8},(_,i)=>{const digest=(i+101).toString(16).padStart(64,'0');return {
   id:'background.layers.'+digest,title:'명선 배경 '+(i+1),assets:[{sha256:digest}],...(i>=3?{depthGroup:'regenerate-three',reference:{}}:{})};});
  showBackgroundPicker();
  check(await wait(()=>dialog()?.textContent.includes('전체 3개')),'picker default must show only the same three representative sets');
  check(!dialog().querySelector('.catalog-reference-scope')&&dialog().querySelectorAll('.story-character-picker-list input').length===3,'derived background versions cannot be offered from the Story picker');
  set(dialog().querySelector('input[type=search]'),'명선 배경 7');
  check(dialog().textContent.includes('검색 결과 0개')&&!dialog().querySelector('.story-character-picker-list input'),'search must not expose a derived background');
  click(dialog(),'닫기');
  fixtureRows=[{...propStory,references:[{...pin(line),kind:'dialogue'}]},another];
  await mount(false,{storyTab:'story-links',item:id});
  const storyTab=()=>detail.querySelector('[data-catalog-media="story-links"]');
  check(storyTab(),'reference story tab missing');
  // A historic child reference resolves to its parent, never a new child-level selection.
  check(!storyTab().textContent.includes(line.title),'child title must not become an independent linked item');
  fixtureRows=[propStory,another];
  await mount(false,{storyTab:'story-links',item:id});
  const connect=storyTab().querySelector('[aria-label="스토리 참조 추가"]');
  check(connect,'reference story add missing');
  connect.click();addChoice(another.title).click();
  let n=sent.length;
  click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===n+1&&!dialog())&&sent.at(-1).payload.storyReferences.join()===other,'reference story add must be metadata only');
  fixtureRows=[{...propStory,references:[{id:other,kind:'story'}]},another];
  await mount(false,{storyTab:'story-links',storyVariant:other,item:id});
  check(storyTab().textContent.includes('연결 범위: 스토리 개요'),'whole linked story detail missing');
  detail.querySelector('[aria-label="목록 편집"]').click();
  selectRow(another.title);click(detail,'선택 연결 해제 (1)');
  n=sent.length;click(dialog(),'연결 해제 요청');
  check(await wait(()=>sent.length===n+1&&!dialog())&&sent.at(-1).payload.storyReferences.length===0,'unlinking all must explicitly clear story references');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent=e.message;}finally{handle?.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
  if(path==='/local-project-page.css'){
   res.setHeader('Content-Type','text/css; charset=utf-8');
   return createReadStream(new URL('../build'+path,import.meta.url)).pipe(res);
  }
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
