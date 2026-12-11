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
test('TTS voices own their exact-pinned dialogues and keep distinct formal requests',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'tts-browser-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {mountAudioCatalog} from '/local-audio-workspace.mjs';
 const el=id=>document.getElementById(id),check=(value,label)=>{if(!value)throw Error(label);};
 const submitted=[],accepted=[],deleted=[];let actorReads=0;
 const controller=new AbortController();
 const npcId='npc.seojin-b09',oid=ch=>'request.official.'+ch.repeat(64),actorId=oid('a'),voiceId=oid('b');
 const hash='c'.repeat(64),voice={id:voiceId,sha256:hash},base={name:'서진 Actor',npcId,tts:voice};
 let actors=[{actorId,settings:base},
  {actorId:oid('e'),settings:{...base,name:'연결 없음',tts:null}},
  {actorId:oid('f'),settings:{...base,name:'같은 음성을 쓰는 다른 형태',npcId:'npc.other'}},
  {actorId:oid('1'),settings:{...base,name:'구버전',tts:{...voice,sha256:'d'.repeat(64)}}},
  {actorId:oid('2'),settings:{...base,name:'대사 음성',tts:{...voice,id:oid('3')}}}];
 const audioRow=(id,ttsKind)=>({id,sha256:hash,npcId,ttsKind,title:'서진 목소리',durationSeconds:1,
   url:'/api/audio-workspace?projectId=binari&kind=tts&id='+id+'&sha256='+hash});
 const deletePin={sha256:'7'.repeat(64)};
 const voiceRows=[{...audioRow(voiceId,'voice'),deleteExpected:deletePin},{...audioRow(oid('6'),'voice'),title:'다른 기준 음성'},
  {...audioRow(oid('5'),'dialogue'),title:'구버전 기준 대사',voice:{...voice,sha256:'d'.repeat(64)}},
  {...audioRow(oid('3'),'dialogue'),title:'서진 대사 한 줄',voice,deleteExpected:deletePin,spokenText:'아직 들려요.',
  direction:'아직 뒤에 짧게 쉰다.',cue:'long breath',performanceText:'아직 [long breath] 들려요.',guideSha256:hash,performanceRequest:'한층 더 조용하게',actorId},
  ...Array.from({length:25},(_,n)=>({...audioRow(oid('0').slice(0,-2)+(n+61).toString(16),'dialogue-direct'),
   title:'추가 대사 '+(n+1),voice,deleteExpected:deletePin,spokenText:(n===24?'문장으로만 찾는 문구':'샘플 대사 '+n)})),
  {...audioRow(oid('7'),'dialogue-direct'),title:'다른 음색 아래 대사',voice:{id:oid('6'),sha256:hash},deleteExpected:deletePin}];
 const storyId=oid('9'),story={storyId,title:'첫 장면',bindings:{actors:[{roleId:'hero',actorId}]},
  script:{beats:[{id:'intro',kind:'direction',roleId:null,text:'밤의 굿터',direction:''},
   {id:'line',kind:'dialogue',roleId:'hero',text:'문을 열어 보자.',direction:'두려움을 누르며 낮게 말한다.'}]}};
 const unbound={...story,storyId:oid('8'),title:'미연결 시안',bindings:{actors:[]}};
 let hasTTS=true,reads=0;
 try{
  const catalog=await mountAudioCatalog({kind:'tts',item:oid('3'),items:el('items'),tools:el('tools'),detail:el('detail'),signal:controller.signal,
   request:async path=>{
    if(path.startsWith('/api/actor-workspace')){actorReads++;return {actors};}
    if(path.startsWith('/api/story-workspace')){
     const id=new URL(path,location.origin).searchParams.get('item');
     return id?{story:id===unbound.storyId?unbound:story,sha256:hash}:{stories:[story,unbound]};
    }
    check(path.includes('kind=tts'),'wrong catalog');reads++;return {results:hasTTS?voiceRows:[]};
   },navigate:route=>'/?'+new URLSearchParams({projectId:'binari',catalogArea:'tts',...route}),deleteFolder:async row=>{deleted.push(row);},
   ttsVoiceEnabled:true,autoRefreshSeconds:0,
   submit:async command=>{submitted.push(command);return submitted.length===1?
    Response.json({error:'NGS_AUDIO_TTS_UNAVAILABLE'},{status:503}):
    Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});},
   onAccepted:r=>accepted.push(r)});
  const add=el('tools').querySelector('[aria-label="TTS 기준 목소리 생성 요청"]');
  check(add&&!add.disabled,'TTS icon disabled');
  check(el('detail').querySelector('audio')&&el('detail').textContent.includes('아직 [long breath] 들려요.')&&
    el('detail').textContent.includes('원본 감정·상황 지시')&&el('detail').textContent.includes('한층 더 조용하게'),
    'saved exact synthesis input is missing or conflated with the source direction');
  check(![...el('tools').querySelectorAll('button')].some(button=>['대사 음성 생성','스토리 대사 음성 생성'].includes(button.textContent)),'dialogue button leaked into toolbar');
  const roster=id=>el('items').querySelector('[data-audio-roster-item="'+id+'"]');
  const pane=()=>el('detail').querySelector('[role=tabpanel]');
  const tabs=()=>[...el('detail').querySelectorAll('[role=tab]')];
  const child=id=>pane().querySelector('[data-tts-dialogue-item="'+id+'"]');
  check(tabs().map(x=>x.textContent).join('/')==='음색/대사'&&tabs()[1].getAttribute('aria-selected')==='true'&&
    roster(voiceId).getAttribute('aria-current')==='page'&&child(oid('3'))?.getAttribute('aria-current')==='page'&&child(oid('3')).href.includes('dialogue='),
    'old link must open the exact child in its parent dialogue tab');
  check(!roster(oid('3'))&&!roster(oid('5'))&&!roster(oid('7'))&&!child(oid('5'))&&!child(oid('7')),'child appeared in the wrong roster');
  check(pane().querySelectorAll('[data-tts-dialogue-item]').length===25&&pane().querySelector('nav[aria-label="목록 페이지"] output').textContent==='1 / 2','dialogue pagination is not the shared 25-row pager');
  pane().querySelector('[aria-label="다음 페이지"]').click();
  check(pane().querySelectorAll('[data-tts-dialogue-item]').length===1,'the next page contains the wrong scope');
  const search=pane().querySelector('input[type=search]');
  search.value='문장으로만 찾는 문구';search.dispatchEvent(new Event('input'));
  check(pane().querySelectorAll('[data-tts-dialogue-item]').length===1&&pane().textContent.includes('추가 대사 25'),'dialogue search did not match the transcript');
  search.value='';search.dispatchEvent(new Event('input'));
  const readsBefore=reads;pane().querySelector('[aria-label="목록 새로고침"]').click();
  for(let i=0;i<30&&pane().querySelector('[aria-label="목록 새로고침"]').disabled;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(reads>readsBefore&&pane().querySelector('audio'),'refresh lost the selected dialogue');
  tabs()[0].click();
  check(tabs()[0].getAttribute('aria-selected')==='true'&&pane().querySelector('audio')&&!pane().querySelector('input[type=search]'),'tone tab should only show voice detail');
  tabs()[1].click();
  check(new URL(location.href).searchParams.get('ttsTab')==='dialogue','dialogue tab is not linkable');
  child(oid('3')).click();
  check(child(oid('3')).getAttribute('aria-current')==='page'&&pane().querySelector('audio'),'child row did not open its detail');
  const openChoice=(name,trigger)=>{
   trigger.click();
   const dialog=document.querySelector('dialog[open]');
   check(dialog?.getAttribute('aria-label')===name&&dialog.querySelector('form'),'wrong formal generation dialog');
   return dialog;
  };
  const startDialogue=()=>openChoice('대사 음성 생성',pane().querySelector('[aria-label="대사 음성 생성"]'));
  const startVoice=()=>openChoice('기준 목소리 생성',add);
  const dialog=startVoice(),label=dialog.querySelector('input'),[speech,texture,delivery]=dialog.querySelectorAll('textarea');
  check([...dialog.querySelectorAll('legend')].map(x=>x.textContent).join('/')==='필수/선택'&&
    [label,speech,texture,delivery].every(x=>x.placeholder.startsWith('예:')&&x.value==='')&&
    label.required&&speech.required&&texture.required&&!delivery.required,'missing required/optional labels or example placeholders');
  const model=dialog.querySelector('select');
  check(actorReads===0&&dialog.querySelectorAll('select').length===1&&model.required&&!model.multiple&&model.value===''&&
   [...model.options].map(x=>x.value).join(',')===',qwen3-tts,voxcpm2','must select exactly one model and no Actor');
  label.value='깊고 잔잔한 목소리';
  speech.value='아가, 왔구나?\\n내 손을 잡아라!';
  texture.value='낮고 쇤 중저음';
  const form=dialog.querySelector('form');
  form.requestSubmit();
  check(submitted.length===0,'a model is required');
  model.value='qwen3-tts';
  form.requestSubmit();
  for(let i=0;i<30&&!dialog.textContent.includes('서비스가 준비되지 않았습니다');i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(!label.disabled&&!speech.disabled&&!texture.disabled&&!delivery.disabled,'explicit rejection treated as uncertain');
  check(submitted[0].payload.model==='qwen3-tts'&&submitted[0].payload.voiceDirection===texture.value&&submitted[0].payload.referenceText===speech.value,'empty optional field changed the brief');
  model.value='voxcpm2';
  delivery.value='다정한 말에서 음이 올라온다.';
  form.requestSubmit();
  for(let i=0;i<30&&!accepted.length;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(accepted.length===1&&submitted.length===2,'missing acknowledgment');
  check(submitted[1].requestType==='audio.tts.voice.generate'&&submitted[1].payload.label===label.value&&Object.keys(submitted[1].payload).sort().join(',')==='label,model,projectId,referenceText,schemaVersion,voiceDirection'&&submitted[1].payload.model==='voxcpm2'&&
    submitted[1].payload.voiceDirection===texture.value+'\\n\\n'+delivery.value&&submitted[1].payload.referenceText===speech.value,'wrong formal payload');
  check(el('detail').textContent.includes('전송 대기열')&&!document.querySelector('dialog[open]'),'false registration or dialog still open');
  startDialogue();
  for(let i=0;i<30&&!document.querySelector('dialog[open] option[value="'+actorId+'"]');i++)await new Promise(resolve=>setTimeout(resolve,5));
  const dialog2=document.querySelector('dialog[open]');
  check(dialog2,'dialogue picker did not open');
  check(dialog2.querySelector('select').options.length===3&&dialog2.querySelector('select').options[1].value===actorId&&dialog2.querySelector('select').options[2].value===oid('f'),
    'dialogue picker showed an ineligible Actor');
  const [speaker,storyPick,line]=dialog2.querySelectorAll('select');
  const select=(control,value)=>{control.value=value;control.dispatchEvent(new Event('change'));};
  for(let i=0;i<30&&storyPick.options.length<3;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(storyPick.options.length===3&&!storyPick.disabled,'unbound published story must be discoverable before actor choice');
  select(speaker,actorId);
  check(storyPick.options[2].textContent.includes('연결된 대사 없음'),'unbound story should explain why it has no selectable lines');
  select(storyPick,unbound.storyId);
  const assembly=()=>dialog2.querySelector('a[href*="catalogArea=story-assembly"]:not([hidden])');
  for(let i=0;i<30&&!assembly();i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(assembly()?.href.includes(unbound.storyId)&&line.disabled&&dialog2.querySelector('button[type=submit]').disabled,
    'unbound story must link to its assembly and cannot submit a request');
  select(storyPick,storyId);
  for(let i=0;i<30&&line.options.length<2;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(line.options.length===2&&!line.querySelector('[value=intro]')&&line.options[1].textContent.includes('두려움을 누르며'),'story line and emotion were not paired');
  select(line,'line');
  check(dialog2.querySelector('blockquote').textContent==='문을 열어 보자.'&&dialog2.textContent.includes('스토리 전문'),'spoken line or story context missing');
  const extra=dialog2.querySelector('textarea');
  extra.value='한 박자 쉬고 낮게 말한다.';extra.dispatchEvent(new Event('input'));
  dialog2.querySelector('form').requestSubmit();
  for(let i=0;i<30&&accepted.length<2;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(accepted.length===2&&submitted[2].payload.actorId===actorId&&submitted[2].payload.npcId===npcId&&
    submitted[2].payload.story.id===storyId&&submitted[2].payload.lineId==='line'&&submitted[2].payload.voice.sha256===hash&&
    submitted[2].payload.performanceRequest===extra.value&&!('direction' in submitted[2].payload),
    'dialogue request was not pinned');
  for(let i=0;i<30&&dialog2.isConnected;i++)await new Promise(resolve=>setTimeout(resolve,5));
  startDialogue();
  const dialog3=document.querySelector('dialog[open]');
  for(let i=0;i<30&&dialog3.querySelector('select').options.length<2;i++)await new Promise(resolve=>setTimeout(resolve,5));
  select(dialog3.querySelector('select'),actorId);
  [...dialog3.querySelectorAll('button')].find(button=>button.textContent==='직접 입력').click();
  const [hiddenStoryRequest,directLine,directDirection]=dialog3.querySelectorAll('textarea');
  check(hiddenStoryRequest.closest('div').hidden&&!directLine.closest('div').hidden&&dialog3.querySelectorAll('select')[1].closest('div').hidden,'mode switch did not isolate the fields');
  directLine.value='잠깐만. 내가 먼저 가마.';directLine.dispatchEvent(new Event('input'));
  directDirection.value='낮고 안심시키는 목소리.';directDirection.dispatchEvent(new Event('input'));
  dialog3.querySelector('form').requestSubmit();
  for(let i=0;i<30&&accepted.length<3;i++)await new Promise(resolve=>setTimeout(resolve,5));
  const direct=submitted[3];
  check(accepted.length===3&&direct.requestType==='audio.tts.dialogue.generate'&&direct.payload.mode==='direct'&&
    direct.payload.actorId===actorId&&direct.payload.voice.sha256===hash&&direct.payload.text===directLine.value&&
    direct.payload.direction===directDirection.value&&!('story' in direct.payload)&&!('performanceRequest' in direct.payload),'direct request was not pinned or was blended with story');
  for(let i=0;i<30&&dialog3.isConnected;i++)await new Promise(resolve=>setTimeout(resolve,5));
  const revision=openChoice('대사 수정 요청',[...pane().querySelectorAll('button')].find(x=>x.textContent==='대사 수정 요청'));
  for(let i=0;i<30&&!revision.querySelector('select').value;i++)await new Promise(resolve=>setTimeout(resolve,5));
  const [,draft,score]=revision.querySelectorAll('textarea');
  check(draft.value==='아직 들려요.'&&score.value==='큐시트: 아직 [long breath] 들려요.'&&revision.querySelector('select').value===actorId,
   'revision failed to preserve the selected source and Actor');
  const revisedText='이제 들려요.';draft.value=revisedText;draft.dispatchEvent(new Event('input'));
  score.value='큐시트: 이제 [long breath] 들려요.';score.dispatchEvent(new Event('input'));
  revision.querySelector('form').requestSubmit();
  for(let i=0;i<30&&accepted.length<4;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(submitted[4].payload.text===revisedText&&submitted[4].payload.direction===score.value&&
   submitted[4].payload.voice.id===voiceId&&deleted.length===0,'revision did not use the existing formal generation without replacing the source');
  roster(oid('6')).click();tabs()[1].click();
  check(!child(oid('3'))&&child(oid('7')),'voice navigation leaked dialogue detail');
  const noActor=startDialogue();
  for(let i=0;i<30&&!noActor.textContent.includes('Actor 제작');i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(noActor.textContent.includes('다른 기준 음성')&&noActor.textContent.includes('Actor 제작')&&noActor.querySelector('button[type=submit]').disabled,
   'the dialogue request must not silently switch to a different published voice or Actor');
  noActor.close();
  for(let i=0;i<30&&noActor.isConnected;i++)await new Promise(resolve=>setTimeout(resolve,5));
  roster(voiceId).click();tabs()[1].click();
  pane().querySelector('.catalog-roster-edit-trigger').click();
  const checkNested=child(oid('3')).parentElement.querySelector('input[type=checkbox]');
  check(checkNested&&!checkNested.disabled,'published child dialogue cannot be selected for common deletion');
  checkNested.click();
  [...pane().querySelectorAll('button')].find(button=>button.textContent.startsWith('선택 삭제')).click();
  const confirm=document.querySelector('dialog[open]');
  check(confirm.textContent.includes('공용 삭제 요청')&&confirm.textContent.includes('서진 대사 한 줄')&&
    confirm.textContent.includes('음색과 선택하지 않은 대사는 유지')&&
    roster(voiceId).parentElement.querySelector('input[type=checkbox]').getAttribute('aria-label').includes('음색과 연결 대사 전체'),
   'the common confirmation must describe child-only and voice-family deletion separately');
  [...confirm.querySelectorAll('button')].find(button=>button.textContent==='삭제 요청').click();
  for(let i=0;i<30&&!deleted.length;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(deleted.length===1&&deleted[0].id===oid('3')&&deleted[0].expected.sha256===deletePin.sha256,
   'common deletion must send the child’s metadata digest only');
  hasTTS=false;await catalog.refresh();
  const firstVoice=startVoice();
  check(firstVoice.querySelectorAll('select').length===1&&firstVoice.querySelector('select').required&&!firstVoice.querySelector('button[type=submit]').disabled,
   'the separate voice request must still work when no voices are published');
  firstVoice.close();
  const noQwenItems=document.createElement('ul'),noQwenTools=document.createElement('div'),noQwenDetail=document.createElement('main');
  document.body.append(noQwenItems,noQwenTools,noQwenDetail);
  await mountAudioCatalog({kind:'tts',item:voiceId,ttsTab:'dialogue',items:noQwenItems,tools:noQwenTools,detail:noQwenDetail,signal:controller.signal,
   navigate:()=>location.href,request:async()=>({results:voiceRows}),submit:async()=>{throw Error('not submitted');},
   ttsVoiceEnabled:false,autoRefreshSeconds:0});
  const noQwenDialogue=noQwenDetail.querySelector('[aria-label="대사 음성 생성"]');
  check(noQwenTools.querySelector('.category-roster-create').disabled&&noQwenDialogue&&!noQwenDialogue.disabled,
   'Qwen availability must not gate Drama dialogue creation for published voices');
  el('result').textContent='PASS';
 }catch(e){el('result').textContent=e.message;}finally{controller.abort();}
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
  '--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
