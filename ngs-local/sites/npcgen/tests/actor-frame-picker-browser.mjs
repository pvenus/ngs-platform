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
test('Actor request popup loops media, submits approved folders, and edits published metadata with revision pins',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'actor-preview-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {mountActorWorkspace} from '/actor-workspace-ui.mjs';
 const get=id=>document.getElementById(id),check=(ok,label)=>{if(!ok)throw Error(label);};
 const wait=async f=>{for(let i=0;i<120;i++){if(f())return true;await new Promise(r=>setTimeout(r,17));}return false;};
 const npcId='npc.seojin',png='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"%3E%3C/svg%3E';
 const path='npcs/'+npcId+'/assets/animation-processed-directions/idle/walk/nw';
 const normal='npcs/'+npcId+'/animation-items/animation.'+'f'.repeat(64)+'/assets/raw/nw';
 const sprite='npcs/'+npcId+'/spritesheets/request.official.'+'a'.repeat(64)+'/se/pixel/frames';
 const voiceId='request.official.'+'d'.repeat(64),voiceHash='e'.repeat(64);
 const voiceUrl='/api/audio-workspace?projectId=binari&kind=tts&id='+voiceId+'&sha256='+voiceHash;
 const key='ngs:actor-drafts:v2:binari',controller=new AbortController(),sent=[],deleted=[];
 const actorId='request.official.'+'b'.repeat(64),currentRequest='request.official.'+'c'.repeat(64);
 const published={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId,officialRequestId:currentRequest,revision:2,
  settings:{name:'게시된 서진',npcId,tts:{id:voiceId,sha256:voiceHash},motions:[{key:'walk',variants:{
   pixel:Object.fromEntries(['nw','n','ne','w','e','sw','s','se'].map(d=>[d,d==='nw'?{folderPath:path}:d==='se'?{folderPath:sprite}:null])),
   quarter:Object.fromEntries(['nw','n','ne','w','e','sw','s','se'].map(d=>[d,d==='nw'?{folderPath:normal}:null]))
  }}]},intent:'상황에 따라 반응한다.',characterNotes:'현재 메타'};

 const workspace={npc:{id:npcId},animationCatalog:[{name:'걷기 · 축소',frameSets:[{directions:[{direction:'nw',fps:8,frameFolders:[{layer:'raw',folderPath:normal}],frames:[{rawUrl:png+'#normal'}]}]}]}],frameSets:[{posePreset:'idle',presetId:'walk',directions:[{direction:'nw',fps:8,
  frameFolders:[{layer:'pixel',folderPath:path}],frames:[{pixelUrl:png+'#01'},{pixelUrl:png+'#02'}]}]}],
  i2vAnimations:[{id:'request.preview',name:'영상 시안',url:'/test.mp4',portrait:{direction:'ne'}}],
  spriteAnimations:[{name:'스프라이트 시안',directions:[{direction:'se',fps:16,artifacts:{pixel:{
   columns:4,rows:4,frameCount:16,sourceWidth:128,sourceHeight:128,width:32,height:32,
   frames:Array.from({length:16},(_,i)=>({url:png+'#s'+i})),frameFolders:[{layer:'pixel',folderPath:sprite}],
  }}}]}]};
 try{
  localStorage.setItem(key,JSON.stringify([{id:'actor.test',name:'서진',npcId,tts:null,motions:[{key:'walk',slots:{}}]}]));
  await mountActorWorkspace({items:get('items'),detail:get('detail'),tools:get('tools'),projectId:'binari',signal:controller.signal,deleteActor:async row=>{deleted.push(row);},
   request:async p=>p.startsWith('/api/actor-workspace')?{actors:[published]}:
    p.includes('kind=tts')?{results:[{id:voiceId,sha256:voiceHash,ttsKind:'voice',title:'서진 목소리',durationSeconds:1,url:voiceUrl}]}:p.includes('npcId=')?workspace:{npcs:[{id:npcId,name:'서진'}]},
   submit:async cmd=>{sent.push(cmd);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}});
  check(!document.querySelector('dialog[open]')&&get('detail').textContent.includes('현재 메타'),'published metadata not displayed');
  const summary=get('detail');
  const detailFrame=()=>summary.querySelector('img[data-presented=true]')?.src;
  check(await wait(()=>detailFrame()?.endsWith('#01')),'published motion did not play');
  check(summary.querySelector('select').value==='walk','motion key absent');
  summary.querySelector('[data-actor-detail-direction=se]').click();
  check(await wait(()=>detailFrame()?.includes('#s')),'published south-east pixels not shown');
  summary.querySelector('[data-actor-detail-variant=quarter]').click();
  check(await wait(()=>detailFrame()?.endsWith('#normal')),'published quarter frame not shown');
  check(summary.querySelector('[data-actor-detail-direction=se]').disabled&&!summary.querySelector('video'),'unlinked or draft media leaked');
  const detailVoice=summary.querySelector('audio');
  check(detailVoice?.controls&&detailVoice.getAttribute('src')===voiceUrl,'exact published voice pin not playable');
  const audioData=await (await fetch(detailVoice.src)).arrayBuffer();
  check(new TextDecoder().decode(audioData.slice(8,12))==='WAVE','linked TTS URL did not serve WAV bytes');
  const draft=[...get('items').querySelectorAll('a')].find(a=>a.textContent.includes('브라우저 초안'));
  draft.click();
  check(await wait(()=>document.querySelector('dialog.actor-editor[open]')),'Actor creation popup not opened');

  const editor=document.querySelector('dialog.actor-editor[open]'),slot=()=>editor.querySelector('[data-actor-frame-slot=nw]');
  check(await wait(()=>slot()&&!slot().disabled),'slot not ready');
  const newVoice=[...editor.querySelectorAll('option')].find(option=>option.textContent==='서진 목소리');
  check(newVoice,'standalone voice missing from Actor editor');
  const voiceSelect=newVoice.parentElement;
  voiceSelect.value=newVoice.value;voiceSelect.dispatchEvent(new Event('change'));
  check(editor.querySelector('audio')?.getAttribute('src')===voiceUrl,'standalone voice did not preview its pinned WAV');
  slot().click();
  const dialog=document.querySelector('dialog[open]:not(.actor-editor)'),buttons=text=>[...dialog.querySelectorAll('button')].find(e=>e.textContent===text);
  const first=()=>dialog.querySelector('.actor-frame-choices button');
  const confirm=buttons('프레임 폴더 사용');
  check(!first()&&confirm.disabled,'source must be selected first');
  buttons('V2V').click();[...dialog.querySelectorAll('ul button')].find(e=>e.textContent.includes('walk')).click();
  const visible=()=>dialog.querySelector('img[data-presented=true]')?.src;
  check(await wait(()=>visible()?.endsWith('#01')),'no first visible frame');
  check(await wait(()=>visible()?.endsWith('#02')),'second frame did not play');
  check(await wait(()=>visible()?.endsWith('#01')),'did not loop');
  confirm.click();
  check(!document.querySelector('dialog[open]:not(.actor-editor)')&&document.activeElement===slot(),'confirmation did not close and restore focus');
  slot().click();
  const d=document.querySelector('dialog[open]:not(.actor-editor)'),b=text=>[...d.querySelectorAll('button')].find(e=>e.textContent===text);
  b('I2V').click();d.querySelector('.actor-frame-choices button').click();
  const v=d.querySelector('video');check(v?.autoplay&&v.muted&&v.loop&&b('프레임 폴더 사용').disabled,'I2V video not auto-loop or selectable');
  b('SpriteSheet').click();const spriteRow=d.querySelector('.actor-frame-choices button');
  check(spriteRow?.textContent.includes('스프라이트 시안'),'missing spritesheet choice');spriteRow.click();
  check(await wait(()=>d.querySelector('img[data-presented=true]')),'spritesheet did not play');
  b('닫기').click();check(!d.isConnected&&slot().textContent.includes('walk'),'preview changed existing pin');
  const migrate=[...editor.querySelectorAll('button')].find(e=>e.textContent==='기존 프레임을 픽셀로 옮기기');
  migrate.click();
  const pixel=editor.querySelector('[data-actor-frame-variant=pixel][data-actor-frame-slot=nw]');
  const quarter=editor.querySelector('[data-actor-frame-variant=quarter][data-actor-frame-slot=nw]');
  check(pixel?.textContent.includes('walk')&&quarter?.textContent==='프레임 폴더 선택','legacy migration did not separate the two grids');
  quarter.click();
  const lanePicker=document.querySelector('dialog[open]:not(.actor-editor)');
  const laneButton=text=>[...lanePicker.querySelectorAll('button')].find(e=>e.textContent===text);
  laneButton('V2V').click();[...lanePicker.querySelectorAll('ul button')].find(e=>e.textContent.includes('걷기 · 축소')).click();
  laneButton('프레임 폴더 사용').click();
  editor.querySelector('textarea').value='침착하고 짧게 반응.';
  [...editor.querySelectorAll('button')].find(e=>e.textContent==='생성 요청').click();
  check(await wait(()=>sent.length===1&&!editor.open),'create not admitted');
  check(sent[0].requestType==='actor.generate'&&sent[0].payload.intent==='침착하고 짧게 반응.'&&
   JSON.stringify(sent[0].payload.settings.motions[0].variants.pixel.nw)===JSON.stringify({folderPath:path})&&
   sent[0].payload.settings.motions[0].variants.quarter.nw.folderPath===normal&&
   sent[0].payload.settings.tts.id===voiceId&&sent[0].payload.settings.tts.sha256===voiceHash,'creation payload is wrong');
  check(!JSON.parse(localStorage.getItem(key))[0].motions[0].slots.nw,'request overwrote legacy draft');
  [...get('detail').querySelectorAll('button')].find(e=>e.textContent==='메타 수정').click();
  check(await wait(()=>document.querySelector('dialog.actor-editor[open]')),'Actor edit popup not opened');
  const edit=document.querySelector('dialog.actor-editor[open]');edit.querySelector('textarea').value='메타만 변경';
  const [walk,run]=edit.querySelectorAll('input[type=number]:not([data-actor-frame-percent]):not([data-actor-duration]):not([data-actor-display-scale])');
  check(walk.value==='130'&&run.value==='230','legacy speed defaults not shown');
  walk.value='100';run.value='90';
  [...edit.querySelectorAll('button')].find(e=>e.textContent==='메타 수정 요청').click();
  check(sent.length===1&&edit.open&&edit.textContent.includes('달리기는 걷기보다'),'invalid speed should not be submitted');
  run.value='195';
  const scale=edit.querySelector('[data-actor-display-scale]');check(scale.value==='100','default QHD scale not shown');scale.value='75';
  const duration=edit.querySelector('[data-actor-duration]');
  check(duration.value==='1000','default duration not shown');
  duration.value='1350';duration.dispatchEvent(new Event('input'));
  [...edit.querySelectorAll('button')].find(e=>e.textContent==='메타 수정 요청').click();
  check(await wait(()=>sent.length===2&&!edit.open),'update not admitted');
  check(sent[1].requestType==='actor.update'&&sent[1].payload.actorId===actorId&&sent[1].payload.expectedRevision===2&&
   sent[1].payload.expectedOfficialRequestId===currentRequest&&sent[1].payload.characterNotes==='메타만 변경'&&
   !('intent' in sent[1].payload)&&sent[1].payload.settings.movement.walkSpeed===100&&
   sent[1].payload.settings.movement.runSpeed===195&&sent[1].payload.settings.displayScalePercent===75&&sent[1].payload.settings.motions[0].durationMs===1350,'update body not pinned or altered original intent');
  const modify=get('tools').querySelector('[aria-label="목록 편집"]');
  check(!modify.disabled,'published Actor list modify is disabled');modify.click();
  const boxes=[...get('items').querySelectorAll('input[type=checkbox]')];
  check(boxes.length===2&&!boxes[0].disabled&&boxes[1].disabled,'draft cannot be selected for formal deletion');
  boxes[0].click();[...get('tools').querySelectorAll('button')].find(e=>e.textContent==='선택 삭제 (1)').click();
  const deleteConfirm=document.querySelector('dialog[open]');
  check(deleteConfirm&&deleted.length===0,'list delete must require confirmation');
  [...deleteConfirm.querySelectorAll('button')].find(e=>e.textContent==='삭제 요청').click();
  check(await wait(()=>deleted.length===1&&!deleteConfirm.open),'list delete was not admitted');
  check(JSON.stringify(deleted[0])===JSON.stringify({actorId,revision:2,officialRequestId:currentRequest}),'delete carried wrong revision');
  check(get('items').textContent.includes('게시된 서진'),'admission was incorrectly treated as deletion completion');
  [...get('detail').querySelectorAll('button')].find(e=>e.textContent==='삭제 요청').click();
  const direct=document.querySelector('dialog[open]');
  check(direct&&deleted.length===1,'detail delete must require confirmation');
  [...direct.querySelectorAll('button')].find(e=>e.textContent==='삭제 요청 보내기').click();
  check(await wait(()=>deleted.length===2&&!direct.open)&&deleted[1].actorId===actorId,'detail delete targeted the wrong Actor');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent=e.message;}finally{controller.abort();}
 </script>`;
 const wav=Buffer.alloc(16044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
 wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
 wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
 let audioReads=0;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),path=url.pathname;
  if(path==='/api/audio-workspace'&&url.searchParams.get('id')==='request.official.'+'d'.repeat(64)&&url.searchParams.get('sha256')==='e'.repeat(64)){
   audioReads++;res.setHeader('Content-Type','audio/wav');res.setHeader('Content-Length',wav.length);return res.end(wav);
  }
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=14000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:50000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
 assert.ok(audioReads>0);
});
