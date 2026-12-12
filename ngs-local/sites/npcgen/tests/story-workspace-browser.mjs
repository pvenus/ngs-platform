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
test('Story UI handles ordered references, five tabs, versioned casts, uncast images, and assembly pins',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'story-workspace-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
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
 const line={...row,storyId:lineId,officialRequestId:lineId,title:'첫 대사안',design:{kind:'dialogue',story:pin(row),chapter:pin(chapter)}};
 const another={...row,storyId:other,officialRequestId:other,title:'먼 옛날'};
 const actor={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId,officialRequestId:actorId,revision:1,
  settings:{name:'서진',npcId:'npc.seojin',tts:null,motions:[]},intent:'입장',characterNotes:'모자와 도포'};
 const lineTextSha256=await sha256Hex(new TextEncoder().encode(script.beats[1].text));
 const charId='request.official.'+'6'.repeat(64);
 const character={...row,storyId:charId,officialRequestId:charId,title:'명선',character:{kind:'overview',category:null,base:null,sourceNpcId:null}};
 const characterPin={...pin(character),kind:'character-overview'};
 const continuityPin={...pin(another),kind:'story'};
 const sent=[];
 const extraId='request.official.'+'2'.repeat(64);
 const extraCharacter={...character,storyId:extraId,officialRequestId:extraId,title:'서진의 딸'};
 let handle,characterLatest=character;
 const mount=async (assembly,initial={})=>{handle?.abort();handle=new AbortController();await mountStoryWorkspace({
  items:get('items'),detail:get('detail'),tools:get('tools'),projectId:'binari',assembly,signal:handle.signal,navigate:values=>'/?'+new URLSearchParams({catalogArea:'story',...values}),...initial,
  request:async path=>path.includes('view=characters')?{characters:[characterLatest,extraCharacter],plans:[]}:path.startsWith('/api/story-workspace')?{stories:[row,another],variants:[chapter,line]}:path.startsWith('/api/actor-workspace')?{actors:[actor]}:path.startsWith('/api/npc-workspace')?{npcs:[{id:'npc.seojin',name:'서진'}]}:
   path.startsWith('/api/cinematic-workspace')?{scenes:[{title:'굿 장면',sequences:[cinematicId],clips:[]}]}:
   {results:[{title:'서진 대사',url:'/api/audio-workspace?projectId=binari&kind=tts&id='+voiceId+'&sha256='+sha,durationSeconds:2,ttsKind:'dialogue',story:{id},lineId:'speak',lineTextSha256,actorId,direction:'차분하게'}]},
  submit:async command=>{sent.push(command);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}
 });};
 const click=(root,caption)=>[...root.querySelectorAll('button')].find(b=>b.textContent===caption).click();
 const set=(node,value,event='input')=>{node.value=value;node.dispatchEvent(new Event(event,{bubbles:true}));};
 const dialog=()=>document.querySelector('dialog[open]');
 try {
  await mount(false);
  const detail=get('detail');
  check([...detail.querySelectorAll('[role=tab]')].map(b=>b.textContent).join('/')==='스토리/등장인물/챕터/대사/연출','detail tabs missing');
  check(!get('items').textContent.includes(chapter.title),'chapter leaked into main story roster');
  get('tools').querySelector('[aria-label="스토리 생성 요청"]').click();
  set(dialog().querySelector('input'),'후속 이야기');set(dialog().querySelector('textarea'),'선행 이야기의 마지막 다음부터');
  const ref=dialog().querySelector('select');
  set(ref,other,'change');click(dialog(),'참조 추가');
  set(ref,lineId,'change');click(dialog(),'참조 추가');click(dialog(),'아래로');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===1&&!dialog()),'main story not submitted');
  check(sent[0].payload.references.map(r=>r.id).join(',')===[lineId,other].join(','),'ordered references not preserved');
  check(!detail.querySelector('.npc-detail-heading h3')&&get('items').textContent.includes(row.title),'duplicate story header remains or roster lost its title');
  const regenButton=detail.querySelector('header .category-roster-actions [aria-label="스토리 재생성"]');
  check(regenButton?.querySelector('svg path')?.getAttribute('d')==='M20 4v5h-5m5 0a8 8 0 1 0 .5 5'&&regenButton.title==='스토리 재생성','story regeneration icon');
  regenButton.click();click(dialog(),'재생성 요청 보내기');
  check(await wait(()=>sent.length===2&&!dialog()),'regeneration not submitted');
  check(sent[1].payload.storyId===id&&sent[1].payload.expectedRevision===1,'regeneration changed target');
  const tab=name=>[...detail.querySelectorAll('[role=tab]')].find(b=>b.textContent===name).click();
  tab('챕터');
  check(detail.textContent.includes(chapter.title),'chapter missing');
  detail.querySelector('[aria-label="챕터 버전 생성"]').click();
  set(dialog().querySelector('input'), '장례식');set(dialog().querySelector('textarea'),'마당에서 시작');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===3&&!dialog()),'chapter not submitted');
  check(sent[2].requestType==='story.derive'&&sent[2].payload.design.story.id===id&&sent[2].payload.cast[0].id==='hero','chapter did not inherit story role');
  tab('대사');set(detail.querySelector('select'),chapterId,'change');
  check(detail.textContent.includes(line.title),'chapter dialogue missing');
  detail.querySelector('[aria-label="대사 버전 생성"]').click();
  set(dialog().querySelector('input'),'숨 내쉬는 대사');set(dialog().querySelector('textarea'),'짧게');
  check(await wait(()=>dialog().querySelector('select').options.length===2),'NPC selector missing');
  set(dialog().querySelector('select'),'npc.seojin','change');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===4&&!dialog()),'dialogue not submitted');
  check(sent[3].payload.design.chapter.id===chapterId&&sent[3].payload.cast[0].id==='hero'&&sent[3].payload.cast[0].npcId==='npc.seojin','dialogue did not preserve chapter and NPC pins');
  tab('연출');detail.querySelector('[aria-label="연출 이미지 버전 생성"]').click();
  set(dialog().querySelector('input'),'보드');set(dialog().querySelector('textarea'),'문턱에 선 두 사람의 실루엣');
  set(dialog().querySelector('select'),'begin','change');click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===5&&!dialog()),'direction not submitted');
  check(sent[4].requestType==='cinematic.source.generate'&&sent[4].payload.references.story.storyId===chapterId&&sent[4].payload.references.characters.length===0,'direction was not uncast');
  await mount(true);click(detail,'연결 수정');
  check(await wait(()=>dialog()?.querySelectorAll('select').length===3),'resources not offered');
  const [actors,clips]=dialog().querySelectorAll('select');
  set(actors,actorId,'change');set(clips,cinematicId,'change');set(dialog().querySelectorAll('select')[2],voiceId+'#'+sha,'change');
  click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===6&&!dialog()),'assembly bind not submitted');
  check(sent[5].payload.bindings.actors[0].actorId===actorId&&sent[5].payload.bindings.cinematics[0].cinematicId===cinematicId&&sent[5].payload.bindings.tts[0].sha256===sha,'assembly pins missing');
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
  check(await wait(()=>sent.length===7),'BGM update not submitted');
  const picked=sent[6].payload.content;
  check(picked.bgm.id===bgmId&&picked.bgm.sha256===sha&&!Object.hasOwn(picked,'storyFlow'),'BGM did not preserve story trigger bindings');
  await mount(false);tab('등장인물');
  detail.querySelector('[aria-label="캐릭터 참조 추가"]').click();
  check(dialog().querySelectorAll('select').length===1&&!dialog().querySelector('ol'),'add popup must show only new reference selection');
  check(dialog().querySelector('button[type=submit]').disabled,'empty character picker allows submitting');
  set(dialog().querySelector('select'),charId,'change');
  click(dialog(),'추가 요청 보내기');
  check(await wait(()=>sent.length===8&&!dialog()),'character reference save missing');
  const patch=sent[7];
  check(patch.requestType==='story.update'&&patch.payload.characterReferences.length===1&&Object.entries(characterPin).every(([k,v])=>patch.payload.characterReferences[0][k]===v),'exact character reference missing');
  check(!Object.hasOwn(patch.payload,'script')&&!Object.hasOwn(patch.payload,'bindings')&&patch.payload.expectedRevision===1,'reference edit changed original');
  row.references=[continuityPin,characterPin];
  await mount(false);tab('등장인물');
  const refRow=[...detail.querySelectorAll('[data-catalog-media="story-characters"] ul a')].find(a=>a.textContent.includes('명선'));
  check(refRow&&new URL(refRow.href).searchParams.get('storyVariant')===charId,'published character list route missing');
  refRow.click();
  const viewer=detail.querySelector('.cinematic-animation-preview');
  check(viewer.querySelector('h4')?.textContent==='명선'&&viewer.textContent.includes('참조 r1'),'selected reference detail missing');
  check(new URL(viewer.querySelector('a').href).searchParams.get('catalogArea')==='character-design','source document link missing');
  click(viewer,'참조 편집');
  check(!dialog()&&viewer.querySelector('form'),'existing reference edit must be inline');
  click(viewer,'참조 연결 해제');
  check(sent.length===8&&viewer.textContent.includes('이 스토리에서만'),'unlink must require save');
  click(viewer,'수정 요청 보내기');
  check(await wait(()=>sent.length===9&&!dialog())&&sent[8].payload.characterReferences.length===0,'clear character reference missing');
  tab('챕터');detail.querySelector('[aria-label="챕터 버전 생성"]').click();
  set(dialog().querySelector('input'),'새 챕터');set(dialog().querySelector('textarea'),'기본 등장인물 사용');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===10&&!dialog())&&sent[9].payload.references[0].id===charId,'chapter did not inherit character documents');
  tab('대사');set(detail.querySelector('select'),chapterId,'change');
  detail.querySelector('[aria-label="대사 버전 생성"]').click();
  set(dialog().querySelector('input'),'새 대사');set(dialog().querySelector('textarea'),'기본 등장인물 사용');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===11&&!dialog())&&sent[10].payload.references[0].id===charId,'dialogue did not inherit character documents');
  tab('스토리');
  const mainPanel=detail.querySelector('[role=tabpanel]');
  check(mainPanel.textContent.includes('굿터의 깃발')&&mainPanel.childElementCount===1&&mainPanel.firstElementChild.classList.contains('concept-markdown'),'story tab must contain only rendered Markdown');
  check(!/마크다운 원문|참조 순서|생성 요청|메인 스토리 원문/.test(mainPanel.textContent),'story tab leaked controls or metadata into reading area');
  characterLatest={...character,revision:2,officialRequestId:'request.official.'+'5'.repeat(64)};
  await mount(false,{storyTab:'characters',storyVariant:charId,item:id});
  const initialDetail=detail.querySelector('.cinematic-animation-preview');
  check(initialDetail.textContent.includes('최신 게시본 r2'),'deep link did not show historical reference and latest revision');
  click(initialDetail,'참조 편집');click(initialDetail,'최신 게시본으로 갱신');click(initialDetail,'수정 요청 보내기');
  check(await wait(()=>sent.length===12)&&sent[11].payload.characterReferences[0].officialRequestId===characterLatest.officialRequestId,'latest character pin not submitted');
  detail.querySelector('[aria-label="캐릭터 참조 추가"]').click();
  set(dialog().querySelector('select'),charId,'change');
  check(dialog().querySelector('button[type=submit]').disabled,'already linked overview could be added twice');
  set(dialog().querySelector('select'),extraId,'change');
  click(dialog(),'추가 요청 보내기');
  check(await wait(()=>sent.length===13&&!dialog()),'second reference not added');
  check(JSON.stringify(sent[12].payload.characterReferences[0])===JSON.stringify(characterPin)&&sent[12].payload.characterReferences[1].id===extraId,'append did not preserve the exact prior pin');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent=e.message;}finally{handle?.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
