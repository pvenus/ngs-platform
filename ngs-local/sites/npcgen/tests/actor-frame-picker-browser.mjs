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
 const wait=async f=>{for(let i=0;i<60;i++){if(f())return true;await new Promise(r=>setTimeout(r,17));}return false;};
 const npcId='npc.seojin',png='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"%3E%3C/svg%3E';
 const path='npcs/'+npcId+'/assets/animation-processed-directions/idle/walk/nw';
 const normal='npcs/'+npcId+'/animation-items/animation.'+'f'.repeat(64)+'/assets/raw/nw';
 const sprite='npcs/'+npcId+'/spritesheets/request.official.'+'a'.repeat(64)+'/se/pixel/frames';
 const key='ngs:actor-drafts:v2:binari',controller=new AbortController(),sent=[];
 const actorId='request.official.'+'b'.repeat(64),currentRequest='request.official.'+'c'.repeat(64);
 const published={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId,officialRequestId:currentRequest,revision:2,
  settings:{name:'게시된 서진',npcId,tts:null,motions:[]},intent:'상황에 따라 반응한다.',characterNotes:'현재 메타'};

 const workspace={npc:{id:npcId},animationCatalog:[{name:'걷기 · 축소',frameSets:[{directions:[{direction:'nw',fps:8,frameFolders:[{layer:'raw',folderPath:normal}],frames:[{rawUrl:png+'#normal'}]}]}]}],frameSets:[{posePreset:'idle',presetId:'walk',directions:[{direction:'nw',fps:8,
  frameFolders:[{layer:'pixel',folderPath:path}],frames:[{pixelUrl:png+'#01'},{pixelUrl:png+'#02'}]}]}],
  i2vAnimations:[{id:'request.preview',name:'영상 시안',url:'/test.mp4',portrait:{direction:'ne'}}],
  spriteAnimations:[{name:'스프라이트 시안',directions:[{direction:'se',fps:16,artifacts:{pixel:{
   columns:4,rows:4,frameCount:16,sourceWidth:128,sourceHeight:128,width:32,height:32,
   frames:Array.from({length:16},(_,i)=>({url:png+'#s'+i})),frameFolders:[{layer:'pixel',folderPath:sprite}],
  }}}]}]};
 try{
  localStorage.setItem(key,JSON.stringify([{id:'actor.test',name:'서진',npcId,tts:null,motions:[{key:'walk',slots:{}}]}]));
  await mountActorWorkspace({items:get('items'),detail:get('detail'),tools:get('tools'),projectId:'binari',signal:controller.signal,
   request:async p=>p.startsWith('/api/actor-workspace')?{actors:[published]}:
    p.includes('kind=tts')?{results:[]}:p.includes('npcId=')?workspace:{npcs:[{id:npcId,name:'서진'}]},
   submit:async cmd=>{sent.push(cmd);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}});
  check(!document.querySelector('dialog[open]')&&get('detail').textContent.includes('현재 메타'),'published metadata not displayed');
  const draft=[...get('items').querySelectorAll('a')].find(a=>a.textContent.includes('브라우저 초안'));
  draft.click();
  check(await wait(()=>document.querySelector('dialog.actor-editor[open]')),'Actor creation popup not opened');

  const editor=document.querySelector('dialog.actor-editor[open]'),slot=()=>editor.querySelector('[data-actor-frame-slot=nw]');
  check(await wait(()=>slot()&&!slot().disabled),'slot not ready');slot().click();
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
   sent[0].payload.settings.motions[0].variants.quarter.nw.folderPath===normal,'creation payload is wrong');
  check(!JSON.parse(localStorage.getItem(key))[0].motions[0].slots.nw,'request overwrote legacy draft');
  [...get('detail').querySelectorAll('button')].find(e=>e.textContent==='메타 수정').click();
  check(await wait(()=>document.querySelector('dialog.actor-editor[open]')),'Actor edit popup not opened');
  const edit=document.querySelector('dialog.actor-editor[open]');edit.querySelector('textarea').value='메타만 변경';
  [...edit.querySelectorAll('button')].find(e=>e.textContent==='메타 수정 요청').click();
  check(await wait(()=>sent.length===2&&!edit.open),'update not admitted');
  check(sent[1].requestType==='actor.update'&&sent[1].payload.actorId===actorId&&sent[1].payload.expectedRevision===2&&
   sent[1].payload.expectedOfficialRequestId===currentRequest&&sent[1].payload.characterNotes==='메타만 변경'&&
   !('intent' in sent[1].payload),'update body not pinned or altered original intent');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent=e.message;}finally{controller.abort();}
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
